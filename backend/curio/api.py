import os
import secrets
import uuid
from contextlib import asynccontextmanager

from fastapi import Cookie, FastAPI, HTTPException, Response
from pydantic import BaseModel
from qdrant_client import QdrantClient

from curio.db import PostgresRunStore, connect, migrate
from curio.errors import CurioError, RunNotFound, TopicRefused
from curio.library import Library, QdrantStore
from curio.materializer import materialize
from curio.models import Rung
from curio.planner import plan
from curio.providers import make_client
from curio.runner import Runner


# Shown when generation can't complete — almost always the free-tier daily
# token/request limit, or a cold-start timeout under load.
_AI_BUSY = (
    "Curio's AI is over its free daily limit or busy right now. "
    "Try again in a bit, or switch the provider (see HANDOFF)."
)


class StartRequest(BaseModel):
    topic: str


class PublicRung(BaseModel):
    """A rung as the player may see it — no answer key."""

    tier_index: int
    stem: str
    options: list[str]

    @classmethod
    def of(cls, rung: Rung) -> "PublicRung":
        return cls(tier_index=rung.tier_index, stem=rung.stem, options=rung.options)


class AnswerRequest(BaseModel):
    tier_index: int
    chosen: int


class NameRequest(BaseModel):
    name: str


class DuelRequest(BaseModel):
    topic: str


# Unambiguous share-code alphabet (no 0/O/1/I) for the 6-char duel codes.
_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _new_code() -> str:
    return "".join(secrets.choice(_CODE_ALPHABET) for _ in range(6))


def _duel_status(duel: dict, player_id: str) -> dict:
    """Add derived fields (status, winner, is_me) to a raw duel dict."""
    creator, opponent = duel["creator"], duel["opponent"]
    if opponent is None:
        status, winner = "waiting_opponent", None
    elif not (creator["finished"] and opponent["finished"]):
        status, winner = "in_progress", None
    else:
        status = "complete"
        if creator["depth"] > opponent["depth"]:
            winner = "creator"
        elif opponent["depth"] > creator["depth"]:
            winner = "opponent"
        else:
            winner = "tie"

    def _view(side: dict | None) -> dict | None:
        if side is None:
            return None
        return {
            "name": side["name"],
            "depth": side["depth"],
            "finished": side["finished"],
            "is_me": side["id"] == player_id,
        }

    return {
        "code": duel["code"],
        "topic": duel["topic"],
        "status": status,
        "winner": winner,
        "creator": _view(creator),
        "opponent": _view(opponent),
    }


def _ensure_player(player_id: str | None, response: Response) -> str:
    """Return the caller's player_id, minting + setting the cookie if absent.

    Mirrors POST /runs so a player who opens Home/Profile before their first
    climb still gets a stable identity.
    """
    if player_id is None:
        player_id = str(uuid.uuid4())
        response.set_cookie(
            "player_id", player_id, max_age=60 * 60 * 24 * 365, httponly=True
        )
    return player_id


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Wire the real Runner onto app.state at startup.

    This only runs when TestClient(app) is used as a context manager (`with
    TestClient(app) as client:`); a bare `TestClient(app)` never triggers it.
    Tests must inject a fake runner onto app.state.runner instead of relying
    on this — it constructs real Postgres/Qdrant/Anthropic clients and reads
    required env vars, none of which exist under test.
    """
    client = make_client()  # Groq or Anthropic per LLM_PROVIDER env var
    conn = connect(os.environ["DATABASE_URL"])
    migrate(conn)

    store = PostgresRunStore(conn)
    app.state.store = store  # profile / leaderboard endpoints read it directly
    app.state.runner = Runner(
        plan=lambda topic: plan(topic, client=client),
        materialize=lambda spec, tier: materialize(spec, tier, client=client),
        library=Library(store=QdrantStore(QdrantClient(url=os.environ["QDRANT_URL"]))),
        store=store,
    )
    yield


app = FastAPI(title="Curio", lifespan=lifespan)


@app.post("/runs")
async def start_run(
    body: StartRequest,
    response: Response,
    player_id: str | None = Cookie(default=None),
):
    """Plan (or reuse) a ladder and return rung 1. This is the 30-second budget."""
    if player_id is None:
        player_id = str(uuid.uuid4())
        response.set_cookie(
            "player_id", player_id, max_age=60 * 60 * 24 * 365, httponly=True
        )

    try:
        run_id, rung = await app.state.runner.start(topic=body.topic, player_id=player_id)
    except TopicRefused:
        raise HTTPException(
            status_code=422,
            detail="Couldn't build a ladder for that topic. Try rephrasing it.",
        )
    except CurioError:
        raise HTTPException(status_code=503, detail=_AI_BUSY)

    return {"run_id": run_id, "rung": PublicRung.of(rung)}


@app.get("/runs/{run_id}/rung/{tier_index}")
async def get_rung(run_id: str, tier_index: int):
    rung = await app.state.runner.rung(run_id, tier_index)
    if rung is None:
        raise HTTPException(status_code=404, detail="Rung unavailable")
    return {"rung": PublicRung.of(rung)}


@app.post("/runs/{run_id}/answer")
async def answer(run_id: str, body: AnswerRequest):
    result = await app.state.runner.answer(run_id, body.tier_index, body.chosen)
    next_rung = result["next_rung"]
    return {
        **result,
        # The player just answered `tier_index`, so its correct_index/
        # explanation are fair to reveal now. next_rung is a DIFFERENT
        # question they have not played yet -- it must never carry its own
        # answer key to the client, so it goes out as a PublicRung, not the
        # raw Rung the Runner returns internally.
        "next_rung": PublicRung.of(next_rung) if next_rung is not None else None,
    }


@app.get("/runs/{run_id}")
async def get_result(run_id: str):
    try:
        result = await app.state.runner.result(run_id)
    except RunNotFound:
        raise HTTPException(status_code=404, detail="No run with that id.")
    return {
        "topic": result["topic"],
        "depth": result["depth"],
        "score": result["score"],
        "tier_count": result["tier_count"],
        "standing": {
            "kind": result["standing"].kind,
            "value": result["standing"].value,
        },
    }


@app.get("/me")
async def get_me(response: Response, player_id: str | None = Cookie(default=None)):
    """This player's identity, real stats, and recent climbs. Powers Home + Profile."""
    player_id = _ensure_player(player_id, response)
    store = app.state.store
    return {
        "player_id": player_id,
        "name": store.get_player_name(player_id),
        "stats": store.player_stats(player_id),
        "recent": store.player_recent(player_id),
    }


@app.post("/me/name")
async def set_name(
    body: NameRequest,
    response: Response,
    player_id: str | None = Cookie(default=None),
):
    """Set this player's display name (used on the leaderboard and duels)."""
    name = body.name.strip()
    if not (1 <= len(name) <= 24):
        raise HTTPException(status_code=422, detail="Name must be 1–24 characters.")
    player_id = _ensure_player(player_id, response)
    app.state.store.set_player_name(player_id, name)
    return {"name": name}


@app.get("/leaderboard")
async def get_leaderboard(
    response: Response, player_id: str | None = Cookie(default=None)
):
    """Global ranking by total XP (sum of depth over finished runs). All real."""
    player_id = _ensure_player(player_id, response)
    entries = app.state.store.leaderboard(limit=50)
    me_rank = next(
        (i + 1 for i, e in enumerate(entries) if e["player_id"] == player_id), None
    )
    # Don't leak raw player_id cookies to every client; flag the caller's row instead.
    for i, e in enumerate(entries):
        e["rank"] = i + 1
        e["is_me"] = e.pop("player_id") == player_id
    return {"entries": entries, "me_rank": me_rank}


@app.get("/community")
async def get_community(response: Response, player_id: str | None = Cookie(default=None)):
    """Recent finished climbs across all players — the real community feed."""
    _ensure_player(player_id, response)
    return {"activity": app.state.store.global_activity(limit=30)}


@app.post("/duels")
async def create_duel(
    body: DuelRequest,
    response: Response,
    player_id: str | None = Cookie(default=None),
):
    """Start a duel: plan the ladder, begin the creator's run, return a share code."""
    player_id = _ensure_player(player_id, response)
    try:
        run_id, rung = await app.state.runner.start(topic=body.topic, player_id=player_id)
    except TopicRefused:
        raise HTTPException(
            status_code=422,
            detail="Couldn't build a ladder for that topic. Try rephrasing it.",
        )
    except CurioError:
        raise HTTPException(status_code=503, detail=_AI_BUSY)
    normalized = body.topic.strip().lower()
    # Retry on the astronomically-unlikely code collision.
    for _ in range(5):
        code = _new_code()
        try:
            app.state.store.create_duel(code, player_id, body.topic, normalized, run_id)
            break
        except Exception:
            continue
    else:
        raise HTTPException(status_code=500, detail="Could not create a duel code.")
    return {"code": code, "run_id": run_id, "rung": PublicRung.of(rung)}


@app.post("/duels/{code}/join")
async def join_duel(
    code: str,
    response: Response,
    player_id: str | None = Cookie(default=None),
):
    """Join a duel by code and climb the same ladder (library reuse => same questions)."""
    player_id = _ensure_player(player_id, response)
    code = code.strip().upper()
    info = app.state.store.duel_topic(code)
    if info is None:
        raise HTTPException(status_code=404, detail="No duel with that code.")
    topic, creator_id = info
    if creator_id == player_id:
        raise HTTPException(status_code=409, detail="You created this duel.")

    try:
        run_id, rung = await app.state.runner.start(topic=topic, player_id=player_id)
    except CurioError:
        raise HTTPException(status_code=503, detail=_AI_BUSY)
    if not app.state.store.join_duel(code, player_id, run_id):
        raise HTTPException(status_code=409, detail="This duel already has an opponent.")
    return {"code": code, "run_id": run_id, "topic": topic, "rung": PublicRung.of(rung)}


@app.get("/duels/{code}")
async def get_duel(
    code: str, response: Response, player_id: str | None = Cookie(default=None)
):
    """Live duel status: each side's depth, and the winner once both finish."""
    player_id = _ensure_player(player_id, response)
    duel = app.state.store.get_duel(code.strip().upper())
    if duel is None:
        raise HTTPException(status_code=404, detail="No duel with that code.")
    return _duel_status(duel, player_id)


@app.get("/runs/{run_id}/card.png")
async def get_card(run_id: str):
    from curio.card import render_card  # imported here; card is Task 10

    try:
        result = await app.state.runner.result(run_id)
    except RunNotFound:
        raise HTTPException(status_code=404, detail="No run with that id.")
    png = render_card(
        topic=result["topic"],
        depth=result["depth"],
        tier_count=result["tier_count"],
        standing=result["standing"],
    )
    # Immutable: a finished run's card never changes, and this URL is what
    # gets unfurled by every social platform that sees a share.
    return Response(
        content=png,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )
