import Anthropic from "@anthropic-ai/sdk";
import { PRICES, type CostTracker, type LLMMessage, type LLMProvider, type ProviderStatus } from "@svm/engine";
import { env } from "../../env";

/**
 * Anthropic Claude behind the LLMProvider interface. JSON responses are
 * parsed strictly; one repair round-trip is attempted on invalid JSON.
 * Token usage is recorded as cost with list-price estimates.
 */
const MODEL = env.ANTHROPIC_MODEL ?? "claude-sonnet-5";

export class AnthropicProvider implements LLMProvider {
  readonly id = "anthropic" as const;
  private client: Anthropic | null = null;

  private sdk(): Anthropic {
    const key = env.ANTHROPIC_API_KEY?.trim();
    if (!key) throw new Error("Claude is not configured: ANTHROPIC_API_KEY is not set.");
    // Fail fast instead of the SDK's 10-minute default so a stuck call surfaces as a job error.
    return (this.client ??= new Anthropic({ apiKey: key, timeout: 120_000, maxRetries: 2 }));
  }

  async status(): Promise<ProviderStatus> {
    const configured = Boolean(env.ANTHROPIC_API_KEY?.trim());
    return { id: this.id, label: `Claude (${MODEL})`, configured, reason: configured ? undefined : "ANTHROPIC_API_KEY is not set." };
  }

  private toContent(m: LLMMessage): Anthropic.MessageParam["content"] {
    if (typeof m.content === "string") return m.content;
    return m.content.map((part) =>
      part.type === "text"
        ? { type: "text" as const, text: part.text }
        : { type: "image" as const, source: { type: "base64" as const, media_type: part.mediaType as "image/jpeg" | "image/png" | "image/webp" | "image/gif", data: part.dataBase64 } },
    );
  }

  async completeText(opts: { system: string; messages: LLMMessage[]; maxTokens?: number }, cost: CostTracker): Promise<string> {
    const estIn = (opts.system.length + opts.messages.reduce((s, m) => s + (typeof m.content === "string" ? m.content.length : 2000), 0)) / 4;
    cost.assertCanSpend((estIn / 1000) * PRICES.anthropic.perKTokenIn + ((opts.maxTokens ?? 4000) / 1000) * PRICES.anthropic.perKTokenOut);
    const res = await this.sdk().messages.create({
      model: MODEL,
      max_tokens: opts.maxTokens ?? 4000,
      system: opts.system,
      messages: opts.messages.map((m) => ({ role: m.role, content: this.toContent(m) })),
    });
    const usd = (res.usage.input_tokens / 1000) * PRICES.anthropic.perKTokenIn + (res.usage.output_tokens / 1000) * PRICES.anthropic.perKTokenOut;
    cost.record({ provider: "anthropic", kind: "completion", units: res.usage.input_tokens + res.usage.output_tokens, unitLabel: "tokens", usd, note: MODEL });
    return res.content
      .filter((c): c is Anthropic.TextBlock => c.type === "text")
      .map((c) => c.text)
      .join("");
  }

  async completeJson<T>(opts: { system: string; messages: LLMMessage[]; maxTokens?: number }, cost: CostTracker): Promise<T> {
    const system = `${opts.system}\n\nRespond with a single JSON value only. No markdown fences, no commentary.`;
    const text = await this.completeText({ ...opts, system }, cost);
    try {
      return parseJson<T>(text);
    } catch (e) {
      const repaired = await this.completeText(
        {
          system: "You fix malformed JSON. Return only the corrected JSON value, nothing else.",
          messages: [{ role: "user", content: `This was supposed to be valid JSON but failed to parse (${(e as Error).message}):\n\n${text}` }],
          maxTokens: opts.maxTokens,
        },
        cost,
      );
      return parseJson<T>(repaired);
    }
  }
}

export function parseJson<T>(text: string): T {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = trimmed.search(/[[{]/);
  if (start < 0) throw new Error("no JSON object in response");
  return JSON.parse(trimmed.slice(start)) as T;
}

export const anthropic = new AnthropicProvider();
