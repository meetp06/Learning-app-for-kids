import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, font, type } from '../theme';
import { Icon, PaperCard, TopBar } from '../ui';
import { fetchLeaderboard } from '../api';
import { useFetch } from '../useApi';
import { displayName, tierFor } from '../format';

export default function LeaderboardScreen() {
  const { data, loading, error } = useFetch(fetchLeaderboard);

  return (
    <View style={styles.root}>
      <TopBar />
      <ScrollView contentContainerStyle={styles.content}>
        <PaperCard style={styles.season}>
          <Text style={styles.seasonTitle}>The Global Dojo</Text>
          <View style={styles.seasonMeta}>
            <Icon name="sword-cross" size={15} color={colors.inkSoft} />
            <Text style={styles.seasonText}>Ranked by total depth climbed</Text>
          </View>
        </PaperCard>

        {loading && <ActivityIndicator color={colors.crimson} style={{ marginTop: 24 }} />}
        {error && <Text style={styles.empty}>{error}</Text>}
        {data && data.entries.length === 0 && (
          <Text style={styles.empty}>No climbs yet. Be the first to climb a ladder.</Text>
        )}

        {data?.entries.map((row) => (
          <PaperCard key={row.rank} soft style={[styles.row, row.is_me && styles.rowMe]}>
            <Text style={[styles.rank, row.rank <= 3 && styles.rankTop]}>{row.rank}</Text>
            <View style={styles.who}>
              <Text style={[styles.name, row.is_me && styles.nameMe]}>
                {row.is_me ? 'You' : displayName(row.name)}
              </Text>
              <Text style={styles.tier}>
                {tierFor(row.xp)} · {row.climbs} climb{row.climbs === 1 ? '' : 's'}
              </Text>
            </View>
            <Text style={styles.xp}>{row.xp.toLocaleString()}</Text>
            <Text style={styles.xpUnit}>XP</Text>
          </PaperCard>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, paddingBottom: 40, gap: 10 },
  season: { backgroundColor: colors.paper, marginBottom: 4 },
  seasonTitle: { ...type.headlineMd, color: colors.ink, marginTop: 8 },
  seasonMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  seasonText: { ...type.label, color: colors.inkSoft },
  empty: { ...type.bodyMd, color: colors.inkSoft, textAlign: 'center', marginTop: 24 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowMe: { backgroundColor: colors.badBg, borderColor: colors.crimson },
  rank: { fontFamily: font.bold, fontSize: 18, color: colors.inkFaint, width: 26, textAlign: 'center' },
  rankTop: { color: colors.crimson },
  who: { flex: 1 },
  name: { ...type.headlineSm, fontSize: 17, color: colors.ink },
  nameMe: { color: colors.crimson },
  tier: { ...type.label, color: colors.inkSoft },
  xp: { fontFamily: font.bold, fontSize: 17, color: colors.ink },
  xpUnit: { ...type.label, color: colors.inkFaint },
});
