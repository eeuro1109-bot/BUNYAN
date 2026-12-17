import { useState } from "react";
import { earthworksDivision } from "@bunyan/boq-library";
import type { Num } from "@bunyan/clearing";
import { boq, D } from "../boq/store.ts";
import { routes } from "../routes.ts";
import { show, type T } from "./state.ts";

export function Estimate({
  t,
  path,
  id,
  assign,
  net,
  gross,
  area = false,
  inputs,
  part = "",
  pending = false,
}: {
  t: T;
  path: string;
  id: string;
  assign: (id: string) => void;
  net: Num | null | undefined;
  gross?: Num | undefined;
  area?: boolean;
  inputs: unknown;
  part?: "" | "cut" | "fill";
  pending?: boolean;
}) {
  const [notice, setNotice] = useState({ key: "", text: "" });
  const key = JSON.stringify([
    path,
    part,
    net?.toFixed(),
    gross?.toFixed(),
    area,
  ]);
  const [ar, en] = routes.find((r) => r.path === "/takeoff/" + path)?.label ?? [
    "تنظيف الموقع",
    "Site clearing",
  ];
  const suffix =
    part === "cut"
      ? ["القطع", "Cut"]
      : part === "fill"
        ? ["الردم", "Fill"]
        : ["", ""];
  function add() {
    if (!net?.gt(0) || pending) return;
    const recordId = id.trim() || crypto.randomUUID();
    const previous = boq
      .getBOQItems()
      .find((x) => x.calculatorId === path && x.recordId === recordId);
    if (
      previous &&
      (previous.source !== "estimate" || previous.elementId !== part)
    ) {
      setNotice({
        key,
        text: t(
          "معرّف البند مستخدم. اختر معرّفاً آخر من الكيل والدفع.",
          "Item ID in use. Choose another ID in Payment.",
        ),
      });
      return;
    }
    const total = gross ?? net;
    try {
      boq.addBOQItem({
        categoryId: earthworksDivision.id,
        calculatorId: path,
        recordId,
        elementId: part,
        ar: [ar, suffix[0]].filter(Boolean).join(" · "),
        en: [en, suffix[1]].filter(Boolean).join(" · "),
        source: "estimate",
        unit: area ? "boq.m2" : "boq.m3",
        gross: total.toFixed(),
        deductions: new D(total.toFixed()).minus(net.toFixed()).toFixed(),
        payable: "0",
        reason: "بانتظار اعتماد الدفع",
        evidence: recordId,
        status: "review",
        inputs: JSON.stringify(inputs),
        formula: "Qnet = gross − deductions",
        snapshot: key,
      });
      if (id !== recordId) assign(recordId);
      setNotice({
        key,
        text: previous
          ? t("تم تحديث الحصر في جدول الكميات", "Estimate updated")
          : t("تمت الإضافة إلى جدول الكميات", "Added to BOQ"),
      });
    } catch {
      setNotice({ key, text: t("تعذر حفظ البند", "Could not save item") });
    }
  }
  return (
    <div>
      {pending && (
        <p className="scError">
          {t(
            "نتيجة أولية. أكّد عدم التداخل في جدول المناطق لتفعيل الإضافة.",
            "Preview. Confirm no overlap in the zone table to enable transfer.",
          )}
        </p>
      )}
      <button
        type="button"
        data-variant="primary"
        disabled={!net?.gt(0) || pending}
        onClick={add}
      >
        {t("إضافة إلى جدول الكميات", "Add to BOQ")}{" "}
        {part && t(suffix[0]!, suffix[1]!)}{" "}
        {net && (
          <bdi dir="ltr">
            {show(net)} {area ? "m²" : "m³"}
          </bdi>
        )}
      </button>
      <small style={{ display: "block" }} role="status">
        {notice.key === key
          ? notice.text
          : t(
              "حصر هندسي فقط، دون اعتماد الدفع",
              "Estimate only, pending payment approval",
            )}
      </small>
    </div>
  );
}
