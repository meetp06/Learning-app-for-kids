import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, font, type } from '../theme';
import { Icon, PaperCard, SectionLabel, TopBar } from '../ui';
import { fetchCommunity } from '../api';
import { useFetch } from '../useApi';
import { displayName, timeAgo } from '../format';

export default function CommunityScreen() {
  const { data, loading, error } = useFetch(fetchCommunity);
  const activity = data?.activity ?? [];

  return (
    <View style={styles.root}>
      <TopBar />
      <ScrollView contentContainerStyle={styles.content}>
        <View>
          <SectionLabel>Global Dojo Activity</SectionLabel>
          <Text style={styles.sub}>Real climbs from across the fold.</Text>
        </View>

        {loading && <ActivityIndicator color={colors.crimson} style={{ marginTop: 20 }} />}
        {error && <Text style={styles.empty}>{error}</Text>}
        {!loading && activity.length === 0 && (
          <Text style={styles.empty}>No climbs yet. Yours could be the first.</Text>
        )}

        {activity.map((a) => (
          <PaperCard key={a.run_id} soft style={styles.item}>
            <View style={styles.iconWrap}>
              <Icon name="flag-checkered" size={22} color={colors.crimson} />
            </View>
            <View style={styles.body}>
              <Text style={styles.line}>
                <Text style={styles.who}>{displayName(a.name)}</Text> reached depth {a.depth} on{' '}
                <Text style={styles.topic}>{a.topic}</Text>
              </Text>
              <View style={styles.meta}>
                <Icon name="clock-outline" size={13} color={colors.inkFaint} />
                <Text style={styles.metaText}>{timeAgo(a.created_at)}</Text>
              </View>
            </View>
          </PaperCard>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, paddingBottom: 40, gap: 12 },
  sub: { ...type.bodyMd, color: colors.inkSoft, marginTop: -4 },
  empty: { ...type.bodyMd, color: colors.inkSoft, textAlign: 'center', marginTop: 24 },
  item: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  iconWrap: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: colors.badBg,
    alignItems: 'center', justifyContent: 'center',
  },
  body: { flex: 1, gap: 4 },
  line: { ...type.bodyMd, color: colors.ink },
  who: { fontFamily: font.bold },
  topic: { fontFamily: font.semi, color: colors.indigo },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { ...type.label, color: colors.inkFaint },
});
