// Sound manager: short interaction SFX + a soft looping ambient bed.
// Built on expo-audio (SDK 57). All calls are guarded so audio never crashes
// the UI — sound is a nice-to-have, never load-bearing.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

export type Sfx = 'tap' | 'correct' | 'wrong' | 'start';

const SOURCES: Record<Sfx, number> = {
  tap: require('../assets/sfx/tap.wav'),
  correct: require('../assets/sfx/correct.wav'),
  wrong: require('../assets/sfx/wrong.wav'),
  start: require('../assets/sfx/start.wav'),
};
const AMBIENT = require('../assets/sfx/ambient.wav');

const players: Partial<Record<Sfx, AudioPlayer>> = {};
let ambient: AudioPlayer | null = null;
let enabled = true;
let started = false;

// Call once at app start (after reading the saved sound setting).
export async function initSound(soundEnabled: boolean): Promise<void> {
  enabled = soundEnabled;
  if (started) {
    setSoundEnabled(soundEnabled);
    return;
  }
  started = true;
  try {
    await setAudioModeAsync({ playsInSilentMode: true });
  } catch {
    /* older field name / platform diff — playback still works */
  }
  try {
    (Object.keys(SOURCES) as Sfx[]).forEach((k) => {
      const p = createAudioPlayer(SOURCES[k]);
      p.volume = 0.6;
      players[k] = p;
    });
    ambient = createAudioPlayer(AMBIENT);
    ambient.loop = true;
    ambient.volume = 0.22;
    if (enabled) ambient.play();
  } catch {
    /* audio unavailable; app runs silently */
  }
}

export function playSfx(name: Sfx): void {
  if (!enabled) return;
  const p = players[name];
  if (!p) return;
  try {
    p.seekTo(0);
    p.play();
  } catch {
    /* ignore */
  }
}

export function setSoundEnabled(on: boolean): void {
  enabled = on;
  try {
    if (ambient) on ? ambient.play() : ambient.pause();
  } catch {
    /* ignore */
  }
}

export const isSoundEnabled = () => enabled;
