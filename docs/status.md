# Status: what works, what is stubbed, what is fragile, what it costs

Updated 2026-12-02 (Milestones 1 and 3 complete; Milestone 2 blocked on Higgsfield credits).

## Works (verified by running it)

- `npm run demo -w worker -- --voice kokoro` produces `final.mp4`: 1080x1920, 30 fps, H.264 + AAC, 32.6 s, from the hard-coded shot list. 118 s wall time on an RTX 3070 Ti PC with software (SwiftShader) GL. $0.
- Kokoro voice (free, local) with word and viseme timestamps → captions and mouth sync.
- Low-poly renderer: parametric characters (skin, hair x7, tops x6, hats x4, glasses, proportions), 7 sets, 14 animations, 6 camera moves, word-by-word captions with highlight, hook overlay.
- Audio assembly: voice lines at absolute times, SFX cues, music loop ducked under voice, limiter.
- **Create flow in the UI (Milestone 3):** Styles → demo profile → Create → topic → Claude writes a script → Claude stages a shot list (validated, one repair pass) → Render → preview + download. Verified end to end on 2026-12-02: 8-scene, 30.9 s video with three new characters, total $0.24 ($0.15 Claude, $0.09 ElevenLabs), 135 s render, uploaded to Supabase Storage and served by signed URL.
- **Character catalogue:** characters table, one local low-poly snapshot per character (~3 s, $0), design from a text description (Claude, ~$0.01–0.03), edit by chat (Claude, ~$0.01–0.02, verified: 'yellow headwrap, green dress' applied and re-rendered), import from a project's script, cast picker in Create (pinned cast goes to the script step verbatim), cast strip on the project page. New characters a script invents are auto-added with snapshots.
- **Voices:** ElevenLabs on the Starter plan with eleven_v3 (timestamps verified). Style profiles can pin cast voices by rule (`audio.voiceRules`); the patois demo pins Denzel (kid) and Nicole (grandma), both Jamaican library voices. Verified in a re-render.
- Database (Supabase Postgres, Drizzle, SQL migrations), job queue (pg-boss), object storage (Supabase Storage), cost events, spend caps with queue pause/resume, versions with restore, live job progress.
- Tests (35): shot-list schema, timing, capabilities, renderer contract (fake + real headless render), alignment, spend caps, memory queue, job runner (done/failed/paused_cap/render).

## Fact videos (cinematic renderer, added 2026-12-03)

- `npm run facts -w worker -- --topic "..." [--images placeholder]`, or the web flow with a profile made by **Styles → Create fact-video profile**.
- Script: one narrator, ~145 words for ~58 s, then a separate fact-check pass that flags shaky claims and forces a rewrite (`worker/src/story/facts.ts`).
- Shot list: one scene per sentence, 1–3 shots per scene timed by word index, stills reused across shots, maps (flat or globe, Natural Earth 1:50m borders via `world-atlas`) and title cards; validated with one repair pass that names unknown countries.
- Renderer (`worker/src/render/cinematic/`): 2D canvas in headless Chromium (no WebGL); Ken Burns moves, 7% zoom punch on every cut, callouts pinned in image space so they track the camera, one-word captions, vignette.
- **AI stills are not verified yet**: the Higgsfield account has no credits (2026-12-03: `bytedance/seedream/v5.0/pro/text-to-image` answers "Not enough credits"; the v4 id answers 404). Listed price $0.054/image, so ~$0.55 of images per video. Until credits are added set the profile's `cinematic.images` to `"placeholder"`. `npx tsx src/cli/hf-still-test.ts <model> <outDir>` (in worker/) makes one paid test image.
- **AI clips (default in the facts profile, `cinematic.video: "higgsfield"`)**: each still is animated into a 5 s clip with `kling-video/v2.5-turbo/standard/image-to-video` (inputs `prompt`, `image_url`, `duration` 5|10, `negative_prompt`; output `video.url`, per docs.higgsfield.ai). The shot list writes a `motion` line per image. Shots that reuse a still play different moments of its clip (back and forth if they run past its end). Clip frames are extracted once to JPEGs and drawn under the callouts and captions. Estimated ~$0.16 per clip at the Kling 2.5 rate, so ~$1.60 of clips + ~$0.55 of stills per 10-image video; the price is not confirmed on the dashboard. Not run against the real API yet (no credits); tested with local ffmpeg stand-ins.
- Callouts are located on the still, which is the clip's first frame; if the clip moves the object a lot, a label can drift off it later in the clip.
- Callout points come from Claude vision on each generated image (cached next to the image); with placeholder images the shot list's guessed x/y are used.
- Maps show today's borders; a historical empire is drawn as the modern countries it covered.
- **Map style (free, added 2026-12-03)**: `mapFactsStyleProfile` / `--style maps`, narrated by ElevenLabs "George" (British, pinned by a voice rule). Shots alternate between maps (camera flies continent → region → city, zoom up to 40, animated route lines) and full-screen drawn scenes (`kind: "art"`, at least ~40% of shots); the builder rejects too few shots, near-identical map shots in a row, 3 maps in a row and scenes used more than twice, with two repair passes. Big numbers go in headlines (no title cards). terrain texture drawn in code (no satellite imagery; a NASA Blue Marble basemap is a possible later upgrade), spaced place labels, headline + badge, step tiles, and Claude-drawn SVG icons and cards (`worker/src/story/art.ts`; sanitised: no scripts, links or embedded images; a piece that fails twice stops the run rather than being skipped).
- **Voice takes**: lines are voiced as one take per run of same-speaker lines and cut at the word gaps (`worker/src/pipeline/voice-takes.ts`), fixing the voice changing between lines. If the provider's words don't line up with the lines, it falls back to per-line voicing and adds a render warning.
- **Finished videos**: the facts CLI copies `final.mp4` to `worker/out/videos/<title>-<time>.mp4`. Earlier confusion came from the run folder's silent `video.mp4` and per-scene clips.

## Stubbed or not built yet

| Item | State |
|---|---|
| Generative renderer (Higgsfield) | Interface, status and cost estimate only. `renderScene` throws "not implemented (Milestone 2)". SDK installed and credentials wired; the Seedance 2.5 test request was rejected with **"Not enough credits"**, so no generation has been verified yet. |
| ElevenLabs voice | **Works.** Demo rendered with `eleven_multilingual_v2` + timestamps: 27.6 s video, 359 characters billed, $0.079 at list price, 89 s wall time. Voice picked by traits from the account's stock voices; no Caribbean-accent stock voice was found, so accent matching is approximate. |
| "Change this" free-text edits, re-render of changed scenes only, version compare view | Milestone 4. Versions and restore exist; scene fingerprints exist but partial re-render is not wired. |
| Reference analysis, style extraction, upload | Milestone 5. Profiles are hand-edited JSON; a reference URL can be attached for side-by-side preview. |
| Batch production, retry, bulk download | Milestone 6. The queue page is read-only. |
| Animal / non-humanoid characters | The low-poly rig is humanoid only; a "parrot" character renders as a small green person. |
| Trend explorer | Not started. Milestone 7. |
| Sound library | **Synthesized placeholders** made with ffmpeg generators, not licensed recordings. Same file names can be replaced with licensed assets. |

## Fragile

- **Node 20.12.1 on this machine** is below the floor of several current packages (vitest 5, execa 10). Pinned vitest 3 and execa 9. Upgrade to Node 22 LTS when convenient.
- **`npm install` needs `--ignore-scripts`** because `@met4citizen/headtts` runs a Unix `mkdir -p -m` postinstall. The README covers it.
- **Kokoro is English-only.** Patois text is spoken with an English accent and some words are mispronounced. ElevenLabs with a Caribbean-accented stock voice is the real path for this niche.
- **Software GL.** Headless Chromium uses SwiftShader (~100 ms per 1080x1920 frame). Fine for 30–60 s videos; a GPU-backed Chromium or lower internal resolution would cut render time 3–5x.
- **Caption font** is Impact/Arial Black from the OS. The Docker image will need the font installed.
- **Mouth sync from ElevenLabs** uses a vowel/consonant heuristic on character timings (Kokoro supplies true visemes).
- **Web ↔ worker env.** Both read the repo-root `.env` / `.env.local`; restart both after changing keys. `npm run migrate -w @svm/db` must run once per database.
- **Snapshot framing** is a fixed medium close-up on a living-room set; very tall hats can clip at the top.
- **Job retries.** pg-boss retryLimit is 0; a crashed worker leaves the job `running` until expireInSeconds (1 h). Milestone 6 adds retry.
- **OneDrive folder.** `node_modules` inside a synced folder causes EPERM warnings during install and slows everything. Moving the repo out of OneDrive is recommended.

## Cost per finished video (measured and estimated)

| Path | Voice | Render | LLM | Total |
|---|---|---|---|---|
| Renderer A + Kokoro (measured) | $0 | $0 (2 min CPU) | n/a yet | **$0.00** |
| Renderer A + ElevenLabs (measured, 359 chars) | $0.079 | $0 | n/a | **$0.08** |
| Full UI flow, Renderer A + ElevenLabs (measured, 8 scenes, 30.9 s) | $0.090 | $0 | $0.148 (script $0.052 + shot list $0.096) | **$0.24** |
| Renderer B Kling 2.5 (estimate, 33 s) | as above | $1.04 + character sheets | as above | **≈ $1.20–1.60** |
| Renderer B Seedance 2.5 (estimate) | as above | $3.88 | as above | **≈ $4–4.50** |

Running costs: ElevenLabs Starter $5/mo (≈60 videos) or Creator $22/mo; Higgsfield pay-as-you-go top-ups; Anthropic pay-as-you-go ($5–20/mo at MVP volume); Supabase free tier then $25/mo; Vercel Hobby $0; worker on your PC $0 (hosted: $7–25/mo).
