# Handoff: SlopVideoMaxxing (written 2026-12-02)

Read all of this before changing anything. Sections 1–3 are the things most likely to waste your time if you miss them.

**Other docs:**
- `README.md`: setup.
- `docs/status.md`: what works, costs, fragile areas.
- `docs/plan-mvp.md`: milestones.
- `docs/research-reference-accounts.md`: the accounts being imitated.
- `docs/research-virality.md`: what makes these videos go viral, ending in a 20-rule checklist.
- `web/AGENTS.md`: Next.js 16 warning.

---

## 1. What this is and what "good" means

An "AI trend video studio" that mass-produces 25–70 s vertical (1080×1920, 30 fps) comedy shorts for TikTok, Reels and Shorts, in the style of trending "brainrot" formats.

**Two style profiles exist in the database:**
- **"Patois baby story (low-poly)"**: Jamaican-patois baby POV family stories. References: @fr4meverse_, @lil_teddy_stories, @yuhmadafindout.
- **"RaketSack-style escalation skits (low-poly, Indian-English)"**: blocky Roblox-like characters, exponential escalation with x2/x4/x8 counters, catchphrase outbursts ("AIYOO", "BOMBACLAT"), anticlimactic twist.

**The user's bar is "viral-capable, consistently."** On 2026-12-02 they rejected the latest video, "Nigar vs Hardik: The Study Arc", for these reasons:
- the shots were very bad compared with their examples
- the pacing was far too slow
- there weren't enough interesting things on screen
- there was no storytelling
- the 3D characters were terrible and too simple

Measured problems with that render (render id `c1417bc6…`):
- 65 s long, but only 8 scenes of 4.5–16 s each.
- Every scene is one camera move.
- The camera stays on the scene's target while other characters talk. Mummy speaks off-screen.
- Characters have cube heads, painted faces and a single-line mouth.
- 16 SFX in 65 s.
- Nigar's hair (spiky, volume 1.4) floats above his head with a visible gap. It is probably from commit `9d49c82`, not verified.
- The "x8" counter label is drawn over the character's hair.

**The research says the method is fine but the execution isn't.** The reference accounts appear to use the same approach: Claude writing three.js/Remotion code. See `docs/research-virality.md` §E for the target rules:
- 35–50 s long.
- A new shot every 2 s or less, and a cut on every sentence and change of speaker.
- No static frames.
- At least 3 escalation steps.
- A visual punch every 3–5 s.
- At least 1 SFX per shot.
- Expressive faces with mouth shapes synced to speech.
- At least 3 locations.
- A twist that calls back to the hook.

**Still open:** the user's own example videos have not been found. They are not in this repo, the database or Supabase Storage, and are probably on the user's Windows PC. Ask for them before redesigning the format.

## 2. Critical: two machines, and this checkout is older than the code that made the last videos

- The project was built on the user's **Windows PC**, at `C:\Users\…\OneDrive\Desktop\SlopAI\SlopVideoMaxxing`, which has an RTX 3070 Ti. This **Mac** checkout was set up on 2026-12-02. Both use the **same Supabase database, queue and storage**.
- GitHub (`origin`, `github.com/gmxcyclone/SlopVideoMaxxing`): branch `v0` is the working branch, and `main` holds only the old login-page skeleton. The local `v0` matches `origin/v0` exactly.
- **The Windows PC has code that was never pushed.** Evidence from the database:
  - Yesterday's shot lists use a scene field `labelText` (the on-screen "STUDY MODE", "x2", "x8" counters).
  - They use placements with `visible: true/false`.
  - They use animations `study`, `dance` and `appear`.
  - The RaketSack profile names a music track `tiki_tiki_slowed_reverb`.

  **None of these exist in this checkout.** The `AnimId` enum here has only 14 animations, there is no `labelText` or `visible`, and the only music asset is `loop_calypso_01`.
- **Consequence:** in this checkout, the "Nigar vs Hardik" shot list fails `ShotList` validation (bad `anim` values). Zod also silently drops `labelText` and `visible`. Re-rendering it from the Mac worker fails. The other two projects' shot lists still parse.
- The two most recent commits (`1520d34 Create voice-actions.ts`, `d2f8f1a Create voice-picker.tsx`) were uploaded one file at a time through the GitHub web UI. **Nothing imports them.** That's further evidence of a partial upload.
- **Before making renderer or schema changes, get the Windows changes committed and pushed,** or confirm with the user that they are abandoned. Otherwise the two copies will drift further apart.
- **Shared-queue hazard:** if workers run on both machines, they compete for the same pg-boss jobs, possibly with different code. Also, at startup `recoverOrphanedJobs()` resets every job marked `running` back to `queued`. Starting a worker on one machine while the other is mid-render causes duplicate work. Run only one worker at a time.

## 3. Running it on this Mac (done and verified 2026-12-02)

**Tools:**
- Node v26.8.2 (the repo requires ≥ 20.12).
- npm 11.
- ffmpeg 9.1, installed with Homebrew.
- Playwright headless Chromium (chrome-headless-shell), installed with `npx playwright install chromium`.

**Setup steps already done:**
1. `npm install --ignore-scripts`. Scripts must be skipped because `@met4citizen/headtts`'s postinstall is Unix-unfriendly.
2. `mkdir -p node_modules/@huggingface/transformers/.cache`
3. `npm run sfx -w worker`. This generates the placeholder SFX and music in `worker/assets`. It rewrote three committed WAVs (`drumroll`, `gasp`, `whoosh`) because ffmpeg 9.1 produces slightly different files. The regenerated files are committed (`27ecc45`). If the Windows PC also changed them, take either version when merging.

**`.env` at the repo root:**
- Git ignores it, and only the user's account can read it (mode 600).
- It holds `SITE_ACCESS_KEY`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY` and `ELEVENLABS_API_KEY`.
- Never print or commit its values.
- **The database password contains URL-special characters, so it is percent-encoded inside `DATABASE_URL`.** Edit carefully.
- **`DATABASE_URL` must use the session pooler host `aws-1-us-west-2.pooler.supabase.com:5432`,** with user `postgres.<project-ref>`. The `aws-0-…` host returns "tenant/user not found", and the direct `db.<ref>.supabase.co` host is IPv6-only.
- The publishable/anon key is not used anywhere.

**Commands:**
- `npm run migrate -w @svm/db`: applies `packages/db/migrations/*.sql`. The database is already fully migrated.
- `npm run worker`: the long-running queue consumer. It prints a capability list, then "listening for jobs: …".
- `npm run dev`: the web app at http://localhost:3000. Log in with `SITE_ACCESS_KEY`.
- `npm test` (32 tests: 20 engine, 12 worker) and `npm run typecheck`. Both passed on 2026-12-02. `@svm/db` has a separate test (`npm run test -w @svm/db`).
- `npm run demo -w worker -- --voice kokoro`: renders the hard-coded demo shot list with no database or keys. Output goes to `worker/out/`.

**Restart both the web app and the worker after changing `.env`.**

## 4. Architecture

npm workspaces monorepo, TypeScript and ESM. `tsx` runs the worker and db scripts directly; there is no build step.

```
web/                Next.js 16.4 (App Router, Turbopack, cacheComponents, React 19.3, Tailwind 4). UI + server actions. Only enqueues jobs and polls.
worker/             Long-running job consumer: LLM story steps, voices, renderers, ffmpeg assembly, uploads.
packages/engine     Zod schemas (ShotList, StyleProfile), provider interfaces, timing, cost/spend caps, capabilities, fixtures.
packages/db         Drizzle schema + SQL migrations, pg-boss queue wrapper, Supabase Storage BlobStore, data-access functions (repo.ts), env loader.
```

**Data flow for one video:**

```
Create wizard (web) ─► createProject ─► job generate_script ─► version{script}
   (optional generate_ideas first; optional pinned cast from the character catalogue)
Project page ─► requestShotlist ─► job generate_shotlist ─► version{shotlist}  (script and shot list both editable; every save = new version)
Project page ─► requestRender ─► renders row + job render_video
   worker: renderVideo()  1. voice per line (ElevenLabs or Kokoro) with word/viseme timings
                          2. scene timing: lines play back to back (+pauseAfterS), scene ends at last line + padS
                          3. renderer.renderScene() per scene → clip
                          4. assembleVideo(): concat clips, place voice + SFX at absolute times, music ducked, AAC
          upload to Supabase Storage  renders/<projectId>/<renderId>.mp4  → web plays it via /api/renders/<id> (same-origin Range proxy)
```

**Job types** (`packages/db/src/queue.ts`):
- The types are `generate_ideas`, `generate_script`, `generate_shotlist`, `render_video`, `design_character`, `edit_character` and `snapshot_character`.
- `render_video` and `snapshot_character` run one at a time; the others run two at a time.
- pg-boss lives in the `pgboss` schema, with `retryLimit` 0 and a 1 h expiry.
- Our own `jobs` table tracks status, progress, message, result and cost. The web app polls it.
- All side effects are injected through `JobDeps` (`worker/src/jobs/handlers.ts`) so the handlers can be unit-tested with fakes (`handlers.test.ts`, `MemoryQueue`). `worker/src/main.ts` wires in the real implementations.

**Spend caps:**
- `CostTracker` (`packages/engine/src/cost.ts`) runs `assertCanSpend` before each paid call.
- Caps come from the `settings` table (key `spend`, editable on the Settings page), falling back to the `SPEND_CAP_*` env vars ($5 per video, $25 per day).
- Hitting a cap throws `SpendCapError`. The queue then pauses (settings key `queue`) and is resumed from the Settings page.
- Costs go to `cost_events` and roll up to `projects.cost_usd` and `renders.cost_usd`.

**Capabilities:**
- Computed from the environment in `packages/engine/src/capabilities.ts`.
- Shown on the home page and printed by the worker.
- A missing key disables the feature and the UI shows the reason. **Nothing falls back silently.** The one exception is the ElevenLabs→Kokoro fallback, which is recorded on the render. Keep this rule.

## 5. Key files (where to make the changes the user wants)

| Area | File | Notes |
|---|---|---|
| Shot-list contract | `packages/engine/src/schema/shotlist.ts` | `ShotList` → `Scene` → `camera` (one `CameraSpec` per scene), `placements`, `actions` (`AnimId` enum), `lines`, `sfx` (`SfxId` enum), `overlayText`, `padS`. Also `CharacterLook` (age, skin, 17 hair styles + `volume`, top, hat, glasses, `build`) and `CaptionStyle`. `superRefine` checks every speaker, action and camera target is placed in the scene. **A scene has no shots inside it, so the camera can't cut within a scene.** |
| Style profile | `packages/engine/src/schema/style-profile.ts` | Free-text fields (structure, visual, animation) are pasted into prompts. `audio.voiceRules` pin ElevenLabs voices by age/gender/id. Profiles are edited as JSON at `/profiles/[id]`. |
| Story prompts | `worker/src/story/prompts.ts` | `profileBrief()`, `ORIGINALITY_RULES` (new names, no real people or brands, family-safe), `CHARACTER_SCHEMA`, `SHOTLIST_SCHEMA`. **`SHOTLIST_SCHEMA` currently asks for "4–8 scenes total" and assumes "about 2.6 words per second".** That instruction is the direct cause of the slow pacing. The music track is hard-coded to `loop_calypso_01`. |
| Story steps | `worker/src/story/generate.ts` | `generateIdeas`, `generateScript` (≈ 2.4 words per second of target length; pinned cast merged back verbatim), `generateShotList` (Zod validation + one repair pass). Staging instructions are in the user message: 1–3 actions and 1–2 SFX per scene, push-in for the narrator, static for replies. |
| Characters (LLM) | `worker/src/story/characters.ts` | Design from a description or edit by chat. The renderer is humanoid only (a "parrot" becomes a green child). |
| LLM | `worker/src/providers/llm/anthropic.ts` | Model `ANTHROPIC_MODEL`, default `claude-sonnet-5`. 120 s timeout, 2 retries. `completeJson` makes one JSON-repair round-trip. Image input is supported (for future reference analysis). |
| Render orchestration | `worker/src/pipeline/render-video.ts` | Voice → timing → clips → assembly. `castVoiceFor()` applies profile voice rules. Writes `report.json` and `timed-shotlist.json` to `worker/out/jobs/<renderId>/`. Supports `existingClips` (partial re-render), but nothing uses it yet. |
| Timing | `packages/engine/src/timing.ts` | Lines are strictly sequential, never overlapping. 0.15 s lead-in. Scene minimum is 1.5 s, snapped to the frame grid. |
| Low-poly renderer (Node side) | `worker/src/render/lowpoly/renderer.ts` | Headless Chromium (SwiftShader software GL). Loads `page/index.html`. For each frame it calls `window.svm.frame(t)` and receives a JPEG data URL, which is piped into ffmpeg (libx264 crf 18, veryfast). Deterministic, frame by frame. Also does `renderSnapshot()` for the character catalogue (540×960 JPEG). |
| Low-poly renderer (scene) | `worker/src/render/lowpoly/page/scene.js` (925 lines, plain JS, three.js) | `buildSet` (7 sets: kitchen, bedroom, living_room, church, barbershop, yard, classroom), `buildCharacter` (box/sphere primitives, flat Lambert shading, painted face), animation (`DEFAULT_DUR`, `applyIdle`, `applyAction`, `applyEmotion`), `mouthOpen` (visemes or a word-envelope fallback), `placeCamera`, `drawCaptions` / `drawOverlay` (2D canvas over the GL canvas), `load` / `frame`. **The character quality, camera, captions and visual punches are all here.** |
| Generative renderer | `worker/src/render/generative/renderer.ts` | A stub that throws "not implemented (Milestone 2)". Higgsfield SDK and credentials are wired (`HF_CREDENTIALS` / `HIGGSFIELD_KEY_*`), but the account had no credits. Cost estimates are in `PRICES` (`packages/engine/src/cost.ts`). |
| Renderer registry | `worker/src/render/index.ts` + `RendererId` in `style-profile.ts` | To add a renderer, see the README section "How to add a renderer". It needs a contract test via `@svm/engine/testing`. |
| Assembly | `worker/src/assemble.ts` | Concat (stream copy), voice + SFX `adelay`'d to absolute times, music looped and side-chain ducked under the voice, limiter, mono AAC 192k, `+faststart`. SFX and music come from `worker/assets/{sfx,music}/<id>.wav`. |
| Voices | `worker/src/providers/voice/` | `elevenlabs.ts` (REST `/with-timestamps`, model `ELEVENLABS_MODEL_ID`, default `eleven_v3`; picks voices by traits; library voices need a paid plan; the account is on Starter), `kokoro.ts` (free local HeadTTS server process on `KOKORO_PORT`, English only, ~330 MB model download once, true visemes), `alignment.ts` (characters to words to visemes heuristics for ElevenLabs). `resolveVoiceProvider("auto")` means ElevenLabs if configured, else Kokoro. |
| ffmpeg | `worker/src/ffmpeg.ts`, `worker/src/env.ts` | `ffmpegPath()` order: `FFMPEG_PATH`, then the Windows winget path, then `ffmpeg` on PATH. |
| Sound library | `worker/src/cli/make-sfx.ts` | **Synthesized placeholder** SFX (whoosh, pop, record_scratch, gasp, laugh_track, bell, thud, boing, drumroll) and one music loop. They are not real meme sounds, which hurts virality. Same-name files can be swapped for licensed assets. |
| DB schema | `packages/db/src/schema.ts`, `packages/db/migrations/0001_init.sql`, `0002_characters.sql` | Tables: `style_profiles`, `projects`, `project_versions` (script + shotlist JSONB, `n`, `parent_version_id`), `renders`, `jobs`, `cost_events`, `characters`, `settings`, `schema_migrations`. The migrator is `packages/db/src/migrate.ts`. **Add new migrations as numbered SQL files.** |
| DB access | `packages/db/src/repo.ts`, `client.ts` | `postgres-js` with `prepare: false`, which the pooler requires. Pool max is 3, kept on `globalThis` across Next dev reloads; the Supabase session pooler allows about 15 clients in total. |
| Storage | `packages/db/src/storage.ts` | Private bucket `svm`: `renders/…mp4`, `characters/<id>/<ts>.jpg`. Signed URLs. |
| Env loading | `packages/db/src/env.ts`, `worker/src/env.ts`, `web/next.config.ts` | All read the **repo-root** `.env.local`, then `.env`. Existing env vars are never overridden. |
| Web | `web/src/app/*` | Pages: `/` (studio + capabilities + recent projects), `/profiles`, `/profiles/[id]`, `/create` (wizard), `/projects`, `/projects/[id]` (workspace with plain-language script and shot-list editors + Advanced JSON, versions/restore, render + player), `/characters`, `/characters/new`, `/characters/[id]`, `/jobs` (read-only queue), `/settings` (spend caps, resume queue), `/login`. Server actions are in `web/src/lib/actions.ts`, `character-actions.ts` and `voice-actions.ts` (the last is unused). |
| Auth | `web/src/proxy.ts`, `web/src/lib/auth.ts` | A single shared `SITE_ACCESS_KEY`. The cookie `svm_session` holds the SHA-256 of the key. Every route except static assets is gated, and server actions call `assertAuthed()`. **Next 16 renamed middleware to `proxy.ts`. Read `web/AGENTS.md` and `node_modules/next/dist/docs/` before writing Next code.** |
| Fixtures | `packages/engine/src/fixtures/` | The demo shot list and demo style profile used by `npm run demo` and "Create demo profile". |

## 6. Environment variables (complete list of what the code reads)

**Required:**
- `SITE_ACCESS_KEY`
- `DATABASE_URL`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

**Feature keys:**
- `ANTHROPIC_API_KEY` (set)
- `ELEVENLABS_API_KEY` (set)
- `HF_CREDENTIALS`, or `HIGGSFIELD_KEY_ID` + `HIGGSFIELD_KEY_SECRET` (not set)
- `YOUTUBE_API_KEY` and `ENSEMBLEDATA_TOKEN` (not set; the trend explorer isn't built)
- `ALLOW_URL_DOWNLOAD` (false)

**Optional, and commented out in `.env.example`** (an empty value breaks the default, because the code uses `??`):
- `ANTHROPIC_MODEL` (default `claude-sonnet-5`)
- `ELEVENLABS_MODEL_ID` (default `eleven_v3`)
- `KOKORO_PORT` (default 8882; the local HeadTTS server)

**Other:**
- `SPEND_CAP_PER_VIDEO_USD` and `SPEND_CAP_PER_DAY_USD`, overridden by the Settings page.
- `FFMPEG_PATH`
- `WORKER_CACHE_DIR` (default `worker/.cache`)

## 7. Database contents (2026-12-02)

**2 style profiles:** "Patois baby story (low-poly)" and "RaketSack-style escalation skits (low-poly, Indian-English)".

**3 projects:**
- "Mi try fi teach di family parrot…": patois profile, 2 renders, the latest 37.7 s and $0.09.
- "Crayon Mural Masterpiece Disaster": 1 render.
- "Nigar vs Hardik: The Study Arc": RaketSack profile, rendered 3 times at 65–69 s. Each render took about 250 s on the Windows PC and cost about $0.14 in ElevenLabs.

**Characters:** 11 in the catalogue, all with snapshots.
- Imported from the patois scripts: Lil Marlon, Granny Pearl, Polly.
- Designed: Nigar.
- Manual: Ravi Bhai, Nigar (a second one), Hardik, Mummy, Narrator, Priya, Simran.
- Profile voice rules pin these ElevenLabs voices:
  - Golubhai `pe9sWdzrBDt7ta7LatPr` (Indian male narrator)
  - Nicole `mrDMz4sYNCz18XYFpmyV` (adult/elder female)
  - Denzel `dhwafD61uVd8h85wAZSE` (Jamaican kid)

**Render reports** in `renders.report` contain Windows paths, which is harmless.

## 8. Known limitations relevant to the user's complaints

1. **Pacing and shots:**
   - The schema has one camera per scene.
   - The prompt asks for 4–8 scenes.
   - Lines never overlap.
   - Reactions, cutaways and inserts within a scene are impossible.
   - To meet "a new shot every 2 s or less, cut on speaker", the camera needs a list of shots inside each scene (timed by line or word), or many more, shorter scenes. The camera target should default to the current speaker.
2. **Visual punches:** zoom punches, shake, flash, freeze frames, impact text, counters (`labelText` exists only on Windows), props and effects are all missing. Overlay text is limited to scene 0's `overlayText`.
3. **Characters:**
   - Primitives with painted faces and few expressions.
   - The mouth is a line that opens and closes.
   - There are no eyelid blinks, squash and stretch, or rigged or GLB models.
   - Options to raise quality, not decided with the user:
     - Better procedural rigs: expression textures, a mouth shape per viseme, bigger heads.
     - Loading authored or generated GLB models: Higgsfield `generate_3d`, Mixamo-style rigs.
     - The generative renderer: Higgsfield or Kling image-to-video, about $1.20–4.50 per video.
4. **Sound:** the synthesized placeholder SFX are weak, and there is only one music loop.
5. **Speed:** software GL renders about 0.1 s per frame. The Mac has not been measured. Enabling the GPU in Chromium could be 3–5× faster.
6. **Platform risk:** YouTube (July 2026) demonetizes "repetitive" AI videos without a narrative arc. Vary premise, sets and props every episode. Facebook demotes "tag a friend" endings, which the RaketSack profile uses.
7. **Not built:** reference analysis (Milestone 5: upload a reference, extract a style profile with Claude vision), "change this" edits and partial re-render (Milestone 4), batch production (Milestone 6), trend explorer (Milestone 7), generative renderer (Milestone 2).

## 9. Conventions and gotchas

- **Git:**
  - Work on branch `v0`. Commit or push only when the user asks.
  - End commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Never commit `.env` or `.env.local`.
- **Everything from the Mac session is pushed to `origin/v0`.** The only things not in git are the git-ignored `.env` (secrets) and build output (`node_modules`, `web/.next`, `worker/out`). The Windows PC's unpushed work (see §2) is still outstanding.
- **Run only one worker per database** (see §2).
- **Playwright MCP writes to `.playwright-mcp/`** in the repo root. That folder isn't gitignored, so delete it after use.
- **Next 16 regenerates the agent-rules block in `web/AGENTS.md`** on `next dev`. That's expected.
- **Zod v4:** `.prefault({})` is used for nested defaults. Unknown keys are stripped silently, so a field added on one machine and missing on another vanishes without an error.
- **Keep the house style:** small provider interfaces in `@svm/engine`, side effects injected for testability, every external call behind a capability check, costs recorded per event, no silent fallbacks. Shot-list changes must update `shotlist.ts`, the prompt vocabulary (`prompts.ts` derives it from the Zod enums), `scene.js`, and the shot-list editor in `web/src/app/projects/[id]/shotlist-editor.tsx`.
- **Verifying a render:** download it from storage, `ffprobe` it, and extract frames with ffmpeg (`select`, `tile`) to look at them. Don't judge a render only by the job reporting success.
