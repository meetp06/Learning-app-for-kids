// Shared display helpers for the real Stage-2 data.

// A rank title derived from total XP (sum of climb depth). Bushido flavor,
// but earned from real play — no fabricated levels.
export function tierFor(xp: number): string {
  if (xp >= 120) return 'Grandmaster';
  if (xp >= 60) return 'Master';
  if (xp >= 30) return 'Adept';
  if (xp >= 10) return 'Initiate';
  return 'Novice';
}

// Compact "time ago" from an ISO timestamp.
export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  const secs = Math.max(0, (Date.now() - then) / 1000);
  if (secs < 60) return 'just now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export const displayName = (name: string | null): string =>
  name && name.trim() ? name : 'Anonymous climber';
