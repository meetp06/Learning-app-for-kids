// Static UI config for the app. Everything that was placeholder Stage-2 data
// (me, scrolls, leaderboard, activity, duel) is gone — those screens now read
// real data from the backend. What remains is genuine configuration, not fake
// content: the profile menu routes and the Avatar Studio texture options.

export const profileMenu = [
  { key: 'journey', label: 'Leaderboard', icon: 'book-open-page-variant' as const },
  { key: 'techniques', label: 'Avatar Studio', icon: 'sword' as const },
  { key: 'history', label: 'Community', icon: 'history' as const },
  { key: 'code', label: 'Achievements', icon: 'shield-outline' as const },
  { key: 'settings', label: 'Settings', icon: 'cog-outline' as const },
];

export const textures = ['Gold Foil', 'Indigo Weave', 'Washi'];
