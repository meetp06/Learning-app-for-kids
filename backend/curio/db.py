import psycopg

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
    id            UUID PRIMARY KEY,
    player_id     TEXT NOT NULL,
    topic         TEXT NOT NULL,
    normalized    TEXT NOT NULL,
    depth         INT  NOT NULL DEFAULT 0,
    finished      BOOL NOT NULL DEFAULT FALSE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS runs_normalized_finished
    ON runs (normalized) WHERE finished;
CREATE INDEX IF NOT EXISTS runs_player_created ON runs (player_id, created_at);

CREATE TABLE IF NOT EXISTS answers (
    run_id      UUID NOT NULL REFERENCES runs(id),
    tier_index  INT  NOT NULL,
    chosen      INT  NOT NULL,
    correct     BOOL NOT NULL,
    answered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (run_id, tier_index)
);

-- A player is the anonymous cookie identity; `name` is an optional display name
-- they set once (no login). Rows are created lazily the first time a name is set.
CREATE TABLE IF NOT EXISTS players (
    id          TEXT PRIMARY KEY,
    name        TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- An async duel: creator picks a topic and gets a share code; the opponent
-- joins by code and climbs the SAME ladder (library reuse keeps the questions
-- identical). Each side's depth is read live from its run, so there is no
-- separate scorekeeping — the runs table is the source of truth.
CREATE TABLE IF NOT EXISTS duels (
    code            TEXT PRIMARY KEY,
    creator_id      TEXT NOT NULL,
    topic           TEXT NOT NULL,
    normalized      TEXT NOT NULL,
    creator_run_id  UUID NOT NULL REFERENCES runs(id),
    opponent_id     TEXT,
    opponent_run_id UUID REFERENCES runs(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
"""


def connect(dsn: str) -> psycopg.Connection:
    return psycopg.connect(dsn, autocommit=True)


def migrate(conn: psycopg.Connection) -> None:
    with conn.cursor() as cur:
        cur.execute(SCHEMA)


class PostgresRunStore:
    def __init__(self, conn: psycopg.Connection):
        self._conn = conn

    def depths_for_topic(self, normalized: str) -> list[int]:
        with self._conn.cursor() as cur:
            cur.execute(
                "SELECT depth FROM runs WHERE normalized = %s AND finished",
                (normalized,),
            )
            return [row[0] for row in cur.fetchall()]

    def create_run(
        self, run_id: str, player_id: str, topic: str, normalized: str
    ) -> None:
        with self._conn.cursor() as cur:
            cur.execute(
                "INSERT INTO runs (id, player_id, topic, normalized) "
                "VALUES (%s, %s, %s, %s)",
                (run_id, player_id, topic, normalized),
            )

    def record_answer(
        self, run_id: str, tier_index: int, chosen: int, correct: bool
    ) -> None:
        with self._conn.cursor() as cur:
            cur.execute(
                "INSERT INTO answers (run_id, tier_index, chosen, correct) "
                "VALUES (%s, %s, %s, %s)",
                (run_id, tier_index, chosen, correct),
            )

    def get_run(self, run_id: str) -> dict | None:
        """A run's persisted state, for rebuilding a result after the in-memory
        run is gone (server restart, eviction). None if the id is unknown."""
        with self._conn.cursor() as cur:
            cur.execute(
                "SELECT topic, normalized, depth, finished FROM runs WHERE id = %s",
                (run_id,),
            )
            row = cur.fetchone()
        if row is None:
            return None
        return {"topic": row[0], "normalized": row[1], "depth": row[2], "finished": row[3]}

    def finish_run(self, run_id: str, depth: int) -> None:
        with self._conn.cursor() as cur:
            cur.execute(
                "UPDATE runs SET depth = %s, finished = TRUE WHERE id = %s",
                (depth, run_id),
            )

    # ---- players / profile / social (Stage 2, all from real run data) --------

    def set_player_name(self, player_id: str, name: str) -> None:
        with self._conn.cursor() as cur:
            cur.execute(
                "INSERT INTO players (id, name) VALUES (%s, %s) "
                "ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name",
                (player_id, name),
            )

    def get_player_name(self, player_id: str) -> str | None:
        with self._conn.cursor() as cur:
            cur.execute("SELECT name FROM players WHERE id = %s", (player_id,))
            row = cur.fetchone()
            return row[0] if row else None

    def player_stats(self, player_id: str) -> dict:
        """Aggregate stats from this player's finished runs. XP = total depth."""
        with self._conn.cursor() as cur:
            cur.execute(
                "SELECT COUNT(*), COALESCE(SUM(depth), 0), "
                "COALESCE(MAX(depth), 0), COUNT(DISTINCT normalized) "
                "FROM runs WHERE player_id = %s AND finished",
                (player_id,),
            )
            climbs, xp, best_depth, topics = cur.fetchone()
        return {
            "climbs": climbs,
            "xp": int(xp),
            "best_depth": best_depth,
            "topics": topics,
        }

    def player_recent(self, player_id: str, limit: int = 20) -> list[dict]:
        with self._conn.cursor() as cur:
            cur.execute(
                "SELECT id, topic, depth, finished, created_at "
                "FROM runs WHERE player_id = %s "
                "ORDER BY created_at DESC LIMIT %s",
                (player_id, limit),
            )
            return [
                {
                    "run_id": str(r[0]),
                    "topic": r[1],
                    "depth": r[2],
                    "finished": r[3],
                    "created_at": r[4].isoformat(),
                }
                for r in cur.fetchall()
            ]

    def global_activity(self, limit: int = 30) -> list[dict]:
        """Recent finished climbs across all players — the community feed."""
        with self._conn.cursor() as cur:
            cur.execute(
                "SELECT r.id, p.name, r.topic, r.depth, r.created_at "
                "FROM runs r LEFT JOIN players p ON p.id = r.player_id "
                "WHERE r.finished "
                "ORDER BY r.created_at DESC LIMIT %s",
                (limit,),
            )
            return [
                {
                    "run_id": str(r[0]),
                    "name": r[1],
                    "topic": r[2],
                    "depth": r[3],
                    "created_at": r[4].isoformat(),
                }
                for r in cur.fetchall()
            ]

    # ---- duels ---------------------------------------------------------------

    def create_duel(
        self, code: str, creator_id: str, topic: str, normalized: str, run_id: str
    ) -> None:
        with self._conn.cursor() as cur:
            cur.execute(
                "INSERT INTO duels (code, creator_id, topic, normalized, creator_run_id) "
                "VALUES (%s, %s, %s, %s, %s)",
                (code, creator_id, topic, normalized, run_id),
            )

    def duel_topic(self, code: str) -> tuple[str, str] | None:
        """(topic, creator_id) for a joinable duel, or None if the code is unknown."""
        with self._conn.cursor() as cur:
            cur.execute(
                "SELECT topic, creator_id, opponent_id FROM duels WHERE code = %s",
                (code,),
            )
            row = cur.fetchone()
        if row is None:
            return None
        return (row[0], row[1])

    def join_duel(self, code: str, opponent_id: str, run_id: str) -> bool:
        """Bind the opponent's run to the duel. False if already taken."""
        with self._conn.cursor() as cur:
            cur.execute(
                "UPDATE duels SET opponent_id = %s, opponent_run_id = %s "
                "WHERE code = %s AND opponent_run_id IS NULL",
                (opponent_id, run_id, code),
            )
            return cur.rowcount == 1

    def get_duel(self, code: str) -> dict | None:
        """Full duel status, with each side's live depth read from its run."""
        with self._conn.cursor() as cur:
            cur.execute(
                "SELECT d.topic, d.creator_id, d.opponent_id, "
                "cr.depth, cr.finished, cp.name, "
                "orn.depth, orn.finished, op.name "
                "FROM duels d "
                "JOIN runs cr ON cr.id = d.creator_run_id "
                "LEFT JOIN players cp ON cp.id = d.creator_id "
                "LEFT JOIN runs orn ON orn.id = d.opponent_run_id "
                "LEFT JOIN players op ON op.id = d.opponent_id "
                "WHERE d.code = %s",
                (code,),
            )
            row = cur.fetchone()
        if row is None:
            return None
        (topic, creator_id, opponent_id, c_depth, c_fin, c_name,
         o_depth, o_fin, o_name) = row
        return {
            "code": code,
            "topic": topic,
            "creator": {
                "id": creator_id,
                "name": c_name,
                "depth": c_depth,
                "finished": c_fin,
            },
            "opponent": None if opponent_id is None else {
                "id": opponent_id,
                "name": o_name,
                "depth": o_depth,
                "finished": o_fin,
            },
        }

    def leaderboard(self, limit: int = 50) -> list[dict]:
        """Rank players by total XP (sum of depth over finished runs)."""
        with self._conn.cursor() as cur:
            cur.execute(
                "SELECT r.player_id, p.name, "
                "COALESCE(SUM(r.depth), 0) AS xp, COUNT(*) AS climbs, "
                "COALESCE(MAX(r.depth), 0) AS best "
                "FROM runs r LEFT JOIN players p ON p.id = r.player_id "
                "WHERE r.finished "
                "GROUP BY r.player_id, p.name "
                "ORDER BY xp DESC, climbs DESC LIMIT %s",
                (limit,),
            )
            return [
                {
                    "player_id": r[0],
                    "name": r[1],
                    "xp": int(r[2]),
                    "climbs": r[3],
                    "best_depth": r[4],
                }
                for r in cur.fetchall()
            ]
