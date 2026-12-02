# Reference accounts research (2026-12-01)

Goal: build a pipeline that produces funny Jamaican-patois "AI baby" story reels in the style of
@fr4meverse_, @lil_teddy_stories, @yuhmadafindout.

## The accounts

| Account | Followers | Reels | Views/reel | Notes |
|---|---|---|---|---|
| fr4meverse_ | 27.7K | 20+ | 10K–619K | Sells $9/$19/$39 course (fr4meverse.com): "Claude Pro + ElevenLabs + plugins (Fr4me Sitcom, Blocky POV, Roblox POV, What If)". Also posts Roblox-style horror ("The Last Train") and "What if" shorts. |
| lil_teddy_stories | 17.6K | 14 | 44K–618K | Sells $7/$20/$100 guide (facelessstudio.online). Thumbnails watermarked **"Made with nixlyai.com"**. One recurring baby character. |
| yuhmadafindout | 1.5K | 3 | 710 / 43.8K / **946K** | No product. Daily "mada find out" stories. Proves reels distribution does not depend on followers. |

Reel URLs (lil_teddy, newest first): DgYTSOOvl4F, DgXmKksByZ0, DgXboaJscrN, DgVyxjOM0tk, DgVwiCxN2Le,
DgVbXPCtZcq (456K), DgUqhMDuaZd, DgS8jk8ppvf, DgSzbKRzHO2, DgSx1dxQTUb (618K).
Pattern: `https://www.instagram.com/lil_teddy_stories/reel/<id>/` (needs login to play).

## Art direction (observed from grids)

- **Low-poly 3D**, flat/faceted shading, chunky big-head characters, stubby bodies, no outlines.
- Baby protagonist: dark skin, spiky black hair, yellow onesie (lil_teddy) or Jamaican green/yellow/red
  beanie + white vest (fr4meverse). Grandma/mother: headwrap, glasses, floral house dress, slipper.
- Sets: pastel Jamaican home interiors (kitchen, bedroom, church pews, barbershop), warm lighting.
- Framing: 9:16, mostly medium close-up on the character's face, slow push-in.
- Captions: word-by-word, bold uppercase white sans with **yellow highlight on the key word**
  ("WHITE CLOTHES FI", "AN' YUH BEATING", "IN TEN MINUTES", "Bomboclaat!", "Di heater...").
- Hook text in first frame. Story is first-person baby POV narrating a family situation in patois.
- Length: ~55–70s. Twist / "mada find out" ending engineered for comments.

## How they are made

Two viable stacks produce this exact look:

1. **Nixly (nixlyai.com)** — hosted tool. 50+ templates incl. Roblox Stories, POV, 3D/low-poly stories,
   What If. Writes script, voices, animates, adds word captions. MCP connector `https://mcp.nixlyai.com/mcp`
   (works from Claude). Claims "30 one-minute videos/month with 0 Nixly credits" on a Claude plan;
   voiceover/music/longer videos cost credits. Watermark on free output (seen on lil_teddy).
   Pricing page needs login.
2. **Code-rendered (Three.js inside Remotion)** — free, MIT skills on GitHub that are the open-source
   version of the "plugins" fr4meverse sells:
   - mromidev/claude-animated-shorts (2.2K★) — 2D chars in 3D world, full pipeline, QA frames
   - fahniazz/claude-shorts-skills — Windows-first; cartoon-3d-short, word-synced captions, Minecraft/voxel
   - deenukhan/story-animator — ElevenLabs + word-timestamp → frame sync, Remotion
   - kelano86/what-if-animation — SVG+Remotion "What If" episodes
   Stack: Node 20+, Remotion + @remotion/three, Python 3, ffmpeg, ElevenLabs (voice + word timestamps).

Higgsfield MCP is connected but account has 0 credits (free plan) — not needed for this format anyway.

## Local machine (checked 2026-12-01)

Node v20.12.1, npm 10.5, Python 3.11.4, Chrome, RTX 3070 Ti 8GB. **ffmpeg missing.**
No ELEVENLABS_API_KEY / ANTHROPIC_API_KEY in env.

## Sources
fr4meverse.com · facelessstudio.online · nixlyai.com · github.com/mromidev/claude-animated-shorts ·
github.com/fahniazz/claude-shorts-skills · github.com/deenukhan/story-animator ·
github.com/clonn/awesome-agent-video-skills · explainx.ai claude-animated-shorts guide
