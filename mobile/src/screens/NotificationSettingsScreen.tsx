import { useEffect, useState } from 'react';
import type { ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { colors, font, type } from '../theme';
import { Icon, PaperCard, SectionLabel } from '../ui';
import {
  loadNotif,
  saveNotif,
  loadSoundEnabled,
  saveSoundEnabled,
  DEFAULT_NOTIF,
  type NotifPrefs,
} from '../storage';
import { playSfx, setSoundEnabled } from '../sound';

type IconName = ComponentProps<typeof Icon>['name'];

function ToggleRow({
  icon,
  label,
  hint,
  value,
  onValueChange,
}: {
  icon: IconName;
  label: string;
  hint?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
}) {
  return (
    <PaperCard soft style={styles.row}>
      <Icon name={icon} size={22} color={colors.ink} />
      <View style={styles.rowBody}>
        <Text style={styles.rowLabel}>{label}</Text>
        {hint && <Text style={styles.rowHint}>{hint}</Text>}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ true: colors.crimson, false: colors.line }}
        thumbColor={colors.white}
      />
    </PaperCard>
  );
}

function Choice({
  icon,
  label,
  hint,
  selected,
  onPress,
}: {
  icon: IconName;
  label: string;
  hint: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress}>
      <PaperCard soft style={[styles.choice, selected && styles.choiceOn]}>
        <Icon name={icon} size={22} color={selected ? colors.crimson : colors.inkSoft} />
        <View style={styles.rowBody}>
          <Text style={[styles.rowLabel, selected && { color: colors.crimson }]}>{label}</Text>
          <Text style={styles.rowHint}>{hint}</Text>
        </View>
        {selected && <Icon name="check-circle" size={20} color={colors.crimson} />}
      </PaperCard>
    </Pressable>
  );
}

export default function NotificationSettingsScreen({ onBack }: { onBack: () => void }) {
  const [prefs, setPrefs] = useState<NotifPrefs>(DEFAULT_NOTIF);
  const [sound, setSound] = useState(true);

  useEffect(() => {
    loadNotif().then(setPrefs);
    loadSoundEnabled().then(setSound);
  }, []);

  const update = (patch: Partial<NotifPrefs>) => {
    setPrefs((p) => {
      const next = { ...p, ...patch };
      saveNotif(next);
      return next;
    });
  };

  const toggleSound = (on: boolean) => {
    setSound(on);
    setSoundEnabled(on);
    saveSoundEnabled(on);
    if (on) playSfx('tap');
  };

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Pressable onPress={onBack} hitSlop={12}>
          <Icon name="arrow-left" size={24} color={colors.ink} />
        </Pressable>
        <Text style={styles.headerTitle}>Notification Scrolls</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <PaperCard style={styles.intro}>
          <Icon name="bell-ring-outline" size={28} color={colors.crimson} />
          <Text style={styles.introTitle}>Seal Your Focus</Text>
          <Text style={styles.introText}>Master the flow of whispers from the digital dojo.</Text>
        </PaperCard>

        <SectionLabel>Sound</SectionLabel>
        <ToggleRow
          icon="volume-high"
          label="Sound & Music"
          hint="Interaction sounds and ambient music"
          value={sound}
          onValueChange={toggleSound}
        />

        <View style={{ height: 6 }} />
        <SectionLabel>Delivery Method</SectionLabel>
        <ToggleRow
          icon="email-outline"
          label="Silent Scroll"
          hint="Low frequency, digest only"
          value={prefs.silentScroll}
          onValueChange={(v) => update({ silentScroll: v })}
        />
        <ToggleRow
          icon="bell"
          label="Echoing Bell"
          hint="High frequency, every event"
          value={prefs.echoingBell}
          onValueChange={(v) => update({ echoingBell: v })}
        />

        <View style={{ height: 6 }} />
        <SectionLabel>Scroll Arrival</SectionLabel>
        <Choice
          icon="flash"
          label="Immediate"
          hint="Instant whisper"
          selected={prefs.arrival === 'immediate'}
          onPress={() => update({ arrival: 'immediate' })}
        />
        <Choice
          icon="clock-outline"
          label="Scheduled"
          hint="Once per evening"
          selected={prefs.arrival === 'scheduled'}
          onPress={() => update({ arrival: 'scheduled' })}
        />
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
  intro: { backgroundColor: colors.paper, alignItems: 'center', gap: 6, paddingVertical: 22 },
  introTitle: { ...type.headlineMd, color: colors.ink, marginTop: 4 },
  introText: { ...type.bodyMd, color: colors.inkSoft, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowBody: { flex: 1 },
  rowLabel: { ...type.bodyLg, fontSize: 16, color: colors.ink },
  rowHint: { ...type.label, color: colors.inkFaint, marginTop: 2 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  choiceOn: { borderColor: colors.crimson, backgroundColor: colors.badBg },
});
