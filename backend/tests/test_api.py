import httpx
import pytest

from curio.api import app
from curio.errors import TopicRefused
from curio.models import Rung
from curio.run import Standing


def _rung(tier_index, correct_index=0):
    return Rung(
        tier_index=tier_index,
        stem=f"q{tier_index}",
        options=["a", "b", "c", "d"],
        correct_index=correct_index,
        explanation=f"e{tier_index}",
    )


class FakeRunner:
    """Stands in for curio.runner.Runner. Async to match the real interface.

    Every test sets app.state.runner = FakeRunner(...) directly instead of
    letting the real (Postgres/Qdrant/Anthropic-backed) lifespan wiring run.
    httpx.ASGITransport, used below, only ever sends "http" scope events to
    the app -- never "lifespan" -- so app.lifespan (curio.api.lifespan) is
    never invoked and never needs Postgres/Qdrant/Anthropic or any env var.
    """

    def __init__(
        self,
        start_result=None,
        start_exc=None,
        rung_result=None,
        answer_result=None,
        result_result=None,
        result_exc=None,
    ):
        self._start_result = start_result
        self._start_exc = start_exc
        self._rung_result = rung_result
        self._answer_result = answer_result
        self._result_result = result_result
        self._result_exc = result_exc
        self.calls: list[tuple] = []

    async def start(self, topic, player_id):
        self.calls.append(("start", topic, player_id))
        if self._start_exc is not None:
            raise self._start_exc
        return self._start_result

    async def rung(self, run_id, tier_index):
        self.calls.append(("rung", run_id, tier_index))
        return self._rung_result

    async def answer(self, run_id, tier_index, chosen):
        self.calls.append(("answer", run_id, tier_index, chosen))
        return self._answer_result

    async def result(self, run_id):
        self.calls.append(("result", run_id))
        if self._result_exc is not None:
            raise self._result_exc
        return self._result_result


class FakeStore:
    """Stands in for PostgresRunStore for the profile/leaderboard endpoints."""

    def __init__(self, name=None, stats=None, recent=None, board=None):
        self._name = name
        self._stats = stats or {"climbs": 0, "xp": 0, "best_depth": 0, "topics": 0}
        self._recent = recent or []
        self._board = board or []
        self.set_calls: list[tuple] = []

    def get_player_name(self, player_id):
        return self._name

    def set_player_name(self, player_id, name):
        self.set_calls.append((player_id, name))
        self._name = name

    def player_stats(self, player_id):
        return self._stats

    def player_recent(self, player_id, limit=20):
        return self._recent

    def leaderboard(self, limit=50):
        return list(self._board)

    def global_activity(self, limit=30):
        return self._recent

    def create_duel(self, code, creator_id, topic, normalized, run_id):
        self.duel = {
            "code": code, "creator_id": creator_id, "topic": topic,
            "run_id": run_id, "opponent_id": None,
        }

    def duel_topic(self, code):
        d = getattr(self, "duel", None)
        if d is None or d["code"] != code:
            return None
        return (d["topic"], d["creator_id"])

    def join_duel(self, code, opponent_id, run_id):
        d = getattr(self, "duel", None)
        if d is None or d["opponent_id"] is not None:
            return False
        d["opponent_id"] = opponent_id
        return True

    def get_duel(self, code):
        return getattr(self, "_duel_status_row", None)


@pytest.fixture
async def client():
    # NOTE: we deliberately do not use fastapi.testclient.TestClient here.
    # Its sync->async bridge (starlette's _portal_factory) calls
    # anyio.from_thread.start_blocking_portal(), which makes sniffio probe
    # `'curio' in sys.modules` to detect the (unrelated) PyPI `curio` async
    # framework. Because THIS project's own package is also named `curio`,
    # that probe finds our package instead and then does
    # `from curio.meta import curio_running`, which doesn't exist here --
    # ModuleNotFoundError, on every single request. That's an environment
    # naming collision, not a bug in curio.api. httpx.AsyncClient +
    # ASGITransport talks to the ASGI app directly on the already-running
    # event loop (pytest-asyncio's), so that sync/thread bridge -- and the
    # collision -- never happens.
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


async def test_post_runs_returns_run_id_and_first_rung(client):
    app.state.runner = FakeRunner(start_result=("run-1", _rung(1)))

    response = await client.post("/runs", json={"topic": "DCF modeling"})

    assert response.status_code == 200
    body = response.json()
    assert body["run_id"] == "run-1"
    assert body["rung"]["tier_index"] == 1
    assert len(body["rung"]["options"]) == 4
    # The correct answer must never be sent to the client before answering.
    assert "correct_index" not in body["rung"]


async def test_post_runs_sets_anonymous_player_cookie(client):
    app.state.runner = FakeRunner(start_result=("run-1", _rung(1)))

    response = await client.post("/runs", json={"topic": "DCF modeling"})

    assert "player_id" in response.cookies


async def test_refused_topic_returns_422_not_a_fake_lesson(client):
    app.state.runner = FakeRunner(start_exc=TopicRefused("how to synthesize sarin"))

    response = await client.post("/runs", json={"topic": "how to synthesize sarin"})

    assert response.status_code == 422
    assert "rung" not in response.json()


async def test_get_rung_returns_404_when_unavailable(client):
    app.state.runner = FakeRunner(rung_result=None)

    response = await client.get("/runs/run-1/rung/1")

    assert response.status_code == 404


async def test_get_rung_returns_public_rung(client):
    app.state.runner = FakeRunner(rung_result=_rung(2))

    response = await client.get("/runs/run-1/rung/2")

    assert response.status_code == 200
    body = response.json()
    assert body["rung"]["tier_index"] == 2
    assert "correct_index" not in body["rung"]


async def test_answer_reveals_current_correct_index_but_not_next_rungs(client):
    """Security-critical: runner.answer()'s dict carries next_rung as a full
    Rung (with its own correct_index) straight from curio.runner.Runner. If
    the API returned that dict unmodified, the player would learn the answer
    to the NEXT question the instant they answered the current one -- the
    same class of leak PublicRung exists to prevent on every other endpoint.
    """
    app.state.runner = FakeRunner(
        answer_result={
            "correct": True,
            "correct_index": 0,
            "explanation": "because reasons",
            "next_rung": _rung(2, correct_index=3),
            "finished": False,
            "depth": 1,
        }
    )

    response = await client.post(
        "/runs/run-1/answer", json={"tier_index": 1, "chosen": 0}
    )

    assert response.status_code == 200
    body = response.json()
    # Grading info about the question just answered is fine to reveal now.
    assert body["correct"] is True
    assert body["correct_index"] == 0
    assert body["explanation"] == "because reasons"
    # The next rung must be a PublicRung -- no answer key for a question not
    # yet played.
    assert body["next_rung"]["tier_index"] == 2
    assert "correct_index" not in body["next_rung"]


async def test_answer_finished_run_has_no_next_rung(client):
    app.state.runner = FakeRunner(
        answer_result={
            "correct": False,
            "correct_index": 2,
            "explanation": "e",
            "next_rung": None,
            "finished": True,
            "depth": 0,
        }
    )

    response = await client.post(
        "/runs/run-1/answer", json={"tier_index": 1, "chosen": 3}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["finished"] is True
    assert body["next_rung"] is None


async def test_get_result_returns_score_and_standing(client):
    app.state.runner = FakeRunner(
        result_result={
            "topic": "DCF modeling",
            "depth": 7,
            "score": 7,
            "tier_count": 15,
            "standing": Standing(kind="first_climber", value=None),
        }
    )

    response = await client.get("/runs/run-1")

    assert response.status_code == 200
    body = response.json()
    assert body["topic"] == "DCF modeling"
    assert body["depth"] == 7
    assert body["score"] == 7
    assert body["tier_count"] == 15
    assert body["standing"] == {"kind": "first_climber", "value": None}


async def test_get_me_returns_real_stats_and_sets_cookie(client):
    app.state.store = FakeStore(
        name="Meet",
        stats={"climbs": 3, "xp": 21, "best_depth": 9, "topics": 2},
        recent=[
            {"run_id": "r1", "topic": "DCF", "depth": 9, "finished": True,
             "created_at": "2026-07-17T10:00:00+00:00"},
        ],
    )

    response = await client.get("/me")

    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Meet"
    assert body["stats"]["xp"] == 21
    assert body["recent"][0]["topic"] == "DCF"
    # A fresh visitor (no cookie) is minted an identity here, like POST /runs.
    assert "player_id=" in response.headers.get("set-cookie", "")


async def test_post_name_persists_and_validates(client):
    store = FakeStore()
    app.state.store = store

    ok = await client.post("/me/name", json={"name": "  Ryu  "})
    assert ok.status_code == 200
    assert ok.json() == {"name": "Ryu"}
    assert store.set_calls and store.set_calls[-1][1] == "Ryu"

    blank = await client.post("/me/name", json={"name": "   "})
    assert blank.status_code == 422

    too_long = await client.post("/me/name", json={"name": "x" * 25})
    assert too_long.status_code == 422


async def test_leaderboard_ranks_and_flags_me(client):
    app.state.store = FakeStore(
        board=[
            {"player_id": "p-other", "name": "Rival", "xp": 40, "climbs": 5, "best_depth": 12},
            {"player_id": "p-me", "name": "Meet", "xp": 21, "climbs": 3, "best_depth": 9},
        ]
    )

    response = await client.get(
        "/leaderboard", headers={"Cookie": "player_id=p-me"}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["me_rank"] == 2
    assert body["entries"][0]["rank"] == 1
    assert body["entries"][1]["is_me"] is True
    # Raw player_id cookies must never leak to every client.
    assert "player_id" not in body["entries"][0]


async def test_community_returns_global_activity(client):
    app.state.store = FakeStore(
        recent=[{"run_id": "r1", "name": "Meet", "topic": "DCF",
                 "depth": 9, "created_at": "2026-07-17T10:00:00+00:00"}],
    )
    response = await client.get("/community")
    assert response.status_code == 200
    assert response.json()["activity"][0]["topic"] == "DCF"


async def test_create_duel_starts_run_and_returns_code(client):
    app.state.runner = FakeRunner(start_result=("run-c", _rung(1)))
    app.state.store = FakeStore()
    response = await client.post("/duels", json={"topic": "DCF modeling"})
    assert response.status_code == 200
    body = response.json()
    assert len(body["code"]) == 6
    assert body["run_id"] == "run-c"
    assert "correct_index" not in body["rung"]  # never leak the answer key


async def test_join_unknown_duel_404(client):
    app.state.runner = FakeRunner(start_result=("run-o", _rung(1)))
    app.state.store = FakeStore()  # no duel created
    response = await client.post("/duels/ABC123/join")
    assert response.status_code == 404


async def test_get_duel_reports_winner_when_both_finished(client):
    store = FakeStore()
    store._duel_status_row = {
        "code": "ZVJSAF",
        "topic": "DCF modeling",
        "creator": {"id": "p1", "name": "Meet", "depth": 9, "finished": True},
        "opponent": {"id": "p2", "name": "Rival", "depth": 5, "finished": True},
    }
    app.state.store = store
    response = await client.get("/duels/ZVJSAF", headers={"Cookie": "player_id=p1"})
    body = response.json()
    assert body["status"] == "complete"
    assert body["winner"] == "creator"
    assert body["creator"]["is_me"] is True
    assert "id" not in body["creator"]  # raw player_id must not leak


async def test_result_unknown_run_returns_404_not_500(client):
    from curio.errors import RunNotFound
    app.state.runner = FakeRunner(result_exc=RunNotFound("nope"))
    r = await client.get("/runs/nope")
    assert r.status_code == 404


async def test_card_unknown_run_returns_404_not_500(client):
    from curio.errors import RunNotFound
    app.state.runner = FakeRunner(result_exc=RunNotFound("nope"))
    r = await client.get("/runs/nope/card.png")
    assert r.status_code == 404


async def test_generation_failure_returns_503_not_500(client):
    from curio.errors import PlanFailed
    app.state.runner = FakeRunner(start_exc=PlanFailed("AI over quota"))
    r = await client.post("/runs", json={"topic": "anything"})
    assert r.status_code == 503
    assert "limit" in r.json()["detail"].lower() or "busy" in r.json()["detail"].lower()
