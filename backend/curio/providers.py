"""LLM provider abstraction.

The planner and materializer talk to the model through the Anthropic-style
`client.messages.parse(...) -> response.parsed_output / .stop_reason` surface.
This module lets a Groq (OpenAI-compatible) backend stand in behind that exact
surface, so those two units — and their tests — never change when you switch
providers with the `LLM_PROVIDER` env var.

Groq serves open models over an OpenAI-compatible API and has no equivalent of
Anthropic's structured-output helper or `stop_reason: "refusal"`. So the Groq
path uses JSON mode, injects the target JSON Schema into the prompt, validates
the returned text against the caller's Pydantic model, and retries on failure.
When every attempt fails validation it returns `parsed_output=None`, which the
planner/materializer already translate into an honest PlanFailed/MaterializeFailed
(never a fabricated lesson) — the same path an Anthropic refusal takes.
"""
import json
import os

from pydantic import BaseModel, ValidationError

from curio import config


class _StructuredResponse:
    """Duck-types the parts of an Anthropic response the callers read."""

    def __init__(self, parsed_output, stop_reason="end_turn", stop_details=None):
        self.parsed_output = parsed_output
        self.stop_reason = stop_reason
        self.stop_details = stop_details


def _user_text(messages: list[dict]) -> str:
    """Pull the user content out of the Anthropic-style messages list.

    The planner and materializer both send `[{"role": "user", "content": <str>}]`.
    """
    for message in reversed(messages):
        if message.get("role") == "user":
            content = message["content"]
            return content if isinstance(content, str) else json.dumps(content)
    return ""


def _strict_schema(output_format: type[BaseModel]) -> dict:
    """Turn a Pydantic schema into a Groq/OpenAI strict-mode json_schema.

    Strict mode grammar-constrains the model to emit exactly this shape, which
    is essential: open models in loose JSON mode return parseable-but-malformed
    JSON (arrays of strings where objects belong, unescaped commas splitting
    fields). Strict mode requires every object to set additionalProperties:false
    and list all properties as required.
    """
    schema = output_format.model_json_schema()

    def enforce(node):
        if isinstance(node, dict):
            if node.get("type") == "object":
                node["required"] = list(node.get("properties", {}).keys())
                node["additionalProperties"] = False
            for value in node.values():
                enforce(value)
        elif isinstance(node, list):
            for value in node:
                enforce(value)

    enforce(schema)
    return schema


class _OpenAICompatMessages:
    """Implements `.parse(...)` against any OpenAI-compatible chat client.

    Groq and Gemini both speak the OpenAI chat API with strict `json_schema`
    structured output, so they share this one implementation. They differ only
    in two knobs, injected at construction:
      - `reasoning_effort`: Groq's gpt-oss takes "low"/"medium"/"high"; Gemini
        2.5 Pro allocates thinking dynamically and is happiest with the param
        omitted (None) so it can think as much as a hard quant question needs.
      - `token_cap`: Groq's free tier bills reserved completion tokens against a
        tight TPM budget, so it caps well under the caller's max_tokens; Gemini
        has no such cap (None = pass the caller's max_tokens through).
    """

    def __init__(
        self,
        openai_client,
        max_attempts: int,
        *,
        reasoning_effort: str | None = None,
        token_cap: int | None = None,
    ):
        self._client = openai_client
        self._max_attempts = max_attempts
        self._reasoning_effort = reasoning_effort
        self._token_cap = token_cap

    def parse(
        self,
        *,
        model: str,
        max_tokens: int,
        system: str,
        messages: list[dict],
        output_format: type[BaseModel],
        thinking=None,  # accepted for Anthropic API parity; see below
        **_ignored,
    ) -> _StructuredResponse:
        del thinking  # no per-call thinking control here; the planner still passes it
        # Schema is enforced by strict json_schema mode (below), so it does NOT
        # need injecting into the prompt — keeping the prompt lean also saves
        # input tokens against the free tier's tight TPM budget.
        chat_messages = [
            {"role": "system", "content": system},
            {"role": "user", "content": _user_text(messages)},
        ]
        response_format = {
            "type": "json_schema",
            "json_schema": {
                "name": output_format.__name__,
                "schema": _strict_schema(output_format),
                "strict": True,
            },
        }

        completion_tokens = (
            max_tokens if self._token_cap is None else min(max_tokens, self._token_cap)
        )
        extra: dict = {}
        if self._reasoning_effort is not None:
            extra["reasoning_effort"] = self._reasoning_effort

        from openai import APIError

        for _ in range(self._max_attempts):
            try:
                completion = self._client.chat.completions.create(
                    model=model,
                    messages=chat_messages,
                    response_format=response_format,
                    max_completion_tokens=completion_tokens,
                    **extra,
                )
            except APIError:
                # Rate limit / quota / transient API error. Treat as a failed
                # attempt; exhausting them returns None, which the planner/
                # materializer translate into an honest Plan/MaterializeFailed
                # (a CurioError) — never a fabricated lesson.
                continue
            text = completion.choices[0].message.content
            try:
                parsed = output_format.model_validate_json(text)
            except (ValidationError, ValueError):
                continue  # open models fumble the schema sometimes; try again
            return _StructuredResponse(parsed_output=parsed)

        # Exhausted. None routes into the caller's PlanFailed/MaterializeFailed.
        return _StructuredResponse(parsed_output=None)


# Back-compat alias: existing tests import _GroqMessages.
_GroqMessages = _OpenAICompatMessages


class GroqClient:
    """Anthropic-shaped facade over a Groq (OpenAI-compatible) chat client."""

    def __init__(self, openai_client, max_attempts: int = 3):
        self.messages = _OpenAICompatMessages(
            openai_client,
            max_attempts,
            reasoning_effort=config.GROQ_REASONING_EFFORT,
            token_cap=config.GROQ_MAX_TOKENS,
        )


class GeminiClient:
    """Anthropic-shaped facade over Gemini's OpenAI-compatible chat client."""

    def __init__(self, openai_client, max_attempts: int = 3):
        self.messages = _OpenAICompatMessages(
            openai_client,
            max_attempts,
            reasoning_effort=config.GEMINI_REASONING_EFFORT,
            token_cap=None,
        )


def make_client(provider: str | None = None):
    """Return an Anthropic-shaped client for the selected provider.

    Both the returned clients expose `.messages.parse(...)`, so the planner and
    materializer are provider-agnostic. `provider` defaults to config.LLM_PROVIDER.
    """
    provider = (provider or config.LLM_PROVIDER).lower()

    if provider == "anthropic":
        import anthropic

        return anthropic.Anthropic()  # reads ANTHROPIC_API_KEY lazily

    if provider == "groq":
        key = os.getenv("GROQ_API_KEY")
        if not key:
            raise RuntimeError(
                "GROQ_API_KEY is not set. Get a free key at console.groq.com, "
                "or set LLM_PROVIDER=anthropic to use Claude."
            )
        from openai import OpenAI

        openai_client = OpenAI(base_url=config.GROQ_BASE_URL, api_key=key)
        return GroqClient(openai_client)

    if provider == "gemini":
        key = os.getenv("GEMINI_API_KEY")
        if not key:
            raise RuntimeError(
                "GEMINI_API_KEY is not set. Get a key at aistudio.google.com/apikey, "
                "or set LLM_PROVIDER=groq (free) / anthropic to use those instead."
            )
        from openai import OpenAI

        openai_client = OpenAI(base_url=config.GEMINI_BASE_URL, api_key=key)
        return GeminiClient(openai_client)

    raise ValueError(f"Unknown provider {provider!r}")
