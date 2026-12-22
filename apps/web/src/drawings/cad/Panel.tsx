import { coordinateValue } from "../observations.ts";
import { useEffect, useMemo, useState } from "react";
import {
  blank,
  type Analysis,
  type Element,
  type Position,
} from "../schema.ts";
import type { Translate } from "../../preferences.tsx";
import type { RecordSet } from "../archive.ts";
import { type Cad, hit, pin, visible } from "./reader.ts";
import type { Feature } from "./dxf.ts";
import { units, type Unit } from "./model.ts";
import { get, num, sub, cross, type P } from "./geometry.ts";
type Settings = NonNullable<Analysis["cad"]>;
export function initialCAD({ doc, hide }: Cad): Settings {
  return {
    unit: doc.unit,
    code: doc.unitCode,
    factor: doc.unit ? units[doc.unit] : null,
    approval: "",
    inactive: [],
    excluded: [...hide],
    references: [],
    layouts: doc.spaces.map((s) => s.name),
    issues: [...doc.issues].map(([k, n]) => (k + " × " + n).slice(0, 1000)),
  };
}
function candidate(a: Analysis, f: Feature, p: Position) {
  const e = blank(p),
    cfg = a.cad!,
    factor = cfg.factor;
  e.cad = {
    id: f.id,
    layer: f.layer,
    parents: f.parents,
    type: f.source.type,
    unit: cfg.unit,
    factor,
    approval: cfg.approval,
    conflict: f.conflict,
    properties: f.measures,
    point: f.points[0]!,
  };
  e.tag_or_name =
    (f.block || f.text || f.source.type).slice(0, 800) + " #" + f.id;
  e.extraction_method = "written";
  const evidence = (field: string, quote: string) =>
    e.field_evidence.push({
      ...p,
      field,
      method: "written",
      origin: "cad",
      file_id: a.drawing.id,
      region_id: f.id,
      quote: quote.slice(0, 3000),
    });
  evidence("tag_or_name", e.tag_or_name);
  if (
    f.source.type === "INSERT" &&
    num(f.source.g, 70, 1) === 1 &&
    num(f.source.g, 71, 1) === 1
  ) {
    e.count = 1;
    evidence("count", "INSERT #" + f.id);
  }
  if (factor && !f.approximate && !f.conflict) {
    const field =
      f.source.type === "LINE"
        ? "length"
        : f.source.type === "CIRCLE"
          ? "diameter"
          : null;
    if (
      field &&
      f.measures[field] &&
      coordinateValue(f.measures[field], factor) <= 1e9
    ) {
      e.dimensions_m[field] = coordinateValue(f.measures[field], factor);
      evidence(
        field,
        field +
          " " +
          f.measures[field] +
          " × " +
          factor +
          " m · " +
          (cfg.approval || "$INSUNITS " + cfg.code),
      );
      if (cfg.unit)
        e.field_evidence.at(-1)!.conversion = {
          raw: String(f.measures[field]),
          unit: cfg.unit,
          factor: String(factor),
          base: "m",
          value: String(e.dimensions_m[field]),
          source: cfg.approval || "$INSUNITS " + cfg.code,
        };
    }
    if (
      ["LWPOLYLINE", "POLYLINE"].includes(f.source.type) &&
      f.closed &&
      f.points.length <= 500 &&
      f.points.every((v) => v[2] === f.points[0]![2])
    ) {
      e.geometry = {
        shape: "polygon",
        coordinates: f.points.map(([x, y]) => [
          coordinateValue(x, factor),
          coordinateValue(y, factor),
        ]),
        segments: [],
      };
      evidence("geometry", "WCS × " + factor + " m · " + f.id);
    }
  }
  return e;
}
type Props = {
  t: Translate;
  page: number;
  cad: Cad;
  data: Analysis;
  point: Position;
  jump: (p: Position) => void;
  edit: (e: Element) => void;
  group: RecordSet[];
  redraw: () => void;
  save: (a: Analysis) => void;
};
const raw = (g: Map<number, string[]>) => JSON.stringify(Object.fromEntries(g));
function local(q: P, ucs: Cad["doc"]["ucs"]) {
  if (!ucs) return null;
  const d = sub(q, ucs.origin);
  return [ucs.x, ucs.y, cross(ucs.x, ucs.y)].map((v) =>
    v.reduce((a, k, i) => a + k * d[i]!, 0),
  );
}
export function Panel({
  t,
  page,
  cad,
  data,
  point,
  jump,
  edit,
  group,
  redraw,
  save,
}: Props) {
  const { doc, hide } = cad,
    s = doc.spaces[page - 1]!,
    cfg = data.cad!;
  const [q, search] = useState(""),
    [layer, setLayer] = useState(""),
    [only, conflicts] = useState(false),
    [rev, refresh] = useState(0),
    [limit, more] = useState(40);
  const [unit, setUnit] = useState(cfg.unit ?? ""),
    [factor, setFactor] = useState(String(cfg.factor ?? "")),
    [approval, note] = useState(cfg.approval),
    [refs, link] = useState(cfg.references);
  const [picked, choose] = useState<{ p: Position; f: Feature }>();
  const selected = useMemo(
    () =>
      picked &&
      picked.p.x === point.x &&
      picked.p.y === point.y &&
      visible(picked.f, hide)
        ? picked.f
        : hit(s, point.x, point.y, hide),
    [s, point, rev, hide, picked],
  );
  useEffect(() => {
    cad.selected = selected?.id ?? "";
    redraw();
  }, [selected, cad]);
  const filtered = useMemo(
    () =>
      s.items.filter(
        (f) =>
          visible(f, hide) &&
          (!only || f.conflict || f.approximate) &&
          [
            f.id,
            f.source.type,
            f.text,
            f.block,
            f.layer,
            ...f.source.children
              .filter((c) => c.type === "ATTRIB")
              .map((c) => get(c.g, 1)),
          ]
            .join(" ")
            .toLowerCase()
            .includes(q.trim().toLowerCase()),
      ),
    [q, s, only, rev, hide],
  );
  const xrefs = [...doc.blocks.values()].filter(
    (b) => b.xref || num(b.definition.g, 70) & 12,
  );
  const others = group.filter((x) => x.data.drawing.id !== data.drawing.id);
  const unresolved = xrefs.filter(
    (b) =>
      !refs.some(
        (r) =>
          r.name === get(b.definition.g, 2) &&
          others.some((x) => x.data.drawing.id === r.file && x.hash === r.hash),
      ),
  );
  const changed =
    cfg.factor !== (factor ? Number(factor) : null) ||
    cfg.unit !== (unit || null);
  const dirty =
    cfg.excluded.length !== hide.size || cfg.excluded.some((k) => !hide.has(k));
  const available = [...doc.layers.values()].filter((l) =>
    l.name.toLowerCase().includes(layer.toLowerCase()),
  );
  const f = selected;
  return (
    <section className="card cadTools">
      <div className="planBar">
        <strong>DXF · {s.name}</strong>
        <span>
          {s.model
            ? t("النموذج", "Model space")
            : t("لوحة إخراج • مرجع فقط", "Paper space • reference only")}{" "}
          · {s.items.length}
        </span>
        <span>
          $INSUNITS {cfg.code} · {cfg.unit ?? "?"} · {cfg.factor ?? "?"} m
        </span>
        <span>
          {doc.blocks.size} {t("تعريف كتلة", "block definitions")} ·{" "}
          {doc.layers.size} {t("طبقة", "layers")}
        </span>
      </div>
      <details>
        <summary>
          {t(
            "الطبقات والمعايرة والمراجع",
            "Layers, calibration and references",
          )}
        </summary>
        <div className="planBar">
          <label>
            {t("بحث الطبقات", "Layer filter")}
            <input value={layer} onChange={(e) => setLayer(e.target.value)} />
          </label>
          {[true, false].map((show) => (
            <button
              key={String(show)}
              onClick={() => {
                available.forEach((l) =>
                  show ? hide.delete(l.name) : hide.add(l.name),
                );
                refresh(rev + 1);
                redraw();
              }}
            >
              {show
                ? t("إظهار النتائج", "Show matches")
                : t("إخفاء النتائج", "Hide matches")}
            </button>
          ))}
        </div>
        <div className="cadLayers">
          {available.slice(0, 300).map((l) => (
            <label key={l.name}>
              <input
                type="checkbox"
                checked={!hide.has(l.name)}
                onChange={() => {
                  if (hide.has(l.name)) hide.delete(l.name);
                  else hide.add(l.name);
                  refresh(rev + 1);
                  redraw();
                }}
              />
              {l.name} · ACI {l.color} {l.locked ? "🔒" : ""}
              {l.hidden ? t("مخفية", "off") : ""}
              {l.frozen ? "❄" : ""} {get(l.raw, 6)}
            </label>
          ))}
        </div>
        {available.length > 300 &&
          t("أول 300 طبقة، ضيّق البحث.", "First 300 layers, refine search.")}
        <div className="planBar">
          <label>
            {t("وحدة النموذج", "Model unit")}
            <select
              value={unit}
              onChange={(ev) => {
                setUnit(ev.target.value);
                setFactor(String(units[ev.target.value as Unit] ?? ""));
              }}
            >
              <option value="">—</option>
              {Object.keys(units).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            {t("أمتار لكل وحدة", "Metres per unit")}
            <input
              type="number"
              step="any"
              value={factor}
              onChange={(e) => {
                setFactor(e.target.value);
                setUnit("");
              }}
            />
          </label>
          <label>
            {t(
              "مرجع المعايرة واعتماد المهندس",
              "Calibration basis and engineer approval",
            )}
            <input
              maxLength={500}
              value={approval}
              onChange={(e) => note(e.target.value)}
            />
          </label>
        </div>
        {xrefs.length > 0 && (
          <p>
            {t(
              "ربط توثيقي داخل الجلسة فقط. لا تُدمج الملفات. مراجع مفقودة",
              "Session links only. No file merging. Missing references",
            )}{" "}
            · {unresolved.length}
          </p>
        )}
        {xrefs.map((b) => {
          const name = get(b.definition.g, 2);
          return (
            <label key={name}>
              {name} · {b.xref}
              <select
                value={refs.find((r) => r.name === name)?.file ?? ""}
                onChange={(ev) => {
                  const v = others.find(
                    (x) => x.data.drawing.id === ev.target.value,
                  );
                  link([
                    ...refs.filter((x) => x.name !== name),
                    ...(v
                      ? [{ file: v.data.drawing.id, name, hash: v.hash }]
                      : []),
                  ]);
                }}
              >
                <option value="">—</option>
                {others.map((o) => (
                  <option key={o.data.drawing.id} value={o.data.drawing.id}>
                    {o.data.drawing.file_name} · {o.edition}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
        <button
          disabled={
            changed &&
            (!approval.trim() ||
              !Number.isFinite(Number(factor)) ||
              Number(factor) <= 0)
          }
          onClick={() => {
            const next = structuredClone(data);
            next.cad = {
              ...cfg,
              references: refs,
              unit: (unit || null) as Unit | null,
              factor: factor ? Number(factor) : null,
              excluded: [...hide],
              approval: approval.trim(),
            };
            const proof = new Set(
              data.extracted_elements.flatMap((e) =>
                e.field_evidence.map((v) => v.region_id),
              ),
            );
            next.cad.inactive = doc.spaces.flatMap((s) =>
              s.items
                .filter((f) => !visible(f, hide) && proof.has("cad:" + f.id))
                .map((f) => "cad:" + f.id),
            );
            if (dirty)
              for (const sheet of next.sheets ?? []) {
                delete sheet.vector;
                delete sheet.ocr;
                delete sheet.regions;
              }
            save(next);
          }}
        >
          {t(
            "حفظ وإعادة فهرسة الطبقات الظاهرة",
            "Save and re-index visible layers",
          )}
        </button>
        <p>
          {t(
            "الإخفاء مؤقت حتى الحفظ. تبقى سجلات المراجعة السابقة مستقلة. تغيير المعايرة يتطلب مراجعة القياسات السابقة.",
            "Visibility is temporary until saved. Existing review records remain. Revisit measurements after calibration changes.",
          )}
        </p>
      </details>
      {cfg.issues.length > 0 && (
        <details>
          <summary>
            ⚠{" "}
            {t(
              "تحليل جزئي • تعارضات وقيود",
              "Partial extraction • conflicts and limits",
            )}
          </summary>
          {cfg.issues.map((x) => (
            <div key={x}>{x}</div>
          ))}
        </details>
      )}
      <details>
        <summary>
          {t("تعريفات الكتل وتخطيطات الطباعة", "Block definitions and layouts")}
        </summary>
        {[...doc.blocks].slice(0, 300).map(([k, b]) => (
          <div key={k}>
            {k} · {b.base.join(", ")} · {b.items.length}
          </div>
        ))}
        {doc.layouts.slice(0, 300).map((e) => (
          <div key={e.id}>
            {get(e.g, 1)} · #{e.id}
          </div>
        ))}
      </details>
      <div className="planBar">
        <input
          aria-label="CAD"
          placeholder={t("رمز أو طبقة أو معرّف", "Tag, layer or ID")}
          value={q}
          onChange={(e) => {
            search(e.target.value);
            more(40);
          }}
        />
        <label>
          <input
            type="checkbox"
            checked={only}
            onChange={() => conflicts(!only)}
          />
          {t("جزئي أو متعارض", "Partial or conflicting")}
        </label>
        <select
          aria-label="DXF"
          value=""
          onChange={(ev) => {
            const a = filtered[Number(ev.target.value)];
            if (a) {
              const p = { page, ...pin(s, a.points[0]!) };
              choose({ p, f: a });
              jump(p);
            }
          }}
        >
          <option value="" disabled>
            {t("انتقال إلى كيان", "Locate entity")} · {filtered.length}
          </option>
          {filtered.slice(0, limit).map((a, i) => (
            <option key={a.id} value={i}>
              {a.source.type} · {a.id} {a.text.slice(0, 60)} {a.block}
            </option>
          ))}
        </select>
        {filtered.length > limit && (
          <button onClick={() => more(limit + 80)}>
            {t("المزيد", "More")}
          </button>
        )}
      </div>
      {f && (
        <div>
          <strong>
            {f.source.type} · #{f.id} · {f.layer} · {f.block} {f.text}
          </strong>
          {f.conflict && (
            <p role="alert">
              {t(
                "البعد المكتوب يخالف القياس الهندسي. راجع نمط البعد والوحدات.",
                "Dimension mismatch. Review units and dimension style.",
              )}
            </p>
          )}
          {f.approximate && <span> · {t("قراءة جزئية", "Partial")}</span>}
          <div dir="ltr">
            WCS ({f.points[0]!.join(", ")}){" "}
            {doc.ucs &&
              "UCS (" + local(f.points[0]!, doc.ucs)?.join(", ") + ")"}
          </div>
          <div className="planBar" dir="ltr">
            {Object.entries(f.measures).map(([k, v]) => (
              <span key={k}>
                {k} = {v}{" "}
                {k === "angleDeg"
                  ? "°"
                  : s.model && cfg.factor && k !== "recorded"
                    ? " → " +
                      coordinateValue(v, cfg.factor, k === "area" ? 2 : 1) +
                      (k === "area" ? " m²" : " m")
                    : ""}
              </span>
            ))}
          </div>
          {f.source.type === "INSERT" && (
            <div>
              {t("نسخ النموذج الظاهرة", "Visible model inserts")} ·{" "}
              {doc.spaces[0]!.items.reduce(
                (n, it) =>
                  n +
                  (it.source.type === "INSERT" &&
                  it.block === f.block &&
                  visible(it, hide)
                    ? num(it.source.g, 70, 1) * num(it.source.g, 71, 1)
                    : 0),
                0,
              )}
            </div>
          )}
          <details>
            <summary>
              {t("خصائص المصدر والإحداثيات", "Source groups and coordinates")}
            </summary>
            <pre dir="ltr">
              {raw(f.source.g)}
              {"\n"}
              {f.source.children.map((h) => h.type + " " + raw(h.g)).join("\n")}
              {"\n"}
              {JSON.stringify(f.transform)}
              {"\n"}
              {JSON.stringify(f.points)}
            </pre>
          </details>
          {s.model && (
            <button
              disabled={
                dirty ||
                f.conflict ||
                f.approximate ||
                data.extracted_elements.some(
                  (e) =>
                    e.cad?.id === f.id &&
                    (e.calculation_status === "transferred" ||
                      (e.cad.factor === cfg.factor &&
                        e.cad.approval === cfg.approval &&
                        e.cad.unit === cfg.unit)),
                ) ||
                [
                  "DIMENSION",
                  "VIEWPORT",
                  "ATTRIB",
                  "ATTDEF",
                  "LEADER",
                  "TEXT",
                  "MTEXT",
                ].includes(f.source.type)
              }
              onClick={() => {
                const p = { page, ...pin(s, f.points[0]!) };
                jump(p);
                const fresh = candidate(data, f, p),
                  old = data.extracted_elements.find((e) => e.cad?.id === f.id);
                if (old) {
                  const revised = structuredClone(old);
                  revised.cad = fresh.cad!;
                  for (const k of ["length", "diameter"] as const)
                    if (
                      old.field_evidence.some(
                        (v) => v.origin === "cad" && v.field === k,
                      ) &&
                      !old.field_evidence.some(
                        (v) => v.method === "manual" && v.field === k,
                      )
                    )
                      revised.dimensions_m[k] = fresh.dimensions_m[k];
                  if (
                    old.field_evidence.some(
                      (v) => v.field === "geometry" && v.origin === "cad",
                    )
                  )
                    revised.geometry = fresh.geometry;
                  revised.field_evidence = [
                    ...old.field_evidence.filter((v) => v.origin !== "cad"),
                    ...fresh.field_evidence,
                  ];
                  edit(revised);
                } else edit(fresh);
              }}
            >
              {t("إرسال كمرشح للمراجعة", "Review as candidate")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
