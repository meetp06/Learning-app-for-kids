// Local, on-device persistence via AsyncStorage. Everything here lives inside
// the app sandbox and is wiped automatically when the app is uninstalled — no
// server, no account. (Online sync is a later phase.) Generation + multiplayer
// still go through the backend; only personal state is stored here.
import AsyncStorage from '@react-native-async-storage/async-storage';

export type AvatarPrefs = {
  texture: string;
  foldSharpness: number; // 0–100 (%)
  paperWeight: number; // 120–320 (g)
};

export type NotifPrefs = {
  silentScroll: boolean;
  echoingBell: boolean;
  arrival: 'immediate' | 'scheduled';
};

const K = {
  avatar: 'curio.avatar',
  notif: 'curio.notif',
  sound: 'curio.sound',
  name: 'curio.name',
  genMode: 'curio.genmode',
};

export type GenMode = 'cloud' | 'device';

export const DEFAULT_AVATAR: AvatarPrefs = {
  texture: 'Gold Foil',
  foldSharpness: 85,
  paperWeight: 240,
};

export const DEFAULT_NOTIF: NotifPrefs = {
  silentScroll: true,
  echoingBell: true,
  arrival: 'immediate',
};

async function load<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

async function save(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* best-effort; storage is non-critical */
  }
}

export const loadAvatar = () => load<AvatarPrefs>(K.avatar, DEFAULT_AVATAR);
export const saveAvatar = (v: AvatarPrefs) => save(K.avatar, v);

export const loadNotif = () => load<NotifPrefs>(K.notif, DEFAULT_NOTIF);
export const saveNotif = (v: NotifPrefs) => save(K.notif, v);

export const loadSoundEnabled = async (): Promise<boolean> => {
  try {
    return (await AsyncStorage.getItem(K.sound)) !== 'off';
  } catch {
    return true;
  }
};
export const saveSoundEnabled = (on: boolean) =>
  AsyncStorage.setItem(K.sound, on ? 'on' : 'off').catch(() => {});

export const loadGenMode = async (): Promise<GenMode> => {
  try {
    const saved = await AsyncStorage.getItem(K.genMode);
    return saved === 'cloud' ? 'cloud' : 'device';
  } catch {
    return 'device';
  }
};
export const saveGenMode = (m: GenMode) => AsyncStorage.setItem(K.genMode, m).catch(() => {});

export const loadName = async (): Promise<string | null> => {
  try {
    return await AsyncStorage.getItem(K.name);
  } catch {
    return null;
  }
};
export const saveName = (n: string) => AsyncStorage.setItem(K.name, n).catch(() => {});
