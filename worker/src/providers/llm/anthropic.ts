import Anthropic from "@anthropic-ai/sdk";
import { PRICES, type CostTracker, type LLMMessage, type LLMProvider, type LLMRequest, type ProviderStatus } from "@svm/engine";
import { env } from "../../env";

/**
 * Anthropic Claude behind the LLMProvider interface. JSON responses are
 * parsed strictly; one repair round-trip is attempted on invalid JSON.
 * Token usage is recorded as cost at list prices for the model that ran.
 *
 * Two tiers:
 * - "default" (shot lists, character design, repairs): ANTHROPIC_MODEL, default claude-sonnet-5.
 * - "writer" (ideas, scripts, the script self-check): ANTHROPIC_WRITER_MODEL, default
 *   claude-opus-5-5 at high effort. Writing decides whether a video gets shared, and these
 *   calls cost cents.
 */
const MODEL = env.ANTHROPIC_MODEL || "claude-sonnet-5";
const WRITER_MODEL = env.ANTHROPIC_WRITER_MODEL || "claude-opus-5-5";
const WRITER_EFFORT = (env.ANTHROPIC_WRITER_EFFORT || "high") as "low" | "medium" | "high" | "xhigh" | "max";

function price(model: string): { in: number; out: number } {
  return PRICES.anthropic.models[model] ?? { in: PRICES.anthropic.perKTokenIn, out: PRICES.anthropic.perKTokenOut };
}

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
    return { id: this.id, label: `Claude (${MODEL}; writing: ${WRITER_MODEL})`, configured, reason: configured ? undefined : "ANTHROPIC_API_KEY is not set." };
  }

  private toContent(m: LLMMessage): Anthropic.MessageParam["content"] {
    if (typeof m.content === "string") return m.content;
    return m.content.map((part) =>
      part.type === "text"
        ? { type: "text" as const, text: part.text }
        : { type: "image" as const, source: { type: "base64" as const, media_type: part.mediaType as "image/jpeg" | "image/png" | "image/webp" | "image/gif", data: part.dataBase64 } },
    );
  }

  async completeText(opts: LLMRequest, cost: CostTracker): Promise<string> {
    const writer = opts.tier === "writer";
    const model = writer ? WRITER_MODEL : MODEL;
    const p = price(model);
    // Writer calls think before answering, so they get room for thinking plus the answer.
    const maxTokens = writer ? Math.max(opts.maxTokens ?? 4000, 32000) : (opts.maxTokens ?? 4000);
    const estIn = (opts.system.length + opts.messages.reduce((s, m) => s + (typeof m.content === "string" ? m.content.length : 2000), 0)) / 4;
    // Budget check on a realistic output size, not the full thinking allowance.
    cost.assertCanSpend((estIn / 1000) * p.in + (((opts.maxTokens ?? 4000) * (writer ? 3 : 1)) / 1000) * p.out);
    const messages = opts.messages.map((m) => ({ role: m.role, content: this.toContent(m) }));

    // Streaming throughout: long thinking or a long shot list would otherwise risk an HTTP timeout.
    let res: Anthropic.Message | Anthropic.Beta.BetaMessage;
    if (writer) {
      // Server-side fallbacks: if the writer model declines, the API retries on a fallback model in the same call.
      res = await this.sdk()
        .beta.messages.stream(
          {
            model,
            max_tokens: maxTokens,
            system: opts.system,
            messages,
            output_config: { effort: WRITER_EFFORT },
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
          },
          { timeout: 600_000 },
        )
        .finalMessage();
    } else {
      res = await this.sdk().messages.stream({ model, max_tokens: maxTokens, system: opts.system, messages }, { timeout: 600_000 }).finalMessage();
    }

    const usd = (res.usage.input_tokens / 1000) * p.in + (res.usage.output_tokens / 1000) * p.out;
    cost.record({ provider: "anthropic", kind: "completion", units: res.usage.input_tokens + res.usage.output_tokens, unitLabel: "tokens", usd, note: res.model });
    if (res.stop_reason === "refusal") throw new Error(`Claude (${res.model}) declined this request.`);
    if (res.stop_reason === "max_tokens") throw new Error(`Claude (${res.model}) ran out of output tokens (${maxTokens}); the response was cut off.`);
    return (res.content as Array<{ type: string; text?: string }>)
      .filter((c) => c.type === "text")
      .map((c) => c.text ?? "")
      .join("");
  }

  async completeJson<T>(opts: LLMRequest, cost: CostTracker): Promise<T> {
    const system = `${opts.system}\n\nRespond with a single JSON value only. No markdown fences, no commentary.`;
    const text = await this.completeText({ ...opts, system }, cost);
    try {
      return parseJson<T>(text);
    } catch (e) {
      const repaired = await this.completeText(
        {
          system: "You fix malformed JSON. Return only the corrected JSON value, nothing else.",
          messages: [{ role: "user", content: `This was supposed to be valid JSON but failed to parse (${(e as Error).message}):\n\n${text}` }],
          maxTokens: Math.max(opts.maxTokens ?? 4000, 8000),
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
