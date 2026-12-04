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

## Fact videos ("Did you know…", cinematic renderer)

```bash
npm run facts -w worker -- --style maps --topic "how the British Empire grew"  # free: maps, place names and Claude-drawn icons (no image credits)
npm run facts -w worker -- --topic "why clouds float" --images placeholder   # free placeholder cards instead of AI images
npm run facts -w worker -- --topic "the British Empire at its largest"       # AI stills animated into Kling clips (needs Higgsfield credits)
npm run facts -w worker -- --topic "..." --video none                       # AI stills with camera moves only (cheaper)
npm run facts -w worker -- --from worker/out/facts-<time>                    # re-render an earlier script and shot list (add --new-shots for a fresh shot list)
```

One narrator, a fact-checked script, and a new shot every ~2 s. Shots are AI stills turned into short AI video clips (Higgsfield Kling image-to-video, so things move inside the shot), real world maps (Natural Earth borders, countries filled in one by one), or big title cards, with "NO GLASS"-style callouts on a pointer line and one-word captions. In the web app, **Styles → Create fact-video profile** makes a style that routes ideas, script and shot list through `worker/src/story/facts.ts`. Set the profile's `cinematic.images` to `"placeholder"` to test without image credits. Code: `worker/src/render/cinematic/`.

**Where the finished video is:** every CLI run copies the finished video (voice, music and captions mixed in) to `worker/out/videos/<title>-<time>.mp4` and prints that path. The `worker/out/facts-<time>/` folder keeps the working pieces: `video.mp4` is the silent picture track, `scenes/` the per-sentence clips, and the voice folder the per-line audio cut from one take. Only the file in `out/videos/` (also `final.mp4` in the run folder) is the complete video.

**Map style (`--style maps`, or Styles → Create map-facts profile):** narrated in a British voice (ElevenLabs "George"); the story cuts between a terrain world map that flies from place to place (with animated route lines) and full-screen scenes drawn by Claude, with spaced place names, a big headline with a badge, numbered step tiles, and small icons and picture cards drawn by Claude as SVG (`worker/src/story/art.ts`). It costs only Claude and the voice.

**Voice:** each narrator's whole script is voiced as one take and cut back into lines at the pauses between them (`worker/src/pipeline/voice-takes.ts`), so the voice no longer changes from sentence to sentence. Dialogue is grouped the same way per run of lines by one speaker.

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
