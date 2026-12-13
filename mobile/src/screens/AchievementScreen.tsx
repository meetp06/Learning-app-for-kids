import type { ComponentProps } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, font, type } from '../theme';
import { Icon, PaperCard } from '../ui';
import { fetchMe, type PlayerStats } from '../api';
import { useFetch } from '../useApi';

type Badge = {
  key: string;
  icon: ComponentProps<typeof Icon>['name'];
  title: string;
  desc: string;
  done: (s: PlayerStats) => boolean;
  progress: (s: PlayerStats) => string;
};

// Every badge is earned from real run data — no fabricated unlocks.
const BADGES: Badge[] = [
  { key: 'first', icon: 'flag-checkered', title: 'First Climb', desc: 'Finish your first ladder',
    done: (s) => s.climbs >= 1, progress: (s) => `${Math.min(s.climbs, 1)}/1` },
  { key: 'explorer', icon: 'compass', title: 'Explorer', desc: 'Climb 3 different topics',
    done: (s) => s.topics >= 3, progress: (s) => `${Math.min(s.topics, 3)}/3` },
  { key: 'ascend', icon: 'arrow-up-bold', title: 'Ascendant', desc: 'Reach depth 5 on any ladder',
    done: (s) => s.best_depth >= 5, progress: (s) => `${Math.min(s.best_depth, 5)}/5` },
  { key: 'master', icon: 'trophy', title: 'Master Climber', desc: 'Reach depth 10',
    done: (s) => s.best_depth >= 10, progress: (s) => `${Math.min(s.best_depth, 10)}/10` },
  { key: 'summit', icon: 'crown', title: 'The Summit', desc: 'Top a full 15-rung ladder',
    done: (s) => s.best_depth >= 15, progress: (s) => `${Math.min(s.best_depth, 15)}/15` },
  { key: 'dedicated', icon: 'fire', title: 'Dedicated', desc: 'Finish 10 climbs',
    done: (s) => s.climbs >= 10, progress: (s) => `${Math.min(s.climbs, 10)}/10` },
  { key: 'scholar', icon: 'book-open-variant', title: 'Scholar', desc: 'Earn 50 XP',
    done: (s) => s.xp >= 50, progress: (s) => `${Math.min(s.xp, 50)}/50` },
  { key: 'grand', icon: 'star-circle', title: 'Grandmaster', desc: 'Earn 120 XP',
    done: (s) => s.xp >= 120, progress: (s) => `${Math.min(s.xp, 120)}/120` },
];

export default function AchievementScreen({ onClose }: { onClose: () => void }) {
  const { data: me, loading } = useFetch(fetchMe);
  const stats = me?.stats ?? { climbs: 0, xp: 0, best_depth: 0, topics: 0 };
  const unlocked = BADGES.filter((b) => b.done(stats)).length;

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Pressable onPress={onClose} hitSlop={12}>
          <Icon name="arrow-left" size={24} color={colors.ink} />
        </Pressable>
        <Text style={styles.headerTitle}>Bushido Code</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <PaperCard style={styles.summary}>
          <Icon name="shield-star" size={30} color={colors.crimson} />
          <Text style={styles.summaryText}>
            {unlocked} of {BADGES.length} honors earned
          </Text>
        </PaperCard>

        {loading && <ActivityIndicator color={colors.crimson} style={{ marginTop: 16 }} />}

        {BADGES.map((b) => {
          const done = b.done(stats);
          return (
            <PaperCard key={b.key} soft style={[styles.row, done && styles.rowDone]}>
              <View style={[styles.badge, done && styles.badgeDone]}>
                <Icon name={b.icon} size={24} color={done ? colors.crimsonInk : colors.inkFaint} />
              </View>
              <View style={styles.body}>
                <Text style={[styles.title, !done && styles.locked]}>{b.title}</Text>
                <Text style={styles.desc}>{b.desc}</Text>
              </View>
              {done ? (
                <Icon name="check-circle" size={22} color={colors.crimson} />
              ) : (
                <Text style={styles.progress}>{b.progress(stats)}</Text>
              )}
            </PaperCard>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingTop: 56, paddingBottom: 12,
  },
  headerTitle: { ...type.headlineSm, color: colors.ink },
  content: { padding: 20, paddingBottom: 40, gap: 10 },
  summary: { backgroundColor: colors.paper, flexDirection: 'row', alignItems: 'center', gap: 12 },
  summaryText: { ...type.headlineSm, color: colors.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowDone: { borderColor: colors.crimson },
  badge: {
    width: 48, height: 48, borderRadius: 24, backgroundColor: colors.surface,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line,
  },
  badgeDone: { backgroundColor: colors.crimson, borderColor: colors.crimson },
  body: { flex: 1 },
  title: { ...type.headlineSm, fontSize: 16, color: colors.ink },
  locked: { color: colors.inkFaint },
  desc: { ...type.label, color: colors.inkSoft, marginTop: 2 },
  progress: { fontFamily: font.bold, fontSize: 13, color: colors.inkFaint },
});
