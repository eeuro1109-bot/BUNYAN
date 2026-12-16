import type { UnitId } from "@bunyan/units";

const units = {
  "م²": "boq.m2",
  "م³": "boq.m3",
  "م.ط": "boq.lm",
} as const satisfies Record<string, UnitId>;
const brick = { lengthCm: 24, widthCm: 11.5, heightCm: 7.5 } as const;
const wall = "مونة سمنت ورمل 1:3";
const partition = "مونة سمنت ورمل 1:4";
const gypsum = "مونة جص";
const base = {
  unit: "م²",
  allowedUnits: ["م²"],
  standardDimensions: null,
  defaultMortar: wall,
  wastagePercentage: 5,
  mortarWastagePercentage: 10,
  requiredInputs: [
    "lengthM",
    "heightM",
    "thicknessCm",
    "count",
    "deductions",
    "variant",
    "mortar",
  ],
} as const;
const full = { ...base, unit: "م³", allowedUnits: ["م³"] } as const;
const dual = { ...base, allowedUnits: ["م²", "م³"] } as const;
const partitionMortars = [partition, gypsum] as const;
const clay = "م.ق.ع 25";

// بيانات المشروع المقترحة، بانتظار مطابقة النصوص والإصدارات الرسمية.
export const masonryWorks = {
  categoryId: "division-06",
  version: 1,
  units,
  reference: {
    status: "review",
    source: null,
    edition: null,
    clause: null,
    document: "المواصفات الفنية العامة لأعمال البناء في العراق",
  },
  deductionTypes: ["فتحة باب", "فتحة شباك", "عتبة خرسانية", "جسر ربط"],
  items: [
    {
      ...full,
      id: "clay-bearing",
      code: "06.I0001",
      arabicName: "البناء بالطابوق الطيني (الآجر) للأسس والجدران الحاملة",
      englishName: "Clay brick foundations and load-bearing walls",
      iraqiStandardCode: clay,
      standardDimensions: brick,
      minThicknessCm: 24,
      variants: [
        { name: "الأسس وتحت مستوى مانع الرطوبة", grade: "أ" },
        { name: "الجدران الحاملة", grade: "ب" },
      ],
    },
    {
      ...base,
      id: "clay-partition",
      code: "06.I0002",
      arabicName: "البناء بالقواطع من الطابوق الطيني بسمك نصف طابوقة",
      englishName: "Half-brick clay partitions",
      iraqiStandardCode: clay,
      standardDimensions: brick,
      thicknessesCm: [12],
      defaultMortar: partition,
      variants: [
        { name: "قاطع", grades: ["ب", "ج"] },
        { name: "قاطع داخلي", grades: ["ب", "ج"], mortars: partitionMortars },
      ],
    },
    {
      ...dual,
      id: "facing-brick",
      code: "06.I0003",
      arabicName:
        "البناء بالطابوق الطيني النظيف للواجهات بالدرز المكشوف أو الطابوق الرملي الجيري",
      englishName: "Exposed facing brick or calcium silicate brick masonry",
      iraqiStandardCode: [clay, "م.ق.ع 148"],
      standardDimensions: { clay: brick, calciumSilicate: null },
      requiredInputs: [...base.requiredInputs, "application"],
      applications: [
        { name: "قواطع", unit: "م²", defaultMortar: partition },
        {
          name: "قواطع داخلية",
          unit: "م²",
          defaultMortar: partition,
          mortars: partitionMortars,
        },
        { name: "تغليف", unit: "م²" },
        { name: "جدران حاملة", unit: "م³" },
      ],
      variants: [
        { name: "طابوق طيني نظيف", material: "clay", iraqiStandardCode: clay },
        {
          name: "طابوق رملي جيري",
          material: "calciumSilicate",
          iraqiStandardCode: "م.ق.ع 148",
        },
      ],
    },
    {
      ...base,
      id: "concrete-block",
      code: "06.I0004",
      arabicName: "البناء بالكتل الخرسانية (البلوك الإسمنتي)",
      englishName: "Concrete block masonry",
      iraqiStandardCode: ["م.ق.ع 4677", "م.ق.ع 4429"],
      standardDimensions: { lengthCm: 40, widthCm: 20, heightCm: 20 },
      thicknessesCm: [10, 15, 20],
      widthFromThickness: true,
      variants: [
        { name: "بلوك محمل", iraqiStandardCode: "م.ق.ع 4677" },
        {
          name: "بلوك مجوف غير محمل",
          iraqiStandardCode: "م.ق.ع 4429",
          defaultMortar: partition,
        },
      ],
    },
    {
      ...dual,
      id: "aac",
      code: "06.I0005",
      arabicName: "البناء بالكتل الخرسانية الخلوية (الثرمستون)",
      englishName: "Aerated concrete block masonry",
      iraqiStandardCode: "م.ق.ع 4444",
      standardDimensions: { lengthCm: 60, widthCm: 20, heightCm: 20 },
      thicknessesCm: [10, 15, 20, 25],
      widthFromThickness: true,
      defaultMortar: "مونة لاصقة للثرمستون",
      variants: [{ name: "ثرمستون" }],
    },
    {
      ...dual,
      id: "hollow-clay",
      code: "06.I0006",
      arabicName: "البناء بالكتل الفخارية المجوفة للعزل",
      englishName: "Hollow insulating clay block masonry",
      iraqiStandardCode: "م.ق.ع 2449",
      variants: [{ name: "طابوق فخاري مجوف" }],
      unitRule: { field: "thicknessCm", source: "contract" },
      requiredInputs: [...base.requiredInputs, "contractClause"],
    },
    {
      ...base,
      id: "dpc",
      code: "06.I0007",
      arabicName: "طبقة مانع الرطوبة (البتلو)",
      englishName: "Damp proof course",
      iraqiStandardCode: null,
      allowedUnits: ["م²", "م.ط"],
      defaultMortar: null,
      wastagePercentage: null,
      mortarWastagePercentage: null,
      requiredInputs: ["lengthM", "widthM", "thicknessCm", "count", "variant"],
      variants: [
        { name: "خرسانة غنية", mixRatio: "1:1.5:3" },
        { name: "لباد قيري" },
        { name: "ماستك" },
      ],
    },
    {
      ...dual,
      id: "natural-stone",
      code: "06.I0008",
      arabicName: "البناء بالحجر الطبيعي (حجر الجلمود أو حجر الحلان العراقي)",
      englishName: "Natural boulder or Iraqi Hallan stone masonry",
      iraqiStandardCode: "م.ق.ع 4387",
      unit: "م³",
      wastagePercentage: null,
      requiredInputs: [...base.requiredInputs, "application"],
      variants: [{ name: "حجر الجلمود" }, { name: "حجر الحلان العراقي" }],
      applications: [
        { name: "أسس", unit: "م³" },
        { name: "جدران ساندة", unit: "م³" },
        { name: "تغليف", unit: "م²" },
      ],
    },
  ],
} as const;

type Definition = (typeof masonryWorks.items)[number];
type Deduction = {
  id: string;
  kind: (typeof masonryWorks.deductionTypes)[number];
  widthM: number;
  heightM: number;
  thicknessCm: number;
  count: number;
};
type Measurement<D extends Definition> = D extends {
  applications: readonly (infer A)[];
}
  ? A extends { name: infer N; unit: infer U }
    ? { application: N; unit: U }
    : never
  : { unit: D["allowedUnits"][number] };
type Selection<V> = V extends { name: infer N }
  ? { variant: N } & (V extends { grade: infer G }
      ? { grade: G }
      : V extends { grades: readonly (infer G)[] }
        ? { grade: G }
        : unknown)
  : never;
type Row<D extends Definition> = Measurement<D> &
  Selection<D["variants"][number]> & {
    rowId: string;
    itemId: D["id"];
    lengthM: number;
    count: number;
    thicknessCm: D extends { thicknessesCm: readonly (infer T)[] } ? T : number;
    wastagePercentage: number | null;
  } & (D["id"] extends "dpc"
    ? { widthM: number }
    : {
        heightM: number;
        deductions: readonly Deduction[];
        mortar: string;
        mortarWastagePercentage: number;
      }) &
  (D["id"] extends "hollow-clay" ? { contractClause: string } : unknown);
export type MasonryWorksState = {
  categoryId: typeof masonryWorks.categoryId;
  rowsByItem: { [D in Definition as D["id"]]?: readonly Row<D>[] };
};
export const initialMasonryWorksState: MasonryWorksState = {
  categoryId: masonryWorks.categoryId,
  rowsByItem: Object.freeze({}),
};
