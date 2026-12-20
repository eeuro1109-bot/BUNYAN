import type { Reference } from "@bunyan/units";
import type { Analysis, Element, Position } from "../schema.ts";
import type { Relationship, Spatial } from "../spatial/model.ts";
import type { BOQEntry } from "../../boq/store.ts";
export const levels = [
  "Data",
  "Geometry",
  "Semantic",
  "Spatial",
  "CrossDrawing",
  "Specification",
  "QuantityReadiness",
  "BOQ",
] as const;
export const severities = [
  "Critical",
  "Error",
  "Warning",
  "Information",
  "Passed",
  "NotEvaluated",
  "NotApplicable",
] as const;
export type Level = (typeof levels)[number];
export type Severity = (typeof severities)[number];
export type Subject = { a: Analysis; e: Element };
export type Context = Subject & {
  peers: Subject[];
  related: Subject[];
  scoped: Subject[];
  links: Relationship[];
  spatial: Spatial | undefined;
  stale: boolean;
  broken: boolean;
  graphIssue: string;
  entries: BOQEntry[];
};
export type Outcome = {
  status: Severity;
  detail: string;
  point?: Position;
  relatedFile?: string;
};
export const result = (
  status: Severity,
  detail = "",
  point?: Position,
): Outcome => ({ status, detail, ...(point ? { point } : {}) });
export type Rule = {
  id: string;
  version: number;
  level: Level;
  name: readonly [string, string];
  reference?: Reference;
  required?: boolean;
  applies?: (c: Context) => boolean;
  check: (c: Context) => Outcome;
};
export type Finding = Outcome & {
  id: string;
  version: number;
  level: Level;
  source: string;
  blocking: boolean;
};
export class Registry {
  private rules = new Map<string, Rule>();
  private listeners = new Set<() => void>();
  private serial = 0;
  revision = () => this.serial;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  register(rule: Rule) {
    if (
      !rule.id.trim() ||
      !Number.isSafeInteger(rule.version) ||
      rule.version < 1 ||
      (this.rules.get(rule.id)?.version ?? 0) >= rule.version
    )
      throw Error("Rule version");
    this.rules.set(rule.id, Object.freeze({ ...rule }));
    this.serial++;
    this.listeners.forEach((fn) => fn());
  }
  label(id: string) {
    return this.rules.get(id)?.name ?? [id, id];
  }
  evaluate(c: Context): Finding[] {
    const findings = Array.from(this.rules.values(), (rule) => {
      const { id, version, level, reference: r } = rule;
      const documented =
        r?.status === "verified" &&
        [r.number, r.edition, r.scope, r.clause, r.source].every((v) =>
          v?.trim(),
        );
      let out: Outcome;
      try {
        if (rule.applies && !rule.applies(c)) out = result("NotApplicable");
        else if (level === "Specification" && !documented)
          out = result("NotEvaluated", r?.status ?? "unavailable");
        else out = rule.check(c);
        if (!severities.includes(out.status)) throw Error();
      } catch {
        out = result("NotEvaluated", "rule_failure");
      }
      const source = r
        ? [
            r.jurisdiction,
            r.family,
            r.number,
            r.edition,
            "clause" in r ? r.clause : null,
            r.scope,
            r.source,
            r.status,
          ]
            .filter(Boolean)
            .join(" · ")
        : level === "Specification"
          ? "—"
          : "BUNYAN";
      return {
        ...out,
        id,
        version,
        level,
        source,
        blocking:
          ["Critical", "Error"].includes(out.status) ||
          out.detail === "rule_failure" ||
          (!!rule.required && out.status === "NotEvaluated"),
      };
    });
    const coverage = findings.find((f) => f.id === "R01");
    if (coverage) {
      const evaluated = findings.filter(
        (f) =>
          f.level === "Specification" &&
          f.id !== "R01" &&
          !["NotEvaluated", "NotApplicable"].includes(f.status),
      );
      if (evaluated.length) {
        coverage.status = "Information";
        coverage.detail = evaluated.map((f) => f.id).join(", ");
        coverage.source = evaluated.map((f) => f.source).join(" · ");
      }
    }
    return findings;
  }
}
export const registry = new Registry();
