import { Character, type CostTracker, type LLMProvider, type StyleProfile } from "@svm/engine";
import { CHARACTER_SCHEMA, ORIGINALITY_RULES, profileBrief } from "./prompts";

type CharacterT = ReturnType<typeof Character.parse>;

/** One Claude call: free-text description → validated Character JSON. */
export async function designCharacter(llm: LLMProvider, profile: StyleProfile | null, name: string, description: string, cost: CostTracker): Promise<CharacterT> {
  const system = `You design characters for a low-poly 3D short-video renderer. ${ORIGINALITY_RULES}\n${profile ? profileBrief(profile) : ""}\n\n${CHARACTER_SCHEMA}\n\nThe renderer is humanoid only: animals or objects must be expressed as a small humanoid with matching colors (e.g. a parrot = child-sized, green top, red spiky hair). Choose hex colors deliberately; babies get scale ≈ 0.6, headScale ≈ 1.6, legLength ≈ 0.55.`;
  const user = `Create the Character JSON for:\nName: ${name}\nDescription: ${description}\nUse id = a short snake_case slug of the name. Set voice.traits to match (gender, pitch, pace, energy, accent). Return the Character JSON only.`;
  return validate(await llm.completeJson<unknown>({ system, messages: [{ role: "user", content: user }], maxTokens: 1500 }, cost), llm, system, cost);
}

/** One Claude call: current Character JSON + instruction → updated Character JSON. Keeps id and anything not mentioned. */
export async function editCharacter(llm: LLMProvider, current: CharacterT, instruction: string, cost: CostTracker): Promise<CharacterT> {
  const system = `You edit a character for a low-poly 3D renderer. Apply ONLY what the instruction asks; keep every other field exactly as it is, including "id". ${CHARACTER_SCHEMA}`;
  const user = `Current character:\n${JSON.stringify(current, null, 1)}\n\nInstruction: ${instruction}\n\nReturn the full updated Character JSON only.`;
  const next = await validate(await llm.completeJson<unknown>({ system, messages: [{ role: "user", content: user }], maxTokens: 1500 }, cost), llm, system, cost);
  return { ...next, id: current.id };
}

async function validate(draft: unknown, llm: LLMProvider, system: string, cost: CostTracker): Promise<CharacterT> {
  let parsed = Character.safeParse(draft);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues.slice(0, 10).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
  const fixed = await llm.completeJson<unknown>(
    { system, messages: [{ role: "user", content: `This Character JSON failed validation:\n${issues}\n\nJSON:\n${JSON.stringify(draft)}\n\nReturn the corrected Character JSON only.` }], maxTokens: 1500 },
    cost,
  );
  parsed = Character.safeParse(fixed);
  if (!parsed.success) throw new Error(`character failed validation twice: ${parsed.error.issues[0]?.path.join(".")}: ${parsed.error.issues[0]?.message}`);
  return parsed.data;
}
