# AI trend video studio — MVP plan (2026-12-01)

Status: awaiting approval. Nothing below is built yet.

## 1. What the repo is today

- Next.js 16.4.6 (App Router, React 19.3, Tailwind 4, TypeScript, Turbopack) in `web/`.
- Auth: single shared access key (`SITE_ACCESS_KEY`) → SHA-256 session cookie, enforced in `web/src/proxy.ts`. Left untouched.
- No database, no object storage, no tests, no worker. Deploy target implied: Vercel (`.env.example` comment). No Vercel project exists yet for this repo.
- Accounts already connected: Supabase org (3 unrelated "Lumo" projects), Vercel, Higgsfield MCP (no API key).
- Local machine: Node 20.12, Python 3.11, Docker Desktop, Chrome, RTX 3070 Ti. **ffmpeg missing** (install with `winget install Gyan.FFmpeg`).

## 2. Architecture

```
web/             Next.js UI + server actions (Vercel)
worker/          Node long-running process: queue consumer, renderers,
                 ffmpeg, headless Chromium, Kokoro TTS
packages/engine  Shared: Zod schemas (ShotList, StyleProfile), interfaces
                 (Renderer, VoiceProvider, VideoModelProvider, TrendSource,
                 LLMProvider, TranscriptionProvider, BlobStore), providers,
                 pipeline steps, cost accounting
```
Root becomes an npm workspace; `web/` keeps its current layout and conventions.

- **Database:** Supabase Postgres via Drizzle ORM. New Supabase project for this app.
- **Queue:** `pg-boss` on the same Postgres. No Redis, no extra service. Job types: `analyze_reference`, `generate_script`, `generate_shotlist`, `synthesize_voice`, `render_scene`, `assemble_video`, `batch`.
- **Object storage:** Supabase Storage buckets `references`, `assets`, `renders` behind a `BlobStore` interface (S3-compatible, swappable to R2/S3).
- **Worker hosting:** a persistent container with ~2 vCPU, 4 GB RAM, Chromium, ffmpeg, and ~1 GB disk for the Kokoro model. Not Vercel functions.
  - MVP: run on your PC (`npm run worker`, or the provided Dockerfile). Free.
  - Later: the same Docker image on Fly.io / Railway / Hetzner, roughly $7–25/month at this size.
- **LLM:** Anthropic Claude behind `LLMProvider`. Used for story ideas, script, shot list, "change this" edits, and reference analysis (vision over extracted frames).
- **Every external call** goes through a provider interface and writes a `cost_events` row (provider, units, USD, job, project).
- **Missing-key policy:** at boot the worker and the UI build a capability map. A missing key disables that option in the UI with a visible note (e.g. "Generative renderer unavailable: HIGGSFIELD_KEY_ID not set"). Nothing falls back silently. The free voice is used only when ElevenLabs is unconfigured, and every render record states which voice provider produced it.
- **Spend caps:** `settings` holds `cap_per_video_usd` and `cap_per_day_usd`. Every paid call does a pre-flight estimate against the running totals; exceeding a cap fails the job with reason `spend_cap`, pauses the queue, and shows a banner with a Resume button.

### Renderer A — code-rendered low-poly 3D
Three.js scene page served by the worker, driven in headless Chromium (Playwright) with a fixed clock: per frame `scene.seek(t)` → PNG → piped into ffmpeg → H.264 1080×1920 @ 30 fps. Captions are drawn on a canvas overlay in the same page from the style profile's caption settings.
- Parametric character: head/torso/limb proportions, skin, hair style and color, outfit pieces (onesie, vest, dress, headwrap, glasses, beanie), all from `Character` JSON.
- Sets: kitchen, bedroom, living room, church, barbershop, yard; prop list.
- Animation library: idle, talk, walk, point, shrug, facepalm, cry, laugh, shocked, nod, head-shake. Procedural blending keyed off the shot list.
- Mouth sync: jaw/mouth open amount from timestamps. Kokoro gives phonemes/visemes directly; ElevenLabs character alignment → vowel/consonant heuristic.
- Camera: static, push-in, pan, cut, over-shoulder.

### Renderer B — generative video (Higgsfield)
Confirmed from current docs: Higgsfield has a self-serve developer API (launched Sept 2026) at `https://api.higgsfield.ai`, auth header `Authorization: Key {key_id}:{key_secret}`, async request → poll `status_url` or `hf_webhook` callback. Pay-as-you-go USD balance, $15 welcome credit, failed generations refunded. It is a separate product from the Plus/Ultimate subscription and from the MCP connector.
Per project: one character-sheet image per character (Soul 2, $0.0032/image) → per scene, image-to-video with reference images + a prompt built from the shot list → clips → the shared assembly step (voice, captions, SFX via ffmpeg). Default model Kling 2.5 ($0.0315/s) for the first test; model is configurable per style profile.
**To verify in Milestone 2:** which model keeps characters most consistent from reference images (Kling O1 Omni and Seedance are the candidates per the docs' multi-image inputs).

### Voice
- `ElevenLabsVoiceProvider`: `text-to-speech/{voice}/with-timestamps`, model `eleven_multilingual_v2` (v3 does not return timestamps). Character alignment → word timings.
- `KokoroVoiceProvider` (free, local, Apache/MIT): Kokoro-82M via Transformers.js/ONNX inside the worker, word and phoneme timestamps (HeadTTS approach). English only, ~10 voices, runs on CPU. Used when no ElevenLabs key, and selectable anyway.
- Voice matching = choosing a stock/designed voice by traits. No cloning.

### Sound
Bundled CC0 SFX pack (whoosh, pop, record scratch, gasp, laugh, bell) plus 5–6 CC0 music loops. Style profile lists cues; assembly mixes with ffmpeg, music ducked under voice.

### Reference analysis
ffmpeg → 12–20 keyframes + audio → `TranscriptionProvider` (ElevenLabs Scribe, or local Whisper via Transformers.js when no key) → Claude vision over frames + transcript → `StyleProfile` JSON (structure, visual, captions, audio, animation) + stored sample frames. Several references merge into one profile; every field editable in the UI.

### Trend explorer — source viability (checked 2026-12-01)
| Platform | Official API | Verdict | Cost |
|---|---|---|---|
| YouTube Shorts | Data API v3: `videos.list chart=mostPopular`, `search.list videoDuration=short`, `videos.list` for stats. Shorts not flagged explicitly; filter by duration and vertical. | **Viable, build first** | Free. 10,000 units/day; separate 100 `search.list` calls/day. |
| TikTok | Research API: academic non-profits only, no commercial use. Display API: your own content only. | **No viable official source** | Third-party only: EnsembleData (free 50 units/day, then $100/mo), Apify ~$3.70 per 1k results. These scrape TikTok. Not added without your OK. |
| Instagram Reels | Hashtag search needs Facebook Login for Business + business verification, 30 hashtags per 7 days, no trending endpoint. oEmbed only for a pasted URL after app review. | **Not viable for a feed** | Paste-URL fallback only. |

Growth sort = delta between stored metric snapshots, so each fetch records a snapshot.

**Reference download from a pasted URL:** Instagram needs login; TikTok/YouTube/public IG are fetchable with `yt-dlp`, a ToS gray area. Default is file upload; URL download is an opt-in flag pending your answer.

## 3. Data model (Postgres)

- `style_profiles` (id, name, renderer `lowpoly3d|generative`, profile_json, caption_json, voice_defaults_json, timestamps)
- `references` (id, source `explorer|url|upload`, platform, url, storage_key, thumbnail_key, creator, metrics_json, analysis_json, status)
- `style_profile_references` (profile_id, reference_id)
- `characters` (id, profile_id, name, look_json, voice_provider, voice_id, voice_traits_json)
- `projects` (id, profile_id, topic, status, current_version_id, cost_usd)
- `project_versions` (id, project_id, n, script_json, shotlist_json, parent_version_id, note, created)
- `scene_renders` (id, version_id, scene_index, shotlist_hash, renderer, clip_key, duration_s, status, cost_usd) — hash drives re-render of changed scenes only
- `voice_lines` (id, version_id, scene_index, line_index, provider, voice_id, audio_key, timestamps_json, chars, cost_usd)
- `renders` (id, version_id, mp4_key, duration_s, width, height, fps, cost_usd, created)
- pg-boss job tables + `job_events` (job_id, project_id, level, message, progress, created)
- `cost_events` (id, project_id, job_id, provider, kind, units, usd, created)
- `trend_items` (id, platform, external_id, url, title, creator, thumbnail_url, posted_at, niche_tags) + `trend_snapshots` (item_id, views, likes, fetched_at)
- `settings` (singleton: caps, default models, feature flags)

Shot list contract (Zod, shared):
```
ShotList { id, title, fps: 30, size: {w: 1080, h: 1920}, characters: Character[], scenes: Scene[] }
Scene    { index, set, durationS, camera: {type, from?, to?}, actions: Action[], lines: Line[], sfx: Cue[], captionOverride? }
Line     { characterId, text, emotion, voiceId? }
Action   { characterId, anim, atS, durationS }
```

## 4. Milestones (stop and demo after each)

1. **Engine A** — hard-coded shot list → MP4 with ElevenLabs voice, word captions, SFX; second render with Kokoro. Includes workspace restructure, engine package, Zod schemas + tests, worker + pg-boss + tests, Renderer A, Supabase project + storage, cost tracking.
2. **Engine B** — same shot list through the Higgsfield adapter; character sheets; report measured per-second cost and consistency; pick the default model.
3. **Create flow** — UI: pick profile → topic or idea batch → script → shot list (both editable) → render → side-by-side preview with reference → download MP4. Capability map, missing-key notes, spend caps.
4. **Tweaks & versions** — line/voice/look/action/camera/caption/music edits, scene-hash partial re-render, version list, compare, restore, "change this" box.
5. **References & style profiles** — upload and URL, analysis pipeline, profile page with references, multi-reference merge, manual edit.
6. **Batch & library** — N videos per profile, queue page (status, progress, cost, errors, retry), library with search, filter by style, bulk zip download.
7. **Trend explorer** — YouTube source, manual URL source, snapshots and growth sort, save as reference. TikTok/IG adapters only if approved.

Then: README (setup, env vars, adding a renderer / voice / video-model / trend provider), tests, and the stubbed / fragile / cost report.

## 5. Costs

**Per finished ~35 s video, Renderer A:** voice ~500 chars → ElevenLabs $0.04–0.10 (or $0 with Kokoro); Claude script + shot list $0.03–0.08; render 2–4 min CPU. **≈ $0.05–0.20.**
**Per video, Renderer B:** add ~35 s of generation: Kling 2.5 $1.10, Kling 3.0 $2.50, Seedance 2.5 $4.10, Cinema Studio 4.0 $7.20; plus character sheets $0.01–0.30; budget 1.5–2× for retries. **≈ $1.50–8 depending on model.**
**Reference analysis:** $0.15–0.40 each (STT + Claude vision).
**Plan tiers:** ElevenLabs Starter ($5/mo, 30k chars ≈ 60 videos) to begin, Creator ($22/mo, 100k chars) past ~60 videos/month. Higgsfield developer API is pay-as-you-go (not a Plus seat): $15 free on card add, then a small top-up ($20–50) to start. Anthropic API pay-as-you-go, ~$5–20/month at MVP volume. Supabase free tier to start; 1 GB storage fills at ~60 renders → Pro $25/mo or move the renders bucket to R2/S3. Vercel Hobby is fine for one user. Worker: $0 on your PC, $7–25/mo hosted. YouTube API: $0.

## 6. Keys needed (all via `.env`; `.env.example` will list them)

| Key | Purpose | First needed |
|---|---|---|
| `ELEVENLABS_API_KEY` | voice | Milestone 1 |
| `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | DB, queue, storage | Milestone 1 (I can create the project via the connected Supabase MCP) |
| `HIGGSFIELD_KEY_ID`, `HIGGSFIELD_KEY_SECRET` | Renderer B | Milestone 2 |
| `ANTHROPIC_API_KEY` | scripts, shot lists, analysis | Milestone 3 |
| `YOUTUBE_API_KEY` | trend explorer (free, Google Cloud console) | Milestone 7 |
| `ENSEMBLEDATA_TOKEN` (optional) | TikTok source | only if approved |

## 7. Decisions (answered 2026-12-01)

1. Supabase: new organization, new project for this app.
2. Worker: runs locally on the user's PC for the MVP.
3. Monorepo: npm workspaces at the repo root (`web/`, `worker/`, `packages/engine`). Chosen because the worker and the web app must share the shot-list schema and provider interfaces as one typed package, and a separate worker package keeps Chromium, ffmpeg and ONNX dependencies out of the Vercel build.
4. Reference URL download via `yt-dlp`: allowed as an opt-in setting (off by default). Upload is the primary path.
5. TikTok trend data: build the `TrendSource` interface with YouTube (official) and manual URL first. Add an EnsembleData adapter on its free tier (50 units/day) at Milestone 7, behind a setting that is off until a token is set. Reason: TikTok has no official commercial path, EnsembleData is the cheapest provider with a free tier, and it is isolated behind the interface so it can be removed without touching anything else.
6. LLM: Anthropic Claude for all text and vision steps.
7. Renderer B: Kling 2.5 first (cheapest), then one premium comparison (Kling O1 Omni or Seedance 2.5) on the same shot list; pick the default from the result.

## 8. Revenue research: can this reach $10k/month? (checked 2026-12-01)

Platform payouts for short vertical video, per 1,000 views:

| Platform | Program | Rate | Gate | Notes for this format |
|---|---|---|---|---|
| TikTok | Creator Rewards | $0.40–$1.20 US (up to ~$2 in good niches) | 10k followers, 100k views/30 days, **video over 60 s**, 5 s qualified view | Best per-view rate, but 20–45 s videos earn **nothing**. Originality rules exclude "AI slop" and templated reposts. |
| Facebook | Content Monetization (invite) | $0.02–$0.20 median ~$0.05; some pages report $1+ | 600k minutes viewed / 60 days, 5+ videos, invite | Where most "AI story" pages actually get paid. Highly variable. |
| Instagram | Reels bonus (invite-only test) | ~$0–$0.05 | 5M views / 3 months, US/JP/KR | Breakthrough Bonus closed Feb 2026. Treat IG as distribution, not payout. |
| YouTube Shorts | YPP Shorts ad share | $0.05–$0.10 | 1k subs + 10M Shorts views / 90 days | "Inauthentic content" policy (July 2025, clarified July 2026) demonetizes templated mass-produced uploads. |

Implications:
- **Ad revenue alone:** $10k/month at Facebook's median rate needs ~200M views/month; at TikTok's $1 RPM it needs ~10M qualified views/month on >60 s videos. The reference accounts (10k–946k views per reel, 3–20 reels) are nowhere near that on views. Realistic ad income for a single account in this niche: hundreds, not thousands, per month.
- **How the reference accounts actually monetize:** fr4meverse sells a $9/$19/$39 course, lil_teddy sells a $7/$20/$100 guide. The video is the funnel; the product is the revenue. 1k–2k buyers at $7–$39 reaches $10k. That is the proven path in exactly this niche.
- **What makes $10k realistic:** multiple accounts/characters across TikTok, Facebook, Instagram and YouTube from the same pipeline (the batch feature), plus at least one owned product (course, template pack, Discord, or a "make your own" service), plus affiliate/sponsor placements once an account passes ~50k followers. Operators reporting $10k+ run several channels and earn more than half outside ads.

Product changes adopted from this research:
- **Video length is a style-profile parameter**, not fixed at 20–45 s. Default profile keeps 30–45 s for Reels/Shorts; a "TikTok Rewards" variant targets 61–75 s. Milestone 1's hard-coded shot list stays ~35 s per the spec.
- **Originality signals** are first-class: unique characters per account, varied sets and camera work, no two batch videos sharing a script or scene order, and the AI-disclosure flag stored per render for platforms that require it.
- **Cost ceiling:** at Facebook's median RPM a Renderer A video ($0.05–$0.20) pays back at ~4k views; a Renderer B video ($1.50–$8) needs 30k–160k views. Renderer A is the default for volume; Renderer B is for hero content.
- A per-account "posting slots" view and a CTA/caption field (link to product) are cheap additions to the library; posting itself stays out of scope.
