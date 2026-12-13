import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { startRun, type PublicRung } from '../api';
import { startLocalRun, ensureModel, isModelReady, LOCAL_AVAILABLE } from '../localModel';
import { colors, paperShadow, paperShadowSoft, type } from '../theme';
import { playSfx } from '../sound';
import { loadGenMode, saveGenMode, type GenMode } from '../storage';

const SPARKS = ['DCF modeling', 'Options greeks', 'CAP theorem', 'Organic chemistry'];

type Props = {
  onStarted: (runId: string, rung: PublicRung, local?: boolean) => void;
};

export default function PromptScreen({ onStarted }: Props) {
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dlPct, setDlPct] = useState<number | null>(null);
  const [mode, setMode] = useState<GenMode>('cloud');

  useEffect(() => {
    loadGenMode().then(setMode);
  }, []);

  const pickMode = (m: GenMode) => {
    playSfx('tap');
    setMode(m);
    saveGenMode(m);
    setError(null);
  };

  async function climb() {
    const t = topic.trim();
    if (!t || busy) return;
    Keyboard.dismiss();
    playSfx('start');
    setBusy(true);
    setError(null);
    try {
      if (mode === 'device') {
        if (!isModelReady()) {
          setDlPct(0);
          await ensureModel((p) => setDlPct(Math.round(p * 100)));
        }
        setDlPct(null);
        const { run_id, rung } = await startLocalRun(t);
        onStarted(run_id, rung, true);
      } else {
        const { run_id, rung } = await startRun(t);
        onStarted(run_id, rung);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(false);
      setDlPct(null);
    }
  }

  const buttonLabel = busy
    ? dlPct !== null && dlPct < 100
      ? `Downloading on-device AI… ${dlPct}%`
      : mode === 'device'
      ? 'Generating on your phone…'
      : 'Building your ladder…'
    : 'Climb ✦';

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.brand}>
        <Text style={styles.fire}>🔥</Text>
        <Text style={styles.wordmark}>Curio</Text>
      </View>

      <Text style={styles.h1}>What do you want to master today?</Text>
      <Text style={styles.lede}>
        Name a topic. Curio builds a ladder of questions that get harder each rung —
        climb until you miss.
      </Text>

      {/* Washi paper canvas */}
      <View style={[styles.canvas, paperShadow]}>
        <TextInput
          style={styles.input}
          placeholder="Describe a topic, concept, or exam…"
          placeholderTextColor={colors.inkFaint}
          value={topic}
          onChangeText={setTopic}
          multiline
          editable={!busy}
        />
      </View>

      <Text style={styles.sparkLabel}>💡 Sparks</Text>
      <View style={styles.sparks}>
        {SPARKS.map((s) => (
          <Pressable
            key={s}
            onPress={() => {
              playSfx('tap');
              setTopic(s);
            }}
            disabled={busy}
            style={[styles.chip, paperShadowSoft]}
          >
            <Text style={styles.chipText}>{s}</Text>
          </Pressable>
        ))}
      </View>

      {/* Mode toggle — which AI generates the ladder */}
      {LOCAL_AVAILABLE && (
        <View style={styles.segment}>
          <Pressable
            onPress={() => pickMode('cloud')}
            disabled={busy}
            style={[styles.segBtn, mode === 'cloud' && styles.segOn]}
          >
            <Text style={[styles.segText, mode === 'cloud' && styles.segTextOn]}>☁︎ Cloud AI</Text>
          </Pressable>
          <Pressable
            onPress={() => pickMode('device')}
            disabled={busy}
            style={[styles.segBtn, mode === 'device' && styles.segOn]}
          >
            <Text style={[styles.segText, mode === 'device' && styles.segTextOn]}>⚡ On-device</Text>
          </Pressable>
        </View>
      )}
      <Text style={styles.modeHint}>
        {mode === 'device'
          ? 'Runs the model on your phone — free, offline, slower.'
          : 'Uses the cloud model — fast, needs a connection.'}
      </Text>

      {error && <Text style={styles.error}>{error}</Text>}

      <Pressable
        onPress={climb}
        disabled={busy || !topic.trim()}
        style={[styles.cta, paperShadow, (busy || !topic.trim()) && styles.ctaDisabled]}
      >
        {busy ? (
          <View style={styles.ctaBusy}>
            <ActivityIndicator color={colors.crimsonInk} />
            <Text style={styles.ctaText}>{buttonLabel}</Text>
          </View>
        ) : (
          <Text style={styles.ctaText}>{buttonLabel}</Text>
        )}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 24, paddingTop: 72, paddingBottom: 48 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 28 },
  fire: { fontSize: 20 },
  wordmark: { ...type.headlineMd, color: colors.crimson },
  h1: { ...type.displayLg, color: colors.ink },
  lede: { ...type.bodyMd, color: colors.inkSoft, marginTop: 12 },
  canvas: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: 'rgba(93,64,55,0.18)',
    borderRadius: 4,
    marginTop: 24,
    minHeight: 200,
    padding: 20,
  },
  input: { ...type.bodyLg, color: colors.ink, flex: 1, textAlignVertical: 'top', minHeight: 160 },
  sparkLabel: { ...type.label, color: colors.inkSoft, marginTop: 22, marginBottom: 10, textTransform: 'uppercase' },
  sparks: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    backgroundColor: colors.surfaceVariant,
    borderRadius: 4,
    paddingVertical: 7,
    paddingHorizontal: 14,
  },
  chipText: { ...type.label, color: colors.ink },
  segment: {
    flexDirection: 'row',
    marginTop: 24,
    backgroundColor: colors.surfaceVariant,
    borderRadius: 6,
    padding: 4,
    gap: 4,
  },
  segBtn: { flex: 1, paddingVertical: 10, borderRadius: 4, alignItems: 'center' },
  segOn: { backgroundColor: colors.crimson },
  segText: { ...type.label, color: colors.inkSoft, fontSize: 14 },
  segTextOn: { color: colors.crimsonInk },
  modeHint: { ...type.label, color: colors.inkFaint, marginTop: 8, textTransform: 'none' },
  error: { ...type.bodyMd, color: colors.crimson, marginTop: 18 },
  cta: {
    backgroundColor: colors.crimson,
    borderRadius: 4,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 22,
  },
  ctaDisabled: { opacity: 0.4 },
  ctaBusy: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ctaText: { ...type.headlineSm, color: colors.crimsonInk },
});
