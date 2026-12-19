import { normalize } from "../observations.ts";
// Inflection only. Item IDs and category membership always come from the catalogue.
const roots = new Map(
  Object.entries({
    ابواب: "باب",
    شبابيك: "شباك",
    نوافذ: "شباك",
    نافذة: "شباك",
    جدران: "جدار",
    حوائط: "جدار",
    حائط: "جدار",
    ساندة: "ساند",
    اعمدة: "عمود",
    اسقف: "سقف",
    سقوف: "سقف",
    جسور: "جسر",
    كمرات: "كمرة",
    بلاطات: "بلاطة",
    قواعد: "قاعدة",
    مقابس: "مقبس",
    مغاسل: "مغسلة",
    مصابيح: "مصباح",
    اعتاب: "عتب",
    اسس: "اساس",
    خرسانية: "خرساني",
    واجهات: "واجهة",
    قواطع: "قاطع",
    انابيب: "انبوب",
    طرق: "طريق",
    انفاق: "نفق",
    ركائز: "ركيزة",
    slabs: "slab",
    facades: "façade",
    bridges: "bridge",
    staircases: "staircase",
  }),
);
export const phrase = (s: string) =>
  normalize(s)
    .split(" ")
    .map((v) => {
      const word = v.replace(/^ال(?=[ء-ي]{3})/u, "");
      return (
        roots.get(word) ??
        (/^[a-z]{3,}s$/.test(word) && !word.endsWith("ss")
          ? word.slice(0, -1)
          : word)
      );
    })
    .join(" ");
export const contains = (text: string, key: string) =>
  (" " + text + " ").includes(" " + key + " ");
export function terms(ar: string, en: string, division = false) {
  const names = [ar, en, ...ar.split(/\s+و(?=\p{L}{3})|\s*[/،]\s*/u)];
  // Coordinated adjectives share the final noun. Never index a bare modifier.
  const pair = en.match(/^(\w+) (?:&|and) (\w+) (\w+)$/i);
  if (pair && !division)
    names.push(pair[1] + " " + pair[3], pair[2] + " " + pair[3]);
  else if (division || en.includes("&"))
    names.push(...en.split(/\s*(?:,|&|\/|\band\b)\s*/iu));
  return [...new Set(names.map(phrase).filter((x) => x.length >= 3))];
}
// Language variants expand library names. No drawing symbol carries a default meaning.
const synonyms: Record<string, string[]> = {
  column: ["عمود", "structural column", "rc column"],
  beam: ["كمرة", "جائز"],
  slab: ["بلاطة", "سقف"],
  foundation: ["اساس", "footing", "قاعدة"],
  "blinding concrete": [
    "blinding",
    "lean concrete",
    "خرسانه نظافة",
    "صب نظافة",
    "تعمية",
  ],
  "retaining wall": ["جدار ساند"],
  "shear wall": ["جدار قص"],
  excavation: ["حفر", "حفريات"],
  "isolated footing excavation": ["حفريات اساس منفصل", "حفر قاعدة منفردة"],
  "strip footing excavation": ["حفر اساس شريطي"],
  "raft foundation excavation": ["حفر حصيرة"],
  plumbing: [
    "sanitary fixture",
    "wash basin",
    "water closet",
    "مغسلة",
    "مرحاض",
    "تجهيز صحي",
    "صحي",
  ],
  "electrical work": [
    "socket",
    "light fixture",
    "electrical outlet",
    "distribution board",
    "electrical",
    "مقبس",
    "انارة",
    "مفتاح كهربائي",
    "كهرباء",
    "كهربائي",
  ],
  door: ["باب"],
  window: ["نافذة", "شباك"],
  "mechanical work": ["mechanical", "ميكانيك"],
  hvac: ["air conditioning", "تكييف"],
  "reinforcement steel": ["rebar", "reinforcing steel", "حديد تسليح"],
  staircase: ["درج", "stair"],
  "concrete block masonry": ["block wall", "جدار بلوك"],
  "aerated concrete block masonry": ["aac block", "ثرمستون"],
  "brick and block masonry": [
    "brick wall",
    "block wall",
    "جدار طابوق",
    "جدار بلوك",
  ],
};
export function vocabulary(ar: string, en: string, category = false) {
  const words = new Set(terms(ar, en, category));
  for (const term of [...words])
    for (const alt of Object.hasOwn(synonyms, term) ? synonyms[term]! : [])
      words.add(phrase(alt));
  return [...words].filter(
    (x) =>
      ![
        "عمل",
        "اعمال",
        "work",
        "general",
        "عام",
        "انشاء",
        "steel",
        "concrete",
        "خرسانة",
        "خرساني",
        "جدار",
        "wall",
        "مادة",
        "material",
        "standard",
      ].includes(x),
  );
}
