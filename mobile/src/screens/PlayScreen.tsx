import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { fetchRung, submitAnswer, type PublicRung } from '../api';
import { answerLocal } from '../localModel';
import { colors, font, paperShadow, paperShadowSoft, type } from '../theme';
import { playSfx } from '../sound';

type Props = {
  runId: string;
  firstRung: PublicRung;
  tierCount: number;
  onFinished: () => void;
  local?: boolean;
};

const REVEAL_MS = 1700;

export default function PlayScreen({ runId, firstRung, tierCount, onFinished, local }: Props) {
  const [rung, setRung] = useState<PublicRung>(firstRung);
  const [chosen, setChosen] = useState<number | null>(null);
  const [correctIndex, setCorrectIndex] = useState<number | null>(null);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const fade = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    // Fade each new rung in — a light stop-motion feel, not a spinner.
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [rung, fade]);

  async function choose(index: number) {
    if (chosen !== null || loading) return;
    playSfx('tap');
    setChosen(index);
    setLoading(true);
    try {
      const result = local
        ? await answerLocal(rung.tier_index, index)
        : await submitAnswer(runId, rung.tier_index, index);
      setCorrectIndex(result.correct_index);
      setExplanation(result.explanation);
      playSfx(result.correct ? 'correct' : 'wrong');
      setLoading(false);

      setTimeout(() => {
        if (result.finished || !result.next_rung) {
          onFinished();
          return;
        }
        setRung(result.next_rung);
        setChosen(null);
        setCorrectIndex(null);
        setExplanation(null);
      }, REVEAL_MS);
    } catch {
      // Network hiccup mid-answer: reset the tap so they can retry.
      setChosen(null);
      setLoading(false);
    }
  }

  function optionStyle(i: number) {
    if (correctIndex === null) return [styles.opt, paperShadowSoft];
    if (i === correctIndex) return [styles.opt, styles.optGood];
    if (i === chosen) return [styles.opt, styles.optBad];
    return [styles.opt, styles.optDim];
  }

  const filled = rung.tier_index; // rungs cleared so far, roughly = current level

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.level}>LEVEL {rung.tier_index}</Text>

      {/* progress: rung N of tierCount */}
      <View style={styles.dots}>
        {Array.from({ length: tierCount }).map((_, i) => (
          <View key={i} style={[styles.dot, i < filled && styles.dotOn]} />
        ))}
      </View>
      <Text style={styles.frac}>
        {filled} of {tierCount}
      </Text>

      <Animated.View style={{ opacity: fade }}>
        <View style={[styles.qCard, paperShadow]}>
          <Text style={styles.q}>{rung.stem}</Text>
        </View>

        <View style={styles.opts}>
          {rung.options.map((opt, i) => (
            <Pressable
              key={i}
              onPress={() => choose(i)}
              disabled={chosen !== null}
              style={optionStyle(i)}
            >
              <Text style={styles.optLetter}>{String.fromCharCode(65 + i)}</Text>
              <Text style={styles.optText}>{opt}</Text>
              {correctIndex !== null && i === correctIndex && (
                <Text style={styles.tickGood}>✓</Text>
              )}
              {correctIndex !== null && i === chosen && i !== correctIndex && (
                <Text style={styles.tickBad}>✕</Text>
              )}
            </Pressable>
          ))}
        </View>

        {loading && <ActivityIndicator style={{ marginTop: 16 }} color={colors.crimson} />}

        {explanation && (
          <View style={styles.expWrap}>
            <Text style={styles.expText}>{explanation}</Text>
          </View>
        )}
      </Animated.View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 24, paddingTop: 64, paddingBottom: 40 },
  level: { ...type.label, color: colors.crimson, fontSize: 14, letterSpacing: 2, textTransform: 'uppercase' },
  dots: { flexDirection: 'row', gap: 4, marginTop: 10 },
  dot: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.line },
  dotOn: { backgroundColor: colors.crimson },
  frac: { ...type.label, color: colors.inkFaint, marginTop: 8 },
  qCard: {
    backgroundColor: colors.white,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(93,64,55,0.12)',
    padding: 20,
    marginTop: 20,
  },
  q: { ...type.headlineSm, color: colors.ink },
  opts: { marginTop: 16, gap: 10 },
  opt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.white,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(93,64,55,0.12)',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  optGood: { backgroundColor: colors.goodBg, borderColor: colors.good },
  optBad: { backgroundColor: colors.badBg, borderColor: colors.bad },
  optDim: { opacity: 0.55 },
  optLetter: { fontFamily: font.bold, color: colors.crimson, fontSize: 15, width: 18 },
  optText: { ...type.bodyMd, color: colors.ink, flex: 1 },
  tickGood: { fontFamily: font.bold, color: colors.good, fontSize: 18 },
  tickBad: { fontFamily: font.bold, color: colors.bad, fontSize: 18 },
  expWrap: {
    marginTop: 16,
    borderLeftWidth: 3,
    borderLeftColor: colors.crimson,
    paddingLeft: 14,
  },
  expText: { ...type.bodyMd, color: colors.inkSoft, fontStyle: 'italic' },
});
