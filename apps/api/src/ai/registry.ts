import { localVision } from "./ollama.ts";
import { openai } from "./openai.ts";
import { gemini } from "./gemini.ts";
import { anthropic } from "./anthropic.ts";
import {
  failure,
  type Factory,
  type AIProvider,
  type RequestContext,
  type State,
} from "./protocol.ts";

export function limits(env: NodeJS.ProcessEnv) {
  const number = (key: string, initial: number, max: number, min = 1) => {
    const n = Number(env["DRAWING_" + key] ?? initial);
    if (!Number.isSafeInteger(n) || n < min || n > max)
      throw Error("Invalid drawing limit: " + key);
    return n;
  };
  return {
    timeout: number("TIMEOUT_MS", 90000, 180000, 1000),
    health: number("HEALTH_MS", 4500, 15000, 500),
    maxTokens: number("MAX_OUTPUT_TOKENS", 8192, 128000),
    rpm: number("PAGES_PER_MINUTE", 6, 120),
    bytes: number("MAX_BYTES", 12000000, 12000000, 1024),
    retries: number("RETRIES", 1, 2, 0),
    concurrency: number("CONCURRENCY", 1, 8),
  };
}
type Tariff = { source: string; input: number; output: number; until: string };
function tariffs(raw: string | undefined) {
  const prices = new Map<string, Tariff>();
  if (!raw) return prices;
  try {
    for (const [id, p] of Object.entries(
      JSON.parse(raw) as Record<string, Tariff>,
    )) {
      const source = new URL(p.source);
      if (
        source.protocol !== "https:" ||
        source.username ||
        source.password ||
        source.search ||
        source.hash ||
        !Number.isFinite(Date.parse(p.until)) ||
        ![p.input, p.output].every((n) => Number.isFinite(n) && n >= 0)
      )
        throw Error();
      prices.set(id, p);
    }
  } catch {
    throw Error("Invalid DRAWING_PRICES");
  }
  return prices;
}
export class ProviderRegistry {
  private factories = new Map<string, { factory: Factory; secret?: string }>();
  private entries = new Map<
    string,
    { provider: AIProvider; configured: boolean; verifiedUntil: number }
  >();
  private prices = new Map<string, Tariff>();
  primary = "";
  fallback = "";
  register(name: string, factory: Factory, secret?: string) {
    if (this.factories.has(name)) throw Error("Duplicate provider");
    this.factories.set(name, { factory, ...(secret ? { secret } : {}) });
    return this;
  }
  configure(env: NodeJS.ProcessEnv) {
    this.entries.clear();
    const name = env.DRAWING_PROVIDER?.trim() || "ollama";
    const model =
      env.DRAWING_MODEL?.trim() ||
      (name === "ollama" ? env.DRAWING_LOCAL_MODEL?.trim() : "");
    this.primary = model ? name + "/" + model : "";
    this.fallback = env.DRAWING_FALLBACK?.trim() ?? "";
    this.prices = tariffs(env.DRAWING_PRICES);
    for (const id of new Set([
      this.primary,
      this.fallback,
      ...(env.DRAWING_MODELS ?? "").split(",").map((v) => v.trim()),
    ])) {
      if (!id) continue;
      const idx = id.indexOf("/"),
        name = id.slice(0, idx),
        model = id.slice(idx + 1),
        registration = this.factories.get(name);
      if (
        idx < 1 ||
        !registration ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,150}$/.test(model) ||
        model.includes("..")
      )
        throw Error("Invalid drawing provider/model");
      const secret = registration.secret
        ? env[registration.secret]?.trim()
        : "";
      if (
        [
          env.DRAWING_SIGNING_KEY,
          ...[...this.factories.values()].map((f) =>
            f.secret ? env[f.secret] : undefined,
          ),
        ].some((value) => value && id.includes(value))
      )
        throw Error("Invalid model identifier");
      const provider = registration.factory(model, secret ?? "");
      this.entries.set(id, {
        provider,
        configured: !registration.secret || !!secret,
        verifiedUntil: 0,
      });
    }
    return this;
  }
  options(admin: boolean) {
    return [...this.entries.keys()].filter(
      (id) => admin || id === this.primary,
    );
  }
  get(id: string, admin: boolean) {
    if (id !== this.primary && id !== this.fallback && !admin) return;
    return this.entries.get(id);
  }
  async check(id: string, admin: boolean, ctx: RequestContext): Promise<State> {
    const entry = this.get(id, admin);
    if (!entry?.configured) return "credentials";
    try {
      const state = await entry.provider.health(ctx);
      return state === "unverified" && entry.verifiedUntil > Date.now()
        ? "ready"
        : state;
    } catch (error) {
      return failure(error);
    }
  }
  metric(id: string, start: number, ctx: RequestContext) {
    const u = ctx.usage,
      p = this.prices.get(id);
    const cost =
      p &&
      Date.parse(p.until) > Date.now() &&
      u &&
      !u.special &&
      u.input !== null &&
      u.output !== null
        ? (u.input * p.input + u.output * p.output) / 1e6
        : null;
    return {
      id,
      requests: ctx.attempts,
      ms: Math.round(performance.now() - start),
      input: u?.input ?? null,
      output: u?.output ?? null,
      cost,
      source: cost !== null ? p?.source : null,
    };
  }
}
export function registry(env: NodeJS.ProcessEnv) {
  return new ProviderRegistry()
    .register("ollama", localVision)
    .register("openai", openai, "OPENAI_API_KEY")
    .register("gemini", gemini, "GEMINI_API_KEY")
    .register("anthropic", anthropic, "ANTHROPIC_API_KEY")
    .configure(env);
}
