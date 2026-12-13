// On-device generation fallback (Gemma via MediaPipe LLM Inference / LiteRT).
// When the cloud AI is over its free daily limit (503) or offline, the app
// generates the ladder ON-DEVICE — free, offline, private. Quality is lower
// than the cloud model, so this is a FALLBACK, and great for zero-cost testing.
//
// Public surface mirrors the backend API shape (startLocalRun / answerLocal /
// localResult) so PlayScreen + ResultScreen drive cloud or local identically.
import ExpoLlmMediapipe, { modelManager } from 'expo-llm-mediapipe';
import { DocumentDirectoryPath, exists, hash, unlink } from '@dr.pogodin/react-native-fs';
import type { PublicRung, AnswerResult, RunResult } from './api';

export const LOCAL_AVAILABLE = true;
export const LOCAL_RUN_ID = 'local';
const TIER_COUNT = 15;

// The on-device model. MUST match the bundled MediaPipe (tasks-genai 0.10.22),
// which supports Gemma 1.1/2 — NOT Gemma 3 (that needs 0.10.24+, hence the
// "Error building tflite model" on a Gemma3 .task). This public (ungated) mirror
// of gemma-1.1-2b-it int4 is the package's tested model. ~1.3 GB, no HF token.
const MODEL_NAME = 'gemma-1.1-2b-it-int4';
const MODEL_URL =
  'https://huggingface.co/t-ghosh/gemma-tflite/resolve/main/gemma-1.1-2b-it-cpu-int4.bin';
// SHA-256 of the file at MODEL_URL, as published by Hugging Face (LFS oid).
// The model is refused unless the file on disk matches this exactly.
const MODEL_SHA256 = 'ba103a4c9a7d0fc9d71015836e4c2412867db716e411000cc8573e882dce44cd';
// Where expo-llm-mediapipe saves downloads (Android filesDir / iOS Documents).
const MODEL_FILE = `${DocumentDirectoryPath}/llm_models/${MODEL_NAME}`;

// Hash the downloaded file natively (1.3 GB — too big for JS). On mismatch the
// file is deleted so the next attempt downloads a fresh copy.
let verified = false;
async function verifyModelFile(): Promise<void> {
  if (verified) return;
  if (!(await exists(MODEL_FILE))) throw new Error(`Model file missing at ${MODEL_FILE}`);
  const digest = (await hash(MODEL_FILE, 'sha256')).toLowerCase();
  if (digest !== MODEL_SHA256) {
    await unlink(MODEL_FILE).catch(() => {});
    throw new Error(`Model checksum mismatch (got ${digest}); file deleted, will re-download`);
  }
  verified = true;
}

// DEV ONLY: load a model file already pushed to the device (no download).
// This path is in Android shared storage, which other apps can write to, so it
// is never used in release builds — there the model always comes from the
// download above, stored in the app's private storage.
// HARDCODED (not an env var) — env-var inlining kept getting stuck on Metro's
// bundle cache and pointing at a deleted file.
const DEV_LOCAL_PATH: string | null = __DEV__
  ? '/storage/emulated/0/Android/data/com.anonymous.curio/files/gemma2.task'
  : null;

// No auth header: the model is a public mirror. Never ship a token in an
// EXPO_PUBLIC_* variable — those are inlined into the app bundle. If a gated
// model is ever needed, download it via the backend (or a short-lived signed URL).

type LocalRung = {
  tier_index: number;
  stem: string;
  options: string[];
  correct_index: number;
  explanation: string;
};

let handle: number | null = null;
let loading: Promise<void> | null = null;
let reqId = 0;

// Higher temperature = more varied questions (the coercion + retries keep JSON
// safe). A per-session random seed so the same topic isn't identical each launch.
const TEMPERATURE = 0.7;
const SEED = Math.floor(Date.now() % 1_000_000);

type Session = { topic: string; depth: number; current: LocalRung | null; asked: string[] };
let session: Session | null = null;

export function isModelReady(): boolean {
  return handle != null;
}

// Download (first run) + load the model. Safe to call repeatedly.
export async function ensureModel(onProgress?: (pct: number) => void): Promise<void> {
  if (handle != null) return;
  if (loading) return loading;
  loading = (async () => {
    // Local-file override: load directly from a pushed model, no download.
    if (DEV_LOCAL_PATH) {
      try {
        handle = await ExpoLlmMediapipe.createModel(DEV_LOCAL_PATH, 1024, 40, TEMPERATURE, SEED);
        return;
      } catch (err) {
        console.warn(`Local path override ${DEV_LOCAL_PATH} failed or not found, falling back to download:`, err);
      }
    }
    modelManager.registerModel(MODEL_NAME, MODEL_URL);
    // Poll download progress for the UI (downloadModel resolves when complete).
    let poll: ReturnType<typeof setInterval> | null = null;
    if (onProgress) {
      poll = setInterval(() => {
        const info = modelManager.getModelInfo(MODEL_NAME) as any;
        const p = info?.downloadProgress ?? info?.progress;
        if (typeof p === 'number') onProgress(p <= 1 ? Math.round(p * 100) : Math.round(p));
      }, 500);
    }
    try {
      await modelManager.downloadModel(MODEL_NAME, { overwrite: false });
    } finally {
      if (poll) clearInterval(poll);
    }
    await verifyModelFile();
    handle = await modelManager.loadDownloadedModel(MODEL_NAME, 1024, 40, TEMPERATURE, SEED);
  })();
  try {
    await loading;
  } finally {
    loading = null;
  }
}

async function rawGenerate(prompt: string): Promise<string> {
  reqId += 1;
  return ExpoLlmMediapipe.generateResponse(handle!, reqId, prompt);
}

function extractJson(text: string): any | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

// Coerce + validate. Small models fumble types (index as "2", options as an
// object) — repair what we safely can, reject the rest so we retry.
function coerceRung(o: any): Omit<LocalRung, 'tier_index'> | null {
  if (!o || typeof o !== 'object') return null;
  let { stem, options, correct_index, explanation } = o;
  if (options && !Array.isArray(options) && typeof options === 'object') {
    options = Object.values(options); // {a:..,b:..} -> [..]
  }
  if (typeof correct_index === 'string') correct_index = parseInt(correct_index, 10);
  if (typeof stem !== 'string' || !stem.trim()) return null;
  if (!Array.isArray(options) || options.length !== 4) return null;
  if (!options.every((x: unknown) => typeof x === 'string' && x.trim())) return null;
  if (!Number.isInteger(correct_index) || correct_index < 0 || correct_index > 3) return null;
  return {
    stem: stem.trim(),
    options: options.map((x: string) => x.trim()),
    correct_index,
    explanation: typeof explanation === 'string' ? explanation.trim() : '',
  };
}

// A distinct angle per rung. A weak model can't invent variety on its own, so
// we FORCE each question onto a different facet of the topic — this is what
// stops "all 15 questions are the same."
const ANGLES = [
  'the basic definition',
  'a key term or piece of vocabulary',
  'a real-world application or use',
  'a cause, reason, or "why"',
  'a specific concrete example',
  'a common mistake or misconception',
  'a comparison between two related ideas',
  'a formula, rule, or method',
  'a step within a process',
  'the history, origin, or a key figure',
  'an advantage or benefit',
  'a limitation, drawback, or risk',
  'a classification, category, or type',
  'an effect, result, or consequence',
  'an advanced or expert-level nuance',
];

async function generateRung(
  topic: string,
  tierIndex: number,
  avoid: string[] = [],
): Promise<LocalRung> {
  const level =
    tierIndex <= 3 ? 'basic/introductory' : tierIndex <= 8 ? 'intermediate' : 'advanced/expert';
  const angle = ANGLES[(tierIndex - 1) % ANGLES.length];
  const avoidLine = avoid.length
    ? `Do NOT repeat or paraphrase these already-asked questions: ${avoid
        .slice(-6)
        .map((s) => `"${s}"`)
        .join('; ')}.\n`
    : '';
  // No concrete example question (a weak model just copies it). Keys-only spec,
  // forced onto a specific angle so every rung is a genuinely different question.
  const instruction =
    `You are a quiz writer. Write ONE ${level} multiple-choice question about the topic: ${topic}.\n` +
    `Focus this specific question on: ${angle} of ${topic}.\n` +
    `It MUST be about ${topic} and must be different from any earlier question.\n` +
    avoidLine +
    `Reply with ONLY a JSON object with these keys and nothing else:\n` +
    `"stem": the question text (about ${angle} of ${topic}), ` +
    `"options": an array of exactly 4 distinct answer strings, ` +
    `"correct_index": the 0-based index (0-3) of the correct option, ` +
    `"explanation": one sentence on why it is correct.`;
  const prompt = `<start_of_turn>user\n${instruction}<end_of_turn>\n<start_of_turn>model\n`;

  for (let attempt = 0; attempt < 5; attempt++) {
    const reply = await rawGenerate(prompt);
    const parsed = coerceRung(extractJson(reply));
    // Reject a near-duplicate stem so we actually get variety.
    if (parsed && !avoid.includes(parsed.stem)) return { tier_index: tierIndex, ...parsed };
    if (parsed && attempt >= 3) return { tier_index: tierIndex, ...parsed }; // give up avoiding dup
  }
  throw new Error('On-device model could not produce a valid question. Try again.');
}

const toPublic = (r: LocalRung): PublicRung => ({
  tier_index: r.tier_index,
  stem: r.stem,
  options: r.options,
});

// ---- API-shaped surface (mirrors api.ts) ------------------------------------

export async function startLocalRun(topic: string): Promise<{ run_id: string; rung: PublicRung }> {
  await ensureModel();
  const first = await generateRung(topic, 1);
  session = { topic, depth: 0, current: first, asked: [first.stem] };
  return { run_id: LOCAL_RUN_ID, rung: toPublic(first) };
}

export async function answerLocal(tierIndex: number, chosen: number): Promise<AnswerResult> {
  if (!session || !session.current) throw new Error('No local run in progress.');
  const cur = session.current;
  const correct = chosen === cur.correct_index;

  if (!correct) {
    return {
      correct: false,
      correct_index: cur.correct_index,
      explanation: cur.explanation,
      next_rung: null,
      finished: true,
      depth: session.depth,
    };
  }

  session.depth = tierIndex;
  if (tierIndex >= TIER_COUNT) {
    session.current = null;
    return {
      correct: true,
      correct_index: cur.correct_index,
      explanation: cur.explanation,
      next_rung: null,
      finished: true,
      depth: session.depth,
    };
  }

  const next = await generateRung(session.topic, tierIndex + 1, session.asked);
  session.current = next;
  session.asked.push(next.stem);
  return {
    correct: true,
    correct_index: cur.correct_index,
    explanation: cur.explanation,
    next_rung: toPublic(next),
    finished: false,
    depth: session.depth,
  };
}

export function localResult(): RunResult {
  const depth = session?.depth ?? 0;
  return {
    topic: session?.topic ?? 'Offline climb',
    depth,
    score: depth,
    tier_count: TIER_COUNT,
    standing: { kind: 'first_climber', value: null },
  };
}
