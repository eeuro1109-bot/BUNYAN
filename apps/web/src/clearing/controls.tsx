import { type ReactNode } from "react";
import { Button, Plus } from "@bunyan/ui";
import { type Row } from "@bunyan/clearing";
import { newRow, set, useSheet, type T } from "./state.ts";
export function Field({
  label,
  value,
  change,
  options,
  area = false,
  hint,
  readOnly = false,
}: {
  label: string;
  value: string;
  change: (v: string) => void;
  options?: Record<string, string> | undefined;
  area?: boolean;
  hint?: string;
  readOnly?: boolean;
}) {
  return (
    <label>
      {label}
      {options ? (
        <select value={value} onChange={(e) => change(e.target.value)}>
          {Object.entries(options).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      ) : area ? (
        <textarea
          dir="ltr"
          rows={4}
          placeholder={hint}
          value={value}
          onChange={(e) => change(e.target.value)}
        />
      ) : (
        <input
          dir="auto"
          readOnly={readOnly}
          placeholder={hint}
          value={value}
          onChange={(e) => change(e.target.value)}
        />
      )}
    </label>
  );
}
export function tick(title: string, on: boolean, change: (v: boolean) => void) {
  return (
    <label className="tick">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => change(e.target.checked)}
      />
      {title}
    </label>
  );
}
export type Patch = (v: Partial<Row>) => void;
export function fields(r: Row, update: Patch) {
  return (
    k: Exclude<keyof Row, "confirmed">,
    label: string,
    options?: Record<string, string> | undefined,
  ) => (
    <Field
      key={k}
      label={label}
      value={r[k]}
      options={options}
      change={(v) => update({ [k]: v })}
    />
  );
}
export function Rows({
  group,
  t,
  children,
}: {
  group: "zones" | "debris" | "plants";
  t: T;
  children: (r: Row, update: Patch) => ReactNode;
}) {
  const data = useSheet(),
    rows = data[group];
  function commit(next: Row[]) {
    set(
      group === "zones" ? { zones: next, confirmed: false } : { [group]: next },
    );
  }
  const add = (reason = "") =>
    commit([
      ...rows,
      { ...newRow({ zones: "Z", plants: "T", debris: "W" }[group]), reason },
    ]);
  return (
    <>
      {rows.map((r) => (
        <fieldset key={r.id}>
          <legend>{r.id}</legend>
          <div className="scFields">
            {children(r, (p) =>
              commit(rows.map((x) => (x.id === r.id ? { ...x, ...p } : x))),
            )}
          </div>
          <Button
            variant="quiet"
            onClick={() => commit(rows.filter((x) => x.id !== r.id))}
          >
            {t("حذف الصف", "Remove row")} · {r.id}
          </Button>
        </fieldset>
      ))}
      <div className="scFlex">
        <Button variant="outline" onClick={() => add()}>
          <Plus />
          {
            {
              zones: t("إضافة منطقة", "Add zone"),
              plants: t("إضافة شجرة أو مجموعة", "Add vegetation"),
              debris: t("إضافة تجمع", "Add load"),
            }[group]
          }
        </Button>
        {group === "zones" && (
          <Button variant="outline" onClick={() => add("building")}>
            <Plus />
            {t("إضافة استقطاع", "Add exclusion")}
          </Button>
        )}
      </div>
    </>
  );
}
export function Table({ heads, rows }: { heads: string[]; rows: string[][] }) {
  if (!rows.length) return null;
  return (
    <div className="scroll" tabIndex={0}>
      <table>
        <thead>
          <tr>
            {heads.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, i) => (
            <tr key={i}>
              {cells.map((s, j) => (
                <td key={j}>
                  <bdi>{s}</bdi>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
