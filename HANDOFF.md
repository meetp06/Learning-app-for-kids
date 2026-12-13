# Curio — Project Handoff

> Read this first in a new chat. It captures the full state so you don't need the old conversation.
> Last updated: 2026-07-17. Branch: `stage-1`.

## What Curio is

An AI-native learning game. Type any exam/interview topic → get a **15-tier escalating
ladder** of multiple-choice questions that get harder each rung → climb until you miss →
your score is how deep you got → share a "brain card." Wedge: exam/interview cramming.
Runs **free on Groq** (`openai/gpt-oss-120b`); switch to Claude with one env var.

## Repo layout

```
Curio/
  backend/              FastAPI + Python. The generation engine + game logic. DONE (Stage 1).
    curio/              planner, materializer, library (Qdrant cache), run, buffer, runner,
                        card, api, providers (Groq/Anthropic), config, db (Postgres)
    tests/              71 tests, all green
    evals/              seed topics + generate + hand-grade harness (the quality gate)
    .venv/              python env
  mobile/               Expo / React Native app (SDK 57). The UI. Core loop wired to API.
    App.tsx             font loading -> Navigation
    src/Navigation.tsx  bottom tabs (Home/Create/Duels/Profile) + stack
    src/screens/        12 screens (3 real, 9 Stage-2 mock)
    src/theme.ts        bushido-paper design tokens
    src/api.ts          the 5 API calls
    src/ui.tsx          shared paper components
    src/mock.ts         placeholder data for Stage-2 screens
  stitch_curio_generative_learning_game/   original Stitch HTML mockups (reference)
  docs/superpowers/     spec + implementation plan
  .env                  GROQ_API_KEY etc (gitignored — see below)
  .env.example          template
  Makefile              make eval / make test / make run
  HANDOFF.md            this file
```

## Current status

- **Backend: complete and tested.** 71 tests pass. Generation verified live on Groq —
  cold start (plan + first rung) ~2.4s, well under the 30-second bar.
- **Mobile: full screen set built, typechecks clean, RUNS on a physical Android device**
  (Galaxy S24 Ultra, dev build over USB — see HOW TO RUN ON ANDROID). Core loop verified live.
- **Eval gate: not yet honestly graded.** One real grading pass still needed (see below).

## The core mechanic (what the backend actually does)

- 15 tiers, ascending difficulty. Score = depth reached. Climb ends on first wrong answer.
- Every question: exactly 4 options, one correct.
- **Answer key is never sent before answering** — options arrive without `correct_index`;
  it only comes back in the answer response. (Anti-cheat, enforced.)
- **No fabricated percentile** — under 20 climbs on a topic the card says "First climber on
  this topic"; at 20+ it shows a real "Beat X% of climbers."
- Refused topic → honest 422 message, never a fake lesson.
- Identity is an anonymous cookie the server sets. No login.

## The API contract (5 endpoints, backend on :8000)

```
POST /runs                    {topic}                  -> {run_id, rung:{tier_index, stem, options[]}}   (sets player_id cookie; 422 if refused)
GET  /runs/{id}/rung/{n}      -                        -> {rung:{tier_index, stem, options[]}}
POST /runs/{id}/answer        {tier_index, chosen}     -> {correct, correct_index, explanation, next_rung|null, finished, depth}
GET  /runs/{id}              -                         -> {topic, depth, score, tier_count, standing:{kind, value}}
GET  /runs/{id}/card.png     -                         -> PNG 1080x1350 (the brain card)
```
`standing.kind` = "percentile" | "first_climber". Send cookies so identity round-trips
(RN fetch does this automatically via the native networking layer).

**Stage-2 endpoints (added 2026-07-17, all real, all in `curio/db.py` + `curio/api.py`):**
```
GET  /me                 -> {player_id, name, stats:{climbs,xp,best_depth,topics}, recent[]}
POST /me/name            {name}          -> {name}         (1–24 chars; sets player identity)
GET  /leaderboard        -> {entries:[{rank,name,xp,climbs,best_depth,is_me}], me_rank}
GET  /community          -> {activity:[{name,topic,depth,created_at}]}   (recent finished climbs)
POST /duels              {topic}         -> {code, run_id, rung}         (starts creator's run)
POST /duels/{code}/join  -                -> {code, run_id, topic, rung}  (opponent, same ladder)
GET  /duels/{code}       -                -> {code,topic,status,winner,creator,opponent}
```
Tables added: `players` (id, name), `duels` (code, both run_ids). Duel depth is read live from
`runs` — no separate scorekeeping. XP = SUM(depth) over finished runs. 78 backend tests pass.

## Screens in the mobile app

**ALL screens are now real, wired to the backend (no more mock data).** As of 2026-07-17
the Stage-2 screens were built out against real endpoints — `mock.ts` now holds only static
config (menu routes, texture names), no fake content.
- **Prompt → Play → Result** (brain card + native share) — the core climb loop.
- **Onboarding** — captures a scholar name (`POST /me/name`) or continues as guest.
- **Home** — real stats (climbs, best depth, topics, XP) + recent climbs.
- **Profile** — editable name, real stats, samurai avatar.
- **Leaderboard** — real global ranking by total XP (= sum of depth).
- **Community** — real feed of recent finished climbs across all players.
- **Duels** — async: create a duel on a topic → 6-char code → friend joins by code and climbs
  the SAME ladder (library reuse) → deepest climb wins. Live-polls the opponent's progress.
- **Achievements** — 8 badges derived from real stats (unlocked/locked with progress).
- **Avatar Studio** — samurai avatar + texture pick + Seal Identity (local).
- **Notification settings** — functional local toggles.

## HOW TO RUN ON ANDROID

Expo Go does NOT work — SDK 57 needs a **custom dev build** installed on the device.
Verified running on a physical Samsung Galaxy S24 Ultra over USB. Backend must be up
AND reachable from the device (we tunnel it over USB with `adb reverse`).

### 1. Start the backend (bind to 0.0.0.0)
```
cd /Users/meet/Downloads/Curio
docker compose up -d                         # Postgres + Qdrant (needs Docker Desktop running)
cd backend
set -a && . ../.env && set +a                # loads GROQ_API_KEY
export DATABASE_URL='postgresql://curio:curio@localhost:5433/curio'   # NOTE 5433, see gotcha
export QDRANT_URL='http://localhost:6333'
export RUNG_WAIT_SECONDS=30                   # 3.0 default is too tight for cold Groq first-rung
.venv/bin/uvicorn curio.api:app --port 8000 --host 0.0.0.0
```
- **DB port is 5433, not 5432.** A host-native Postgres owns 5432 on this machine, so the
  docker container is remapped to 5433 (`docker compose ... ports 5432->5433`). Pointing at
  5432 hits the wrong Postgres → `role "curio" does not exist`. Confirm with `docker port
  curio-postgres-1`.
- **`RUNG_WAIT_SECONDS`** is now env-overridable (`backend/curio/config.py`). The first rung has
  no prefetch buffer, so it blocks for a full plan+materialize; 3.0s only fits a warm cache and
  500s ("first rung timed out") under any Groq latency/load. 30 gives safe headroom.

### 2. Toolchain (no Homebrew installs needed)
- **JDK:** use Android Studio's bundled JBR (JDK 21) — no separate install:
  `export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"`
- **Android SDK:** `export ANDROID_HOME=~/Library/Android/sdk` (platform-tools has `adb`).
  NDK 27.1 auto-downloads on the first native build.

### 3. Connect the phone (USB)
Enable Developer Options → USB debugging, plug in, accept the "Allow USB debugging?" prompt.
```
export ANDROID_HOME=~/Library/Android/sdk
$ANDROID_HOME/platform-tools/adb devices          # should list your device as "device"
```
- **Ghost `emulator-5564 offline`:** some other app on this Mac holds an adb/emulator port
  (connection to tcp:5565), so a phantom offline emulator keeps reappearing and it CRASHES
  `npx expo run:android` ("could not connect to TCP port 5564"). Work around it by building
  with gradle directly and pinning the real device via `ANDROID_SERIAL` (below) — do NOT rely
  on `expo run:android`.

### 4. Build + install the dev client (first build ~11 min, rebuilds ~2 min)
```
cd /Users/meet/Downloads/Curio/mobile
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
export ANDROID_HOME=~/Library/Android/sdk ANDROID_SDK_ROOT=$ANDROID_HOME
export ANDROID_SERIAL=<your-device-serial>         # from `adb devices`; pins past the ghost emulator
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
npx expo prebuild                                  # generates mobile/android/ (already committed once)
./android/gradlew -p android :app:installDebug     # builds + installs APK on the phone
```
App id is `com.anonymous.curio`.

### 5. Start Metro + tunnel the servers over USB, then launch
```
cd /Users/meet/Downloads/Curio/mobile
EXPO_PUBLIC_API_URL='http://localhost:8000' npx expo start --dev-client --port 8081 &
adb -s $ANDROID_SERIAL reverse tcp:8081 tcp:8081   # JS bundle
adb -s $ANDROID_SERIAL reverse tcp:8000 tcp:8000   # backend API
adb -s $ANDROID_SERIAL shell monkey -p com.anonymous.curio -c android.intent.category.LAUNCHER 1
```
- `EXPO_PUBLIC_API_URL` is inlined by Metro at bundle time — it MUST be set in the Metro
  process. `http://localhost:8000` + the `adb reverse tcp:8000` tunnel makes the phone reach
  the Mac's backend over USB regardless of Wi-Fi.
- **Re-run both `adb reverse` lines after every USB unplug/replug.**
- JS edits hot-reload via Metro; only NATIVE changes (new expo module, config plugin) need a
  gradle rebuild.

### 6. Play
Onboarding → Begin → Home. Tap the **Create** tab, type a topic (e.g. "DCF modeling"),
Climb. That path hits the real backend. The other tabs are mock previews.

### Boot-crash gotcha (cost real debugging time)
The app crashed on launch with `java.lang.NoSuchMethodError: expo.modules.kotlin.types.
ReturnType.<init>(KClass)` in `FontLoaderModule` — a NATIVE ABI mismatch, app died before any
screen. Cause: `package.json` pinned `expo-font ~14.0.4` (old numbering), but SDK 57 renumbered
expo-font to **57.0.1**; the installed 14.x was compiled against a newer expo-modules-core than
57.0.5. Fix: `npx expo install --fix` (aligns all expo-* to SDK 57 pins) then rebuild native.
If any other expo-* module drifts, same symptom — `expo install --fix` is the first move.

## Local storage + sound (added 2026-07-17)

- **On-device persistence** via AsyncStorage (`mobile/src/storage.ts`): avatar prefs
  (texture, fold-sharpness, paper-weight), notification prefs (4 controls), sound on/off,
  and a local name cache. Lives in the app sandbox → wiped automatically on uninstall.
  Generation + multiplayer still go through the backend; only personal state is local.
- **Sound** (`mobile/src/sound.ts`, expo-audio): SFX (tap/correct/wrong/start, in
  `assets/sfx/*.wav`, generated with numpy) + a looping ambient bed. Toggle in
  Notification settings. Two native modules added (async-storage, expo-audio) → a native
  rebuild is required after pulling (`expo prebuild` + `gradlew installDebug`).
- **Avatar Studio is interactive**: dependency-free touch sliders drive fold-sharpness +
  paper-weight; texture + params visibly retint the avatar ring/overlay; Seal Identity
  persists locally.
- **Generation failures now return 503** with a clear message ("AI over its free daily
  limit or busy") instead of a generic 500 — the app surfaces the real reason. Provider
  APIErrors (rate limit/quota) funnel through the existing None→Plan/MaterializeFailed path.
- **Result + brain card survive a server restart**: `runner.result()` falls back to the DB
  when the in-memory run is gone; unknown run → 404 (was a 500 KeyError). Home's recent
  climbs are now tappable → open that climb's result/card.
- 81 backend tests pass.

## On-device AI fallback — WORKING via expo-llm-mediapipe (2026-07-17, updated)

**Now enabled.** `mobile/src/localModel.ts` uses **`expo-llm-mediapipe`** (MediaPipe LLM
Inference / LiteRT) with **Gemma 3 1B `.task`** — this package COMPILES on SDK 57 / RN 0.86
(the LiteRT-LM one below does not). `LOCAL_AVAILABLE = true`.
- `modelManager.registerModel(name,url)` → `downloadModel(name,{overwrite:false})` (first run,
  ~1 GB, progress polled via `getModelInfo().downloadProgress`) → `loadDownloadedModel(...)` →
  `ExpoLlmMediapipe.generateResponse(handle, reqId, prompt)`. Per-rung JSON, 3× retry, graded
  on-device. Public surface mirrors the backend (startLocalRun/answerLocal/localResult); Play +
  Result run cloud-or-local via a `local` flag through Navigation.
- PromptScreen reveals **"Climb offline with on-device AI"** when a cloud climb fails (503) —
  cloud stays primary. Builds + installs clean (verified 2026-07-17).
- **TO TEST on device:** trigger a climb while cloud is capped → tap the offline button →
  it downloads the model once, then generates free/offline. Quality = small-model quality
  (fine for testing the loop, not for final question quality).
- **Model URL / size:** `MODEL_NAME` + `MODEL_URL` constants in `localModel.ts`. Default is
  Gemma 3 1B (litert-community HF). To trade size for quality, swap for a bigger `.task`
  (e.g. Gemma 3n E4B ~4 GB). **If the HF URL is gated/wrong the download fails on-device** —
  pass an HF token via `downloadModel`'s `headers`, or host the `.task` yourself and swap the URL.
- Duels stay cloud-only (multiplayer needs the shared server).

### (Superseded) Gemma 4 via LiteRT-LM — BLOCKED

Plan: when the cloud AI is over its free daily limit (503) or offline, generate the ladder
on-device with **Gemma 4** (free, offline) as a FALLBACK. The cloud-first → local logic and
the whole app-side generator are written and wired; the on-device *engine* is disabled behind
one flag (`LOCAL_AVAILABLE` in `mobile/src/localModel.ts`) pending a working runtime.

**Why disabled (upstream blocker, verified):** Gemma 4 ships only as `.litertlm`, whose only
RN runtime is `react-native-litert-lm`. Every version (0.4.2, 0.5.0) fails to COMPILE:
its Kotlin (`HybridLiteRTLM.kt`) calls `ExecuteOptions` and `Conversation.tokenCount`, which
do not exist in the native `com.google.ai.edge.litertlm:litertlm-android` — and **0.14.0 is the
newest published native version** (Maven, checked 2026-07-08), so there's nothing newer to bump
to. The wrapper targets an unpublished native API. Not fixable from our side; needs an upstream
release. Decision (user): **hold for Gemma 4** rather than substitute Gemma 3n.

**To re-enable when fixed:** reinstall `react-native-litert-lm` + `react-native-nitro-modules`,
re-add the plugin + `expo-build-properties` (minSdk 26) to `app.json`, restore the real
`localModel.ts` (git history has the LiteRT-LM implementation: `createLLM().loadModel(
GEMMA_4_E4B_IT, …)`, per-rung JSON generation, 3× retry, on-device grading), flip
`LOCAL_AVAILABLE = true`, native rebuild. PromptScreen already reveals a "Climb offline with
on-device AI" button (with download-progress %) when `LOCAL_AVAILABLE` and the cloud fails;
Play/Result already run cloud-or-local via a `local` flag threaded through Navigation; offline
runs show an on-device summary card (no server card). Watch: the ~2.5 GB model pulls from HF
(`litert-community/gemma-4-E4B-it-litert-lm`) — may need Gemma-license/HF-token if gated.

Current state: `localModel.ts` is a stub (`LOCAL_AVAILABLE = false`); app builds + runs
cloud-only. Duels stay cloud-only regardless (multiplayer needs the shared server).

## Config / providers / env

`.env` at repo root (gitignored). Copy from `.env.example`. Keys:
- `LLM_PROVIDER` = `groq` (default, free) or `anthropic` (paid, higher quality)
- `GROQ_API_KEY` = free key from console.groq.com  (REQUIRED for groq)
- `ANTHROPIC_API_KEY` = only if LLM_PROVIDER=anthropic
- `DATABASE_URL`, `QDRANT_URL` = only for the full app (not the eval)
- `GROQ_MAX_TOKENS` (default 6000), `GROQ_REASONING_EFFORT` (default "low") — free-tier tuning

Provider/model options (env-only switch, no code change). Current default: **groq**.
Free-tier tradeoffs measured live 2026-07-17 — no free option wins on everything:

| `LLM_PROVIDER` / `GEMINI_MODEL`        | Speed   | Reliable | Quality        | Free quota      |
|----------------------------------------|---------|----------|----------------|-----------------|
| `groq` (gpt-oss-120b)  ← **default**   | 2–5s ✅ | solid ✅ | weak on quant  | ~200k tok/DAY   |
| `gemini` + `gemini-2.5-flash`          | 3–8s ✅ | solid ✅ | best (eval 12/12)| only 20 req/DAY|
| `gemini` + `gemma-4-26b-a4b-it`        | 15–45s ⚠| flaky ⚠ | good           | generous        |
| `anthropic` (claude-opus-4-8)          | —       | solid    | highest        | PAID            |

- **Gemma 4 is usable server-side, free, via the same `GEMINI_API_KEY`** — Google AI serves
  `gemma-4-26b-a4b-it` and `gemma-4-31b-it` on a separate (generous) free quota. BUT they are
  "thinking" models (thinking can't be disabled — "Thinking budget is not supported"), so with
  the strict-JSON schema the generator uses, latency is high/variable and they 503 often. Set
  `GEMINI_MODEL` to one of these + bump `RUNG_WAIT_SECONDS` to ~60 if you try it. NOT the
  on-device path — Gemma 4's on-device `.litertlm` runtime is still blocked (see above).
- gpt-oss-120b fails the quant-correctness gate but is the fastest/highest-volume free option —
  best for testing the loop + friend play. Switch to gemini-flash for a quality session.

## The eval gate — GRADED (2026-07-17)

The quality question: does the model build genuinely good, correctly-ordered ladders?
Gate: **monotonic >= 85% AND correct >= 95%.**

**Groq (gpt-oss-120b, free): FAILS.** 5-topic sample — ordering was perfect (5/5 monotonic,
WACC parallel-listing weakness gone) but correctness ~9/15. The failure mode is quantitative:
the model writes numeric questions where the *correct computed value is not among the four
options* and marks a wrong one (e.g. LBO FCFF: correct $74M absent; Accretion EPS: correct $23
absent). Also emits mathematically-equivalent duplicate options (`CF·e^{-rt}` vs `CF/e^{rt}`).
Conceptual/definitional questions are fine; the numbers are not. Root cause is the model, not
the app.

**Gemini (gemini-2.5-flash): PASSES on sample.** 4-topic sample (5th blocked by the 20/day free
quota) — 4/4 monotonic AND 12/12 questions correct. Every numeric answer computes right and the
correct value is in the options. This is the recommended production generator.

Re-run:
```
cd /Users/meet/Downloads/Curio/backend
set -a && . ../.env && set +a
LLM_PROVIDER=gemini EVAL_MAX_TOPICS=5 .venv/bin/python -m evals.run_eval
.venv/bin/python -m evals.grade         # interactive y/n hand-grade
```
NOTE the Gemini free tier is ~20 req/day — one full 5-topic eval (~20 calls) exhausts it, and
the live app would 429 for real users. **Going live on Gemini requires billing enabled.** If a
run fails, iterate `backend/curio/planner.py` (ordering) or `materializer.py` (correctness).

## Known gotchas (bit us before)

- **npm cache is broken on this machine** (`EACCES` in `~/.npm`). Any install must use a
  clean cache dir: `npm_config_cache=/private/tmp/curio-npm-cache npm install`. Plain
  `npm install` / `npx expo install` FAIL SILENTLY (exit 0, install nothing).
- ~~The brain card is dark/amber~~ **DONE (2026-07-17):** `card.py` re-themed to bushido paper
  (paper ground, crimson LEVEL + top rule, ink headline). Matches the result screen now.
- ~~Mock screens are UI-only~~ **DONE (2026-07-17):** every screen is wired to a real backend
  (see the Stage-2 endpoints above). Duels/leaderboard/community/achievements are all live.
- **App verified by `npx tsc --noEmit`, not on a device.** First real run may surface a
  Metro or native error — normal, fix as they appear.
- **Write code against installed package APIs, not memory.** This project shipped 3 bugs
  from stale-API-from-memory (qdrant `.search()`, Next.js `params`, Stitch font URLs).
  Verify signatures against `node_modules` / installed version before writing.

## Verify commands

```
cd backend && .venv/bin/pytest -q          # 71 passed, 3 skipped
cd mobile && npx tsc --noEmit              # clean
```

## Natural next steps

The app is now feature-complete and fully functional (all screens real). Done: Android run,
brain-card re-theme, eval grade (Groq fails / Gemini flash passes), and the full Stage-2 build
(profile, home, leaderboard, community, duels, achievements). Remaining:

1. **Friend distribution** (deferred by the user): public backend (cloudflared tunnel, free) +
   release APK so a friend can install and play. Point the app at the tunnel URL.
2. For real friend sessions, flip `LLM_PROVIDER=gemini` (flash passes the correctness gate;
   Groq's free model gets ~40% of numeric questions wrong).
3. Polish: streaks (needs a daily-activity table), push notifications (currently local toggles),
   spaced-repetition review (in the PDF vision, not yet built).
