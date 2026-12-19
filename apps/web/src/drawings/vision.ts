import { validate } from "./schema.ts";
export async function vision(
  canvas: HTMLCanvasElement,
  page: number,
  signal: AbortSignal,
) {
  if (location.hostname.endsWith(".github.io")) throw Error("503");
  const body = await new Promise<Blob | null>((ok) =>
    canvas.toBlob(ok, "image/png"),
  );
  if (!body || body.size > 12000000) throw Error("12 MB");
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const res = await fetch("/api/drawings", {
      method: "POST",
      body,
      mode: "same-origin",
      redirect: "error",
      headers: { "X-Sheet-Page": String(page) },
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
export async function available() {
  if (location.hostname.endsWith(".github.io")) return false;
  try {
    const r = await fetch("/api/drawings", {
      method: "POST",
      headers: { "X-Drawing-Status": "1" },
      redirect: "error",
      mode: "same-origin",
      signal: AbortSignal.timeout(5000),
    });
    return r.ok && (await r.json()).available === true;
  } catch {
    return false;
  }
}
