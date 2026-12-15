import type { ComponentProps, ReactNode } from "react";
import {
  LoaderCircle,
  CheckCircle2,
  TriangleAlert,
  Info,
  CircleX,
} from "lucide-react";
export {
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  Bell,
  UserRound,
  FolderKanban,
  FolderOpen,
  ChartPie,
  ChartNoAxesCombined,
  Files,
  LibraryBig,
  Settings,
  Boxes,
  Sparkles,
  ChevronRight,
  Home,
  Clock3,
  History,
  Construction,
  LoaderCircle,
  AlertCircle,
  type LucideIcon,
  Type,
  LayoutGrid,
  Blocks,
  Shapes,
  Globe,
  Moon,
  Sun,
  ArrowUpLeft,
  ArrowUpRight,
  Search,
  Download,
  Copy,
  Layers,
  Ruler,
  Box,
  Compass,
  PenTool,
  Building2,
  Grid3X3,
  FileText,
  Calculator,
  SquareStack,
  Move,
  Table2,
  Check,
  Plus,
} from "lucide-react";
export function Button({
  variant = "primary",
  busy,
  children,
  disabled,
  ...props
}: ComponentProps<"button"> & {
  variant?: "primary" | "outline" | "quiet";
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      data-variant={variant}
      disabled={disabled || busy}
      aria-busy={busy}
      {...props}
    >
      {busy && <LoaderCircle className="spin" />}
      {children}
    </button>
  );
}
export function Card(props: ComponentProps<"section">) {
  return <section className="card" {...props} />;
}
export function Field({
  label,
  ...props
}: ComponentProps<"input"> & { label: string }) {
  return (
    <label>
      {label}
      <input {...props} />
    </label>
  );
}
const icons = {
  success: CheckCircle2,
  warning: TriangleAlert,
  error: CircleX,
  info: Info,
};
export function Status({
  tone,
  children,
}: {
  tone: keyof typeof icons;
  children: ReactNode;
}) {
  const Icon = icons[tone];
  return (
    <span className="badge" data-tone={tone}>
      <Icon />
      {children}
    </span>
  );
}
export function DataTable({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div role="region" aria-label={title} tabIndex={0} className="scroll">
      <table aria-label={title}>{children}</table>
    </div>
  );
}
