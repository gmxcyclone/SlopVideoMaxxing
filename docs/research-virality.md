# Research: what makes AI-brainrot comedy shorts go viral (2026-12-02)

Written after the "Nigar vs Hardik" render was judged poor: bad shots, slow pacing, too little going on, weak story, crude characters. Web research by a research agent; every non-obvious claim is linked.

**Evidence labels:**
- **[OFFICIAL]**: the platform said it.
- **[DATA]**: a measured dataset, mostly from vendors who sell video tools.
- **[SELF-REPORT]**: a creator or seller's own claim, not checked by anyone.
- **[FOLKLORE]**: practitioner advice with no data behind it.

**Key finding:** the reference accounts appear to be made by Claude Code writing three.js/Remotion code, not by generative video. Several of them, or the people behind them, sell exactly that pipeline. Code-rendering can reach the bar. What fell short was execution: pacing, shots, characters and SFX.

## A. Retention and what the algorithms reward

- **TikTok [OFFICIAL]:** finishing a longer video is a strong signal. Follower count is "not a direct factor" ([TikTok](https://newsroom.tiktok.com/en-us/how-tiktok-recommends-videos-for-you/)). The Creator Rewards Program pays only on videos of at least 1 minute (third-party summaries, so verify with TikTok: [Buffer](https://buffer.com/resources/tiktok-creativity-program/)).
- **Instagram [OFFICIAL]:** the top signals are watch time, likes and sends. Sends per reach correlates most with reach ([Social Media Today](https://www.socialmediatoday.com/news/instagram-shares-algorithm-insights-2025/738034/)). Since April 2026, unchanged reposts are removed from recommendations ([Tubefilter](https://tubefilter.com/2026/04/30/instagram-removes-algorithm-recommendations-repost-content-aggregator)).
- **YouTube Shorts [OFFICIAL]:** replays count toward the public view count, but payouts use "engaged views" ([TechCrunch](https://techcrunch.com/2025/03/26/youtube-is-changing-how-youtube-shorts-views-are-counted)). Since July 2026, "generic or repetitive" AI content with no narrative arc cannot be monetized ([TechCrunch](https://techcrunch.com/2026/07/20/youtube-clarifies-policies-around-ai-slop-and-upsetting-videos/)). **This is a direct risk for a mass-production pipeline.**
- **Engagement bait:** Meta demotes "tag a friend" on Facebook ([Meta](https://transparency.meta.com/features/approach-to-ranking/content-distribution-guidelines/engagement-bait/)).
- **Length:** in one vendor sample, viral-tier TikToks had a median length of 41 s, against 50 s overall ([Opus](https://www.opus.pro/blog/anatomy-of-a-viral-tiktok-2026)) [DATA]. Buffer's reach data favours longer videos ([Buffer](https://buffer.com/resources/longer-tiktoks-get-more-views-data/)) [DATA]. The two studies measure different things.
- **Shot length:** no rigorous study exists.
  - One niche benchmark: "75 shots, 102 sound effects" in one short ([Atlas Cloud](https://www.atlascloud.ai/blog/tips/can-claude-make-animations)) [SELF-REPORT]. That is an average shot of about 1.2 s or less.
  - Another: "a new shot every two seconds" [FOLKLORE].
  - `claude-animated-shorts` sets "no static hold ≥4 frames" ([SKILL.md](https://github.com/mromidev/claude-animated-shorts/blob/main/SKILL.md)).
- **Captions:** 80% of viral-tier clips use burned-in captions and 79% use animated ones ([Opus](https://www.opus.pro/blog/anatomy-of-a-viral-tiktok-2026)) [DATA]. The niche style: 1–3 words at a time, bold white uppercase, black outline, key words in yellow or red, a pop animation.
- **Sound:** voice, plus meme SFX on punchlines, plus music at 15–25% volume ([Opus](https://www.opus.pro/blog/brainrot-edit-style)) [FOLKLORE]. Meme stingers belong on punchlines only, not as filler.

## B. The genre

- **Scale:** 278 AI-only channels have 63B views between them. In a fresh test account, 33% of the first 500 Shorts were brainrot. The top channel, *Bandar Apna Dost* (2.07B views), has no dialogue and uses recurring characters ([Kapwing](https://www.kapwing.com/blog/ai-slop-report-the-global-rise-of-low-quality-ai-videos/)).
- **Italian brainrot:** hybrid creatures, rhyming melodramatic text-to-speech, a recurring cast that fans rank in tier lists, and spin-offs into games ([Wikipedia](https://en.wikipedia.org/wiki/Italian_brainrot), [CEUR study](https://ceur-ws.org/Vol-4112/39_main_long.pdf)).
- **Reference accounts (measured 2026-12-02):**

  | Account | Followers | Posting rate |
  |---|---|---|
  | @fr4meverse_ | 28.5K | 12 reels in 4 days |
  | @lil_teddy_stories | 24.2K | 12 reels in 4 days |
  | @yuhmadafindout | 4.3K | about 1 per day |
  | @raketsack | 1.2K | 10 reels in 9 days ("funny low-poly videos") |

  - fr4meverse.com sells Claude-Code plugins ("Fr4me Sitcom", "Blocky POV", "Roblox POV", "What If").
  - facelessstudio.online says "Claude builds the scenes in code, animates them to the voice and adds captions and sound effects." It claims 25.2M views in 28 days [SELF-REPORT].
- **What hits share:**
  1. A one-line absurd hook with a concrete object ("I cough one time, and now I'm drinking a tree").
  2. Escalation shown on screen (counters, numbers ticking up).
  3. Recurring characters.
  4. A twist or callback ending followed by a question to viewers.
  5. Posting 1–4 times a day.
- **Joke density:** no short-form data. Sitcoms run 2.5–7 jokes per minute ([Cracked](https://www.cracked.com/article_31798_has-comedy-reached-its-speed-limit.html)). Brainrot runs denser. Our target of one absurd beat every 4–5 s is a judgement, not a measurement.

## C. Visual bar and tools

- **Two paths:**
  - Generative video: Bandar Apna Dost, Italian brainrot, Hedra baby podcasts.
  - Code-rendered 3D: dominant in our niche ([claude-animated-shorts](https://github.com/mromidev/claude-animated-shorts), [claude-shorts-skills](https://github.com/fahniazz/claude-shorts-skills), [roblox-reels](https://www.claudepluginhub.com/plugins/playlikemen-roblox-reels)).
- **Blocky characters are fine. Static, inexpressive ones are not.** Code-rendering suits blocky and flat styles, and even props can be characters.
- **Craft details from the most detailed public skill** ([SKILL.md](https://github.com/mromidev/claude-animated-shorts/blob/main/SKILL.md)):
  - 14 facial expressions, blinks every 0.5–2.3 s, a walk bob.
  - A push-in of 0.15–0.35% per frame on held shots, 0.6% per frame on punch words.
  - A decaying impact shake over 7 frames, a white flash after the hook.
  - Foreground props in about a third of shots, depth of field for about a third of screen time.
  - About 3.7 spoken words per second.
- **Brainrot editing extras [FOLKLORE]:** a zoom on a key word every 5 s, an RGB-split glitch on the main punchline, screen shake at the climax ([Opus](https://www.opus.pro/blog/brainrot-edit-style)).

## D. Storytelling

- **Game and heightening (UCB improv).** Find the one unusual thing, then ask "if this is true, what else is true?" Return to the game about three times, raising specificity, emotion and stakes each time ([Wikipedia](https://www.wikipedia.com/wiki/Game_of_the_scene)). This is the x2 → x4 → x8 escalation.
- **Benign violation.** A thing is funny when it is wrong yet okay: low stakes, relatable ([McGraw & Warren 2010](https://leeds-faculty.colorado.edu/mcgrawp/pdf/mcgraw.warren.2010.pdf)).
- **Niche beat formula:** hook (the absurd fact) → setting → 3–4 escalating beats → snap → deadpan "Luckily… / Unluckily…" → consequence → callback twist. "Never describe on screen what the viewer already sees."

## E. Checklist for the script writer and shot planner

A rule marked (judgement) is extrapolated, not measured.

1. **Length:** 35–50 s. For TikTok Creator Rewards, 61–70 s, with even denser pacing.
2. **Speech rate:** 3.0–3.7 words per second. No silence over 0.4 s, except one pause of 0.8 s or less before the twist.
3. **Hook:** the first line ends by 2.5 s and states the absurd premise with one concrete number or object.
4. **Frame 0:** a character is mid-action, hook text is on screen, an SFX lands by 0.5 s, and a flash or cut lands by 1.5 s.
5. **Shots:** average 2.0 s or less, none over 3.0 s, at least 5 shots in every 10 s (judgement).
6. **New shot** on every sentence and every change of speaker. The speaker is on screen for at least 80% of their line.
7. **Camera:** no static frames. At least 4 shot sizes and at least 3 angle types per video.
8. **Escalation:** at least 3 steps, each visibly bigger (counter, size, crowd), each within 6 s of the last.
9. **Absurd beats:** at least one per 5 s, each naming something specific (judgement).
10. **Visual punches** (zoom punch, shake, freeze, impact text, flash) on every escalation step and every punchline, about one per 3–5 s.
11. **SFX:** at least 1 per shot. Meme stingers on punchlines only, at most 1 per 5 s.
12. **Music:** one bed, ducked under the voice, cutting out or record-scratching at the twist.
13. **Captions:** 1–3 words at a time, uppercase, black outline, key words in yellow or red, a pop animation, inside the platform safe zone.
14. **Characters:** at least 6 expressions, at least 3 mouth shapes synced to speech, blinks, squash and stretch, and at least one prop acting as a character.
15. **New visual element** at least every 5 s, and at least 3 locations or set-ups per video.
16. **Twist** in the last 15–20% of the runtime, calling back to the hook.
17. **Ending:** last line 2 s or less, no outro, ending on the punch or looping back to frame 0.
18. **Call to action:** a question to viewers or "send this to…" rather than "tag a friend." Catchphrase at most twice.
19. **Series:** a recurring cast and catchphrase, with premise, setting and props varied every episode (to stay clear of YouTube's "repetitive" rule).
20. **Volume:** 1–4 posts per day per account.

## Gaps

- No independent view counts for RaketSack or the patois accounts. TikTok, YouTube and X blocked fetching.
- No peer-reviewed study of shot length or SFX density against retention.
- Not verified which generative-video tools specific hits used.
- Most pacing numbers come from people selling courses. A/B test them on our own posts.
