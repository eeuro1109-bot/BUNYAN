import { validate } from "./schema.ts";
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
export type Health = {
  state:
    | "disabled"
    | "unreachable"
    | "unauthorized"
    | "forbidden"
    | "limited"
    | "offline"
    | "model_missing"
    | "unsupported"
    | "ready"
    | "unconfigured";
  model?: string;
  provider?: string;
};
export async function health(project: string, pass: string): Promise<Health> {
  if (!apiOrigin) return { state: "disabled" };
  try {
    const response = await fetch(endpoint + "/health", {
      method: "POST",
      headers: headers(project, pass),
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "strict-origin",
      signal: AbortSignal.timeout(6500),
    });
    if (response.status === 401) return { state: "unauthorized" };
    if (response.status === 403) return { state: "forbidden" };
    if (response.status === 429) return { state: "limited" };
    if (!response.ok) throw Error();
    const data = await response.json();
    if (
      data.server !== true ||
      ![
        "offline",
        "model_missing",
        "unsupported",
        "ready",
        "unconfigured",
      ].includes(data.state)
    )
      throw Error();
    if (data.state === "unconfigured") return { state: data.state };
    if (
      !pass ||
      typeof data.model !== "string" ||
      !data.model ||
      typeof data.provider !== "string" ||
      !data.provider
    )
      throw Error();
    return { state: data.state, model: data.model, provider: data.provider };
  } catch {
    return { state: "unreachable" };
  }
}
export type VisionReader = (
  canvas: HTMLCanvasElement,
  page: number,
  signal: AbortSignal,
) => Promise<ReturnType<typeof validate>>;
export async function connect(
  project: string,
  pass: string,
): Promise<VisionReader | null> {
  if ((await health(project, pass)).state !== "ready") return null;
  return (canvas, page, signal) => vision(project, pass, canvas, page, signal);
}
async function vision(
  project: string,
  pass: string,
  canvas: HTMLCanvasElement,
  page: number,
  signal: AbortSignal,
) {
  const body = await new Promise<Blob | null>((ok) =>
    canvas.toBlob(ok, "image/png"),
  );
  if (!body || body.size > 12000000) throw Error("12 MB");
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const res = await fetch(endpoint, {
      method: "POST",
      body,
      credentials: "omit",
      referrerPolicy: "strict-origin",
      redirect: "error",
      headers: { ...headers(project, pass), "X-Sheet-Page": String(page) },
      signal: AbortSignal.any([signal, AbortSignal.timeout(95000)]),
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
    if (!res.ok) throw Error(String(res.status));
    return validate(await res.json(), page);
  }
}
