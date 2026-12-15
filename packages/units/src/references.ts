import type { UnitId } from "./catalog.ts";

export const referenceStates = Object.freeze({
  verified: "تم التحقق رسمياً",
  review: "يحتاج إلى مراجعة",
  unavailable: "المرجع غير متوفر",
});
export type Rounding = Readonly<{
  places: number;
  mode: "halfEven" | "halfAway" | "towardZero" | "floor" | "ceil";
}>;
type Metadata = {
  id: string;
  jurisdiction: string;
  scope: string;
  family: string;
};
export type Reference = Readonly<
  Metadata &
    (
      | {
          status: "review" | "unavailable";
          number: string | null;
          edition: string | null;
          source: string | null;
        }
      | {
          status: "verified";
          number: string;
          edition: string;
          source: string;
          clause: string;
          rounding?: Partial<Record<UnitId, Rounding>>;
        }
    )
>;

// These keys identify research tasks, never standard numbers or endorsements.
function missing(id: string, family: string, scope: string): Reference {
  return Object.freeze({
    id,
    jurisdiction: "IQ",
    family,
    scope,
    status: "unavailable",
    number: null,
    edition: null,
    source: null,
  });
}
export const references: readonly Reference[] = Object.freeze([
  // Project-specified identifiers. Edition and official source remain unverified.
  Object.freeze({
    ...missing(
      "iq-civil-300",
      "م.ب.ع 300",
      "تنظيف الموقع · البابان الأول والثاني",
    ),
    status: "review" as const,
    number: "300",
  }),
  Object.freeze({
    ...missing(
      "iq-road-r2",
      "الطرق والجسور",
      "تنظيف الموقع للطرق والجسور فقط · R2-01 إلى R2-05",
    ),
    status: "review" as const,
    number: "R2",
  }),
  missing(
    "iq-standards",
    "IQS",
    "وحدات القياس ورموزها في المواصفات القياسية العراقية",
  ),
  missing(
    "iq-codes",
    "الكودات العراقية",
    "وحدات الكميات الفيزيائية في الكودات الهندسية العراقية",
  ),
  missing(
    "iq-boq",
    "وثائق المشروع العراقي",
    "طرق قياس البنود ووحدات الدفع وقواعد التقريب التعاقدية",
  ),
]);
export function roundingFor(
  id: string,
  unit: UnitId,
  registry: readonly Reference[] = references,
): Rounding {
  const matches = registry.filter((entry) => entry.id === id);
  const ref = matches[0];
  if (
    matches.length !== 1 ||
    ref?.status !== "verified" ||
    ![
      ref.number,
      ref.edition,
      ref.source,
      ref.clause,
      ref.scope,
      ref.jurisdiction,
      ref.family,
    ].every((v) => typeof v === "string" && v.trim())
  )
    throw new Error("Verified reference and clause required");
  const policy = ref.rounding?.[unit];
  if (!policy) throw new Error("No rounding rule for this unit");
  return policy;
}
