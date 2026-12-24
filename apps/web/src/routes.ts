import { earthRoutes } from "./earth-routes.ts";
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
    path: "/takeoff/ancillary",
    label: ["أعمال الأسس التكميلية والفحوصات", "Foundation works and tests"],
    icon: Boxes,
  },
  {
    path: "/takeoff/piles",
    label: ["الأسس العميقة والركائز", "Deep foundations and piles"],
    icon: Boxes,
  },
  {
    path: "/takeoff/foundations",
    label: ["الأسس السطحية", "Shallow foundations"],
    icon: Boxes,
  },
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
  ...earthRoutes.map((r) => ({ ...r, icon: Calculator })),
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
