import type { Translate } from "../../preferences.tsx";
import { key, type Kind, type Spatial, type Relationship } from "./model.ts";
import { dimensionKey, indexes, linkId } from "./engine.ts";
const titles: Record<Kind, string> = {
  connected: "اتصال",
  separated: "فجوة",
  intersection: "تقاطع",
  touch: "تلامس",
  contains: "احتواء",
  overlap: "تداخل",
  adjacent: "تجاور",
  near: "قرب فقط",
  parallel: "توازٍ",
  perpendicular: "تعامد",
  axis: "محور",
  level: "منسوب",
  dimension: "بُعد",
  leader: "سهم إشارة",
  reference: "إحالة",
  schedule: "جدول",
  section: "مقطع",
  detail: "تفصيل",
  elevation: "واجهة",
  sameType: "نوع مشترك",
  possibleDuplicate: "تكرار محتمل",
  sameInstance: "النسخة نفسها",
  count: "عدد",
};
export const title = (k: Kind, t: Translate) =>
  t(titles[k], k.replace(/([A-Z])/g, " $1"));
export const state = (r: Relationship, t: Translate) =>
  r.review === "rejected"
    ? t("مستبعد", "Removed")
    : r.review === "approved"
      ? t("مراجع", "Reviewed")
      : t("مرشح", "Candidate");
export function revise(s: Spatial, r: Relationship) {
  const { occurrences } = indexes(s);
  const a = occurrences.get(r.from),
    b = r.to && occurrences.get(r.to);
  if (
    !a ||
    (r.to && !b) ||
    a.id === r.to ||
    (r.proof.source === "Manual" && !r.note.trim())
  )
    throw Error("Evidence");
  if (r.review === "approved") {
    if (
      (r.conflict || r.kind === "near" || r.kind === "possibleDuplicate") &&
      !r.note.trim()
    )
      throw Error("Evidence");
    if (
      r.kind === "dimension" &&
      s.links.some(
        (x) =>
          x.kind === "dimension" &&
          x.review === "approved" &&
          dimensionKey(x) === dimensionKey(r) &&
          x.id !== r.id,
      )
    )
      throw Error("Dimension conflict");
  }
  const id = linkId(r);
  return {
    ...s,
    revision: crypto.randomUUID(),
    links: [
      ...s.links.filter((x) => x.id !== id),
      { ...r, id, updated: new Date().toISOString() },
    ],
  };
}
// Duplicate review never edits an element or adds to a count. The first endpoint
// of a confirmed identity is the reference record; other occurrences cannot post.
export function blocked(s: Spatial | undefined) {
  const result = new Set<string>();
  if (!s) return result;
  const { occurrences } = indexes(s);
  for (const r of s.links) {
    if (r.review === "rejected") continue;
    const a = occurrences.get(r.from)?.instance,
      b = r.to && occurrences.get(r.to)?.instance;
    if (
      ["sameInstance", "possibleDuplicate"].includes(r.kind) &&
      r.review === "approved"
    ) {
      if (b && b !== a) result.add(b);
    } else if (
      r.review === "pending" &&
      (["sameInstance", "possibleDuplicate"].includes(r.kind) || r.conflict)
    ) {
      if (a) result.add(a);
      if (b) result.add(b);
    }
  }
  return result;
}
export const instanceKey = (file: string, id: string) => key(file, id);
