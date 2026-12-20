import { boq, derive, drawingId } from "../../boq/store.ts";
import { apiOrigin, validationRequest } from "../vision.ts";
import { spatialFor, records, type RecordSet } from "../archive.ts";
import { key } from "../spatial/model.ts";
import { calculate } from "../bridge.ts";
import { compact, receipt, type Receipt } from "./protocol.ts";
import { contexts, evaluate } from "./engine.ts";
import type { Finding } from "./registry.ts";
export type Audit = {
  at: string;
  actor: string;
  action: string;
  findings: Finding[];
  receipt?: Receipt;
  mirror?: ReturnType<typeof derive>;
};
export type Journal = Record<string, Audit>;
export async function authorize(
  rows: RecordSet[],
  row: RecordSet,
  ids: string[],
  action: "approve" | "post",
  pass: string,
  consent: () => boolean,
) {
  const { project, session } = row,
    file = row.data.drawing.id;
  const spatial = await spatialFor(session);
  const ctx = contexts(rows, spatial, boq.getBOQItems());
  const audits: Journal = Object.create(null);
  const posting = action === "post";
  const entries = ids.map((id) => {
    const c = ctx.get(key(file, id));
    if (!c) throw Error("Review");
    const gate = evaluate(c);
    if (!gate.canApprove || (posting && !gate.canPost)) throw Error("Review");
    audits[id] = {
      at: new Date().toISOString(),
      actor: "local",
      action: posting ? "queued" : action,
      findings: gate.findings,
    };
    return gate.ready ? calculate(c) : null;
  });
  if (!apiOrigin) return audits;
  if (!consent()) throw new DOMException("Cancelled", "AbortError");
  const payload = {
    session,
    file,
    ids,
    action,
    approval: posting ? row.validation?.[ids[0]!]?.receipt?.id : undefined,
    rows: rows.map(compact),
    spatial,
  };
  const { entry, ...ack } = receipt.parse(
    await validationRequest(project, session, pass, payload),
  );
  if (
    ack.user !== boq.user ||
    ack.action !== action ||
    ack.session !== session ||
    ack.file !== file ||
    key(ack.ids) !== key(ids)
  )
    throw Error("Review");
  const latest = (await records()).filter((r) => r.session === session);
  if (
    latest.length !== rows.length ||
    rows.some(
      (r) =>
        !latest.some(
          (v) =>
            v.data.drawing.id === r.data.drawing.id && v.version === r.version,
        ),
    ) ||
    (await spatialFor(session))?.revision !== spatial?.revision
  )
    throw Error("Review");
  for (const id of ids)
    audits[id] = {
      ...audits[id]!,
      receipt: ack,
      actor: ack.user,
      at: ack.at,
      action,
    };
  if (posting) {
    const expected = entries[0];
    if (!expected || !entry) throw Error("Missing validated entry");
    const item = derive(JSON.parse(entry));
    if (
      item.id !== ack.id ||
      item.elementId !== ids[0] ||
      drawingId(item) !== file ||
      item.recordId !== expected.recordId ||
      item.unit !== expected.unit ||
      item.gross !== expected.gross ||
      item.libraryItemId !== expected.libraryItemId
    )
      throw Error("Review");
    if (
      boq
        .getBOQItems()
        .some(
          (x) =>
            x.calculatorId === "drawing" &&
            (x.recordId === item.recordId ||
              (drawingId(x) === file && x.elementId === item.elementId)),
        )
    )
      throw Error("Duplicate");
    audits[item.elementId]!.mirror = {
      ...item,
      inputs: JSON.stringify({ ...JSON.parse(item.inputs!), validation: ack }),
    };
  }
  return audits;
}
