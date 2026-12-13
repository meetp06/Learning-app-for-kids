import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { colors, font, type } from '../theme';
import { Icon, PaperCard, TopBar } from '../ui';
import { profileMenu } from '../mock';
import { fetchMe, setName as setNameApi } from '../api';
import { useFetch } from '../useApi';
import { tierFor } from '../format';
import { saveName } from '../storage';
import { playSfx } from '../sound';

const samuraiAvatar = require('../../assets/samurai-avatar.png');

export default function ProfileScreen({ onOpen }: { onOpen: (key: string) => void }) {
  const { data: me, loading, reload } = useFetch(fetchMe);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const startEdit = () => {
    setDraft(me?.name ?? '');
    setEditing(true);
  };

  const save = async () => {
    const name = draft.trim();
    if (!name) {
      setEditing(false);
      return;
    }
    setSaving(true);
    saveName(name);
    playSfx('correct');
    try {
      await setNameApi(name);
      setEditing(false);
      reload();
    } catch {
      // keep the editor open; TextInput retains the draft
    } finally {
      setSaving(false);
    }
  };

  const stats = me?.stats;

  return (
    <View style={styles.root}>
      <TopBar />
      <ScrollView contentContainerStyle={styles.content}>
        <PaperCard style={styles.card}>
          <View style={styles.avatarWrap}>
            <Image source={samuraiAvatar} style={styles.avatar} resizeMode="cover" />
          </View>

          {editing ? (
            <View style={styles.editRow}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder="Your name"
                placeholderTextColor={colors.inkFaint}
                maxLength={24}
                autoFocus
                style={styles.input}
                onSubmitEditing={save}
                returnKeyType="done"
              />
              <Pressable onPress={save} disabled={saving} style={styles.saveBtn}>
                {saving ? (
                  <ActivityIndicator color={colors.crimsonInk} size="small" />
                ) : (
                  <Icon name="check" size={20} color={colors.crimsonInk} />
                )}
              </Pressable>
            </View>
          ) : (
            <Pressable onPress={startEdit} style={styles.nameRow}>
              <Text style={styles.name}>{me?.name ?? 'Set your name'}</Text>
              <Icon name="pencil" size={16} color={colors.inkFaint} />
            </Pressable>
          )}

          <Text style={styles.title}>{tierFor(stats?.xp ?? 0)} Scholar</Text>

          {loading && !me ? (
            <ActivityIndicator color={colors.crimson} style={{ marginTop: 14 }} />
          ) : (
            <View style={styles.badges}>
              <View style={styles.badge}>
                <Icon name="flag-checkered" size={16} color={colors.indigo} />
                <Text style={styles.badgeText}>{stats?.climbs ?? 0} climbs</Text>
              </View>
              <View style={styles.badge}>
                <Icon name="arrow-up-bold" size={16} color={colors.crimson} />
                <Text style={styles.badgeText}>Best depth {stats?.best_depth ?? 0}</Text>
              </View>
              <View style={styles.badge}>
                <Icon name="star-four-points-outline" size={16} color={colors.inkSoft} />
                <Text style={styles.badgeText}>{(stats?.xp ?? 0).toLocaleString()} XP</Text>
              </View>
            </View>
          )}
        </PaperCard>

        <View style={styles.menu}>
          {profileMenu.map((m) => (
            <Pressable key={m.key} onPress={() => onOpen(m.key)}>
              <PaperCard soft style={styles.row}>
                <Icon name={m.icon} size={22} color={colors.ink} />
                <Text style={styles.rowText}>{m.label}</Text>
                <Icon name="chevron-right" size={22} color={colors.inkFaint} />
              </PaperCard>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, paddingBottom: 40, gap: 14 },
  card: { backgroundColor: colors.paper, alignItems: 'center' },
  avatarWrap: { marginTop: 6 },
  avatar: {
    width: 96, height: 96, borderRadius: 48, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.line,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  name: { ...type.headlineMd, color: colors.ink },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  input: {
    fontFamily: font.semi, fontSize: 18, color: colors.ink, minWidth: 160,
    borderBottomWidth: 1, borderColor: colors.crimson, paddingVertical: 2, textAlign: 'center',
  },
  saveBtn: {
    width: 34, height: 34, borderRadius: 17, backgroundColor: colors.crimson,
    alignItems: 'center', justifyContent: 'center',
  },
  title: { ...type.bodyMd, color: colors.inkSoft, marginTop: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14, justifyContent: 'center' },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: colors.white, borderRadius: 4, paddingVertical: 6, paddingHorizontal: 10,
    borderWidth: 1, borderColor: colors.line,
  },
  badgeText: { fontFamily: font.semi, fontSize: 13, color: colors.ink },
  menu: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowText: { ...type.bodyLg, color: colors.ink, flex: 1 },
});
