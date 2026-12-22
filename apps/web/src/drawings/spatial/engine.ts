import type { RecordSet } from "../archive.ts";
import type { Element } from "../schema.ts";
import { normalize, symbols } from "../observations.ts";

import { inside, type Pin } from "../vector/model.ts";
import { sources } from "../vector/evidence.ts";
import { geometry, Grid, type Emit } from "./geometry.ts";
import {
  evidence,
  key,
  type Spatial,
  type ElementOccurrence as Occ,
  type DrawingView,
  type Relationship,
  type Kind,
} from "./model.ts";

export function linkId(
  r: Pick<Relationship, "from" | "to" | "kind" | "proof">,
) {
  const p = r.proof;
  return key(
    r.from,
    r.to,
    r.kind,
    p.view,
    p.x,
    p.y,
    p.field,
    p.lines.map((l) => l.id),
    p.source,
  );
}
export const dimensionKey = (r: Relationship) =>
  r.proof.lines.length
    ? key(r.proof.view, r.proof.lines[0]!.id)
    : key(r.proof.view, r.proof.x, r.proof.y, r.proof.field);
export function indexes(s: Spatial) {
  return {
    views: new Map(s.views.map((v) => [v.id, v])),
    instances: new Map(s.instances.map((v) => [v.id, v])),
    occurrences: new Map(s.occurrences.map((o) => [o.id, o])),
  };
}
export async function resolveSpatial(
  rows: RecordSet[],
  tolerance: number,
  metres: number,
  previous: Spatial | undefined,
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  const { project, session } = rows[0]!;
  if (
    rows.some((r) => r.project !== project || r.session !== session) ||
    !(tolerance >= 0.01 && tolerance <= 10 && metres >= 0 && metres <= 10)
  )
    throw Error("Scope");
  const s: Spatial = {
    version: 1,
    revision: crypto.randomUUID(),
    project,
    session,
    files: rows.map((r) => ({ id: r.data.drawing.id, version: r.version })),
    tolerance,
    metres,
    views: [],
    instances: [],
    types: [],
    occurrences: [],
    links: [],
    limited: false,
  };
  const elements = new Map<string, Element>(),
    views = new Map<string, DrawingView>(),
    tags = new Map<string, Occ[]>(),
    seen = new Set<string>(),
    used = new Set<string>(),
    typeIds = new Map<string, Spatial["types"][number]>();
  const limit = () => {
    s.limited = true;
  };
  const emit: Emit = (a, b, kind, proof, confidence, conflict = false) => {
    if (s.links.length >= 25000) {
      limit();
      return;
    }
    const r = { kind, from: a.id, to: b?.id ?? null, proof },
      id = linkId(r);
    if (used.has(id)) return;
    used.add(id);
    s.links.push({
      ...r,
      id,
      confidence,
      conflict,
      review: "pending",
      updated: null,
      note: "",
    });
  };
  for (const row of rows) {
    const a = row.data,
      d = a.drawing,
      file = d.id;
    const perPage = new Map<number, Element[]>();
    for (const e of a.extracted_elements) {
      if (e.review_status === "rejected") continue;
      const id = key(file, e.element_id),
        name = e.element_type ?? e.classification?.type ?? null;
      const type = key(
        e.category_id,
        e.library_item_id,
        name,
        e.classification?.subtype ?? null,
        name && e.tag_or_name ? normalize(e.tag_or_name) : id,
        e.floor_level,
      );
      // Only facts supported independently for every member of this type.
      const claims: Record<string, number | string> = {};
      for (const f of e.field_evidence) {
        const field = f.field.replace(/^dimensions_m\./u, "");
        if (
          (f.method !== "manual" && f.method !== "written") ||
          e.conflicting_fields?.includes(field)
        )
          continue;
        const n = e.dimensions_m[field as keyof Element["dimensions_m"]];
        if (typeof n === "number") claims[field] = n;
        if (field === "material_spec" && e.material_spec)
          claims[field] = e.material_spec;
      }
      const existing = typeIds.get(type);
      if (!existing) {
        const shared = {
          id: type,
          name,
          item: e.library_item_id,
          category: e.category_id,
          properties: claims,
        };
        typeIds.set(type, shared);
        s.types.push(shared);
      } else
        for (const field of Object.keys(existing.properties))
          if (existing.properties[field] !== claims[field])
            delete existing.properties[field];
      elements.set(id, e);
      s.instances.push({
        id,
        element: e.element_id,
        file,
        type,
        tag: e.tag_or_name,
        count: e.count,
        dimensions: e.dimensions_m,
        floor: e.floor_level ?? d.floor_level,
      });
      for (const page of new Set(e.source_references.map((p) => p.page))) {
        const group = perPage.get(page) ?? [];
        group.push(e);
        perPage.set(page, group);
      }
    }
    for (const sheet of a.sheets ?? []) {
      progress(sheet.page);
      await new Promise((r) => setTimeout(r, 0));
      signal.throwIfAborted();
      const v = await (
          await import("../vector/engine.ts")
        ).loadPage(row, sheet, signal),
        texts = sources(a, sheet),
        points: Occ[] = [];
      const textIndex = new Map(texts.map((t) => [key(t.x, t.y), t.origin]));
      const origins = [...new Set(texts.map((x) => x.origin))];
      if (v?.shapes.length) origins.push("Vector");
      const regions = (sheet.regions ?? [])
        .filter(
          (r) =>
            !["overview", "tile", "focus"].includes(r.kind) &&
            r.state !== "failed",
        )
        .sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h);
      const pageRole = [
        ["plan", /^(?:plan\b|مسقط)/iu],
        ["section", /^(?:section\b|مقطع|قطاع)/iu],
        ["detail", /^(?:detail\b|تفصيل)/iu],
        ["schedule", /^(?:schedule\b|جدول)/iu],
        ["elevation", /^(?:elevation view|واجهة)/iu],
        ["notes", /^(?:general notes|ملاحظات عامة)/iu],
      ] as const;
      const named = pageRole.filter(([, re]) =>
        texts.some((t) => t.trusted && re.test(t.text.trim())),
      );
      const view = (p?: Pin) => {
        const region = p && regions.find((r) => inside(r.box, p)),
          id = key(file, sheet.id, region?.id ?? "P");
        let x = views.get(id);
        if (!x) {
          x = {
            id,
            file,
            page: sheet.page,
            sheet: sheet.id,
            region: region?.id ?? "P",
            kind: region?.kind ?? (named.length === 1 ? named[0]![0] : "sheet"),
            number: sheet.number ?? d.sheet_number,
            revision: sheet.revision ?? d.revision,
            edition: row.edition,
            floor: sheet.floor ?? d.floor_level,
            sources: origins,
          };
          views.set(id, x);
          s.views.push(x);
        }
        return x;
      };
      view();
      const index = new Grid<Occ>(1, 1, limit);
      for (const e of perPage.get(sheet.page) ?? []) {
        const instance = key(file, e.element_id);
        const anchors = e.source_references.filter(
          (p) => p.page === sheet.page,
        );
        const locations = new Set(anchors.map((p) => key(p.x, p.y)));
        for (const p of anchors) {
          if (p.page !== sheet.page) continue;
          const area = view(p),
            id = key(instance, sheet.id, p.x, p.y);
          if (seen.has(id)) continue;
          if (s.occurrences.length >= 50000) {
            limit();
            break;
          }
          seen.add(id);
          const fields = e.field_evidence.filter(
            (f) =>
              f.page === p.page &&
              ((f.x === p.x && f.y === p.y) ||
                (p === anchors[0] && !locations.has(key(f.x, f.y)))),
          );
          const shapes =
            e.classification?.evidence
              .filter(
                (f) =>
                  f.page === p.page &&
                  f.source === "vector" &&
                  f.x === p.x &&
                  f.y === p.y,
              )
              .map((f) => f.id.split("/").at(-1)!)
              .filter((x) => sheet.vector?.reviews[x] !== "rejected") ?? [];
          const o: Occ = {
            id,
            instance,
            view: area.id,
            x: p.x,
            y: p.y,
            source:
              fields[0]?.origin ??
              (fields[0]?.method === "manual"
                ? "Manual"
                : (textIndex.get(key(p.x, p.y)) ?? "Reference")),
            shapes,
          };
          points.push(o);
          s.occurrences.push(o);
          const tag = normalize(e.tag_or_name ?? "");
          if (tag) {
            const list = tags.get(tag) ?? [];
            list.push(o);
            tags.set(tag, list);
          }
          for (const f of fields) {
            const field = f.field.replace(/^dimensions_m\./u, ""),
              written = e.dimensions_m[field as keyof Element["dimensions_m"]];
            const kind =
              field === "count"
                ? "count"
                : field === "level"
                  ? "level"
                  : field === "axis"
                    ? "axis"
                    : Object.hasOwn(e.dimensions_m, field)
                      ? "dimension"
                      : null;
            if (!kind) continue;
            emit(
              o,
              null,
              kind,
              {
                ...evidence(o, f.origin ?? f.method, f.quote ?? ""),
                x: f.x,
                y: f.y,
                view: view(f).id,
                field,
                written: kind === "count" ? e.count : (written ?? null),
              },
              f.confidence ?? 0.6,
              f.method === "inferred" ||
                !!e.conflicting_fields?.includes(field),
            );
          }
          const dx = v ? (3 * tolerance) / v.width : 0.005,
            dy = v ? (3 * tolerance) / v.height : 0.005;
          const candidates = index.query({
            x: p.x - dx,
            y: p.y - dy,
            right: p.x + dx,
            bottom: p.y + dy,
          });
          for (const q of candidates) {
            if (
              o.view !== q.view ||
              o.instance === q.instance ||
              Math.hypot((p.x - q.x) / dx, (p.y - q.y) / dy) > 1
            )
              continue;
            const shared = shapes.some((id) => q.shapes.includes(id));
            emit(
              q,
              o,
              shared ? "possibleDuplicate" : "near",
              evidence(
                q,
                q.source + " + " + o.source,
                shared ? shapes.join(", ") : "",
              ),
              shared ? 0.48 : 0.2,
              shared,
            );
          }
          index.add({ x: p.x, y: p.y, right: p.x, bottom: p.y }, o);
        }
      }
      if (v && points.length)
        await geometry(s, v, sheet, points, texts, emit, signal);
    }
  }
  const level = (o: Occ) =>
    elements.get(o.instance)!.floor_level ?? views.get(o.view)!.floor;
  const role = (o: Occ) => {
    const k = views.get(o.view)!.kind,
      e = elements.get(o.instance)!;
    if (k !== "sheet") return k;
    if (
      e.field_evidence.some(
        (f) =>
          f.page === views.get(o.view)!.page && f.field.endsWith("_header"),
      )
    )
      return "schedule";
    return "sheet";
  };
  // Resolve explicit paired call-outs even when the local tags differ.
  const bySheetTag = new Map<string, Occ[]>();
  for (const [tag, group] of tags)
    for (const o of group) {
      const number = views.get(o.view)!.number;
      if (!number) continue;
      const k = key(normalize(number), tag),
        list = bySheetTag.get(k) ?? [];
      list.push(o);
      bySheetTag.set(k, list);
    }
  for (const [index, o] of s.occurrences.entries()) {
    if (index % 250 === 0) {
      await new Promise((r) => setTimeout(r, 0));
      signal.throwIfAborted();
    }
    const view = views.get(o.view)!;
    for (const f of elements.get(o.instance)!.field_evidence) {
      if (f.page !== view.page || f.x !== o.x || f.y !== o.y || !f.quote)
        continue;
      const ids = symbols(f.quote).slice(0, 8).map(normalize);
      for (const number of ids)
        for (const tag of ids) {
          if (number === tag) continue;
          const candidates = bySheetTag.get(key(number, tag)) ?? [];
          if (candidates.length > 16) limit();
          for (const b of candidates.slice(0, 16))
            if (o.view !== b.view)
              emit(
                o,
                b,
                "reference",
                evidence(o, f.origin ?? f.method, f.quote),
                0.65,
                candidates.length > 1 || f.method === "inferred",
              );
        }
    }
  }
  for (const [tag, group] of tags) {
    if (group.length < 2) continue;
    const plan = group.filter(
      (o) =>
        role(o) === "plan" &&
        (o.shapes.length ||
          o.source === "vision" ||
          o.source === "manual" ||
          o.source === "Vision"),
    );
    const counts = new Map<string, Set<string>>();
    for (const o of plan) {
      const sites = counts.get(o.view) ?? new Set<string>();
      sites.add(key(o.x, o.y));
      counts.set(o.view, sites);
    }
    const refs = group.filter((o) =>
      ["section", "detail", "schedule", "elevation", "notes"].includes(role(o)),
    );
    const refSet = new Set(refs);
    for (const [i, o] of group.entries()) {
      if (i && i % 250 === 0) {
        await new Promise((r) => setTimeout(r, 0));
        signal.throwIfAborted();
      }
      const a = elements.get(o.instance)!,
        va = views.get(o.view)!;
      const candidates = refSet.has(o)
        ? group
            .slice(Math.max(0, i - 4), i)
            .filter((x) => refSet.has(x) && role(x) !== role(o))
        : [
            ...refs.slice(0, 32),
            ...group.slice(Math.max(0, i - 4), i).filter((x) => !refSet.has(x)),
          ];
      if (refs.length > 32) limit();
      for (const q of candidates) {
        const b = elements.get(q.instance)!,
          vb = views.get(q.view)!,
          k = role(q);
        const sameFloor = !!level(o) && level(o) === level(q);
        const scope = level(o) && level(q) && !sameFloor;
        const revision =
          va.number &&
          va.number === vb.number &&
          (va.revision !== vb.revision || va.edition !== vb.edition);
        const grid = ["axis", "grid"].some(
          (k) =>
            a.additional_properties[k] != null &&
            a.additional_properties[k] === b.additional_properties[k],
        );
        const explicit =
          !!vb.number &&
          a.field_evidence.some(
            (f) =>
              f.page === va.page &&
              symbols(f.quote ?? "").some(
                (x) => normalize(x) === normalize(vb.number!),
              ),
          );
        const sameType =
          (!!a.library_item_id && a.library_item_id === b.library_item_id) ||
          (!!a.element_type && a.element_type === b.element_type);
        const enough =
          explicit ||
          o.instance === q.instance ||
          (sameFloor && (grid || sameType));
        if (o.instance === q.instance && o.view === q.view) continue;
        const first = a.additional_properties.instanceId,
          second = b.additional_properties.instanceId;
        const distinct = first && second && first !== second;
        const samePosition = o.view === q.view && o.x === q.x && o.y === q.y;
        const commonShape =
          o.view === q.view && o.shapes.some((id) => q.shapes.includes(id));
        const distinctPlacement =
          o.view === q.view && !samePosition && !commonShape;
        if (
          o.instance !== q.instance &&
          !refSet.has(q) &&
          !refSet.has(o) &&
          !explicit &&
          !revision &&
          !(first && first === second) &&
          (distinct || distinctPlacement || scope)
        ) {
          if (sameType)
            emit(o, q, "sameType", evidence(q, q.source, tag), 0.5, false);
          continue;
        }
        const kind: Kind =
          k === "schedule"
            ? "schedule"
            : k === "notes"
              ? "reference"
              : k === "section" || k === "detail" || k === "elevation"
                ? k
                : explicit
                  ? "reference"
                  : sameType && scope
                    ? "sameType"
                    : "possibleDuplicate";
        const conflict = !!(
          scope ||
          revision ||
          !enough ||
          kind === "possibleDuplicate" ||
          (a.material_spec &&
            b.material_spec &&
            a.material_spec !== b.material_spec) ||
          (a.count != null && b.count != null && a.count !== b.count) ||
          Object.entries(a.dimensions_m).some(
            ([f, n]) =>
              n != null &&
              b.dimensions_m[f as keyof Element["dimensions_m"]] != null &&
              b.dimensions_m[f as keyof Element["dimensions_m"]] !== n,
          )
        );
        const proof = evidence(
          q,
          o.source + " + " + q.source,
          [
            tag,
            va.number,
            vb.number,
            level(o),
            level(q),
            va.revision,
            vb.revision,
            a.additional_properties.axis,
            b.additional_properties.axis,
            b.material_spec,
          ]
            .filter((x) => x != null)
            .join(" · "),
        );
        emit(o, q, kind, proof, enough ? 0.72 : 0.29, conflict);
        if (
          counts.has(o.view) &&
          b.count != null &&
          ["schedule", "notes"].includes(k)
        ) {
          const total = counts.get(o.view)!.size;
          emit(
            o,
            q,
            "count",
            { ...proof, field: "count", written: b.count, measured: total },
            0.52,
            conflict || total !== b.count,
          );
        }
      }
    }
  }
  const { occurrences } = indexes(s),
    dimensions = new Map<string, Set<string>>();
  for (const r of s.links)
    if (r.kind === "dimension") {
      const k = dimensionKey(r),
        ids = dimensions.get(k) ?? new Set<string>();
      ids.add(occurrences.get(r.from)!.instance);
      dimensions.set(k, ids);
    }
  const prior = new Map(previous?.links.map((r) => [r.id, r]));
  const before = previous && indexes(previous),
    now = indexes(s);
  function unchanged(id: string | null) {
    if (!id) return true;
    const o = occurrences.get(id),
      old = before?.occurrences.get(id);
    if (!o || !old || !before) return false;
    return (
      key(o, now.instances.get(o.instance), views.get(o.view)) ===
      key(old, before.instances.get(old.instance), before.views.get(old.view))
    );
  }
  for (const r of s.links) {
    if (r.kind === "dimension" && dimensions.get(dimensionKey(r))!.size > 1)
      r.conflict = true;
    const old = prior.get(r.id);
    if (
      old?.updated &&
      unchanged(r.from) &&
      unchanged(r.to) &&
      old.conflict === r.conflict &&
      key(old.proof) === key(r.proof)
    )
      Object.assign(r, {
        updated: old.updated,
        note: old.note,
        review: old.review,
      });
  }
  for (const r of prior.values())
    if (
      r.proof.source === "Manual" &&
      occurrences.get(r.from)?.view === r.proof.view &&
      r.to &&
      occurrences.has(r.to)
    )
      s.links.push(
        r.review === "approved" && (!unchanged(r.from) || !unchanged(r.to))
          ? { ...r, review: "pending", conflict: true }
          : r,
      );
  return s;
}
