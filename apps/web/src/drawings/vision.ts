import { validate } from "./schema.ts";
export async function vision(canvas: HTMLCanvasElement, page: number) {
  if (location.hostname.endsWith(".github.io")) throw Error("503");
  const body = await new Promise<Blob | null>((ok) =>
    canvas.toBlob(ok, "image/png"),
  );
  if (!body || body.size > 12000000) throw Error("12 MB");
  const res = await fetch("/api/drawings", {
    method: "POST",
    body,
    mode: "same-origin",
    redirect: "error",
    headers: { "X-Sheet-Page": String(page) },
    signal: AbortSignal.timeout(95000),
  });
  if (!res.ok) throw Error(String(res.status));
  return validate(await res.json(), page);
}
