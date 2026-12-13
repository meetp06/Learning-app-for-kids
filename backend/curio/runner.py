import asyncio
import uuid
from dataclasses import dataclass, field

from curio.buffer import RungBuffer, RungTimeout
from curio.config import MAX_MATERIALIZE_PER_RUN, TIER_COUNT
from curio.errors import CurioError, RunNotFound
from curio.library import normalize_topic
from curio.models import LadderSpec, Rung
from curio.run import score_for, standing_for


class RunBudgetExceeded(CurioError):
    """A run hit its generation ceiling.

    Raised inside the generator, caught by RungBuffer like any generation
    failure, and surfaced to the player as "the ladder ended" — not as an
    error. The cap is a ceiling on spend, not a crash. Log it; don't 500.
    """


@dataclass
class _ActiveRun:
    run_id: str
    player_id: str
    topic: str
    normalized: str
    spec: LadderSpec
    buffer: RungBuffer
    depth: int = 0
    finished: bool = False
    rungs: dict[int, Rung] = field(default_factory=dict)


class Runner:
    """Orchestrates the cold/warm flow. The only unit that knows about all the others."""

    def __init__(self, plan, materialize, library, store, tier_count: int = TIER_COUNT):
        self._plan = plan
        self._materialize = materialize
        self._library = library
        self._store = store
        self._tier_count = tier_count
        self._budget = MAX_MATERIALIZE_PER_RUN
        self._runs: dict[str, _ActiveRun] = {}

    async def start(self, topic: str, player_id: str) -> tuple[str, Rung]:
        """Plan (or reuse) a ladder and return rung 1. The 30-second budget."""
        normalized = normalize_topic(topic)

        # Warm path: a stored spec means we skip the Opus call entirely.
        spec = self._library.lookup(topic)
        if spec is None:
            spec = await asyncio.to_thread(self._plan, topic)
            self._library.store(topic, spec)

        run_id = str(uuid.uuid4())
        spent = {"n": 0}

        async def generate(tier_index: int) -> Rung:
            # Cap enforced here so every path to a materialize call counts,
            # including background prefetch.
            spent["n"] += 1
            if spent["n"] > self._budget:
                raise RunBudgetExceeded(f"run {run_id} exceeded {self._budget} rungs")
            rung = await asyncio.to_thread(self._materialize, spec, tier_index)
            active = self._runs.get(run_id)
            if active is not None:
                active.rungs[tier_index] = rung
            return rung

        run = _ActiveRun(
            run_id=run_id,
            player_id=player_id,
            topic=topic,
            normalized=normalized,
            spec=spec,
            buffer=RungBuffer(generate=generate, tier_count=self._tier_count),
        )
        self._runs[run_id] = run
        self._store.create_run(run_id, player_id, topic, normalized)

        try:
            rung = await self._next_playable(run, 1)
        except RungTimeout as exc:
            # reach(1) already kicked off prefetch for tiers 2-3 (BUFFER_AHEAD).
            # We're raising without ever reaching _finish(), so drain here too
            # or a background tier failing later leaves its exception
            # unretrieved (asyncio "Task exception was never retrieved").
            await run.buffer.drain()
            raise CurioError("first rung timed out") from exc
        if rung is None:
            await run.buffer.drain()
            raise CurioError("could not materialize any rung for this ladder")
        return run_id, rung

    async def _next_playable(self, run: _ActiveRun, from_index: int) -> Rung | None:
        """Walk forward past failed tiers until a rung materializes.

        A failed tier is skipped (spec: losing 1 of 15 is invisible). A timeout
        propagates as RungTimeout — that ends the run instead.
        """
        for tier_index in range(from_index, self._tier_count + 1):
            cached = run.rungs.get(tier_index)
            if cached is not None:
                return cached
            await run.buffer.reach(tier_index)
            rung = await run.buffer.get(tier_index)  # may raise RungTimeout
            if rung is not None:
                run.rungs[tier_index] = rung
                return rung
            # None -> that tier failed to generate. Try the next one.
        return None  # ran out of ladder

    async def rung(self, run_id: str, tier_index: int) -> Rung | None:
        run = self._runs.get(run_id)
        if run is None:
            return None
        try:
            return await self._next_playable(run, tier_index)
        except RungTimeout:
            return None

    async def answer(self, run_id: str, tier_index: int, chosen: int) -> dict:
        run = self._runs[run_id]
        rung = run.rungs.get(tier_index)
        if rung is None:
            # We never served this tier, so there is nothing to grade.
            return await self._finish(run)

        correct = chosen == rung.correct_index
        self._store.record_answer(run_id, tier_index, chosen, correct)

        graded = {"correct": correct, "correct_index": rung.correct_index,
                  "explanation": rung.explanation}

        if not correct:
            return {**await self._finish(run), **graded}

        run.depth = tier_index
        if tier_index >= self._tier_count:
            return {**await self._finish(run), **graded}

        try:
            next_rung = await self._next_playable(run, tier_index + 1)
        except RungTimeout:
            # Player outran generation. End at current depth; never a spinner.
            return {**await self._finish(run), **graded}

        if next_rung is None:
            # Every remaining tier failed to generate. Ladder is over.
            return {**await self._finish(run), **graded}

        return {
            **graded,
            "next_rung": next_rung,
            "finished": False,
            "depth": run.depth,
        }

    async def _finish(self, run: _ActiveRun) -> dict:
        if not run.finished:
            run.finished = True
            self._store.finish_run(run.run_id, run.depth)
            # Reap any in-flight/failed prefetch tasks so a background tier
            # that fails after the run ends doesn't leave an exception
            # unretrieved (asyncio would otherwise log "Task exception was
            # never retrieved" on stderr). drain() awaits everything with
            # return_exceptions=True, so this is safe even if some tasks
            # are still running or already failed.
            await run.buffer.drain()
        return {
            "correct": False,
            "correct_index": None,
            "explanation": None,
            "next_rung": None,
            "finished": True,
            "depth": run.depth,
        }

    async def result(self, run_id: str) -> dict:
        run = self._runs.get(run_id)
        if run is not None:
            topic, normalized, depth = run.topic, run.normalized, run.depth
        else:
            # The in-memory run is gone (restart/eviction). Rebuild from the
            # store so the result screen and brain card survive a restart.
            row = self._store.get_run(run_id)
            if row is None:
                raise RunNotFound(run_id)
            topic, normalized, depth = row["topic"], row["normalized"], row["depth"]
        return {
            "topic": topic,
            "depth": depth,
            "score": score_for(depth),
            "tier_count": self._tier_count,
            "standing": standing_for(normalized, depth, self._store),
        }
