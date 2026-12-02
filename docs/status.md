# Status: what works, what is stubbed, what is fragile, what it costs

Updated 2026-12-02 (Milestone 1 complete).

## Works (verified by running it)

- `npm run demo -w worker -- --voice kokoro` produces `final.mp4`: 1080x1920, 30 fps, H.264 + AAC, 32.6 s, from the hard-coded shot list. 118 s wall time on an RTX 3070 Ti PC with software (SwiftShader) GL. $0.
- Kokoro voice (free, local) with word and viseme timestamps → captions and mouth sync.
- Low-poly renderer: parametric characters (skin, hair x7, tops x6, hats x4, glasses, proportions), 7 sets, 14 animations, 6 camera moves, word-by-word captions with highlight, hook overlay.
- Audio assembly: voice lines at absolute times, SFX cues, music loop ducked under voice, limiter.
- Tests: shot-list schema (8), timing (3), capabilities (3), renderer contract (fake + real headless render), alignment (4), spend caps (2).

## Stubbed or not built yet

| Item | State |
|---|---|
| Generative renderer (Higgsfield) | Interface, status and cost estimate only. `renderScene` throws "not implemented (Milestone 2)". SDK installed and credentials wired; the Seedance 2.5 test request was rejected with **"Not enough credits"**, so no generation has been verified yet. |
| ElevenLabs voice | **Works.** Demo rendered with `eleven_multilingual_v2` + timestamps: 27.6 s video, 359 characters billed, $0.079 at list price, 89 s wall time. Voice picked by traits from the account's stock voices; no Caribbean-accent stock voice was found, so accent matching is approximate. |
| Job queue (pg-boss), database, object storage | Not started. `npm run worker` exits with a clear message. Milestone 3. |
| Web UI beyond login | Not started. Milestone 3. |
| LLM script / shot list / edits / reference analysis | Not started. Milestones 3–5. |
| Trend explorer | Not started. Milestone 7. |
| Sound library | **Synthesized placeholders** made with ffmpeg generators, not licensed recordings. Same file names can be replaced with licensed assets. |

## Fragile

- **Node 20.12.1 on this machine** is below the floor of several current packages (vitest 5, execa 10). Pinned vitest 3 and execa 9. Upgrade to Node 22 LTS when convenient.
- **`npm install` needs `--ignore-scripts`** because `@met4citizen/headtts` runs a Unix `mkdir -p -m` postinstall. The README covers it.
- **Kokoro is English-only.** Patois text is spoken with an English accent and some words are mispronounced. ElevenLabs with a Caribbean-accented stock voice is the real path for this niche.
- **Software GL.** Headless Chromium uses SwiftShader (~100 ms per 1080x1920 frame). Fine for 30–60 s videos; a GPU-backed Chromium or lower internal resolution would cut render time 3–5x.
- **Caption font** is Impact/Arial Black from the OS. The Docker image will need the font installed.
- **Mouth sync from ElevenLabs** uses a vowel/consonant heuristic on character timings (Kokoro supplies true visemes).
- **OneDrive folder.** `node_modules` inside a synced folder causes EPERM warnings during install and slows everything. Moving the repo out of OneDrive is recommended.

## Cost per finished video (measured and estimated)

| Path | Voice | Render | LLM | Total |
|---|---|---|---|---|
| Renderer A + Kokoro (measured) | $0 | $0 (2 min CPU) | n/a yet | **$0.00** |
| Renderer A + ElevenLabs (measured, 359 chars) | $0.079 | $0 | n/a yet | **$0.08** |
| Renderer B Kling 2.5 (estimate, 33 s) | as above | $1.04 + character sheets | as above | **≈ $1.20–1.60** |
| Renderer B Seedance 2.5 (estimate) | as above | $3.88 | as above | **≈ $4–4.50** |

Running costs: ElevenLabs Starter $5/mo (≈60 videos) or Creator $22/mo; Higgsfield pay-as-you-go top-ups; Anthropic pay-as-you-go ($5–20/mo at MVP volume); Supabase free tier then $25/mo; Vercel Hobby $0; worker on your PC $0 (hosted: $7–25/mo).
