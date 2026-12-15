import type { Formula } from "@bunyan/calculations";
import type { Reference, UnitId } from "@bunyan/units";

export type Bilingual = Readonly<{ ar: string; en: string }>;

export type Category = Readonly<{
  id: string;
  code: string;
  parentId: string | null;
  name: Bilingual;
}>;

export type Measurement = Readonly<
  | { source: "unspecified"; method: null; deductions: null }
  | {
      source: "project" | "reference";
      method: Bilingual;
      deductions: Bilingual | null;
    }
>;

export type FormulaLink = Readonly<{
  formulaId: Formula["id"];
  version: Formula["version"];
  output: string;
  mapping: "compatible" | "physical-to-contractual";
}>;

export type Calculation = Readonly<
  | { mode: "manual"; link: null }
  | { mode: "automatic" | "both"; link: FormulaLink }
>;

export type ItemDefinition = Readonly<{
  id: string;
  code: string;
  categoryId: string;
  origin: "library" | "custom";
  version: number;
  name: Bilingual;
  description: Bilingual;
  unit: UnitId;
  measurement: Measurement;
  referenceId: string | null;
  calculation: Calculation;
}>;

// Resolve the status from the trusted registry, never from an item submission.
export type Item = ItemDefinition &
  Readonly<{
    reference: Reference | null;
    referenceStatus: Reference["status"];
  }>;
