import type { ComponentProps } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, type } from '../theme';
import { CrimsonButton, Icon, PaperCard, SectionLabel, TopBar } from '../ui';
import { fetchMe } from '../api';
import { useFetch } from '../useApi';
import { timeAgo } from '../format';
import { playSfx } from '../sound';

function Stat({
  icon,
  value,
  label,
}: {
  icon: ComponentProps<typeof Icon>['name'];
  value: string | number;
  label: string;
}) {
  return (
    <View style={styles.stat}>
      <Icon name={icon} size={20} color={colors.crimson} />
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

export default function HomeScreen({
  onBegin,
  onOpenClimb,
}: {
  onBegin: () => void;
  onOpenClimb: (runId: string) => void;
}) {
  const { data: me, loading } = useFetch(fetchMe);
  const stats = me?.stats;
  const recent = me?.recent ?? [];

  return (
    <View style={styles.root}>
      <TopBar xp={stats?.xp ?? 0} />
      <ScrollView contentContainerStyle={styles.content}>
        {/* Hero — the Bushido Path */}
        <PaperCard style={styles.hero}>
          <Text style={styles.kicker}>BUSHIDO PATH</Text>
          <Text style={styles.heroTitle}>
            {me?.name ? `Welcome back, ${me.name}` : 'Master the Bow'}
          </Text>
          <Text style={styles.heroBlurb}>
            Focus your mind. Draw your string. Curio turns any topic into a ladder you climb.
          </Text>
          <View style={{ height: 14 }} />
          <CrimsonButton label="Begin a climb" icon="arrow-right" onPress={onBegin} />
        </PaperCard>

        {stats && (
          <PaperCard soft style={styles.stats}>
            <Stat icon="flag-checkered" value={stats.climbs} label="Climbs" />
            <Stat icon="arrow-up-bold" value={stats.best_depth} label="Best depth" />
            <Stat icon="book-open-variant" value={stats.topics} label="Topics" />
          </PaperCard>
        )}

        <SectionLabel>Recent Climbs</SectionLabel>
        {loading && <ActivityIndicator color={colors.crimson} style={{ marginTop: 12 }} />}
        {!loading && recent.length === 0 && (
          <PaperCard soft>
            <Text style={styles.empty}>No climbs yet. Begin your first ladder above.</Text>
          </PaperCard>
        )}
        {recent.map((r) => (
          <Pressable
            key={r.run_id}
            onPress={() => {
              playSfx('tap');
              onOpenClimb(r.run_id);
            }}
          >
            <PaperCard soft style={styles.climb}>
              <View style={styles.climbHead}>
                <Text style={styles.climbTopic} numberOfLines={1}>{r.topic}</Text>
                <Text style={styles.climbWhen}>{timeAgo(r.created_at)}</Text>
              </View>
              <View style={styles.climbFoot}>
                <Text style={styles.climbMeta}>
                  {r.finished ? `Reached depth ${r.depth}` : 'In progress'}
                </Text>
                <Icon name="chevron-right" size={18} color={colors.inkFaint} />
              </View>
            </PaperCard>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, paddingBottom: 40, gap: 14 },
  hero: { backgroundColor: colors.paper, gap: 6 },
  kicker: { ...type.label, color: colors.crimson, letterSpacing: 1.5, marginTop: 10 },
  heroTitle: { ...type.displayLg, fontSize: 30, color: colors.ink },
  heroBlurb: { ...type.bodyMd, color: colors.inkSoft, marginTop: 4 },
  stats: { flexDirection: 'row', justifyContent: 'space-around' },
  stat: { alignItems: 'center', gap: 3 },
  statValue: { ...type.headlineMd, color: colors.ink },
  statLabel: { ...type.label, color: colors.inkFaint },
  empty: { ...type.bodyMd, color: colors.inkSoft },
  climb: { gap: 4 },
  climbHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  climbTopic: { ...type.headlineSm, color: colors.ink, flex: 1 },
  climbWhen: { ...type.label, color: colors.inkFaint },
  climbFoot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  climbMeta: { ...type.bodyMd, color: colors.inkSoft },
});
