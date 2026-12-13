import { useEffect, useRef, useState } from 'react';
import {
  Image,
  type LayoutChangeEvent,
  type GestureResponderEvent,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { colors, font, type } from '../theme';
import { Chip, CrimsonButton, PaperCard, SectionLabel, TopBar } from '../ui';
import { textures } from '../mock';
import { playSfx } from '../sound';
import { loadAvatar, saveAvatar, DEFAULT_AVATAR, type AvatarPrefs } from '../storage';

const samuraiAvatar = require('../../assets/samurai-avatar.png');

// Each texture maps to a tint the preview ring + overlay uses, so switching
// textures visibly changes the avatar.
const TEXTURE_TINT: Record<string, string> = {
  'Gold Foil': '#c9a227',
  'Indigo Weave': colors.indigo,
  Washi: colors.line,
};

// A dependency-free slider: tap or drag anywhere on the track to set the value.
function Slider({
  value,
  min,
  max,
  step,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  const widthRef = useRef(1);
  const pct = (value - min) / (max - min);

  const setFromX = (x: number) => {
    const p = Math.max(0, Math.min(1, x / widthRef.current));
    const raw = min + p * (max - min);
    const snapped = Math.round(raw / step) * step;
    if (snapped !== value) onChange(Math.max(min, Math.min(max, snapped)));
  };

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => (widthRef.current = e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(e: GestureResponderEvent) => setFromX(e.nativeEvent.locationX)}
      onResponderMove={(e: GestureResponderEvent) => setFromX(e.nativeEvent.locationX)}
      style={styles.track}
      hitSlop={12}
    >
      <View style={styles.groove} />
      <View style={[styles.fill, { width: `${pct * 100}%` }]} />
      <View style={[styles.thumb, { left: `${pct * 100}%` }]} />
    </View>
  );
}

export default function AvatarStudioScreen() {
  const [prefs, setPrefs] = useState<AvatarPrefs>(DEFAULT_AVATAR);
  const [sealed, setSealed] = useState(false);

  useEffect(() => {
    loadAvatar().then(setPrefs);
  }, []);

  const update = (patch: Partial<AvatarPrefs>) => {
    setPrefs((p) => ({ ...p, ...patch }));
    setSealed(false);
  };

  const tint = TEXTURE_TINT[prefs.texture] ?? colors.line;
  const ringWidth = 2 + Math.round((prefs.paperWeight - 120) / 40); // 2–7px
  const overlayOpacity = (prefs.foldSharpness / 100) * 0.35;

  return (
    <View style={styles.root}>
      <TopBar title="Curio Studio" />
      <ScrollView contentContainerStyle={styles.content}>
        <PaperCard style={styles.preview}>
          <View style={[styles.avatarRing, { borderColor: tint, borderWidth: ringWidth }]}>
            <Image source={samuraiAvatar} style={styles.avatar} resizeMode="cover" />
            <View
              pointerEvents="none"
              style={[styles.avatarTint, { backgroundColor: tint, opacity: overlayOpacity }]}
            />
          </View>
          <Text style={styles.previewName}>Paper Samurai</Text>
          <Text style={styles.previewTexture}>{prefs.texture}</Text>
        </PaperCard>

        <SectionLabel>Texture</SectionLabel>
        <View style={styles.chips}>
          {textures.map((t) => (
            <Chip
              key={t}
              label={t}
              active={t === prefs.texture}
              onPress={() => {
                playSfx('tap');
                update({ texture: t });
              }}
            />
          ))}
        </View>

        <SectionLabel>Avatar Parameters</SectionLabel>
        <PaperCard soft style={{ gap: 22 }}>
          <View style={styles.param}>
            <View style={styles.paramHead}>
              <Text style={styles.paramLabel}>Fold Sharpness</Text>
              <Text style={styles.paramValue}>{prefs.foldSharpness}%</Text>
            </View>
            <Slider
              value={prefs.foldSharpness}
              min={0}
              max={100}
              step={1}
              onChange={(v) => update({ foldSharpness: v })}
            />
          </View>
          <View style={styles.param}>
            <View style={styles.paramHead}>
              <Text style={styles.paramLabel}>Paper Weight</Text>
              <Text style={styles.paramValue}>{prefs.paperWeight}g</Text>
            </View>
            <Slider
              value={prefs.paperWeight}
              min={120}
              max={320}
              step={5}
              onChange={(v) => update({ paperWeight: v })}
            />
          </View>
        </PaperCard>

        <View style={{ height: 8 }} />
        <CrimsonButton
          label={sealed ? 'Identity Sealed ✓' : 'Seal Identity'}
          icon="check"
          onPress={() => {
            playSfx('correct');
            saveAvatar(prefs);
            setSealed(true);
          }}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, paddingBottom: 40, gap: 12 },
  preview: { backgroundColor: colors.paper, alignItems: 'center', gap: 8 },
  avatarRing: {
    width: 140, height: 140, borderRadius: 70, overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center',
  },
  avatar: { width: '100%', height: '100%' },
  avatarTint: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  previewName: { ...type.headlineSm, color: colors.ink },
  previewTexture: { ...type.label, color: colors.crimson },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  param: { gap: 10 },
  paramHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  paramLabel: { fontFamily: font.semi, fontSize: 14, color: colors.ink },
  paramValue: { fontFamily: font.bold, fontSize: 14, color: colors.crimson },
  track: {
    height: 26, justifyContent: 'center',
  },
  groove: {
    position: 'absolute', left: 0, right: 0, height: 6, borderRadius: 6, backgroundColor: colors.line,
  },
  fill: {
    position: 'absolute', left: 0, height: 6, borderRadius: 6, backgroundColor: colors.crimson,
  },
  thumb: {
    position: 'absolute', width: 22, height: 22, borderRadius: 11, marginLeft: -11,
    backgroundColor: colors.white, borderWidth: 2, borderColor: colors.crimson,
  },
});
