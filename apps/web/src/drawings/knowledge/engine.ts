import {
  Graph,
  id,
  fragment,
  type Origin,
  type Scope,
  type Piece,
  type Predicate,
} from "./graph.ts";
import {
  catalogue,
  documentFacts,
  drawing,
  elementId,
  occurrence,
  posted,
  projectNode,
  sheet,
} from "./sources.ts";
import { currentSnapshot, type Spatial } from "../spatial/model.ts";
import { indexes } from "../spatial/engine.ts";
import { blocked } from "../spatial/review.ts";
import type { RecordSet } from "../archive.ts";
import { boq, drawingId } from "../../boq/store.ts";
import { catalogueVersion } from "../../library/catalog.ts";
import { identity } from "../review.ts";
import { fields } from "../schema.ts";
export type Change = Pick<RecordSet, "at" | "event" | "version" | "edition">;
function history(row: RecordSet, log: Change[]) {
  const file = row.data.drawing.id,
    w = fragment({ source: "Archive", file, at: row.at });
  let last = drawing(file);
  for (const entry of log) {
    if (entry.version >= row.version) continue;
    const origin = { source: entry.event, at: entry.at, file };
    const old = w.node(
      "Drawing",
      id(file, entry.version),
      row.data.drawing.file_name + " · v" + entry.version,
      { ...entry, current: false },
      origin,
    );
    w.edge(last, "SUPERSEDES", old);
    last = old;
  }
  return w.finish();
}
function spatialFacts(s: Spatial, files: Map<string, RecordSet>) {
  const w = fragment({ source: "Spatial", at: null }),
    { views, instances, occurrences } = indexes(s);
  const instance = (key: string) => {
    const e = instances.get(key)!;
    return elementId(e.file, e.element);
  };
  const point = (key: string) => {
    const p = occurrences.get(key)!,
      v = views.get(p.view)!,
      e = instances.get(p.instance)!;
    return occurrence(e.file, e.element, v.page, p.x, p.y);
  };
  const byId = new Map(
    [...files].flatMap(([file, r]) =>
      r.data.extracted_elements.map(
        (e) => [elementId(file, e.element_id), e] as const,
      ),
    ),
  );
  for (const v of s.views) {
    const row = files.get(v.file);
    if (!row) continue;
    const origin = { source: "Spatial", at: row.at, file: v.file };
    w.edge(
      sheet(v.file, v.page),
      "CONTAINS",
      w.node(
        "DrawingView",
        id("view", v.id),
        v.kind + " · p." + v.page,
        {
          number: v.number,
          level: v.floor,
          revision: v.revision,
          sources: v.sources,
        },
        origin,
      ),
      "recorded",
      origin,
    );
  }
  for (const o of s.occurrences) {
    const v = views.get(o.view);
    if (!v || instances.get(o.instance)?.file !== v.file) continue;
    w.edge(point(o.id), "APPEARS_IN", id("view", v.id), "recorded", {
      source: o.source,
      file: v.file,
      at: files.get(v.file)!.at,
      position: { page: v.page, x: o.x, y: o.y },
    });
  }
  const shared = new Map(s.types.map((t) => [t.id, t]));
  for (const r of s.links) {
    const a = occurrences.get(r.from),
      b = r.to ? occurrences.get(r.to) : null,
      v = views.get(r.proof.view);
    if (
      !a ||
      !v ||
      !files.has(v.file) ||
      !instances.has(a.instance) ||
      !views.has(a.view) ||
      (r.to && (!b || !instances.has(b.instance) || !views.has(b.view)))
    )
      continue;
    const origin: Origin = {
      source: r.proof.source,
      at: r.updated ?? files.get(v.file)!.at,
      file: v.file,
      position: { page: v.page, x: r.proof.x, y: r.proof.y },
    };
    const ev = w.node(
      "Evidence",
      id("link", r.id),
      r.proof.text || r.note || r.kind,
      {
        relation: r.kind,
        review: r.review,
        conflict: r.conflict,
        note: r.note,
        field: r.proof.field,
        written: r.proof.written,
        measured: r.proof.measured,
        confidence: r.confidence,
      },
      origin,
    );
    const left = instance(a.instance),
      right = b ? instance(b.instance) : null;
    w.edge(ev, "APPEARS_IN", id("view", v.id), r.review, origin);
    w.edge(left, "SUPPORTED_BY_EVIDENCE", ev, r.review, origin);
    if (r.review === "rejected") continue;
    if (r.conflict)
      w.edge(left, "CONFLICTS_WITH", right ?? ev, r.review, origin);
    if (!b || !right) continue;
    w.edge(right, "SUPPORTED_BY_EVIDENCE", ev, r.review, origin);
    w.edge(point(a.id), "SPATIAL_LINK", point(b.id), r.review, {
      ...origin,
      source: r.kind,
    });
    if (left === right) continue;
    const confirmed = r.review === "approved";
    const identity =
      confirmed && ["sameInstance", "possibleDuplicate"].includes(r.kind);
    const kind: Predicate = identity
      ? "SAME_INSTANCE"
      : !confirmed
        ? "SPATIAL_LINK"
        : r.kind === "connected"
          ? "CONNECTED_TO"
          : r.kind === "contains"
            ? "CONTAINS"
            : [
                  "schedule",
                  "reference",
                  "section",
                  "detail",
                  "elevation",
                ].includes(r.kind)
              ? "REFERENCED_IN"
              : "SPATIAL_LINK";
    w.edge(left, kind, right, r.review, { ...origin, source: r.kind });
    const x = byId.get(left),
      y = byId.get(right);
    if (!x || !y) continue;
    if (identity || r.kind === "sameType" || r.kind === "schedule") {
      const mismatch =
        fields.some(
          (f) =>
            x.dimensions_m[f] != null &&
            y.dimensions_m[f] != null &&
            x.dimensions_m[f] !== y.dimensions_m[f],
        ) ||
        (x.material_spec &&
          y.material_spec &&
          x.material_spec !== y.material_spec);
      if (mismatch)
        w.edge(left, "CONFLICTS_WITH", right, "pending", {
          ...origin,
          source: "properties",
        });
    }
    // Only explicitly reviewed same-type links can supply inherited evidence.
    if (
      !confirmed ||
      r.conflict ||
      r.kind !== "sameType" ||
      x.review_status !== "approved" ||
      y.review_status !== "approved"
    )
      continue;
    for (const [from, to, receiver, donor] of [
      [a, b, x, y],
      [b, a, y, x],
    ] as const) {
      const donorType = shared.get(instances.get(to.instance)!.type);
      if (
        !donorType ||
        !receiver.library_item_id ||
        receiver.library_item_id !== donor.library_item_id
      )
        continue;
      const t = id("shared", to.instance, from.instance);
      for (const [k, value] of Object.entries(donorType.properties)) {
        const f = fields.find((f) => f === k);
        if (
          f
            ? receiver.dimensions_m[f] != null ||
              donor.dimensions_m[f] !== value
            : k !== "material_spec" ||
              receiver.material_spec != null ||
              donor.material_spec !== value
        )
          continue;
        if (
          !donor.field_evidence.some(
            (p) =>
              p.field.replace(/^dimensions_m\./, "") === k &&
              ["written", "manual"].includes(p.method),
          )
        )
          continue;
        const target = instance(from.instance),
          fact = id(instance(to.instance), f ?? "spec");
        w.node(
          "ElementType",
          t,
          donorType.name ?? donor.library_item_id!,
          {},
          origin,
        );
        w.edge(t, "DERIVED_FROM", instance(to.instance), "approved", origin);
        w.edge(
          t,
          f ? "HAS_DIMENSION" : "HAS_SPECIFICATION",
          fact,
          "approved",
          origin,
        );
        w.edge(target, "INHERITS_FROM", t, "approved", origin);
        w.edge(
          target,
          f ? "HAS_DIMENSION" : "HAS_SPECIFICATION",
          fact,
          "inherited",
          origin,
        );
      }
    }
  }
  return w.finish();
}
export function update(
  g: Graph,
  rows: RecordSet[],
  snapshot: Spatial | undefined,
  logs: Map<string, Change[]>,
  projection?: { entries: ReturnType<typeof boq.getBOQItems> },
) {
  const scope = g.scope;
  if (
    (!projection && scope.project !== boq.projectId) ||
    !scope.user ||
    !scope.session ||
    rows.some((r) => r.project !== scope.project || r.session !== scope.session)
  )
    throw Error("Scope");
  const parts = new Map<string, { stamp: string; build: () => Piece }>();
  const files = new Map(rows.map((r) => [r.data.drawing.id, r]));
  const s = currentSnapshot(snapshot, rows);
  const held = blocked(s);
  // Existing drawing review holds remain in force when a session snapshot is stale.
  if (
    snapshot &&
    !s &&
    snapshot.project === scope.project &&
    snapshot.session === scope.session
  )
    for (const k of blocked(snapshot)) held.add(k);

  const root = fragment({ source: "Workspace", at: null });
  root.node(
    "Project",
    projectNode,
    (projection ? "" : boq.settings.project) || scope.project,
    {
      spatial: s?.limited
        ? "partial"
        : s
          ? "current"
          : snapshot
            ? "stale"
            : "unavailable",
    },
  );
  parts.set("project", {
    stamp: id(projection ? "" : boq.settings.project, s?.revision, !!snapshot),
    build: root.finish,
  });
  parts.set("library", { stamp: String(catalogueVersion), build: catalogue });
  const members = new Set<string>();
  const tagged = new Map<string, string[]>();
  for (const [file, row] of files) {
    parts.set("file:" + file, {
      stamp: id(row.version, row.at),
      build: () => documentFacts(row),
    });
    const changes = logs.get(file) ?? [];
    parts.set("history:" + file, {
      stamp: id(row.version, changes.length),
      build: () => history(row, changes),
    });
    for (const e of row.data.extracted_elements) {
      members.add(elementId(file, e.element_id));
      if (!e.tag_or_name || e.review_status === "rejected") continue;
      const k = identity(row.data, e),
        list = tagged.get(k) ?? [];
      list.push(elementId(file, e.element_id));
      tagged.set(k, list);
    }
  }
  for (const [k, list] of tagged)
    if (list.length > 1)
      parts.set("ambiguous:" + k, {
        stamp: JSON.stringify(list),
        build: () => {
          const w = fragment({
            source: "Coincident source or instance ID",
            at: null,
          });
          for (const n of list.slice(1))
            w.edge(list[0]!, "CONFLICTS_WITH", n, "pending");
          return w.finish();
        },
      });
  if (s)
    parts.set("spatial", {
      stamp: s.revision,
      build: () => spatialFacts(s, files),
    });
  for (const r of projection?.entries ?? boq.getBOQItems()) {
    const file = drawingId(r);
    if (!file || !r.elementId || !members.has(elementId(file, r.elementId)))
      continue;
    const meta = JSON.parse(r.inputs);
    if (
      meta.deleted ||
      meta.session !== scope.session ||
      meta.element?.element_id !== r.elementId
    )
      continue;
    parts.set("boq:" + r.id, { stamp: r.modified, build: () => posted(r) });
  }
  g.sync(parts);
  return held;
}
export const createGraph = (scope: Scope) => new Graph(scope);
