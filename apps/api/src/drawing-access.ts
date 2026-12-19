import { createHmac, timingSafeEqual } from "node:crypto";
import { readConfig } from "./config.ts";

export function settings(env: NodeJS.ProcessEnv) {
  const { mode } = readConfig(env);
  const origin = env.DRAWING_ORIGIN ?? "";
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    !(
      url.protocol === "https:" ||
      (mode === "development" &&
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname))
    )
  )
    throw Error("Invalid DRAWING_ORIGIN");
  const key = env.DRAWING_SIGNING_KEY ?? "";
  if (!/^[a-f0-9]{64}$/i.test(key))
    throw Error("DRAWING_SIGNING_KEY requires 32 random bytes in hex");
  const port = Number(env.DRAWING_PORT ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("Invalid DRAWING_PORT");
  const acl: unknown = JSON.parse(env.DRAWING_KNOWLEDGE_ACL ?? "[]");
  if (
    !Array.isArray(acl) ||
    acl.some(
      (x) =>
        !x ||
        !valid(x.user) ||
        !valid(x.project) ||
        !Array.isArray(x.sessions) ||
        !x.sessions.every(valid),
    )
  )
    throw Error("Invalid knowledge permissions");
  return {
    origin,
    key,
    port,
    validationDB: env.DRAWING_VALIDATION_DB ?? "",
    acl: acl as {
      user: string;
      project: string;
      sessions: string[];
      validate?: boolean;
    }[],
  };
}
type Config = ReturnType<typeof settings>;
function sign(payload: string, config: Config) {
  return createHmac("sha256", Buffer.from(config.key, "hex"))
    .update(payload)
    .digest();
}
const valid = (value: unknown) =>
  typeof value === "string" && /^[\p{L}\p{N}_.@:-]{1,128}$/u.test(value);
export function issue(
  config: Config,
  user?: string,
  project?: string,
  admin = false,
) {
  if (!valid(user) || !valid(project))
    throw Error("Expected user ID and project ID");
  const body = Buffer.from(
    JSON.stringify({
      user,
      project,
      aud: config.origin,
      scope: "drawing:analyze",
      admin,
      expires: Date.now() + 3600000,
    }),
  ).toString("base64url");
  return body + "." + sign(body, config).toString("base64url");
}
export function authenticate(config: Config, authorization?: string) {
  const match = authorization?.match(/^Bearer ([\w-]{1,2048})\.([\w-]{43})$/);
  if (!match) return;
  const body = match[1]!,
    signature = Buffer.from(match[2]!, "base64url");
  if (
    signature.length !== 32 ||
    !timingSafeEqual(sign(body, config), signature)
  )
    return;
  try {
    const claims = JSON.parse(Buffer.from(body, "base64url").toString());
    if (
      claims.aud === config.origin &&
      claims.scope === "drawing:analyze" &&
      Number.isSafeInteger(claims.expires) &&
      claims.expires > Date.now() &&
      valid(claims.user) &&
      valid(claims.project)
    )
      return {
        expires: Number(claims.expires),
        admin: claims.admin === true,
        user: String(claims.user),
        project: encodeURIComponent(claims.project),
      };
  } catch {
    return;
  }
}

// Bounded per-process windows. Keys come from verified subjects or the socket.
export function limiter(limit: number) {
  const windows = new Map<string, { until: number; used: number }>();
  return (key: string) => {
    const now = Date.now();
    let bucket = windows.get(key);
    if (!bucket || bucket.until <= now) {
      if (windows.size >= 4096) {
        for (const [id, b] of windows) if (b.until <= now) windows.delete(id);
        if (windows.size >= 4096) return false;
      }
      bucket = { until: now + 60000, used: 0 };
      windows.set(key, bucket);
    }
    return ++bucket.used <= limit;
  };
}
