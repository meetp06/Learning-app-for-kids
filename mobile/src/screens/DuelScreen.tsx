import { useEffect, useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { colors, font, type } from '../theme';
import { CrimsonButton, Icon, PaperCard, SectionLabel, TopBar } from '../ui';
import { createDuel, joinDuel, fetchDuel, type DuelSide, type DuelStatus } from '../api';
import { displayName } from '../format';
import { playSfx } from '../sound';

export default function DuelScreen() {
  const navigation = useNavigation<any>();
  const [topic, setTopic] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | 'view' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<DuelStatus | null>(null);

  // While a duel is on screen and not finished, poll for the opponent's progress.
  useEffect(() => {
    if (!active || active.status === 'complete') return;
    const id = setInterval(async () => {
      try {
        setActive(await fetchDuel(active.code));
      } catch {
        /* keep the last good status */
      }
    }, 4000);
    return () => clearInterval(id);
  }, [active]);

  const start = async (kind: 'create' | 'join') => {
    setBusy(kind);
    setError(null);
    playSfx('start');
    try {
      const res =
        kind === 'create'
          ? await createDuel(topic.trim())
          : await joinDuel(code.trim().toUpperCase());
      setActive(await fetchDuel(res.code));
      setCode(res.code);
      navigation.navigate('Play', { runId: res.run_id, firstRung: res.rung });
    } catch (e: any) {
      setError(e?.message ?? 'Could not start the duel.');
    } finally {
      setBusy(null);
    }
  };

  const view = async () => {
    setBusy('view');
    setError(null);
    try {
      setActive(await fetchDuel(code.trim().toUpperCase()));
    } catch (e: any) {
      setError(e?.message ?? 'No duel with that code.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.root}>
      <TopBar />
      <ScrollView contentContainerStyle={styles.content}>
        {active && <DuelStatusCard duel={active} />}

        <SectionLabel>Challenge a friend</SectionLabel>
        <PaperCard style={styles.card}>
          <Text style={styles.cardHint}>
            Pick a topic. You both climb the same ladder — deepest climb wins.
          </Text>
          <TextInput
            value={topic}
            onChangeText={setTopic}
            placeholder="e.g. the French Revolution"
            placeholderTextColor={colors.inkFaint}
            style={styles.input}
          />
          <CrimsonButton
            label={busy === 'create' ? 'Forging duel…' : 'Create duel'}
            icon="sword-cross"
            onPress={() => topic.trim() && start('create')}
          />
        </PaperCard>

        <SectionLabel>Join by code</SectionLabel>
        <PaperCard soft style={styles.card}>
          <TextInput
            value={code}
            onChangeText={setCode}
            placeholder="6-character code"
            placeholderTextColor={colors.inkFaint}
            autoCapitalize="characters"
            maxLength={6}
            style={[styles.input, styles.codeInput]}
          />
          <View style={styles.joinRow}>
            <Pressable
              style={[styles.smallBtn, styles.joinBtn]}
              onPress={() => code.trim() && start('join')}
              disabled={busy != null}
            >
              <Text style={styles.joinBtnText}>
                {busy === 'join' ? 'Joining…' : 'Join & climb'}
              </Text>
            </Pressable>
            <Pressable
              style={[styles.smallBtn, styles.viewBtn]}
              onPress={() => code.trim() && view()}
              disabled={busy != null}
            >
              <Text style={styles.viewBtnText}>
                {busy === 'view' ? '…' : 'View result'}
              </Text>
            </Pressable>
          </View>
        </PaperCard>

        {error && <Text style={styles.error}>{error}</Text>}
      </ScrollView>
    </View>
  );
}

function Side({ label, side, win }: { label: string; side: DuelSide | null; win: boolean }) {
  return (
    <View style={styles.side}>
      <View style={[styles.token, win && styles.tokenWin]}>
        <Icon name={win ? 'crown' : 'account'} size={28} color={win ? colors.crimson : colors.indigo} />
      </View>
      <Text style={styles.sideName} numberOfLines={1}>{label}</Text>
      <Text style={styles.score}>{side ? side.depth : '—'}</Text>
      <Text style={styles.sideMeta}>{side?.finished ? 'done' : side ? 'climbing' : 'waiting'}</Text>
    </View>
  );
}

function DuelStatusCard({ duel }: { duel: DuelStatus }) {
  const youAreCreator = duel.creator.is_me;
  const me = youAreCreator ? duel.creator : duel.opponent;
  const them = youAreCreator ? duel.opponent : duel.creator;
  const meWon = duel.winner === (youAreCreator ? 'creator' : 'opponent');
  const themWon = duel.winner === (youAreCreator ? 'opponent' : 'creator');

  const banner =
    duel.status === 'waiting_opponent'
      ? `Share code ${duel.code} — waiting for an opponent`
      : duel.status === 'in_progress'
      ? 'Duel in progress'
      : duel.winner === 'tie'
      ? 'A draw — matched fold for fold'
      : meWon
      ? 'Victory — you climbed deeper'
      : 'Defeated — climb again';

  return (
    <PaperCard style={styles.vsCard}>
      <Text style={styles.vsTopic} numberOfLines={1}>{duel.topic}</Text>
      <View style={styles.vsRow}>
        <Side label={me?.is_me ? 'You' : displayName(me?.name ?? null)} side={me} win={meWon} />
        <View style={styles.middle}>
          <Text style={styles.vsText}>VS</Text>
        </View>
        <Side label={them ? displayName(them.name) : 'Open'} side={them} win={themWon} />
      </View>
      <View style={styles.banner}>
        <Text style={styles.bannerText}>{banner}</Text>
      </View>
    </PaperCard>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, paddingBottom: 40, gap: 12 },
  card: { gap: 12 },
  cardHint: { ...type.bodyMd, color: colors.inkSoft },
  input: {
    fontFamily: font.body, fontSize: 16, color: colors.ink,
    backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line,
    borderRadius: 6, paddingHorizontal: 12, paddingVertical: 10,
  },
  codeInput: { letterSpacing: 4, textAlign: 'center', fontFamily: font.bold },
  joinRow: { flexDirection: 'row', gap: 10 },
  smallBtn: { flex: 1, borderRadius: 6, paddingVertical: 12, alignItems: 'center' },
  joinBtn: { backgroundColor: colors.crimson },
  joinBtnText: { fontFamily: font.bold, color: colors.crimsonInk, fontSize: 14 },
  viewBtn: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  viewBtnText: { fontFamily: font.semi, color: colors.ink, fontSize: 14 },
  error: { ...type.bodyMd, color: colors.crimson, textAlign: 'center' },
  vsCard: { backgroundColor: colors.paper, gap: 12 },
  vsTopic: { ...type.headlineSm, color: colors.ink, textAlign: 'center' },
  vsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  side: { alignItems: 'center', gap: 4, width: 100 },
  token: {
    width: 56, height: 56, borderRadius: 28, backgroundColor: colors.indigoContainer,
    alignItems: 'center', justifyContent: 'center',
  },
  tokenWin: { backgroundColor: colors.badBg, borderWidth: 2, borderColor: colors.crimson },
  sideName: { fontFamily: font.semi, fontSize: 13, color: colors.ink },
  score: { ...type.displayLg, fontSize: 32, color: colors.crimson },
  sideMeta: { ...type.label, color: colors.inkFaint },
  middle: { alignItems: 'center' },
  vsText: { ...type.displayLg, fontSize: 20, color: colors.inkFaint },
  banner: { backgroundColor: colors.surface, borderRadius: 6, padding: 10 },
  bannerText: { ...type.bodyMd, color: colors.ink, textAlign: 'center', fontFamily: font.semi },
});
