// Curio API client for the mobile app. Talks to the FastAPI backend built in
// this repo (backend/curio/api.py). Five endpoints, no auth screen — identity
// is an anonymous player_id cookie the server sets on the first POST /runs.
//
// React Native's fetch persists cookies via the native networking layer
// (NSURLSession on iOS, OkHttp on Android), so the cookie round-trips without
// the browser's `credentials: "include"`. No cookie code needed here.

// Dev: the backend runs on your machine at :8000. A simulator can reach it via
// localhost; a physical device must use your machine's LAN IP. Override with
// EXPO_PUBLIC_API_URL in an .env or app config.
export const API_BASE =
  process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8000';

export type PublicRung = {
  tier_index: number;
  stem: string;
  options: string[];
};

export type AnswerResult = {
  correct: boolean;
  correct_index: number;
  explanation: string;
  next_rung: PublicRung | null;
  finished: boolean;
  depth: number;
};

export type Standing = {
  kind: 'percentile' | 'first_climber';
  value: number | null;
};

export type RunResult = {
  topic: string;
  depth: number;
  score: number;
  tier_count: number;
  standing: Standing;
};

async function jsonOrThrow(res: Response) {
  // 422 (refused topic), 503 (AI busy / daily limit), 409 (duel conflict),
  // 404 (unknown code) all carry a human-readable `detail` from the backend —
  // surface it verbatim so the user sees the real reason, not a generic error.
  if ([422, 503, 409, 404].includes(res.status)) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail ?? 'Something went wrong. Try again.');
  }
  if (!res.ok) throw new Error('Something went wrong. Try again.');
  return res.json();
}

export async function startRun(
  topic: string,
): Promise<{ run_id: string; rung: PublicRung }> {
  const res = await fetch(`${API_BASE}/runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic }),
  });
  return jsonOrThrow(res);
}

export async function fetchRung(
  runId: string,
  tierIndex: number,
): Promise<{ rung: PublicRung }> {
  const res = await fetch(`${API_BASE}/runs/${runId}/rung/${tierIndex}`);
  return jsonOrThrow(res);
}

export async function submitAnswer(
  runId: string,
  tierIndex: number,
  chosen: number,
): Promise<AnswerResult> {
  const res = await fetch(`${API_BASE}/runs/${runId}/answer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tier_index: tierIndex, chosen }),
  });
  return jsonOrThrow(res);
}

export async function fetchResult(runId: string): Promise<RunResult> {
  const res = await fetch(`${API_BASE}/runs/${runId}`);
  return jsonOrThrow(res);
}

export function cardUrl(runId: string): string {
  return `${API_BASE}/runs/${runId}/card.png`;
}

// ---- Stage 2: profile / home / leaderboard (all real, from run data) --------

export type PlayerStats = {
  climbs: number;
  xp: number;
  best_depth: number;
  topics: number;
};

export type RecentClimb = {
  run_id: string;
  topic: string;
  depth: number;
  finished: boolean;
  created_at: string;
};

export type Me = {
  player_id: string;
  name: string | null;
  stats: PlayerStats;
  recent: RecentClimb[];
};

export type LeaderboardEntry = {
  rank: number;
  name: string | null;
  xp: number;
  climbs: number;
  best_depth: number;
  is_me: boolean;
};

export async function fetchMe(): Promise<Me> {
  const res = await fetch(`${API_BASE}/me`);
  return jsonOrThrow(res);
}

export async function setName(name: string): Promise<{ name: string }> {
  const res = await fetch(`${API_BASE}/me/name`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  return jsonOrThrow(res);
}

export async function fetchLeaderboard(): Promise<{
  entries: LeaderboardEntry[];
  me_rank: number | null;
}> {
  const res = await fetch(`${API_BASE}/leaderboard`);
  return jsonOrThrow(res);
}

export type ActivityItem = {
  run_id: string;
  name: string | null;
  topic: string;
  depth: number;
  created_at: string;
};

export async function fetchCommunity(): Promise<{ activity: ActivityItem[] }> {
  const res = await fetch(`${API_BASE}/community`);
  return jsonOrThrow(res);
}

// ---- Duels (async challenge by code) ----------------------------------------

export type DuelSide = {
  name: string | null;
  depth: number;
  finished: boolean;
  is_me: boolean;
};

export type DuelStatus = {
  code: string;
  topic: string;
  status: 'waiting_opponent' | 'in_progress' | 'complete';
  winner: 'creator' | 'opponent' | 'tie' | null;
  creator: DuelSide;
  opponent: DuelSide | null;
};

export async function createDuel(
  topic: string,
): Promise<{ code: string; run_id: string; rung: PublicRung }> {
  const res = await fetch(`${API_BASE}/duels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic }),
  });
  return jsonOrThrow(res);
}

export async function joinDuel(
  code: string,
): Promise<{ code: string; run_id: string; topic: string; rung: PublicRung }> {
  const res = await fetch(`${API_BASE}/duels/${code}/join`, { method: 'POST' });
  return jsonOrThrow(res);
}

export async function fetchDuel(code: string): Promise<DuelStatus> {
  const res = await fetch(`${API_BASE}/duels/${code}`);
  return jsonOrThrow(res);
}
