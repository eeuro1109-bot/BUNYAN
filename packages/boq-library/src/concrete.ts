import type { UnitId } from "@bunyan/units";

const units = {
  "م²": "boq.m2",
  "م³": "boq.m3",
  "م.ط": "boq.lm",
  عدد: "boq.each",
  طن: "boq.t",
} as const satisfies Record<string, UnitId>;

const openingRule = {
  basis: "individualAreaM2",
  operator: ">",
  thresholdsM2: [0.1, 0.5],
  sourceRequired: true,
} as const;
const solid = {
  unit: "م³",
  allowedUnits: ["م³"],
  defaultMixRatio: "C25",
  wastagePercentage: 5,
  requiredInputs: ["lengthM", "widthM", "heightM", "count"],
} as const;
const horizontal = ["lengthM", "widthM", "thicknessM", "count"] as const;

// قيم طلب المشروع للمراجعة قبل الاعتماد، ولا تمثل نصاً عراقياً متحققاً منه.
export const concreteWorks = {
  categoryId: "division-04",
  version: 1,
  units,
  reference: {
    status: "review",
    documents: [
      "المواصفات الفنية العامة لأعمال البناء في العراق",
      "مدونة الخرسانة العراقية",
      "جدول الكميات ووثائق العقد",
    ],
  },
  items: [
    {
      ...solid,
      id: "blinding",
      code: "04.I0001",
      arabicName: "خرسانة النظافة / التعمية",
      englishName: "Blinding Concrete",
      unit: "م²",
      allowedUnits: ["م²", "م³"],
      defaultMixRatio: "1:3:6",
      mixOptions: ["1:3:6", "1:4:8"],
      requiredInputs: [...horizontal, "mixRatio"],
      unitRule: {
        field: "thicknessM",
        operator: "<=",
        limit: 0.1,
        then: "م²",
        otherwise: "م³",
      },
    },
    {
      ...solid,
      id: "foundations",
      code: "04.I0002",
      arabicName: "الأسس الخرسانية",
      englishName: "Foundations",
      variants: ["منفردة", "شريطية", "حصيرة"],
      requiredInputs: [...horizontal, "variant"],
    },
    {
      ...solid,
      id: "necks-ties",
      code: "04.I0003",
      arabicName: "رقاب الأعمدة والجسور الرابطة / البتلو",
      englishName: "Column Necks & Tie Beams",
      variants: ["رقبة عمود", "جسر رابط"],
      requiredInputs: [...solid.requiredInputs, "variant"],
    },
    {
      ...solid,
      id: "columns",
      code: "04.I0004",
      arabicName: "الأعمدة الخرسانية",
      englishName: "Columns",
    },
    {
      ...solid,
      id: "walls",
      code: "04.I0005",
      arabicName: "الجدران الساندة وجدران القص",
      englishName: "Retaining & Shear Walls",
      variants: ["جدار ساند", "جدار قص"],
      requiredInputs: [
        "variant",
        "lengthM",
        "heightM",
        "thicknessM",
        "count",
        "openings",
      ],
      openingRule,
    },
    {
      ...solid,
      id: "beams-slabs",
      code: "04.I0006",
      arabicName: "الجسور والسقوف الخرسانية المصمتة والهردي",
      englishName: "Beams & Slabs",
      variants: ["جسر", "سقف مصمت", "سقف هردي"],
      requiredInputs: [...horizontal, "variant", "openings"],
      openingRule,
      additionalInputs: { "سقف هردي": ["voidVolumeM3"] },
    },
    {
      ...solid,
      id: "stairs",
      code: "04.I0007",
      arabicName: "الدرج الخرساني",
      englishName: "Staircases",
      requiredInputs: [
        "inclinedLengthM",
        "widthM",
        "thicknessM",
        "riserM",
        "treadM",
        "stepCount",
        "landingVolumeM3",
        "count",
      ],
    },
    {
      ...solid,
      id: "lintels",
      code: "04.I0008",
      arabicName: "الأعتاب الخرسانية فوق الفتحات",
      englishName: "Lintels",
      allowedUnits: ["م³", "م.ط"],
      requiredInputs: [...horizontal, "contractClause"],
      unitRule: { source: "contract", fields: ["thicknessM", "widthM"] },
    },
    {
      ...solid,
      id: "grade-slab",
      code: "04.I0009",
      arabicName: "صب الأرضيات الخرسانية",
      englishName: "Slab on Grade",
      unit: "م²",
      allowedUnits: ["م²", "م³"],
      requiredInputs: [...horizontal, "contractClause", "openings"],
      openingRule,
    },
    {
      ...solid,
      id: "precast",
      code: "04.I0010",
      arabicName: "الخرسانة مسبقة الصب",
      englishName: "Precast Concrete Elements",
      unit: "عدد",
      allowedUnits: ["عدد", "م³", "م.ط"],
      requiredInputs: ["count", "contractClause"],
      inputsByUnit: {
        عدد: [],
        "م³": ["lengthM", "widthM", "heightM"],
        "م.ط": ["lengthM"],
      },
    },
    {
      id: "steel",
      code: "04.I0011",
      arabicName: "حديد التسليح",
      englishName: "Reinforcement Steel",
      unit: "طن",
      allowedUnits: ["طن"],
      defaultMixRatio: null,
      wastagePercentage: 5,
      wastageRangePercentage: [5, 7],
      diametersMm: [10, 12, 16, 20, 25],
      requiredInputs: ["diameterMm", "lengthM", "count", "massKgPerM"],
    },
    {
      id: "formwork",
      code: "04.I0012",
      arabicName: "القوالب الخشبية والمعدنية / الطوبار",
      englishName: "Formwork",
      unit: "م²",
      allowedUnits: ["م²"],
      defaultMixRatio: null,
      wastagePercentage: null,
      variants: ["خشبي", "معدني"],
      basis: "contactAreaM2",
      billing: ["includedInConcrete", "separate"],
      requiredInputs: [
        "variant",
        "contactAreaM2",
        "count",
        "billing",
        "contractClause",
        "openings",
      ],
      openingRule,
    },
  ],
} as const;

type Definition = (typeof concreteWorks.items)[number];
type Opening = { widthM: number; heightM: number; count: number };
type Input<D extends Definition, K extends string> = K extends "variant"
  ? D extends { variants: readonly (infer V)[] }
    ? V
    : never
  : K extends "diameterMm"
    ? Extract<Definition, { id: "steel" }>["diametersMm"][number]
    : K extends "billing"
      ? Extract<Definition, { id: "formwork" }>["billing"][number]
      : K extends "mixRatio"
        ? Extract<Definition, { id: "blinding" }>["mixOptions"][number]
        : K extends "contractClause"
          ? string
          : K extends "openings"
            ? | []
              | {
                  entries: [Opening, ...Opening[]];
                  thresholdM2: (typeof openingRule.thresholdsM2)[number];
                  clause: string;
                }
            : number;

type Dimensions<
  D extends Definition,
  U extends keyof typeof units,
> = D extends {
  inputsByUnit: Record<U, readonly (infer Field extends string)[]>;
}
  ? Record<Field, number>
  : unknown;

type Row<D extends Definition> = {
  [U in D["allowedUnits"][number]]: {
    rowId: string;
    itemId: D["id"];
    unit: U;
    mixOrGrade: D extends { defaultMixRatio: null } | { mixOptions: unknown }
      ? null
      : string;
    wastagePercentage: D["wastagePercentage"] extends null ? null : number;
    inputs: { [K in D["requiredInputs"][number]]: Input<D, K> } & Dimensions<
      D,
      U
    > &
      (D extends { id: "beams-slabs" }
        ? | { variant: "سقف هردي"; voidVolumeM3: number }
          | { variant: "جسر" | "سقف مصمت" }
        : unknown);
  };
}[D["allowedUnits"][number]];

export type ConcreteWorksState = {
  categoryId: typeof concreteWorks.categoryId;
  rowsByItem: { [D in Definition as D["id"]]?: readonly Row<D>[] };
};
export const initialConcreteWorksState: ConcreteWorksState = {
  categoryId: concreteWorks.categoryId,
  rowsByItem: Object.freeze({}),
};
