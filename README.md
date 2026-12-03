# SlopVideoMaxxing

AI trend video studio: mass-produce short vertical videos (Reels, TikTok, Shorts) in the style of trending formats. Status: **Milestone 1 (engine) in progress**. See `docs/plan-mvp.md` for the plan and `docs/status.md` for what is stubbed, fragile, and what each video costs.

## Layout

```
web/             Next.js 16 app (UI, server actions). Deploys to Vercel.
worker/          Long-running worker: queue consumer, LLM story steps, voices, renderers, ffmpeg, uploads.
packages/engine  Shared schemas (ShotList, StyleProfile), provider interfaces, timing, cost tracking.
packages/db      Drizzle schema + SQL migrations, pg-boss queue wrapper, Supabase Storage, data access.
docs/            Plan, research, status.
```

## Setup (Windows, macOS or Linux)

Requirements: Node 20.12+ (Node 22 recommended), ffmpeg, Chromium via Playwright.

```bash
npm install --ignore-scripts          # scripts skipped: one dependency's postinstall is Unix-only
mkdir -p node_modules/@huggingface/transformers/.cache
npx playwright install chromium
cp .env.example .env                  # fill in what you have; everything is optional except SITE_ACCESS_KEY + DB
npm run sfx -w worker                 # generates the placeholder sound library (synthesized, not licensed)
```

ffmpeg on Windows: `winget install Gyan.FFmpeg`. The worker finds it on PATH, via `FFMPEG_PATH`, or at the winget install location.

## Run the app (database, worker, web)

```bash
npm run migrate -w @svm/db     # applies packages/db/migrations to DATABASE_URL (Supabase Postgres)
npm run worker                 # long-running job consumer: voices, renders, uploads (keep it open)
npm run dev                    # Next.js at http://localhost:3000, log in with SITE_ACCESS_KEY
```

Flow in the browser: Styles → "Create demo profile" → Create → topic → script → shot list (both editable) → Render → preview and download. Jobs run in the worker through pg-boss (Postgres); the web app only enqueues and polls. Finished MP4s live in the private Supabase Storage bucket `svm` and are served through one-hour signed URLs.

## Render the demo video (no keys needed)

```bash
npm run demo -w worker -- --voice kokoro       # free local voice, English only, downloads ~330 MB once
npm run demo -w worker -- --voice elevenlabs   # needs ELEVENLABS_API_KEY
npm run demo -w worker                         # auto: ElevenLabs if configured, else Kokoro (and says so)
```

Output lands in `worker/out/demo-<voice>-<timestamp>/final.mp4` with `report.json` (cost, providers, warnings) and `timed-shotlist.json`.

## Tests

```bash
npm test                     # engine schema/timing/caps/contract tests + worker unit tests
npm run typecheck
```

The low-poly renderer has a real contract test that renders one scene in headless Chromium (`worker/src/render/lowpoly/renderer.test.ts`).

## Environment variables

See `.env.example`. A missing key disables the feature and the UI/CLI prints the reason. Nothing falls back silently; when the free voice is used because ElevenLabs is unconfigured, the render report records it.

| Variable | Needed for |
|---|---|
| `SITE_ACCESS_KEY` | web login (existing) |
| `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | database, job queue, object storage |
| `ELEVENLABS_API_KEY` | ElevenLabs voice (default when present) |
| `HIGGSFIELD_KEY_ID`, `HIGGSFIELD_KEY_SECRET` | generative renderer |
| `ANTHROPIC_API_KEY` | scripts, shot lists, edits, reference analysis |
| `YOUTUBE_API_KEY`, `ENSEMBLEDATA_TOKEN` | trend explorer sources |
| `SPEND_CAP_PER_VIDEO_USD`, `SPEND_CAP_PER_DAY_USD` | spend caps; the queue pauses when hit |
| `ALLOW_URL_DOWNLOAD` | opt-in yt-dlp download of pasted reference URLs |

## How to add a renderer

1. Implement `Renderer` from `@svm/engine` (`status`, `estimateCostUsd`, `renderScene`). Input is a scene plus its `SceneTiming` (voice audio paths, word and viseme timings) and the `StyleProfile`; output is a video-only clip of exactly `timing.durationS` seconds at 1080x1920 30 fps.
2. Register it in `worker/src/render/index.ts` and add its id to `RendererId` in `packages/engine/src/schema/style-profile.ts`.
3. Add a test file that calls `rendererContract("MyRenderer", () => new MyRenderer(), { workDir })` from `@svm/engine/testing`.

Assembly (voice, SFX, music, captions timing) is shared, so a renderer only draws pictures.

## How to add a voice provider

Implement `VoiceProvider` (`status`, `listVoices`, `pickVoice(traits)`, `synthesize`). `synthesize` must return word timings relative to the audio start; visemes are optional (a heuristic from words is used otherwise). Register in `worker/src/providers/voice/index.ts` and add the id to `VoiceSpec.provider`. Record cost with `cost.record(...)` and call `cost.assertCanSpend(estimate)` before any paid call.

## How to add a video-model provider (generative renderer)

Implement `VideoModelProvider` (`generateImage`, `generateVideo`, `pricePerSecondUsd`). The generative renderer builds prompts from the shot list and calls the provider per scene; it never touches HTTP itself.

## How to add a trend source

Implement `TrendSource` (`search(query)`, optional `resolveUrl`). Register it in the web app's trend source list. Sources that scrape a platform must be opt-in behind a setting.
