import { Estimate } from "./Estimate.tsx";
import { useMemo, useState } from "react";
import { Button, Card } from "@bunyan/ui";
import {
  strip,
  soilZone,
  soilTruck,
  soilTrips,
  soilBalance,
  approve,
  requireValue,
  type Num,
} from "@bunyan/clearing";
import { Zone } from "./Zones.tsx";
import { Field, Table, tick } from "./controls.tsx";
import { type T, attempt, show as f, useSheet, set, blank } from "./state.ts";
import "./style.css";

const initial = {
  zones: [soilZone("Z01")],
  confirmed: false,
  density: "",
  swell: "",
  reuse: "",
  destination: "",
  store: "",
  disposal: false,
  recovery: false,
  truck: soilTruck(),
  reuseTruck: soilTruck(),
  ref: "civil",
  number: "300",
  edition: "",
  clause: "",
  source: "",
  status: "review",
  scope: { clearing: "", excavation: "", haul: "", fill: "" },
  basis: "bank",
  line: { ...blank, unit: "m3" },
};
let draft = initial;
let serial = 1;
type Sheet = typeof initial;
type Truck = Sheet["truck"];
function Transport({
  t,
  truck,
  update,
  volume,
  mass,
}: {
  t: T;
  truck: Truck;
  update: (v: Truck) => void;
  volume: Num | null | undefined;
  mass: Num | null | undefined;
}) {
  const result = attempt(() => {
    requireValue(
      volume && mass,
      "أكمل الكثافة والانتفاخ وإعادة الاستخدام",
      "Complete density, swell and reuse",
    );
    return soilTrips(volume, mass, truck);
  }, t);
  const labels = {
    capacity: t("السعة م³", "Capacity m³"),
    payload: t("الحمولة المسموحة طن", "Payload t"),
    eta: "η (0 < η ≤ 1)",
    distance: t("مسافة الذهاب كم", "One-way km"),
  };
  return (
    <>
      <div className="scFields">
        {(Object.keys(labels) as (keyof Truck)[]).map((k) => (
          <Field
            key={k}
            label={labels[k]}
            value={truck[k]}
            change={(v) => update({ ...truck, [k]: v })}
          />
        ))}
      </div>
      {result.value ? (
        <>
          <strong>
            {t("عدد النقلات", "Trips")} · {result.value.trips.toString()}
          </strong>
          <p className="scMath">
            {result.value.trace} · {result.value.trips.toString()} ×{" "}
            {truck.distance} = {f(result.value.km)} km
          </p>
        </>
      ) : (
        <p role="status">{result.error}</p>
      )}
    </>
  );
}

export default function Topsoil({ t }: { t: T }) {
  const [s, render] = useState(draft),
    [tab, select] = useState(0),
    [message, notify] = useState("");
  const {
    lines,
    soilLines,
    footingLines,
    stripLines,
    raftLines,
    trenchLines,
    bulkLines,
    fillLines,
    compactionLines,
  } = useSheet();
  function change(patch: Partial<Sheet>) {
    const revised =
      patch.zones || patch.swell !== undefined || patch.confirmed !== undefined;
    draft = {
      ...s,
      ...patch,
      line:
        patch.line ??
        (revised
          ? { ...s.line, planned: "", actual: "", accepted: "", approval: "" }
          : s.line),
    };
    render(draft);
    notify("");
  }
  const { zones, line } = s;
  const edit = (zones: Sheet["zones"]) => change({ zones, confirmed: false });
  const add = (reason = "") =>
    edit([...zones, soilZone("TS" + ++serial, reason)]);
  const result = useMemo(
    () => attempt(() => strip(zones, s.confirmed), t),
    [zones, s.confirmed, t],
  );
  const a = result.value;
  const preview = useMemo(
    () =>
      a ??
      (!s.confirmed ? attempt(() => strip(zones, true), t).value : undefined),
    [a, s.confirmed, zones, t],
  );
  const balance = attempt(
    () => (a ? soilBalance(a.bank, s.density, s.swell, s.reuse) : undefined),
    t,
  );
  const b = balance.value;
  const labels = {
    density: t("الكثافة الطبيعية kg/m³", "Bank density kg/m³"),
    swell: t("الانتفاخ %", "Swell %"),
    reuse: t("إعادة الاستخدام %", "Reuse %"),
    destination: t("الوجهة أو الاستخدام", "Destination or use"),
    store: t("موقع التخزين المؤقت", "Stockpile location"),
    number: t("رقم المرجع", "Reference number"),
    edition: t("الإصدار", "Edition"),
    clause: t("الفقرة المنطبقة", "Applicable clause"),
    source: t("مصدر الوثيقة", "Document source"),
  };
  const field = (k: keyof typeof labels) => (
    <Field
      key={k}
      label={labels[k]}
      value={s[k]}
      change={(v) => change({ [k]: v })}
    />
  );
  const scopeLabels = {
    clearing: t("تنظيف الموقع", "Clearing"),
    excavation: t("الحفريات العامة", "General excavation"),
    haul: t("نقل التربة", "Soil haulage"),
    fill: t("الردم", "Fill"),
  };
  const bases = {
    area: "m²",
    bank: t("م³ طبيعي", "m³ bank"),
    loose: t("م³ مفكك", "m³ loose"),
    ls: t("مقطوعية", "LS"),
  };
  const auto =
    s.basis === "area"
      ? a?.net
      : s.basis === "bank"
        ? a?.bank
        : s.basis === "loose"
          ? b?.loose
          : null;
  const lineFields = {
    id: "Item ID",
    planned: t("المخطط", "Planned"),
    actual: t("المنفذ", "Actual"),
    accepted: t("المقبول", "Accepted"),
    contract: t("سند الكيل المستقل", "Separate BOQ clause"),
    approval: t("اعتماد المشرف", "Engineer approval"),
  };
  function transfer() {
    const saved = attempt(() => {
      requireValue(
        a && a.bank.gt(0),
        "أكمل الحصر بحجم موجب",
        "Complete a positive takeoff",
      );
      const ids = zones.filter((z) => !z.reason).map((z) => z.id.trim());
      requireValue(
        Object.values(s.scope).every((v) => v === "separate" || v === "na"),
        "حدّد النطاق، لا يُدفع العمل المشمول مرتين",
        "Resolve scope first. Included work cannot be billed twice",
      );
      requireValue(
        !soilLines.some((l) => l.zones.some((id) => ids.includes(id))),
        "سبق نقل منطقة من هذه المناطق",
        "Zone already billed",
      );
      requireValue(
        !bulkLines.some((l) => {
          const b = JSON.parse(l.audit);
          return b.forms.some(
            (v: { id: string; strip: string }) =>
              ids.includes(v.id) &&
              !(b.mode === "spatial" && Number(v.strip) > 0),
          );
        }),
        "راجع استقطاع التربة السطحية من الحفر العام المنقول",
        "Check stripping deduction in previously billed bulk excavation",
      );
      if (s.status === "verified")
        requireValue(
          [s.source, s.number, s.edition, s.clause].every((x) => x.trim()),
          "أكمل بيانات المرجع الموثق",
          "Complete verified reference metadata",
        );
      const item = approve(
        line,
        [],
        false,
        [
          ...lines,
          ...soilLines,
          ...footingLines,
          ...stripLines,
          ...raftLines,
          ...trenchLines,
          ...bulkLines,
          ...fillLines,
          ...compactionLines,
        ].map((l) => l.id),
      );
      return {
        ...item,
        engineering: auto?.toFixed(),
        before: s.basis === "area" ? a.gross.toFixed() : undefined,
        zones: ids,
        basis: { area: "m²", bank: "m³ bank", loose: "m³ loose", ls: "LS" }[
          s.basis
        ]!,
        audit: JSON.stringify(s),
      };
    }, t);
    if (!saved.value) return notify(saved.error);
    set({ soilLines: [...soilLines, saved.value] });
    notify(t("نُقلت الكمية المقبولة إلى BOQ", "Accepted quantity transferred"));
  }
  const stats: [string, Num | null | undefined, string][] = [
    [t("الإجمالي", "Gross"), preview?.gross, "m²"],
    [t("الاستقطاعات", "Deductions"), preview?.deduction, "m²"],
    [t("المساحة الصافية", "Net area"), preview?.net, "m²"],
    [t("متوسط السماكة", "Mean depth"), preview?.average, "m"],
    [t("الحجم الطبيعي", "Bank volume"), preview?.bank, "m³"],
    [t("الحجم المفكك", "Loose volume"), b?.loose, "m³"],
    [t("الكتلة", "Mass"), b?.tons, "t"],
    [t("الكثافة المفككة", "Loose density"), b?.bulk, "kg/m³"],
    [t("إعادة الاستخدام", "Reuse"), b?.saved, "m³"],
    [t("كتلة الاستخدام", "Reuse mass"), b?.saveMass, "t"],
    [t("التخلص", "Disposal"), b?.discard, "m³"],
    [t("كتلة التخلص", "Disposal mass"), b?.discardMass, "t"],
  ];
  return (
    <div className="sc">
      <div className="scTitle">
        <span>02 · {t("الأعمال الترابية", "Earthworks")}</span>
        <h2>{t("إزالة التربة السطحية", "Topsoil stripping")}</h2>
        <p>
          {t(
            "الكميات هندسية. تُفقد بيانات الجلسة بإعادة التحميل.",
            "Engineering quantities. Reloading clears this session.",
          )}
        </p>
      </div>
      <div className="scLayout">
        <Card className="card scBody">
          <div className="scTabs">
            {[
              t("المناطق والمناسيب", "Zones & levels"),
              t("التربة والنقل", "Soil & haulage"),
              t("العقد والكيل", "Contract & BOQ"),
            ].map((label, i) => (
              <button
                key={i}
                aria-pressed={tab === i}
                onClick={() => select(i)}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 0 && (
            <>
              {zones.map((z, i) => {
                const patch = (p: Partial<typeof z>) =>
                  edit(zones.map((v, j) => (i === j ? { ...v, ...p } : v)));
                return (
                  <fieldset key={i}>
                    <legend>
                      {z.reason
                        ? t("استقطاع", "Exclusion")
                        : t("منطقة", "Zone")}{" "}
                      · {z.id}
                    </legend>
                    <div className="scFields">
                      <Field
                        label="Zone ID"
                        value={z.id}
                        change={(id) => patch({ id })}
                      />
                      <Zone
                        r={z}
                        t={t}
                        update={(p) =>
                          patch({
                            ...p,
                            ...(p.shape ? { method: "fixed" } : {}),
                          })
                        }
                      />
                      {z.reason ? (
                        z.shape !== "polygon" && (
                          <Field
                            label={t("منطقة الاستقطاع", "Deduct from")}
                            value={z.zone}
                            options={{
                              "": "—",
                              ...Object.fromEntries(
                                zones
                                  .filter(
                                    (v) => !v.reason && v.method === "fixed",
                                  )
                                  .map((v) => [v.id, v.id]),
                              ),
                            }}
                            change={(zone) => patch({ zone })}
                          />
                        )
                      ) : (
                        <>
                          {z.shape === "polygon" && (
                            <Field
                              label={t("توزيع السماكة", "Depth model")}
                              value={z.method}
                              options={{
                                fixed: t("ثابتة للمنطقة", "Uniform per zone"),
                                rect: t("شبكة مستطيلة", "Rectangular grid"),
                                tri: t("شبكة مثلثية", "Triangular mesh"),
                              }}
                              change={(method) => patch({ method, grid: "" })}
                            />
                          )}
                          {z.method === "fixed" ? (
                            <>
                              <Field
                                label={t("سماكة الإزالة", "Stripping depth")}
                                value={z.depth}
                                change={(depth) => patch({ depth })}
                              />
                              <Field
                                label={t("الوحدة", "Unit")}
                                value={z.unit}
                                options={{ mm: "mm", cm: "cm", m: "m" }}
                                change={(unit) => patch({ unit })}
                              />
                            </>
                          ) : (
                            <>
                              {tick(
                                t(
                                  "إدخال المناسيب بدل السماكات",
                                  "Use elevations instead of depths",
                                ),
                                z.levels,
                                (levels) => patch({ levels, grid: "" }),
                              )}
                              <p>
                                {t(
                                  "خلية في كل سطر. رتّب الرؤوس حول المحيط وافصلها بالفاصلة المنقوطة الإنجليزية. جميع القيم بالمتر، والسماكة الصفرية مسموحة.",
                                  "One cell per line. Separate ordered vertices with semicolons. Metres only, zero depth allowed.",
                                )}
                              </p>
                              <Field
                                area
                                label={
                                  z.levels
                                    ? t(
                                        "شرق شمال منسوب طبيعي منسوب الإزالة",
                                        "E N existing finished",
                                      )
                                    : t("شرق شمال سماكة", "E N depth")
                                }
                                value={z.grid}
                                change={(grid) => patch({ grid })}
                                hint={Array(z.method === "tri" ? 3 : 4)
                                  .fill(z.levels ? "X Y Z1 Z2" : "X Y t")
                                  .join("; ")}
                              />
                            </>
                          )}
                        </>
                      )}
                    </div>
                    <Button
                      variant="quiet"
                      onClick={() => edit(zones.filter((_, j) => i !== j))}
                    >
                      {t("حذف الصف", "Remove row")}
                    </Button>
                  </fieldset>
                );
              })}
              <div className="scFlex">
                <Button variant="outline" onClick={() => add()}>
                  {t("إضافة منطقة", "Add zone")}
                </Button>
                <Button variant="outline" onClick={() => add("building")}>
                  {t("إضافة استقطاع", "Add exclusion")}
                </Button>
              </div>
              <p>
                {t(
                  "للسماكات المتغيرة قسّم الموقع إلى مناطق أو اختر مضلعاً بالإحداثيات ثم شبكة مناسيب.",
                  "For variable depths use multiple zones or choose a survey polygon and grid.",
                )}
              </p>
              {zones.some((z) => z.shape !== "polygon") &&
                tick(
                  t(
                    "أؤكد عدم تداخل المساحات اليدوية مع بقية المناطق واحتواء الاستقطاعات اليدوية وعدم تكرارها",
                    "Manual areas are disjoint from other zones and deductions are contained and unique",
                  ),
                  s.confirmed,
                  (confirmed) => change({ confirmed }),
                )}
              {a && (
                <>
                  <Table
                    heads={["Zone ID", "A net (m²)", "t (m)", "V bank (m³)"]}
                    rows={a.parts.map((p) => [
                      p.id,
                      f(p.net),
                      f(p.depth),
                      f(p.volume),
                    ])}
                  />
                  <Table
                    heads={[
                      "Zone ID",
                      "#",
                      t(
                        "الرؤوس والمناسيب / السماكات",
                        "Vertices and levels / depths",
                      ),
                      "m²",
                      "m³",
                    ]}
                    rows={a.parts.flatMap((p) =>
                      p.grid.map((c) => [
                        p.id,
                        String(c.index),
                        c.levels,
                        f(c.size),
                        f(c.volume),
                      ]),
                    )}
                  />
                  <p className="scMath">{a.trace}</p>
                  {a.parts.map((p) => (
                    <div key={p.id}>
                      {p.grid.map((c) => (
                        <p key={c.index} className="scMath">
                          {c.index} · {c.formula} = {f(c.volume)} m³
                        </p>
                      ))}
                      <p className="scMath">
                        {p.id} ·{" "}
                        {p.grid.length
                          ? "Σ Vcell"
                          : f(p.net) + " × " + f(p.depth)}{" "}
                        = {f(p.volume)} m³
                      </p>
                    </div>
                  ))}
                  {a.average && (
                    <p className="scMath">
                      t = {f(a.bank)} / {f(a.net)} = {f(a.average)} m
                    </p>
                  )}
                </>
              )}
            </>
          )}
          {tab === 1 && (
            <>
              <div className="scFields">
                {field("density")}
                {field("swell")}
                {field("reuse")}
              </div>
              {b?.saved?.gt(0) && (
                <>
                  <Field
                    label={labels.destination}
                    value={s.destination}
                    options={{
                      "": "—",
                      store: t("تخزين مؤقت", "Temporary stockpile"),
                      land: t("زراعة وتنسيق مواقع", "Landscaping"),
                      both: t(
                        "تخزين ثم تنسيق مواقع",
                        "Stockpile then landscaping",
                      ),
                    }}
                    change={(destination) => change({ destination })}
                  />
                  {["store", "both"].includes(s.destination) && field("store")}
                </>
              )}
              <p>
                {t(
                  "لا تُعتمد التربة للردم الإنشائي دون موافقة هندسية. النقل تقديري ومستقل لكل وجهة.",
                  "Structural fill requires engineering approval. Trips are estimates by destination.",
                )}
              </p>
              {a && b && (
                <>
                  {b.loose && (
                    <p className="scMath">
                      V loose = {f(a.bank)} × (1 + {s.swell}/100) = {f(b.loose)}{" "}
                      m³
                    </p>
                  )}
                  {b.tons && (
                    <p className="scMath">
                      M = {f(a.bank)} × {s.density}/1000 = {f(b.tons)} t
                    </p>
                  )}
                  {b.bulk && (
                    <p className="scMath">
                      ρ loose = {s.density} / (1 + {s.swell}/100) = {f(b.bulk)}{" "}
                      kg/m³
                    </p>
                  )}
                  {b.saved && (
                    <p className="scMath">
                      V reuse = {f(b.loose)} × {s.reuse}/100 = {f(b.saved)} m³ ·
                      V disposal = {f(b.loose)} − {f(b.saved)} = {f(b.discard)}{" "}
                      m³
                    </p>
                  )}
                  {b.discardMass && b.bulk && (
                    <p className="scMath">
                      M disposal = {f(b.discard)} × {f(b.bulk)}/1000 ={" "}
                      {f(b.discardMass)} t
                    </p>
                  )}
                </>
              )}
              {tick(
                t("نقل التربة للتخلص", "Disposal transport"),
                s.disposal,
                (disposal) => change({ disposal }),
              )}
              {s.disposal && (
                <Transport
                  t={t}
                  truck={s.truck}
                  update={(truck) => change({ truck })}
                  volume={b?.discard}
                  mass={b?.discardMass}
                />
              )}
              {tick(
                t(
                  "نقل التربة لإعادة الاستخدام أو التخزين",
                  "Reuse or stockpile transport",
                ),
                s.recovery,
                (recovery) => change({ recovery }),
              )}
              {s.recovery && (
                <Transport
                  t={t}
                  truck={s.reuseTruck}
                  update={(reuseTruck) => change({ reuseTruck })}
                  volume={b?.saved}
                  mass={b?.saveMass}
                />
              )}
            </>
          )}
          {tab === 2 && (
            <>
              <h3>
                {t("التوثيق حسب إدخال المستخدم", "User-reported documentation")}
              </h3>
              <p>
                {t(
                  "لم تُتحقق الفقرات العراقية رسمياً في المنصة. يُرجع إلى وثائق المشروع لتحديد نطاق القياس.",
                  "The platform has not verified Iraqi clauses. Consult project documents for measurement scope.",
                )}
              </p>
              <div className="scFields">
                <Field
                  label={t("المرجع", "Reference")}
                  value={s.ref}
                  options={{
                    civil: t("م.ب.ع 300", "Civil 300"),
                    roads: t("مواصفات الطرق والجسور", "Roads and bridges"),
                    contract: t("وثائق العقد", "Contract documents"),
                  }}
                  change={(ref) =>
                    change({
                      ref,
                      number: ref === "civil" ? "300" : "",
                      source: "",
                      edition: "",
                      clause: "",
                      status: "review",
                    })
                  }
                />
                {field("number")}
                {field("edition")}
                {field("clause")}
                {field("source")}
                <Field
                  label={t("حالة التوثيق المبلّغ عنها", "Reported verification")}
                  value={s.status}
                  options={{
                    review: t("يحتاج إلى مراجعة", "Needs review"),
                    unavailable: t("المرجع غير متوفر", "Unavailable"),
                    verified: t(
                      "تم التحقق رسمياً حسب السند المدخل",
                      "Officially verified per supplied evidence",
                    ),
                  }}
                  change={(status) => change({ status })}
                />
              </div>
              <h3>
                {t(
                  "شمول إزالة التربة ضمن البنود الأخرى",
                  "Stripping included in other items",
                )}
              </h3>
              <p>
                {t(
                  "استخدم معرّفات المناطق نفسها في البنود المرتبطة. يمنع شمول الإزالة بأي بند آخر نقلها كاستحقاق مستقل.",
                  "Use the same zone IDs across linked items. Inclusion in another item blocks separate billing.",
                )}
              </p>
              <div className="scFields">
                {(Object.keys(scopeLabels) as (keyof typeof scopeLabels)[]).map(
                  (k) => (
                    <Field
                      key={k}
                      label={scopeLabels[k]}
                      value={s.scope[k]}
                      options={{
                        "": "—",
                        separate: t("مستقلة", "Separate"),
                        included: t("مشمولة", "Included"),
                        na: t("غير منطبق", "Not applicable"),
                      }}
                      change={(v) => change({ scope: { ...s.scope, [k]: v } })}
                    />
                  ),
                )}
              </div>
              <Field
                label={t("أساس الكيل التعاقدي", "Contract measurement")}
                value={s.basis}
                options={bases}
                change={(basis) =>
                  change({
                    basis,
                    line: {
                      ...blank,
                      unit:
                        basis === "area" ? "m2" : basis === "ls" ? "ls" : "m3",
                    },
                  })
                }
              />
              {auto && (
                <Button
                  variant="outline"
                  onClick={() =>
                    change({
                      line: {
                        ...line,
                        planned: auto.toFixed(),
                        actual: auto.toFixed(),
                        accepted: "",
                      },
                    })
                  }
                >
                  {t(
                    "نسخ الحصر للمخطط والمنفذ",
                    "Copy to planned and executed",
                  )}{" "}
                  · {f(auto)}
                </Button>
              )}
              <div className="scFields">
                {(Object.keys(lineFields) as (keyof typeof lineFields)[]).map(
                  (k) => (
                    <Field
                      key={k}
                      label={lineFields[k]}
                      value={line[k]}
                      change={(v) => change({ line: { ...line, [k]: v } })}
                    />
                  ),
                )}
              </div>
              <Button onClick={transfer}>
                {t("نقل المقبول إلى BOQ", "Transfer accepted to BOQ")}
              </Button>
              <p role="status">{message}</p>
              <a href="#/boq">{t("فتح جدول الكميات", "Open BOQ")}</a>
            </>
          )}
          {result.error && (
            <p role="status" className="scError">
              {result.error}
            </p>
          )}
          {balance.error && (
            <p role="status" className="scError">
              {balance.error}
            </p>
          )}
        </Card>
        <Card className="card scStats">
          <h2>{t("نتائج الحصر", "Quantities")}</h2>
          <Estimate
            t={t}
            path="topsoil"
            pending={!!preview && !a}
            net={
              s.basis === "area"
                ? preview?.net
                : s.basis === "loose"
                  ? b?.loose
                  : preview?.bank
            }
            area={s.basis === "area"}
            gross={s.basis === "area" ? preview?.gross : undefined}
            inputs={s}
            id={s.line.id}
            assign={(id) => change({ line: { ...s.line, id } })}
          />
          <svg
            className="scDrawing"
            viewBox="0 0 260 128"
            role="img"
            aria-label={t(
              "مقطع توضيحي لمتوسط سماكة الإزالة",
              "Schematic mean stripping depth",
            )}
          >
            <path
              d="M15 24L85 19L160 27L245 22V84H15Z"
              fill="var(--soft)"
              stroke="currentColor"
            />
            <path
              d="M15 84H245 M48 24V84 M43 30L48 24L53 30 M43 78L48 84L53 78"
              fill="none"
              stroke="currentColor"
            />
            <text
              x="140"
              y="59"
              fill="currentColor"
              textAnchor="middle"
              direction="ltr"
            >
              t avg = {f(preview?.average)} m
            </text>
            <text
              x="130"
              y="110"
              fill="currentColor"
              textAnchor="middle"
              direction="ltr"
            >
              A = {f(preview?.net)} m²
            </text>
          </svg>
          <dl aria-live="polite">
            {stats.map(([name, value, unit]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd dir="ltr">
                  {f(value)} {unit}
                </dd>
              </div>
            ))}
          </dl>
          <a href="#/takeoff">{t("تنظيف الموقع", "Site clearing")}</a>
        </Card>
      </div>
    </div>
  );
}
