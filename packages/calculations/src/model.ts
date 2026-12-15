import type { Reference, Stored, UnitId } from "@bunyan/units";

export type Basis = "engineering" | "estimated" | "contractual";
export type Operation = "+" | "-" | "*" | "/";

// Bounds are exact decimal strings in the declared unit, not the caller's unit.
export type Field = Readonly<{
  name: string;
  unit: UnitId;
  basis: Basis;
  min?: string;
  max?: string;
  exclusiveMin?: boolean;
  exclusiveMax?: boolean;
}>;

export type Step = Field &
  Readonly<{
    referenceId?: string;
    left: string;
    op: Operation;
    right: string;
  }>;

export type Formula = Readonly<{
  id: string;
  version: number;
  referenceId?: string;
  inputs: readonly Field[];
  steps: readonly Step[];
  outputs: readonly string[];
}>;

export type Reading = Readonly<{ name: string; basis: Basis; value: Stored }>;
export type Report = Readonly<{
  id: string;
  version: number;
  reference: Reference | null;
  inputs: readonly (Reading & { original: Stored })[];
  steps: readonly (Reading & {
    expression: string;
    left: Stored;
    right: Stored;
    reference: Reference | null;
  })[];
  results: readonly Reading[];
}>;
