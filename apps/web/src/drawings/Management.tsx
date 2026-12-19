import { useEffect, useRef, useState } from "react";
import type { Translate } from "../preferences.tsx";
import { boq, drawingId } from "../boq/store.ts";
import type { RecordSet } from "./archive.ts";
export type Request = {
  file?: File;
  hash?: string;
  duplicate?: RecordSet;
  clear?: boolean;
};
export type Mode = "new" | "add" | "replace" | "delete" | "clear";
export default function Management({
  t,
  request,
  current,
  group,
  close,
  apply,
}: {
  t: Translate;
  request: Request;
  current: RecordSet | undefined;
  group: RecordSet[];
  close: () => void;
  apply: (mode: Mode, remove: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, set] = useState<Mode>(
      request.file ? "new" : request.clear ? "clear" : "delete",
    ),
    [remove, toggle] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const affected =
    mode === "clear"
      ? group
      : current && ["delete", "replace"].includes(mode)
        ? [current]
        : [];
  const linked = boq
    .getBOQItems()
    .filter((r) => affected.some((x) => drawingId(r) === x.data.drawing.id));
  return (
    <dialog
      className="fileChoice"
      ref={ref}
      onCancel={close}
      aria-labelledby="fileTitle"
    >
      <h2 id="fileTitle">
        {request.file?.name ??
          t("تأكيد حذف بيانات التحليل", "Confirm analysis deletion")}
      </h2>
      {request.file && (
        <>
          {request.duplicate && (
            <p role="alert">
              {t(
                "ملف مطابق محفوظ. يمكنك تسجيله كإصدار جديد.",
                "Identical file found. Continue to register another edition.",
              )}{" "}
              · {request.duplicate.data.drawing.file_name}
            </p>
          )}
          <label>
            {t("وجهة الملف", "Destination")}
            <select
              value={mode}
              onChange={(ev) => {
                set(ev.target.value as Mode);
                toggle(false);
              }}
            >
              <option value="new">
                {t("تحليل جديد مستقل", "New analysis")}
              </option>
              <option
                value="add"
                disabled={
                  !group.length ||
                  (!!request.duplicate && group.includes(request.duplicate))
                }
              >
                {t("إضافة مخطط مكمل", "Add drawing")}
              </option>
              <option
                value="replace"
                disabled={
                  !current ||
                  group.some((x) => x.hash === request.hash && x !== current)
                }
              >
                {t("استبدال المخطط المحدد", "Replace drawing")}
              </option>
            </select>
          </label>
        </>
      )}
      {affected.length > 0 && (
        <>
          <p>
            {t(
              "ستُحذف الملفات وإصداراتها ونتائجها نهائياً",
              "Permanently remove files, versions and results",
            )}{" "}
            · {affected.map((x) => x.data.drawing.file_name).join("، ")}
          </p>
          <p>
            {t("العناصر", "Elements")}{" "}
            {affected.reduce((n, r) => n + r.data.extracted_elements.length, 0)}{" "}
            · BOQ {linked.length}
          </p>
          {mode === "clear" && (
            <p>
              {t(
                "يشمل المسح ملاحظات الجلسة وملخصاتها.",
                "This also clears session notes and summaries.",
              )}
            </p>
          )}
          {linked.length > 0 && (
            <label>
              {t("بنود المخطط المرحّلة", "Linked BOQ entries")}
              <select
                value={Number(remove)}
                onChange={(ev) => toggle(ev.target.value === "1")}
              >
                <option value="0">
                  {t(
                    "احتفاظ مع وسم المصدر محذوفاً",
                    "Keep and mark source deleted",
                  )}
                </option>
                <option value="1">
                  {t("حذف البنود المرتبطة فقط", "Delete linked rows only")}
                </option>
              </select>
            </label>
          )}
        </>
      )}
      <div className="planBar">
        <button onClick={close}>{t("إلغاء", "Cancel")}</button>
        <button data-variant="primary" onClick={() => apply(mode, remove)}>
          {affected.length
            ? t("تأكيد الحذف", "Confirm deletion")
            : t("بدء التحليل", "Start analysis")}
        </button>
      </div>
    </dialog>
  );
}
