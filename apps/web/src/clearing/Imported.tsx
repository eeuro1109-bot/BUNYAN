import { useState } from "react";
import { Button } from "@bunyan/ui";
import {
  delivery,
  supplyInfo,
  importSection,
  sum,
  type ImportSection,
  type ImportedGeometry,
  type ImportedLot,
  type SupplyInfo,
  type receipts,
  type importScope,
} from "@bunyan/clearing";
import { Field, Table, tick } from "./controls.tsx";
import { show as f, type T } from "./state.ts";

export function StationInputs({
  rows,
  edit,
  t,
}: {
  rows: ImportSection[];
  edit: (rows: ImportSection[]) => void;
  t: T;
}) {
  return (
    <>
      {rows.map((r, i) => {
        const patch = (p: Partial<ImportSection>) =>
          edit(
            rows.map((a) => (a === r ? { ...r, confirmed: false, ...p } : a)),
          );
        return (
          <fieldset key={i}>
            <legend>{t("مقاطع مساحية", "Survey sections")}</legend>
            <div className="scFields">
              <Field
                label="Zone ID"
                value={r.id}
                change={(id) => patch({ id })}
              />
              <Field
                label={t("رمز الدفعة", "Lot ID")}
                value={r.material}
                change={(material) => patch({ material })}
              />
              <Field
                label={t("التكامل", "Integration")}
                value={r.method}
                options={{
                  average: t("متوسط المساحتين", "End area"),
                  prism: t("منشوري بمقطع منتصف", "Prismoidal with midpoints"),
                }}
                change={(method) => patch({ method })}
              />
            </div>
            <Field
              area
              label={t(
                "كل سطر بمسافات، المحطة م، الحفر م²، الردم قبل خصم المشغول م²، اتحاد المشغول داخل الردم م²، أقصى ارتفاع م. للمنشور أدخل المنتصف بين كل طرفين.",
                "One row per station, space separated. Chainage m, cut m², gross fill m², occupied union inside fill m², maximum height m. Include true midpoints for prisms.",
              )}
              value={r.stations}
              change={(stations) => patch({ stations })}
            />
            {tick(
              t(
                "تأكدت من فصل الحفر والردم وعدم التداخل مع المناطق والبنود السابقة. لا تُخصم عناصر الرسم من هذه المقاطع.",
                "I verified separate cut and fill with no overlap with zones or prior work. Drawn solids do not deduct from these sections.",
              ),
              r.confirmed,
              (confirmed) => patch({ confirmed }),
            )}
            <Button
              variant="quiet"
              onClick={() => edit(rows.filter((a) => a !== r))}
            >
              {t("حذف المسار", "Remove alignment")}
            </Button>
          </fieldset>
        );
      })}
      <Button
        variant="outline"
        onClick={() => edit([...rows, importSection()])}
      >
        {t("إضافة مسار بالمقاطع", "Add section alignment")}
      </Button>
    </>
  );
}

export function StationView({
  block,
  t,
}: {
  block: ImportedGeometry["blocks"][number];
  t: T;
}) {
  const [station, select] = useState(0);
  const n = block.stations.length,
    i = Math.min(station, n - 1),
    s = block.stations[i]!;
  const max = block.stations.reduce((a, b) => Math.max(a, +b.gross, +b.cut), 1);
  return (
    <fieldset>
      <legend>{block.row.z.id}</legend>
      <label>
        {t("المحطة", "Station")} {f(s.x)} m
        <input
          type="range"
          min={0}
          max={n - 1}
          value={i}
          onChange={(e) => select(+e.target.value)}
        />
      </label>
      <svg
        width="100%"
        viewBox="0 0 600 130"
        role="img"
        aria-label={t(
          "مساحات الردم فوق المحور والحفر تحته",
          "Fill areas above axis, cut below",
        )}
      >
        <path d="M0 65H600" stroke="currentColor" />
        {block.stations.map((v, j) => {
          const x = ((j + 0.1) * 600) / n,
            width = 480 / n,
            fill = (+v.gross / max) * 60;
          return (
            <g key={j} opacity={j === i ? 1 : 0.55}>
              <rect
                x={x}
                y={65 - fill}
                width={width}
                height={fill}
                fill="#c49342"
              />
              <rect
                x={x}
                y={65 - fill}
                width={width}
                height={(+v.occupied / max) * 60}
                fill="currentColor"
              />
              <rect
                x={x}
                y={65}
                width={width}
                height={(+v.cut / max) * 60}
                fill="#b95333"
              />
            </g>
          );
        })}
      </svg>
      <Table
        heads={[
          t("حفر م²", "Cut m²"),
          t("ردم م²", "Fill m²"),
          t("مشغول م²", "Occupied m²"),
          t("أقصى ارتفاع م", "Max depth m"),
        ]}
        rows={[[s.cut, s.gross, s.occupied, s.height].map(f)]}
      />
      {block.trace.map((line, j) => (
        <p key={j} className="scMath">
          {line}
        </p>
      ))}
    </fieldset>
  );
}
export function SourceFields({
  value,
  edit,
  t,
}: {
  value: SupplyInfo | undefined;
  edit: (s: SupplyInfo) => void;
  t: T;
}) {
  const s = value ?? supplyInfo();
  const field = (key: Exclude<keyof SupplyInfo, "tickets">, label: string) => (
    <Field
      label={label}
      value={s[key]}
      change={(v) => edit({ ...s, [key]: v })}
    />
  );
  return (
    <>
      <div className="scFields">
        {field(
          "source",
          t("المصدر وموقع الاقتراض", "Source and borrow location"),
        )}
        {field("soil", t("نوع التربة ووصفها", "Soil type and description"))}
        {field("uscs", "USCS")}
        {field("aashto", "AASHTO")}
        {field("loss", t("الفاقد من المورّد %", "Loss from supplied mass %"))}
        {field("basis", t("سند الفاقد والإنتاجية", "Loss and output basis"))}
        {field(
          "localApproval",
          t("اعتماد الكتلة المحلية", "Local stock approval"),
        )}
        {field(
          "rate",
          t(
            "الإنتاجية الفعلية المحدولة م³/ساعة",
            "Effective compacted output m³/h",
          ),
        )}
      </div>
      <details>
        <summary>
          {t("وصولات الدفعة بالكتلة الجافة كغ", "Lot receipts in dry kg")}
        </summary>
        {s.tickets.map((r, i) => {
          const ticket = (key: keyof typeof r, label: string) => (
            <Field
              label={label}
              value={r[key]}
              change={(v) =>
                edit({
                  ...s,
                  tickets: s.tickets.map((q) =>
                    q === r ? { ...q, [key]: v } : q,
                  ),
                })
              }
            />
          );
          return (
            <div key={i} className="scFields">
              {ticket("ticket", t("رقم الوصل", "Ticket"))}
              {ticket("date", t("التاريخ", "Date"))}
              {ticket("received", t("المورّد", "Received"))}
              {ticket("accepted", t("المقبول", "Accepted"))}
              {ticket("rejected", t("المرفوض", "Rejected"))}
              <Button
                variant="quiet"
                onClick={() =>
                  edit({ ...s, tickets: s.tickets.filter((q) => q !== r) })
                }
              >
                {t("حذف", "Remove")}
              </Button>
            </div>
          );
        })}
        <Button
          variant="outline"
          onClick={() => edit({ ...s, tickets: [...s.tickets, delivery()] })}
        >
          {t("إضافة وصل", "Add receipt")}
        </Button>
      </details>
    </>
  );
}
export function SourceResults({
  lots,
  records,
  t,
}: {
  lots: ImportedLot[] | undefined;
  records: ReturnType<typeof receipts> | undefined;
  t: T;
}) {
  return (
    <>
      {lots && (
        <>
          <h3>{t("المصادر والتجهيز المخطط", "Sources and planned supply")}</h3>
          <Table
            heads={[
              "ID",
              t("المصدر", "Source"),
              t("التربة", "Soil"),
              "USCS",
              "AASHTO",
              t("المطلوب كغ", "Required kg"),
              t("المستورد كغ", "Imported kg"),
              t("التجهيز كغ", "Supply kg"),
              t("الفاقد كغ", "Lost kg"),
              t("المستورد المحدول م³", "Imported placed m³"),
              t("الانتفاخ %", "Swell %"),
              t("الانكماش %", "Shrinkage %"),
              t("ساعات", "Hours"),
            ]}
            rows={lots.map((r) => [
              r.m.id,
              r.m.supply!.source,
              r.m.supply!.soil,
              r.m.supply!.uscs,
              r.m.supply!.aashto,
              ...[
                r.mass,
                r.imported,
                r.supply,
                r.lost,
                r.placed,
                r.swell,
                r.shrink,
                r.hours,
              ].map(f),
            ])}
          />
          <p>
            {t(
              "الحجمان الطبيعي والمفكك لكمية المصدر قبل الفاقد. الانكماش لنفس كتلة التجهيز. الماء لكامل الكتلة الموضوعة دون الفاقد. عدد الطبقات عند أقصى ارتفاع.",
              "Bank and loose volumes are for supply before loss. Shrinkage uses that same mass. Water uses all placed mass excluding losses. Lift counts refer to maximum depth.",
            )}
          </p>
        </>
      )}
      {records && records.length > 0 && (
        <>
          <h3>
            {t(
              "التوريد الفعلي بالكتلة الجافة كغ",
              "Actual deliveries in dry kg",
            )}
          </h3>
          <Table
            heads={[
              t("المصدر", "Source"),
              "ID",
              t("الوصل", "Ticket"),
              t("التاريخ", "Date"),
              t("المورّد", "Received"),
              t("المقبول", "Accepted"),
              t("المرفوض", "Rejected"),
              t("معلق", "Pending"),
            ]}
            rows={[
              ...records.map((r) => [
                r.source,
                r.lot,
                r.ticket,
                r.date,
                ...[r.received, r.accepted, r.rejected, r.pending].map(f),
              ]),
              [
                "Σ",
                "",
                "",
                "",
                ...(
                  ["received", "accepted", "rejected", "pending"] as const
                ).map((k) => f(sum(records.map((r) => r[k])))),
              ],
            ]}
          />
        </>
      )}
    </>
  );
}
type Scope = ReturnType<typeof importScope>;
export function ScopeFields({
  value,
  edit,
  t,
}: {
  value: Scope;
  edit: (v: Scope) => void;
  t: T;
}) {
  const names = {
    supply: t("التجهيز", "Supply"),
    haul: t("النقل", "Haulage"),
    spread: t("الفرش", "Spreading"),
    water: t("الرش", "Watering"),
    compact: t("الحدل", "Compaction"),
  };
  return (
    <div className="scFields">
      {(Object.keys(names) as (keyof Scope)[]).map((k) => (
        <Field
          key={k}
          label={names[k]}
          value={value[k]}
          change={(v) => edit({ ...value, [k]: v })}
          options={{
            "": "—",
            included: t("مشمول", "Included"),
            separate: t("بند مستقل", "Separate item"),
            none: t("غير منطبق", "N/A"),
          }}
        />
      ))}
    </div>
  );
}
