import { createHash, randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import type { IncomingMessage } from "node:http";
import { decode } from "../../web/src/drawings/validation/protocol.ts";
import {
  contexts,
  evaluate,
  scopeKeys,
} from "../../web/src/drawings/validation/engine.ts";
import { key } from "../../web/src/drawings/spatial/model.ts";
import { calculate } from "../../web/src/drawings/bridge.ts";
import { postingIdentity } from "../../web/src/drawings/review.ts";
import { derive } from "../../web/src/boq/store.ts";
import type { authenticate } from "./drawing-access.ts";
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export async function authorize(
  req: IncomingMessage,
  subject: NonNullable<ReturnType<typeof authenticate>>,
  session: string,
  path: string,
) {
  if (
    !isAbsolute(path) ||
    req.headers["content-type"] !== "application/json" ||
    req.headers["content-encoding"]
  )
    throw Error();
  const max = 8 * 1024 * 1024,
    size = Number(req.headers["content-length"]);
  if (!(size > 0 && size <= max)) throw Error();
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const part of req) {
    bytes += part.length;
    if (bytes > max) throw Error();
    chunks.push(part);
  }
  const project = decodeURIComponent(subject.project);
  const body = decode(
    JSON.parse(Buffer.concat(chunks).toString("utf8")),
    project,
    session,
  );
  // Bind approvals to the whole reviewed source set. Review-only saves
  // advance archive versions but do not change the engineering evidence.
  const manifest = hash([
    body.rows
      .map(({ data, hash, edition, pages }) => ({
        hash,
        edition,
        pages,
        data: {
          ...data,
          extracted_elements: data.extracted_elements.map((e) => ({
            ...e,
            review_status: e.review_status === "rejected" ? "rejected" : null,
            calculation_status: null,
          })),
        },
      }))
      .sort((a, b) => a.data.drawing.id.localeCompare(b.data.drawing.id)),
    { ...body.spatial, files: undefined },
  ]);
  const all = contexts(body.rows, body.spatial, []);
  const { file, ids, action } = body;
  const at = new Date().toISOString(),
    user = subject.user,
    id = randomUUID();
  const checks = ids.map((k) => {
    const c = all.get(key(file, k));
    if (!c || c.e.review_status !== "approved") throw Error();
    const gate = evaluate(c);
    if (!gate.canApprove || (action === "post" && !gate.canPost)) throw Error();
    const entry = gate.ready ? calculate(c) : null;
    if (action === "post" && !entry) throw Error();
    const row = entry
      ? derive({ ...entry, id, created: at, modified: at })
      : null;
    const fingerprint = hash([
      manifest,
      c.a.drawing,
      c.a.cad,
      { ...c.e, calculation_status: null },
      c.links,
      gate.findings,
      entry?.unit,
      row?.net,
      row?.supply,
      row?.materials.map((m) => ({ ...m, sourceItemId: undefined })),
      c.a.sheets?.map((s) => [s.id, s.vector?.calibrations]),
    ]);
    const audit = JSON.stringify(
      gate.findings.map((f) => [f.id, f.version, f.status]),
    );
    const claims = [
      hash(["element", file, k]),
      hash(["record", postingIdentity(c.a, c.e)]),
    ];
    const scopes = scopeKeys(c.e).map(hash);
    return {
      k,
      fingerprint,
      row,
      audit,
      claims,
      scopes,
      integrated: c.e.additional_properties.scope === "integrated",
      item: c.e.library_item_id,
      includes: c.e.additional_properties.includes,
    };
  });
  if (subject.expires <= Date.now()) throw Error();
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path);
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS validation_log (
 seq INTEGER PRIMARY KEY, receipt TEXT, project TEXT, session TEXT, file TEXT, element TEXT,
 actor TEXT, recorded TEXT, action TEXT, fingerprint TEXT, rules TEXT);
 CREATE INDEX IF NOT EXISTS validation_source ON validation_log(project,session,file,element,seq);
 CREATE TABLE IF NOT EXISTS posted_source(project TEXT,claim TEXT,receipt TEXT, fingerprint TEXT, PRIMARY KEY(project,claim));
 CREATE TABLE IF NOT EXISTS posted_scope(project TEXT, scope TEXT, item TEXT, integrated INTEGER, includes_item TEXT);
 CREATE INDEX IF NOT EXISTS scope_index ON posted_scope(project,scope);
 CREATE TABLE IF NOT EXISTS drawing_revision(project TEXT, session TEXT,file TEXT,revision INTEGER,digest TEXT,PRIMARY KEY(project,session,file));
 CREATE TABLE IF NOT EXISTS drawing_post(receipt TEXT PRIMARY KEY,project TEXT NOT NULL,entry TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS drawing_manifest(project TEXT,session TEXT,manifest TEXT,receipt TEXT,PRIMARY KEY(project,session));
 BEGIN IMMEDIATE`);
    const revision = db.prepare(
      "SELECT revision,digest FROM drawing_revision WHERE project=? AND session=? AND file=?",
    );
    const pin = db.prepare(
      "INSERT OR REPLACE INTO drawing_revision VALUES(?,?,?,?,?)",
    );
    for (const row of body.rows) {
      const source = row.data.drawing.id;
      const old = revision.get(project, session, source);
      if (
        old &&
        (Number(old.revision) > row.version || old.digest !== row.hash)
      )
        throw Error("Stale drawing");
      if (action === "approve")
        pin.run(project, session, source, row.version, row.hash);
      else if (!old) throw Error("Unreviewed drawing");
    }
    const pinned = db
      .prepare(
        "SELECT manifest FROM drawing_manifest WHERE project=? AND session=?",
      )
      .get(project, session);
    if (action === "approve") {
      db.prepare("INSERT OR REPLACE INTO drawing_manifest VALUES(?,?,?,?)").run(
        project,
        session,
        manifest,
        id,
      );
    } else if (pinned?.manifest !== manifest) throw Error("Review");
    let entry: string | undefined;
    for (const x of checks) {
      if (action === "post") {
        const prev = db
          .prepare(
            "SELECT fingerprint,receipt FROM validation_log WHERE project=? AND session=? AND file=? AND element=? AND action='approve' ORDER BY seq DESC LIMIT 1",
          )
          .get(project, session, file, x.k);
        if (
          !body.approval ||
          prev?.receipt !== body.approval ||
          prev.fingerprint !== x.fingerprint
        )
          throw Error();
        // Honour pre-migration receipts even when the old claim omitted the file ID.
        if (
          db
            .prepare("SELECT 1 FROM posted_source WHERE project=? AND claim=?")
            .get(project, hash(["element", x.k]))
        )
          throw Error("Legacy posting");
        const existing = db
          .prepare(
            "SELECT receipt,fingerprint FROM posted_source WHERE project=? AND claim=?",
          )
          .get(project, x.claims[0]!);
        if (existing) {
          if (
            typeof existing.receipt !== "string" ||
            existing.fingerprint !== x.fingerprint
          )
            throw Error();
          const original = db
            .prepare(
              "SELECT actor,recorded FROM validation_log WHERE receipt=? AND project=? AND session=? AND file=? AND element=? AND action='post'",
            )
            .get(existing.receipt, project, session, file, x.k);
          if (!original || original.actor !== user) throw Error();
          const stored = db
            .prepare(
              "SELECT entry FROM drawing_post WHERE project=? AND receipt=?",
            )
            .get(project, existing.receipt);
          if (typeof stored?.entry !== "string") throw Error("Receipt");
          db.exec("COMMIT");
          return {
            user,
            entry: stored.entry,
            at: original.recorded,
            id: existing.receipt,
            action,
            file,
            ids,
            session,
          };
        }
        if (!x.row) throw Error("Missing item");
        entry = JSON.stringify(x.row);
        db.prepare("INSERT INTO drawing_post VALUES(?,?,?)").run(
          id,
          project,
          entry,
        );
        for (const claim of x.claims)
          db.prepare("INSERT INTO posted_source VALUES (?,?,?,?)").run(
            project,
            claim,
            id,
            x.fingerprint,
          );
        for (const scope of x.scopes) {
          const clash = db
            .prepare(
              "SELECT 1 FROM posted_scope WHERE project=? AND scope=? AND (integrated=1 OR ?=1 OR item=? OR includes_item=? OR item=?)",
            )
            .get(
              project,
              scope,
              +x.integrated,
              x.item,
              x.item,
              String(x.includes ?? ""),
            );
          if (clash) throw Error();
          db.prepare("INSERT INTO posted_scope VALUES(?,?,?,?,?)").run(
            project,
            scope,
            x.item,
            +x.integrated,
            String(x.includes ?? ""),
          );
        }
      }
      db.prepare(
        "INSERT INTO validation_log(receipt,project,session,file,element,actor,recorded,action,fingerprint,rules) VALUES(?,?,?,?,?,?,?,?,?,?)",
      ).run(
        id,
        project,
        session,
        file,
        x.k,
        user,
        at,
        action,
        x.fingerprint,
        x.audit,
      );
    }
    db.exec("COMMIT");
    return { user, at, id, action, file, ids, session, entry };
  } finally {
    db.close();
  }
}
