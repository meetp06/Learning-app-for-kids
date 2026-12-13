# Curio

An AI-native, generative learning **game**. Type any topic → Curio builds a 15-rung ladder of
multiple-choice questions that get harder each rung. Climb until you miss. Streaks, XP,
leaderboards, duels, and shareable "brain cards" — a Duolingo-style loop for *any* knowledge.

> Deep engineering notes, task history, and gotchas live in **[HANDOFF.md](./HANDOFF.md)**.
> This README is the high-level overview + how to run it.

---

## Architecture

```
mobile/     Expo / React Native app (SDK 57, RN 0.86) — the product
backend/    FastAPI + Postgres + Qdrant — the generation engine + multiplayer API
frontend/   Next.js web client (Stage 1, secondary)
```

- **Generation** (topic → ladder) runs server-side (`backend/curio/planner.py` + `materializer.py`)
  behind a provider abstraction, OR **on-device** on the phone as a free/offline fallback.
- **Personal data** (name, avatar, settings) is stored **locally on the device** (AsyncStorage,
  wiped on uninstall). **Multiplayer** (leaderboard, community, duels) uses the shared backend.

---

## Mobile app — current state (all screens are REAL, no mock data)

| Screen | What it does |
|---|---|
| **Onboarding** | Set a scholar name (or continue as guest) |
| **Climb** (Create) | Type a topic → one **Climb** button + a **Cloud AI / On-device** toggle |
| **Play** | MCQ ladder: tap → reveal correct/wrong + explanation → next rung |
| **Result** | Brain card (bushido-paper) + native share |
| **Home** | Real stats (climbs, best depth, topics, XP) + tappable recent climbs |
| **Profile** | Editable name, real stats, samurai avatar |
| **Leaderboard** | Real global ranking by total XP |
| **Community** | Real feed of recent climbs across players |
| **Duels** | Async: create a duel → 6-char code → friend climbs the same ladder → deepest wins |
| **Achievements** | 8 badges derived from real stats |
| **Avatar Studio** | Samurai avatar + texture + interactive fold-sharpness / paper-weight sliders |
| **Notifications** | Functional local toggles + a Sound on/off switch |

Plus: **sound** (tap / correct / wrong / climb-start SFX + ambient music, `mobile/assets/sfx/`),
generated papercraft **app icon** + **avatar**.

---

## AI providers (the generator)

Switch with `LLM_PROVIDER` (+ `GEMINI_MODEL`) in `.env` — no code change. Free-tier tradeoffs
measured live; **no free option wins on everything**:

| `LLM_PROVIDER` / `GEMINI_MODEL` | Speed | Reliable | Quality | Free quota |
|---|---|---|---|---|
| `groq` (gpt-oss-120b) **← default** | 2–5s | solid | weak on quant | ~200k tok/day |
| `gemini` + `gemini-2.5-flash` | 3–8s | solid | best (passed eval) | 20 req/day |
| `gemini` + `gemma-4-26b-a4b-it` | 15–45s | flaky (503s) | good | generous |
| `anthropic` (claude-opus-4-8) | — | solid | highest | **paid** |

- **Gemma 4** *is* usable free, server-side, via the same `GEMINI_API_KEY` (Google AI serves
  `gemma-4-26b-a4b-it` / `gemma-4-31b-it`) — but they are thinking models (can't disable), so
  latency is high/variable and they 503 often. Fine occasionally, rough as a default.
- For **production**: use a **paid** API (cheap — a climb is well under 1¢). The Qdrant library
  cache makes popular topics free + instant; the buffer prefetches rungs to hide latency.

---

## On-device model (free, offline fallback)

When you pick **On-device** (or the cloud is over quota), the app generates the ladder on the
phone with **Gemma 2 2B (int8)** via **`expo-llm-mediapipe`** (MediaPipe LLM Inference / LiteRT).

- Model: `gemma2-2b-it-cpu-int8.task` (~3.2 GB), pushed to the app's files dir; path is
  **hardcoded** in `mobile/src/localModel.ts` (env-var inlining kept getting stuck on Metro's
  bundle cache).
- Per-rung generation with a **forced angle per rung** (definition → application → cause →
  example → …) so all 15 questions are genuinely different, plus JSON coercion + retries.
- **Runtime limit:** the bundled `tasks-genai 0.10.22` supports **Gemma 1.1 / 2 only** — NOT
  Gemma 3/3n (those need 0.10.24+) and NOT Gemma 4 (its `.litertlm` runtime,
  `react-native-litert-lm`, does not compile — see HANDOFF).
- **Quality caveat:** a 2B on-device model is weaker than the cloud model — great for **free
  testing of the whole loop**, not for final question quality.
- Needs ~3 GB free RAM to load; free up apps if it fails to load.

---

## Running it

### 1. Backend (Postgres + Qdrant + FastAPI)
```bash
cd Curio
docker compose up -d                       # Postgres + Qdrant
cd backend
set -a && . ../.env && set +a              # loads GROQ_API_KEY / GEMINI_API_KEY etc.
export DATABASE_URL='postgresql://curio:curio@localhost:5433/curio'   # NOTE port 5433
export QDRANT_URL='http://localhost:6333'
export RUNG_WAIT_SECONDS=30
.venv/bin/uvicorn curio.api:app --port 8000 --host 0.0.0.0
```
> **DB is on port 5433, not 5432** — a host-native Postgres owns 5432, so the container is
> remapped. Confirm with `docker port curio-postgres-1`.

### 2. Mobile — Android (physical device over USB)

**Toolchain (no installs needed):** Android Studio's bundled JBR as `JAVA_HOME`,
`ANDROID_HOME=~/Library/Android/sdk`.

**Dev build** (JS hot-reloads from Metro — good for active development):
```bash
cd mobile
npx expo prebuild -p android
./android/gradlew -p android :app:installDebug   # ANDROID_SERIAL=<device> to pin past a ghost emulator
EXPO_PUBLIC_API_URL='http://localhost:8000' npx expo start --dev-client &
adb reverse tcp:8081 tcp:8081    # Metro (JS)
adb reverse tcp:8000 tcp:8000    # backend API
```

**Release build** (JS bundled in — **standalone, no Metro, no red "Unable to load script"** —
use this for stable testing):
```bash
cd mobile
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
export EXPO_PUBLIC_API_URL='http://localhost:8000'
./android/gradlew -p android :app:installRelease   # debug-signed, installable, ~4 min first time
adb reverse tcp:8000 tcp:8000                       # only the API needs the tunnel now
```
Release build is the fix for "the app keeps crashing" — the dev build only shows a red error
screen when it loses the Metro connection; the release build has no such dependency.

App id: `com.anonymous.curio`.

---

## Known gotchas (bit us; see HANDOFF for the full list)

- **DB port 5433**, not 5432.
- **Metro bundle cache is sticky** — after changing an `EXPO_PUBLIC_*` env var or a hardcoded
  constant, a release rebuild can reuse a stale bundle. Nuke `$TMPDIR/metro-cache`,
  `$TMPDIR/metro-file-map*`, `node_modules/.cache`, `.expo`, and the generated release assets,
  then rebuild. Release bundles are **Hermes bytecode** — verify strings with `strings`, not `grep`.
- **npm cache is broken on this machine** — use `npm_config_cache=/private/tmp/curio-npm-cache`.
- **Free AI quotas run out fast** under heavy testing (Groq ~200k tok/day, Gemini 20 req/day).
  Failures return a clear 503 message, not a crash.
- **On-device needs Gemma 1.1/2** (`.task`), not Gemma 3/4, with this MediaPipe version.

---

## Status

Stage 1 (backend generation engine, eval harness, web client) is complete. The mobile app is
feature-complete with all screens wired to real data, on-device fallback working, and a stable
standalone release build. Remaining: friend distribution (public backend + shareable APK), and
production polish (paid provider, streaks, push notifications, spaced repetition).
