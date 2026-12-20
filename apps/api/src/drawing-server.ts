import { createServer } from "node:http";
import {
  box,
  layoutKind,
  validate,
  type Analysis,
} from "../../web/src/drawings/schema.ts";

import { pathToFileURL } from "node:url";
import { authenticate, issue, limiter, settings } from "./drawing-access.ts";
import { registry, limits, type ProviderRegistry } from "./ai/registry.ts";
import { Failure, failure, type RequestContext } from "./ai/protocol.ts";
export type { AIProvider } from "./ai/protocol.ts";
export { localVision } from "./ai/ollama.ts";
export function sanitize(result: unknown, page: number): Analysis {
  const a = validate(result, page);
  if (a.drawing_evidence?.some((f) => f.page !== page)) throw Error("Page");
  delete a.cad;
  delete a.page_index;
  delete a.sheets;
  delete a.session_id;
  for (const e of a.extracted_elements) {
    if (
      [...e.source_references, ...e.field_evidence].some((p) => p.page !== page)
    )
      throw Error("Page");
    delete e.cad;
    delete e.conflicting_fields;
    delete e.classification;
    if (e.extraction_method !== "written") e.extraction_method = "inferred";
    for (const k of [
      ...Object.keys(e.dimensions_m),
      "count",
      "material_spec",
    ]) {
      if (
        !e.field_evidence.some(
          (f) =>
            (f.field === k || f.field === "dimensions_m." + k) &&
            f.quote &&
            ["written", "inferred"].includes(f.method),
        )
      ) {
        Object.assign(k in e.dimensions_m ? e.dimensions_m : e, { [k]: null });
      }
    }
    e.review_status = "pending";
    e.calculation_status = "pending";
    e.library_item_id = null;
    e.category_id = null;
    for (const f of e.field_evidence) {
      if (!f.quote || !["written", "inferred"].includes(f.method)) {
        f.method = "unknown";
        continue;
      }
      const quote = f.quote
        .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
        .replaceAll("٫", ".");
      const k = f.field.replace(/^dimensions_m\./, "");
      if (
        k === "count" &&
        e.count !== null &&
        !quote.match(/\d+(?:\.\d+)?/g)?.some((n) => Number(n) === e.count)
      )
        f.method = "inferred";
      if (
        k === "material_spec" &&
        e.material_spec &&
        !f.quote.toLowerCase().includes(e.material_spec.toLowerCase())
      )
        f.method = "inferred";
      if (Object.hasOwn(e.dimensions_m, k) && !/[0-9]/.test(quote))
        f.method = "inferred";
    }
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
  providers: ProviderRegistry,
  options = limits(process.env),
) {
  const inbound = limiter(180),
    check = limiter(30),
    pages = limiter(options.rpm);
  let busy = 0;
  const seen = new Map<string, number>();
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
      const identity = req.url === "/api/drawings/identity";
      const health = req.url === "/api/drawings/health";
      const access = req.url === "/api/drawings/knowledge/access";
      const validation = req.url === "/api/drawings/validation";
      if (
        !identity &&
        !validation &&
        !access &&
        !health &&
        req.url !== "/api/drawings"
      )
        return finish(404);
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
          "Authorization, Content-Type, X-Sheet-Page, X-Drawing-Project, X-Vision-Target, X-Request-Id, X-Vision-Consent, X-Vision-Region, X-Knowledge-Session",
        );
        res.setHeader("Access-Control-Max-Age", "600");
        return finish(204);
      }
      if (req.method !== "POST") return finish(405);
      const subject = authenticate(config, req.headers.authorization);
      if (!subject) return finish(401);
      if (identity) {
        if (!check(subject.user)) return finish(429);
        return finish(200, {
          user: subject.user,
          project: decodeURIComponent(subject.project),
          expires: subject.expires,
        });
      }
      if (req.headers["x-drawing-project"] !== subject.project)
        return finish(403);
      if (validation) {
        const session = req.headers["x-knowledge-session"];
        if (
          typeof session !== "string" ||
          !config.acl.some(
            (x) =>
              x.validate === true &&
              x.user === subject.user &&
              encodeURIComponent(x.project) === subject.project &&
              x.sessions.includes(session),
          )
        )
          return finish(403);
        if (!config.validationDB) return finish(503);
        if (!check(subject.user) || busy >= options.concurrency)
          return finish(429);
        busy++;
        try {
          const { authorize } = await import("./drawing-validation.ts");
          return finish(
            200,
            await authorize(req, subject, session, config.validationDB),
          );
        } catch {
          return finish(422);
        } finally {
          busy--;
        }
      }
      if (access) {
        if (!check(subject.user)) return finish(429);
        const session = req.headers["x-knowledge-session"];
        if (
          typeof session !== "string" ||
          req.headers["transfer-encoding"] ||
          Number(req.headers["content-length"] ?? 0) !== 0
        )
          return finish(400);
        const allowed = config.acl.some(
          (x) =>
            x.user === subject.user &&
            encodeURIComponent(x.project) === subject.project &&
            x.sessions.includes(session),
        );
        if (!allowed) return finish(403);
        return finish(200, {
          user: subject.user,
          session,
          project: decodeURIComponent(subject.project),
          expires: Math.min(subject.expires, Date.now() + 300000),
        });
      }
      const cancel = new AbortController();
      res.once("close", () => cancel.abort());
      const target = req.headers["x-vision-target"] ?? providers.primary;
      if (typeof target !== "string") return finish(400);
      const entry = providers.get(target, subject.admin);
      if (target && !entry) return finish(403);
      const makeContext = (signal: AbortSignal): RequestContext => ({
        signal,
        retries: options.retries,
        attempts: 0,
        usage: null,
      });
      if (health) {
        if (
          req.headers["transfer-encoding"] ||
          Number(req.headers["content-length"] ?? 0) !== 0
        )
          return finish(400);
        if (!check(subject.user)) return finish(429);
        const state = entry
          ? await bounded(options.health, cancel.signal, (s) =>
              providers.check(target, subject.admin, makeContext(s)),
            ).catch(failure)
          : "unconfigured";
        return finish(200, {
          server: true,
          visionVersion: "3.1",
          maxTokens: options.maxTokens,
          maxBytes: options.bytes,
          state,
          target,
          admin: subject.admin,
          choices: providers.options(subject.admin),
          fallback: providers.fallback,
          timeout: options.timeout,
          rpm: options.rpm,
          provider: entry?.provider.name,
          model: entry?.provider.model,
          external: entry?.provider.external,
        });
      }
      if (!entry?.configured) return finish(503);
      if (!target || req.headers["x-vision-consent"] !== target)
        return finish(403);
      let context = "Full sheet overview.";
      const raw = req.headers["x-vision-region"];
      if (raw) {
        try {
          if (typeof raw !== "string" || raw.length > 768) throw Error();
          const info = JSON.parse(raw),
            b = box.parse(info.box);
          if (b.x + b.w > 1.000001 || b.y + b.h > 1.000001) throw Error();
          const kinds = layoutKind.array().max(11).parse(info.kinds);
          context =
            "Overlapping crop. Sheet-relative bounds for context only " +
            JSON.stringify(b) +
            ". Overview roles: " +
            kinds.join(", ") +
            ". Use crop-relative evidence.";
        } catch {
          return finish(400);
        }
      }
      const request = req.headers["x-request-id"];
      if (typeof request !== "string" || !/^[-a-f0-9]{36}$/i.test(request))
        return finish(400);
      const unique = JSON.stringify([subject.user, subject.project, request]);
      if ((seen.get(unique) ?? 0) > Date.now()) return finish(409);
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
      if (size > options.bytes) return finish(413);
      if (
        req.headers["content-type"] !== "image/png" ||
        req.headers["content-encoding"]
      )
        return finish(415);
      if (busy >= options.concurrency || !pages(subject.user))
        return finish(429);
      for (const [key, until] of seen)
        if (until <= Date.now()) seen.delete(key);
      if (seen.size >= 10000) return finish(429);
      seen.set(unique, Date.now() + 600000);
      busy++;
      const start = performance.now(),
        ctx = makeContext(cancel.signal);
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
        if (!entry.provider.external) {
          const state = await bounded(options.health, cancel.signal, (s) =>
            providers.check(target, subject.admin, makeContext(s)),
          );
          if (state !== "ready") throw new Failure(state);
        }
        const output = await bounded(options.timeout, cancel.signal, (s) => {
          ctx.signal = s;
          return entry.provider.extract(
            {
              context,
              image: image.toString("base64"),
              page,
              maxTokens: options.maxTokens,
            },
            ctx,
          );
        });
        let result: Analysis;
        try {
          result = sanitize(JSON.parse(output), page);
        } catch {
          throw new Failure("invalid");
        }
        entry.verifiedUntil = Date.now() + 300000;
        finish(200, { result, metric: providers.metric(target, start, ctx) });
      } catch (error) {
        entry.verifiedUntil = 0;
        const state = failure(error);
        finish(state === "timeout" ? 504 : 502, {
          state,
          metric: providers.metric(target, start, ctx),
        });
      } finally {
        busy--;
      }
    },
  );
  api.maxConnections = 128;
  api.setTimeout(options.timeout + options.health + 35000);
  return api;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const config = settings(process.env);
  if (process.argv[2] === "issue") {
    process.stdout.write(
      issue(
        config,
        process.argv[3],
        process.argv[4],
        process.argv[5] === "--admin",
      ) + "\n",
    );
  } else {
    const api = server(config, registry(process.env));
    api.listen(config.port, "127.0.0.1");
    process.once("SIGTERM", () => api.close());
  }
}
