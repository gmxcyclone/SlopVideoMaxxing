import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { ASSETS_DIR } from "../env.js";
import { ffmpeg } from "../ffmpeg.js";

/**
 * Generates the placeholder sound library with ffmpeg's synthesizers.
 * These are SYNTHESIZED PLACEHOLDERS, not sampled or licensed recordings.
 * Swap in licensed files with the same names under worker/assets to upgrade.
 */
const SFX: Record<string, string> = {
  whoosh: "anoisesrc=d=0.5:c=brown:a=0.9,highpass=f=300,afade=t=in:d=0.12,afade=t=out:st=0.22:d=0.28",
  pop: "sine=f=880:d=0.09,afade=t=out:d=0.09,volume=0.9",
  record_scratch: "aevalsrc='0.7*sin(2*PI*t*(1800-3400*t))':d=0.42:s=48000,afade=t=out:st=0.3:d=0.12",
  gasp: "anoisesrc=d=0.55:c=pink:a=0.7,bandpass=f=1700:w=700,afade=t=in:d=0.3,afade=t=out:st=0.35:d=0.2",
  laugh_track: "aevalsrc='0.45*(sin(2*PI*210*t)+0.4*sin(2*PI*420*t))*abs(sin(2*PI*4.5*t))*(1-t/1.4)':d=1.4:s=48000,lowpass=f=1600",
  bell: "aevalsrc='0.6*sin(2*PI*1320*t)*exp(-4*t)+0.25*sin(2*PI*2640*t)*exp(-6*t)':d=0.8:s=48000",
  thud: "aevalsrc='0.9*sin(2*PI*70*t)*exp(-9*t)':d=0.35:s=48000",
  boing: "aevalsrc='0.6*sin(2*PI*t*(380+240*sin(2*PI*7*t)))*(1-t/0.55)':d=0.55:s=48000",
  drumroll: "anoisesrc=d=1.3:c=white:a=0.35,bandpass=f=2500:w=1800,tremolo=f=15:d=0.9,afade=t=out:st=1.0:d=0.3",
};

/** 8-second loop: a soft three-chord tone pattern. Placeholder for a licensed loop. */
const MUSIC: Record<string, string> = {
  loop_calypso_01:
    "aevalsrc='0.16*(sin(2*PI*261.6*t)+sin(2*PI*329.6*t)+sin(2*PI*392*t))*abs(sin(2*PI*2*t))*lt(mod(t\\,8)\\,4)+0.16*(sin(2*PI*293.7*t)+sin(2*PI*370*t)+sin(2*PI*440*t))*abs(sin(2*PI*2*t))*gte(mod(t\\,8)\\,4)':d=8:s=48000,lowpass=f=2200",
};

async function main() {
  await mkdir(join(ASSETS_DIR, "sfx"), { recursive: true });
  await mkdir(join(ASSETS_DIR, "music"), { recursive: true });
  for (const [name, graph] of Object.entries(SFX)) {
    const out = join(ASSETS_DIR, "sfx", `${name}.wav`);
    await ffmpeg(["-f", "lavfi", "-i", graph, "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", out]);
    console.log("sfx", name);
  }
  for (const [name, graph] of Object.entries(MUSIC)) {
    const out = join(ASSETS_DIR, "music", `${name}.wav`);
    await ffmpeg(["-f", "lavfi", "-i", graph, "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", out]);
    console.log("music", name);
  }
  console.log("done: placeholder sound library written to", ASSETS_DIR);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
