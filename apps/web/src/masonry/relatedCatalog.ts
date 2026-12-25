import type { UnitId } from "@bunyan/units";
import { masonryWorks, divisions } from "@bunyan/boq-library";

export const pages = {
  works: "الأعمال التكميلية",
  repair: "الترميم والإصلاح",
  tests: "الفحوصات",
  materials: "جدول المواد",
  bill: "جدول الكميات",
};
export type Page = keyof typeof pages;
export type Section = "works" | "repair" | "tests";
export const testsCategory = divisions.find((c) => c.code === "20")!;
export const tempCategory = divisions.find((c) => c.code === "22")!;
export const wallCategory = divisions.find(
  (c) => c.id === masonryWorks.categoryId,
)!;
export const groups: Record<
  string,
  {
    section: Section;
    title: string;
    category: typeof wallCategory;
    start: number;
    items: string[];
    en: string[];
    unit: UnitId;
  }
> = {};
// Each range is append-only. Display order is independent of the catalogue code.
function group(
  key: string,
  start: number,
  title: string,
  unit: UnitId,
  ar: string,
  en: string,
  section: Section = "works",
) {
  const items = ar.split("|"),
    english = en.split("|");
  groups[key] = {
    section,
    title,
    start,
    items,
    en: english,
    unit,
    category:
      section === "tests"
        ? testsCategory
        : key === "temporary"
          ? tempCategory
          : wallCategory,
  };
}
group(
  "structure",
  8100,
  "الأعتاب والربط",
  "m3",
  "عتب خرساني مسلح|عتب مسبق الصب|عتب فولاذي|عتب طابوقي مقوس|عتب بلوك U|جسر ربط أفقي|عمود رابط|دعامة أو كتف|إطار فتحة باب أو نافذة|منطقة ارتكاز|أشاير وربط بالهيكل|عناصر معدنية مدمجة|قوالب التلامس|تسليح الأعتاب والروابط",
  "RC lintel|Precast lintel|Steel lintel|Brick arch lintel|U block lintel|Bond beam|Tie column|Buttress|Opening surround|Bearing zone|Dowels|Embedded steel|Contact formwork|Lintel and tie reinforcement",
);
group(
  "ties",
  8140,
  "الروابط والمثبتات",
  "each",
  "رابط جدار|روابط الجدران المزدوجة|رابط هيكل خرساني|رابط هيكل معدني|شرائط معدنية مثقبة|شبكات معدنية|شبكة تسليح المونة|مراسي التثبيت|مسامير وبراغي|قطاعات معدنية|روابط منزلقة ومرنة|روابط مقاومة للتآكل|مثبتات طابوق الواجهات|روابط التقاطعات",
  "Wall tie|Cavity ties|Concrete frame tie|Steel frame tie|Perforated straps|Metal mesh|Bed joint mesh|Anchors|Fasteners|Metal sections|Sliding ties|Corrosion resistant ties|Facing fixings|Intersection ties",
);
group(
  "joints",
  8180,
  "الحركة والفواصل",
  "m",
  "فاصل تمدد|فاصل انكماش وتحكم|فاصل إنشائي|فاصل رأسي|فاصل أفقي|عزل عن الهيكل|فاصل مرن أعلى الجدار|فاصل نظام حريق|حبل خلفي|سد الفواصل|حشو قابل للانضغاط|غطاء فاصل",
  "Expansion joint|Control joint|Construction joint|Vertical joint|Horizontal joint|Isolation joint|Flexible head joint|Fire system joint|Backer rod|Sealant|Compressible filler|Joint cover",
);
group(
  "protection",
  8220,
  "العزل والتصريف",
  "m2",
  "مانع رطوبة DPC|أغشية عازلة|عزل أفقي|عزل رأسي|عزل تحت الأرض|عزل التجاويف|عزل حراري|عزل صوتي|صوف صخري وألواح|طبقات حماية|صفائح تصريف|فتحات تصريف الرطوبة|حواجز التجاويف|سد الاختراقات|نظام منع انتشار الحريق بالتجاويف",
  "Damp proof course|Membranes|Horizontal insulation|Vertical insulation|Below grade protection|Cavity insulation|Thermal insulation|Acoustic insulation|Mineral wool and boards|Protection layers|Flashings|Weep holes|Cavity barriers|Penetration seals|Cavity fire stops",
);
group(
  "facade",
  8260,
  "الواجهات والتشطيبات",
  "m2",
  "طابوق واجهات مكشوف|بلوك معماري|تشكيلات زخرفية|بروزات وكورنيشات|حليات وقطع خاصة|تكحيل|إعادة تكحيل|تنظيف الطابوق والبلوك|إزالة بقايا المونة|معالجة التزهر|حماية سطحية|مواد طرد المياه|حماية مؤقتة للواجهات|تجهيز لاستقبال البياض والكسوة",
  "Exposed brickwork|Architectural blockwork|Decorations|Cornices|Trims|Pointing|Repointing|Cleaning|Mortar residue removal|Efflorescence treatment|Surface protection|Water repellents|Temporary facade protection|Finish preparation",
);
group(
  "thermal",
  8300,
  "البطانات الحرارية والصناعية",
  "m3",
  "بطانة فرن|مدخنة|قناة حرارية|طابوق حراري|مونة حرارية|طابوق مقاوم للأحماض|بطانة صناعية|طبقة بطانة متعددة|قوس حراري|قبة حرارية|فاصل تمدد حراري|قطع طابوق خاصة",
  "Furnace lining|Chimney|Thermal duct|Firebrick|Refractory mortar|Acid resistant brick|Industrial lining|Lining layer|Refractory arch|Refractory dome|Thermal joint|Special brick shapes",
);
group(
  "temporary",
  8340,
  "المؤقتات ومستلزمات التنفيذ",
  "h",
  "سقالات|منصات العمل|دعامات مؤقتة|معدات رفع ونقل|معدات قص|حواجز وحماية|تنظيف الموقع|معالجة وحماية أثناء التنفيذ|عمالة|تأجير المعدات",
  "Scaffolding|Platforms|Temporary props|Lifting and haulage|Cutting equipment|Barriers|Site cleaning|Curing and protection|Labour|Equipment rental",
);
group(
  "repair",
  8380,
  "الترميم والإزالة",
  "m2",
  "إزالة جدار كاملة|إزالة جزئية|تفكيك لاستعادة الطابوق|إزالة المونة القديمة|إعادة بناء|استبدال الطابوق التالف|استبدال البلوك التالف|إصلاح الفواصل|معالجة الشقوق|حقن الفراغات|تخييط الشقوق|تدعيم الجدران|روابط لاحقة|تأهيل الواجهات|فتح فتحة|إغلاق فتحة|إزالة الأنقاض ونقلها|حماية وتدعيم مؤقت",
  "Full demolition|Partial demolition|Salvage|Old mortar removal|Rebuilding|Brick replacement|Block replacement|Joint repair|Crack repair|Void injection|Stitching|Strengthening|Retrofit ties|Facade rehabilitation|Opening formation|Opening closure|Debris removal and transport|Temporary protection and propping",
  "repair",
);
group(
  "brickLab",
  8420,
  "فحوصات الطابوق",
  "boq.test",
  "الأبعاد|التفاوتات والسماحات|الاستقامة والتشوه|المظهر والعيوب والتشققات|مقاومة الانضغاط|امتصاص الماء|التزهر|الكثافة والوزن|معدل الامتصاص الأولي|الأملاح القابلة للذوبان|المتانة|فحوصات خاصة",
  "Dimensions|Tolerances|Warpage|Appearance and cracks|Compressive strength|Water absorption|Efflorescence|Density and weight|Initial absorption|Soluble salts|Durability|Special tests",
  "tests",
);
group(
  "blockLab",
  8460,
  "فحوصات البلوك والثرمستون",
  "boq.test",
  "الأبعاد|سماكة القشور والحواجز|مساحة المقطع الصافي|نسبة الفراغات|الكثافة|الوزن|مقاومة الانضغاط|امتصاص الماء|المحتوى الرطوبي|الانكماش الجاف|التوصيل الحراري|الصوت|مقاومة النظام للحريق|فحوصات البلوك الخفيف والثرمستون",
  "Dimensions|Shells and webs|Net section|Void fraction|Density|Weight|Compressive strength|Absorption|Moisture|Drying shrinkage|Thermal conductivity|Acoustics|System fire resistance|Lightweight and AAC tests",
  "tests",
);
group(
  "siteLab",
  8500,
  "فحوصات المونة والجراوت والتنفيذ",
  "boq.test",
  "انضغاط المونة|مقاومة الجراوت|التشغيل والقوام|احتباس الماء|الالتصاق|عينات البناء المركبة|الروابط والمراسي|التسليح|الاستقامة والشاقولية والمناسيب|سماكة الفواصل|امتلاء الفواصل والخلايا|مواقع الفتحات|الفواصل والعزل|الفحص البصري وجودة التنفيذ",
  "Mortar compression|Grout strength|Workability|Water retention|Adhesion|Masonry prisms|Ties and anchors|Reinforcement|Verticality and levels|Joint thickness|Joint and cell filling|Opening locations|Joints and insulation|Workmanship",
  "tests",
);
export const catalogue = Object.entries(groups).flatMap(([group, g]) =>
  g.items.map((name, i) => ({
    group,
    id: "wallwork-" + (g.start + i),
    n: g.start + i,
    name,
    ar: g.title + " · " + name,
    en: group + " · " + g.en[i],
    unit: g.unit,
    category: g.category,
  })),
);
export const relatedSeeds = [wallCategory, testsCategory, tempCategory].map(
  (category) => {
    const entries: Record<string, readonly [string, string, UnitId, number]> =
      {};
    for (const d of catalogue)
      if (d.category.id === category.id)
        entries[d.n] = [d.ar, d.en, d.unit, d.n];
    return ["wallwork", entries, category] as const;
  },
);
