import {
  LayoutGrid,
  FolderKanban,
  Calculator,
  Table2,
  Files,
  LibraryBig,
  Boxes,
  ChartNoAxesCombined,
  FileText,
  Sparkles,
  Settings,
} from "@bunyan/ui";
export const routes = [
  {
    path: "/takeoff/masonry",
    label: ["أعمال البناء بالطابوق والبلوك", "Brick and block masonry"],
    icon: Boxes,
  },
  {
    path: "/takeoff/concrete",
    label: ["الأعمال الخرسانية", "Concrete works"],
    icon: Boxes,
  },
  {
    path: "/takeoff/compaction",
    label: [
      "حدل التربة والانتفاخ والانكماش",
      "Soil compaction, swell & shrinkage",
    ],
    icon: Calculator,
  },
  {
    path: "/takeoff/grading",
    label: ["تسوية الموقع والقطع والردم", "Site grading & cut and fill"],
    icon: Calculator,
  },
  {
    path: "/takeoff/subbase",
    label: ["الردم بالسبيس والحصى", "Subbase & gravel filling"],
    icon: Calculator,
  },
  {
    path: "/takeoff/imported",
    label: ["الردم بالتربة المستوردة", "Imported fill"],
    icon: Calculator,
  },
  {
    path: "/takeoff/underfloor",
    label: ["الردم تحت الأرضيات", "Underfloor backfilling"],
    icon: Calculator,
  },
  {
    path: "/takeoff/backfill",
    label: ["الردم حول الأسس", "Foundation backfilling"],
    icon: Calculator,
  },
  {
    path: "/takeoff/rock",
    label: ["الحفريات الصخرية", "Rock excavation"],
    icon: Calculator,
  },
  {
    path: "/takeoff/bulk",
    label: ["الحفريات العامة والكتلية", "General & bulk excavation"],
    icon: Calculator,
  },
  {
    path: "/takeoff/trench",
    label: ["حفريات الخنادق والأنابيب", "Trench & pipeline excavation"],
    icon: Calculator,
  },
  {
    path: "/takeoff/raft",
    label: ["حفريات الأسس الحصيرية", "Raft foundation excavation"],
    icon: Calculator,
  },
  {
    path: "/takeoff/strip",
    label: ["حفريات الأسس الشريطية", "Strip footing excavation"],
    icon: Calculator,
  },
  {
    path: "/takeoff/footings",
    label: ["حفريات الأسس المنفصلة", "Isolated footing excavation"],
    icon: Calculator,
  },
  {
    path: "/takeoff/topsoil",
    label: ["إزالة التربة السطحية", "Topsoil stripping"],
    icon: Calculator,
  },
  { path: "/", label: ["لوحة التحكم", "Dashboard"], icon: LayoutGrid },
  { path: "/projects", label: ["المشاريع", "Projects"], icon: FolderKanban },
  {
    path: "/takeoff",
    label: ["حساب الكميات", "Quantity takeoff"],
    icon: Calculator,
  },
  {
    path: "/boq",
    label: ["جداول الكميات BOQ", "Bill of quantities"],
    icon: Table2,
  },
  { path: "/drawings", label: ["المخططات الهندسية", "Drawings"], icon: Files },
  {
    path: "/library",
    label: ["مكتبة البنود الهندسية", "Item library"],
    icon: LibraryBig,
  },
  {
    path: "/materials",
    label: ["المواد والأسعار", "Materials & prices"],
    icon: Boxes,
  },
  {
    path: "/costs",
    label: ["تحليل التكاليف", "Cost analysis"],
    icon: ChartNoAxesCombined,
  },
  { path: "/reports", label: ["التقارير", "Reports"], icon: FileText },
  {
    path: "/assistant",
    label: ["المساعد الهندسي الذكي", "Engineering assistant"],
    icon: Sparkles,
  },
  { path: "/settings", label: ["الإعدادات", "Settings"], icon: Settings },
  {
    path: "/projects/new",
    label: ["إنشاء مشروع جديد", "New project"],
    icon: FolderKanban,
  },
] as const;
export type Route = (typeof routes)[number];
export function currentRoute() {
  return routes.find((r) => r.path === (location.hash.slice(1) || "/"));
}
export function subscribe(update: () => void) {
  window.addEventListener("hashchange", update);
  return () => window.removeEventListener("hashchange", update);
}
