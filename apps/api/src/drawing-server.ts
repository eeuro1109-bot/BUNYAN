import { createServer } from "node:http";
import {
  jsonSchema,
  validate,
  type Analysis,
} from "../../web/src/drawings/schema.ts";
import { systemPrompt } from "./drawing-prompt.ts";
import { pathToFileURL } from "node:url";
export interface AIProvider {
  available?(): Promise<boolean>;
  extract(image: Buffer, page: number): Promise<unknown>;
}
export function localVision(model: string): AIProvider {
  return {
    async available() {
      const r = await fetch("http://127.0.0.1:11434/api/show", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(3500),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model }),
      });
      if (!r.ok) return false;
      const meta = (await r.json()) as { capabilities?: string[] };
      return meta.capabilities?.includes("vision") === true;
    },
    async extract(image, page) {
      const res = await fetch("http://127.0.0.1:11434/api/chat", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(90000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          format: jsonSchema,
          options: { temperature: 0, num_predict: 8192 },
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: "Page " + page,
              images: [image.toString("base64")],
            },
          ],
        }),
      });
      if (!res.ok) throw Error("Unavailable");
      const body = (await res.json()) as { message: { content: string } };
      return JSON.parse(body.message.content);
    },
  };
}
export function sanitize(result: unknown, page: number): Analysis {
  const a = validate(result, page);
  delete a.page_index;
  delete a.sheets;
  delete a.session_id;
  for (const e of a.extracted_elements) {
    if (
      [...e.source_references, ...e.field_evidence].some((p) => p.page !== page)
    )
      throw Error("Page");
    delete e.conflicting_fields;
    e.review_status = "pending";
    e.calculation_status = "pending";
    e.library_item_id = null;
    e.category_id = null;
    for (const f of e.field_evidence)
      if (!f.quote || !["written", "inferred"].includes(f.method))
        f.method = "unknown";
    for (const k of Object.keys(e.additional_properties))
      if (
        /price|waste|cost|supply|amount|factor|total|quantity|billing|clause|threshold|ratio/i.test(
          k,
        )
      )
        delete e.additional_properties[k];
  }
  const system = a.project_report.structural_system;
  if (
    !system ||
    !a.drawing_evidence?.some(
      (f) =>
        f.page === page &&
        f.method === "written" &&
        f.field === "structural_system" &&
        f.quote?.includes(system),
    )
  )
    a.project_report.structural_system = null;
  for (const field of [
    "sheet_number",
    "revision",
    "floor_level",
    "drawing_type",
    "scale",
    "original_unit",
  ] as const) {
    const value = a.drawing[field];
    if (
      value &&
      !a.drawing_evidence?.some(
        (f) =>
          f.page === page &&
          f.method === "written" &&
          f.field === field &&
          f.quote?.includes(value),
      )
    )
      a.drawing[field] = null;
  }
  return a;
}
// Private loopback only. The authenticating reverse proxy must strip incoming
// X-Verified-User and set it from its own authenticated session.
export function server(origin: string, provider?: AIProvider) {
  let start = 0,
    used = 0,
    busy = false;
  return createServer(async (req, res) => {
    const finish = (code: number, body: unknown = {}) => {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(body));
    };
    if (req.url !== "/api/drawings" || req.method !== "POST")
      return finish(404);
    if (
      !origin.startsWith("https://") ||
      req.headers.origin !== origin ||
      !req.headers["x-verified-user"] ||
      req.headers["sec-fetch-site"] !== "same-origin"
    )
      return finish(403);
    if (!provider) return finish(503);
    if (req.headers["x-drawing-status"] === "1") {
      try {
        return finish(200, {
          available: (await provider.available?.()) === true,
        });
      } catch {
        return finish(503);
      }
    }
    const page = Number(req.headers["x-sheet-page"]),
      size = Number(req.headers["content-length"]);
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > 300 ||
      req.headers["content-type"] !== "image/png" ||
      !Number.isInteger(size) ||
      size < 32 ||
      size > 12000000
    )
      return finish(400);
    if (Date.now() - start >= 60000) {
      start = Date.now();
      used = 0;
    }
    if (busy || used >= 6) return finish(429);
    busy = true;
    used++;
    try {
      const parts: Buffer[] = [];
      let n = 0;
      for await (const chunk of req) {
        n += chunk.length;
        if (n > size) return finish(413);
        parts.push(chunk);
      }
      const image = Buffer.concat(parts);
      if (
        n !== size ||
        image.subarray(0, 16).toString("hex") !==
          "89504e470d0a1a0a0000000d49484452" ||
        image.readUInt32BE(16) * image.readUInt32BE(20) > 10000000 ||
        image.subarray(-8).toString("hex") !== "49454e44ae426082"
      )
        return finish(415);
      finish(200, sanitize(await provider.extract(image, page), page));
    } catch {
      finish(502);
    } finally {
      busy = false;
    }
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const model = process.env.DRAWING_LOCAL_MODEL;
  server(
    process.env.DRAWING_ORIGIN ?? "",
    model ? localVision(model) : undefined,
  ).listen(8787, "127.0.0.1");
}
