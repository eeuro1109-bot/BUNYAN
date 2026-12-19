import { z } from "zod";
import { validate, type Box, type Analysis } from "./schema.ts";
declare const __DRAWING_API_ORIGIN__: string;
export const apiOrigin = __DRAWING_API_ORIGIN__;
const endpoint = apiOrigin + "/api/drawings";
function headers(project: string, pass: string) {
  if (
    !apiOrigin ||
    !window.isSecureContext ||
    (!apiOrigin.startsWith("https://") &&
      !(
        import.meta.env.DEV &&
        ["localhost", "127.0.0.1"].includes(location.hostname)
      ))
  )
    throw Error("403");
  return {
    "X-Drawing-Project": encodeURIComponent(project),
    ...(pass ? { Authorization: "Bearer " + pass } : {}),
  };
}
const states = z.enum([
  "ready",
  "unverified",
  "offline",
  "model_missing",
  "unsupported",
  "credentials",
  "limited",
  "invalid",
  "timeout",
  "rejected",
  "unconfigured",
]);
const response = z.object({
  server: z.literal(true),
  visionVersion: z.string(),
  maxTokens: z.number(),
  maxBytes: z.number(),
  state: states,
  admin: z.boolean(),
  target: z.string(),
  choices: z.array(z.string()),
  fallback: z.string(),
  provider: z.string().optional(),
  model: z.string().optional(),
  external: z.boolean().optional(),
  timeout: z.int().positive().max(180000),
  rpm: z.int().positive(),
});
type Live = z.infer<typeof response>;
export type Health = Partial<Omit<Live, "state">> & {
  state:
    Live["state"] | "disabled" | "unreachable" | "unauthorized" | "forbidden";
};
const metric = z.object({
  id: z.string(),
  requests: z.int().nonnegative(),
  ms: z.int().nonnegative(),
  input: z.int().nonnegative().nullable(),
  output: z.int().nonnegative().nullable(),
  cost: z.number().nonnegative().nullable(),
  source: z.string().nullable(),
});
export type Metric = z.infer<typeof metric> & {
  page: number;
  state: Health["state"];
};
export function usable(item: Health | null) {
  return (
    !!item?.target && (item.state === "ready" || item.state === "unverified")
  );
}
export async function health(
  project: string,
  pass: string,
  target = "",
): Promise<Health> {
  if (!apiOrigin) return { state: "disabled" };
  try {
    const r = await fetch(endpoint + "/health", {
      method: "POST",
      headers: {
        ...headers(project, pass),
        ...(target ? { "X-Vision-Target": target } : {}),
      },
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "strict-origin",
      signal: AbortSignal.timeout(17000),
    });
    if (r.status === 401) return { state: "unauthorized" };
    if (r.status === 403) return { state: "forbidden" };
    if (r.status === 429) return { state: "limited" };
    if (!r.ok) throw Error();
    const data = response.parse(await r.json());
    if (
      !pass ||
      (target && target !== data.target) ||
      (usable(data) &&
        (!data.model ||
          !data.provider ||
          data.target !== data.provider + "/" + data.model ||
          typeof data.external !== "boolean"))
    )
      throw Error();
    return data;
  } catch {
    return { state: "unreachable" };
  }
}
type Crop = { box: Box; kinds: string[] };
export type VisionReader = {
  key: () => string;
  model: () => string;
  read: (
    canvas: HTMLCanvasElement,
    page: number,
    signal: AbortSignal,
    crop?: Crop,
  ) => Promise<Analysis>;
};
export async function connect(
  project: string,
  pass: string,
  selection: Health,
  allowFallback: (id: string) => boolean,
  record: (m: Metric) => void,
): Promise<VisionReader | null> {
  let current = await health(project, pass, selection.target);
  if (
    !usable(current) ||
    current.target !== selection.target ||
    current.external !== selection.external
  )
    return null;
  let alternate = current.fallback;
  return {
    key: () =>
      JSON.stringify([
        apiOrigin,
        current.target,
        current.visionVersion,
        current.maxTokens,
        current.maxBytes,
      ]),
    model: () => current.target!,
    read: async (canvas, page, signal, crop) => {
      try {
        return await vision(
          project,
          pass,
          canvas,
          page,
          signal,
          current,
          record,
          crop,
        );
      } catch (error) {
        signal.throwIfAborted();
        const id = alternate;
        alternate = "";
        if (
          !id ||
          id === current.target ||
          !(error instanceof Error) ||
          !["502", "504", "503"].includes(error.message) ||
          !allowFallback(id)
        )
          throw error;
        const next = await health(project, pass, id);
        if (!usable(next)) throw error;
        current = next;
        return vision(
          project,
          pass,
          canvas,
          page,
          signal,
          current,
          record,
          crop,
        );
      }
    },
  };
}
async function vision(
  project: string,
  pass: string,
  canvas: HTMLCanvasElement,
  page: number,
  signal: AbortSignal,
  choice: Health,
  record: (m: Metric) => void,
  crop?: Crop,
) {
  const requestId = crypto.randomUUID(),
    target = choice.target!;
  const encode = () =>
    new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
  let body = await encode();
  while (
    body &&
    body.size > (choice.maxBytes ?? 12000000) &&
    Math.max(canvas.width, canvas.height) > 800
  ) {
    signal.throwIfAborted();
    const copy = document.createElement("canvas");
    copy.width = Math.max(1, Math.round(canvas.width * 0.8));
    copy.height = Math.max(1, Math.round(canvas.height * 0.8));
    copy.getContext("2d")!.drawImage(canvas, 0, 0, copy.width, copy.height);
    canvas = copy;
    body = await encode();
  }
  if (!body || body.size > (choice.maxBytes ?? 12000000)) throw Error("413");
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const res = await fetch(endpoint, {
      method: "POST",
      body,
      credentials: "omit",
      referrerPolicy: "strict-origin",
      redirect: "error",
      headers: {
        ...headers(project, pass),
        ...(crop ? { "X-Vision-Region": JSON.stringify(crop) } : {}),
        "X-Vision-Target": target,
        "X-Vision-Consent": target,
        "X-Request-Id": requestId,
        "X-Sheet-Page": String(page),
      },
      signal: AbortSignal.any([
        signal,
        AbortSignal.timeout((choice.timeout ?? 90000) + 35000),
      ]),
    });
    if (res.status === 429 && attempt < 5) {
      await new Promise<void>((ok, fail) => {
        const abort = () => {
          clearTimeout(timer);
          fail(signal.reason);
        };
        const timer = setTimeout(() => {
          signal.removeEventListener("abort", abort);
          ok();
        }, 15000);
        signal.addEventListener("abort", abort, { once: true });
      });
      continue;
    }
    if (!res.ok && ![502, 504].includes(res.status))
      throw Error(String(res.status));
    const data = await res.json();
    const m = metric.parse(data.metric);
    if (m.id !== target) throw Error("invalid");
    record({ ...m, page, state: res.ok ? "ready" : states.parse(data.state) });
    if (!res.ok) throw Error(String(res.status));
    return validate(data.result, page);
  }
}

export async function knowledgeAccess(
  project: string,
  session: string,
  pass: string,
) {
  if (!apiOrigin) return { project, session, user: "local", expires: null };
  const r = await fetch(endpoint + "/knowledge/access", {
    method: "POST",
    headers: { ...headers(project, pass), "X-Knowledge-Session": session },
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw Error("Access");
  return z
    .object({
      project: z.literal(project),
      session: z.literal(session),
      user: z.string().min(1),
      expires: z.number().gt(Date.now()),
    })
    .parse(await r.json());
}

export async function validationRequest(
  project: string,
  session: string,
  pass: string,
  payload: unknown,
) {
  const response = await fetch(endpoint + "/validation", {
    method: "POST",
    headers: {
      ...headers(project, pass),
      "X-Knowledge-Session": session,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error("Validation " + response.status);
  return response.json() as Promise<unknown>;
}
