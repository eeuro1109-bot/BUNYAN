import { setTimeout as sleep } from "node:timers/promises";
import { jsonSchema } from "../../../web/src/drawings/schema.ts";
import { systemPrompt } from "../drawing-prompt.ts";

export type State =
  | "ready"
  | "unverified"
  | "offline"
  | "model_missing"
  | "unsupported"
  | "credentials"
  | "limited"
  | "invalid"
  | "timeout"
  | "rejected";
export type Usage = {
  input: number | null;
  output: number | null;
  special: boolean;
};
export type RequestContext = {
  signal: AbortSignal;
  retries: number;
  attempts: number;
  usage: Usage | null;
};
export type Page = {
  context: string;
  image: string;
  page: number;
  maxTokens: number;
};
export interface AIProvider {
  readonly name: string;
  readonly model: string;
  readonly external: boolean;
  health(ctx: RequestContext): Promise<State>;
  extract(page: Page, ctx: RequestContext): Promise<string>;
}
export type Factory = (model: string, key: string) => AIProvider;
export class Failure extends Error {
  readonly state: State;
  constructor(state: State) {
    super(state);
    this.state = state;
  }
}
export function failure(error: unknown): State {
  if (error instanceof Failure) return error.state;
  if (
    error instanceof Error &&
    ["TimeoutError", "AbortError"].includes(error.name)
  )
    return "timeout";
  return "offline";
}
export const instructions =
  systemPrompt +
  "\nReturn a single JSON object, no markdown. Use nonempty page-local identifiers for required drawing id and file_name when unavailable. Schema:\n" +
  JSON.stringify(jsonSchema);
export function tokens(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}
export function content(text: unknown) {
  if (typeof text !== "string" || !text.trim()) throw new Failure("invalid");
  return text;
}
// Retry explicit throttling only. A lost inference response may already be billable.
export async function request<T>(
  ctx: RequestContext,
  url: string,
  headers: Record<string, string>,
  payload?: unknown,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    ctx.signal.throwIfAborted();
    ctx.attempts++;
    const res = await fetch(url, {
      method: payload ? "POST" : "GET",
      redirect: "error",
      signal: ctx.signal,
      headers: { "Content-Type": "application/json", ...headers },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 429 && attempt < ctx.retries) {
        const delay = Number(res.headers.get("retry-after") ?? 2 ** attempt);
        if (delay >= 0 && delay <= 15) {
          await sleep(Math.max(1, delay) * 1000, undefined, {
            signal: ctx.signal,
          });
          continue;
        }
      }
      throw new Failure(
        res.status === 429
          ? "limited"
          : res.status === 401 || res.status === 403
            ? "credentials"
            : res.status === 404
              ? "model_missing"
              : res.status === 408 || res.status === 504
                ? "timeout"
                : res.status >= 500
                  ? "offline"
                  : "rejected",
      );
    }
    const chunks: Buffer[] = [];
    let size = 0;
    if (!res.body) throw new Failure("invalid");
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > 8_000_000) throw new Failure("invalid");
      chunks.push(Buffer.from(chunk));
    }
    try {
      const data = JSON.parse(Buffer.concat(chunks).toString());
      if (!data || typeof data !== "object") throw Error();
      return data as T;
    } catch {
      throw new Failure("invalid");
    }
  }
}
