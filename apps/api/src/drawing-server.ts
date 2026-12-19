import { createServer } from "node:http";
import {
  jsonSchema,
  validate,
  type Analysis,
} from "../../web/src/drawings/schema.ts";
import { systemPrompt } from "./drawing-prompt.ts";
import { pathToFileURL } from "node:url";
import { authenticate, issue, limiter, settings } from "./drawing-access.ts";
type Health = "ready" | "offline" | "model_missing" | "unsupported";
export interface AIProvider {
  readonly name: string;
  readonly model: string;
  health(signal: AbortSignal): Promise<Health>;
  extract(image: Buffer, page: number, signal: AbortSignal): Promise<unknown>;
}
export function localVision(model: string): AIProvider {
  return {
    name: "ollama",
    model,
    async health(signal) {
      const r = await fetch("http://127.0.0.1:11434/api/show", {
        method: "POST",
        redirect: "error",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model }),
      });
      if (!r.ok) return r.status === 404 ? "model_missing" : "offline";
      const meta = (await r.json()) as { capabilities?: string[] };
      return meta.capabilities?.includes("vision") === true
        ? "ready"
        : "unsupported";
    },
    async extract(image, page, signal) {
      const res = await fetch("http://127.0.0.1:11434/api/chat", {
        method: "POST",
        redirect: "error",
        signal,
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
async function bounded<T>(
  ms: number,
  disconnect: AbortSignal,
  call: (signal: AbortSignal) => Promise<T>,
) {
  const signal = AbortSignal.any([disconnect, AbortSignal.timeout(ms)]);
  signal.throwIfAborted();
  const deadline = new Promise<never>((_, reject) =>
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    }),
  );
  return Promise.race([deadline, call(signal)]);
}
export function server(
  config: ReturnType<typeof settings>,
  provider?: AIProvider,
) {
  const inbound = limiter(180),
    check = limiter(30),
    pages = limiter(6);
  let busy = false;
  const api = createServer(
    {
      headersTimeout: 10000,
      requestTimeout: 30000,
      connectionsCheckingInterval: 5000,
    },
    async (req, res) => {
      const finish = (code: number, data: unknown = {}) => {
        if (res.destroyed || res.writableEnded) return;
        res.writeHead(code, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          ...(code === 429 ? { "Retry-After": "15" } : {}),
        });
        res.end(code === 204 ? undefined : JSON.stringify(data));
      };
      const health = req.url === "/api/drawings/health";
      if (!health && req.url !== "/api/drawings") return finish(404);
      if (req.headers.origin !== config.origin) return finish(403);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Origin", config.origin);
      if (!inbound(req.socket.remoteAddress ?? "unknown")) return finish(429);
      if (req.method === "OPTIONS") {
        if (req.headers["access-control-request-method"] !== "POST")
          return finish(405);
        res.setHeader("Access-Control-Allow-Methods", "POST");
        res.setHeader(
          "Access-Control-Allow-Headers",
          "Authorization, Content-Type, X-Sheet-Page, X-Drawing-Project",
        );
        res.setHeader("Access-Control-Max-Age", "600");
        return finish(204);
      }
      if (req.method !== "POST") return finish(405);
      const subject = authenticate(config, req.headers.authorization);
      if (!subject) return finish(401);
      if (req.headers["x-drawing-project"] !== subject.project)
        return finish(403);
      const cancel = new AbortController();
      res.once("close", () => cancel.abort());
      if (health) {
        if (
          req.headers["transfer-encoding"] ||
          Number(req.headers["content-length"] ?? 0) !== 0
        )
          return finish(400);
        if (!check(subject.user)) return finish(429);
        if (!provider)
          return finish(200, { server: true, state: "unconfigured" });
        const state = await bounded(4500, cancel.signal, (s) =>
          provider.health(s),
        ).catch(() => "offline");
        return finish(200, {
          server: true,
          state,
          provider: provider.name,
          model: provider.model,
        });
      }
      if (!provider) return finish(503);
      const page = Number(req.headers["x-sheet-page"]),
        size = Number(req.headers["content-length"]);
      if (
        !Number.isInteger(page) ||
        page < 1 ||
        page > 300 ||
        !Number.isInteger(size) ||
        size < 32
      )
        return finish(400);
      if (size > 12000000) return finish(413);
      if (
        req.headers["content-type"] !== "image/png" ||
        req.headers["content-encoding"]
      )
        return finish(415);
      if (busy || !pages(subject.user)) return finish(429);
      busy = true;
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
          image.subarray(-8).toString("hex") !== "49454e44ae426082"
        )
          return finish(415);
        const pixels = image.readUInt32BE(16) * image.readUInt32BE(20);
        if (!pixels || pixels > 10000000) return finish(415);
        const result = await bounded(90000, cancel.signal, (s) =>
          provider.extract(image, page, s),
        );
        finish(200, sanitize(result, page));
      } catch (error) {
        finish(
          error instanceof Error && error.name === "TimeoutError" ? 504 : 502,
        );
      } finally {
        busy = false;
      }
    },
  );
  api.maxConnections = 128;
  api.setTimeout(125000);
  return api;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const config = settings(process.env);
  if (process.argv[2] === "issue") {
    process.stdout.write(
      issue(config, process.argv[3], process.argv[4]) + "\n",
    );
  } else {
    const model = process.env.DRAWING_LOCAL_MODEL?.trim();
    const api = server(config, model ? localVision(model) : undefined);
    api.listen(config.port, "127.0.0.1");
    process.once("SIGTERM", () => api.close());
  }
}
