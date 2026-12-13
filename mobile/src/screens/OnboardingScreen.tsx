import { useState } from 'react';
import { Image, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, font, type } from '../theme';
import { CrimsonButton } from '../ui';
import { setName as setNameApi } from '../api';
import { saveName } from '../storage';
import { playSfx } from '../sound';

const kabuto = require('../../assets/icon.png');

export default function OnboardingScreen({ onBegin }: { onBegin: () => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const begin = async () => {
    playSfx('start');
    const trimmed = name.trim();
    if (trimmed) {
      setBusy(true);
      saveName(trimmed);
      try {
        await setNameApi(trimmed);
      } catch {
        /* name is optional; proceed even if it fails */
      } finally {
        setBusy(false);
      }
    }
    onBegin();
  };

  return (
    <View style={styles.root}>
      <View style={styles.top}>
        <Image source={kabuto} style={styles.crest} resizeMode="contain" />
        <Text style={styles.title}>Forge Your Mind</Text>
        <Text style={styles.blurb}>
          Step onto the path of the scholar-warrior. Curio turns any topic into a ladder of
          questions you climb until you miss.
        </Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Choose your scholar name"
          placeholderTextColor={colors.inkFaint}
          maxLength={24}
          style={styles.input}
        />
      </View>

      <View style={styles.bottom}>
        <CrimsonButton
          label={busy ? 'Sealing…' : 'Begin Your Journey'}
          icon="arrow-right"
          onPress={begin}
        />
        <Text onPress={onBegin} style={styles.guest}>Continue as guest</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper, padding: 28, justifyContent: 'space-between' },
  top: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  crest: { width: 120, height: 120, borderRadius: 24 },
  title: { ...type.displayLg, fontSize: 40, color: colors.ink, textAlign: 'center' },
  blurb: { ...type.bodyLg, color: colors.inkSoft, textAlign: 'center', maxWidth: 320 },
  input: {
    fontFamily: font.semi, fontSize: 16, color: colors.ink, textAlign: 'center',
    backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line,
    borderRadius: 8, paddingHorizontal: 16, paddingVertical: 12, minWidth: 260, marginTop: 8,
  },
  bottom: { gap: 14, paddingBottom: 20, alignItems: 'stretch' },
  guest: { ...type.bodyMd, color: colors.inkSoft, textDecorationLine: 'underline', textAlign: 'center' },
});
