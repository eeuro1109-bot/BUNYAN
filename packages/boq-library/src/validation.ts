import {
  compatible,
  lookup,
  referenceStates,
  type Reference,
  type UnitId,
} from "@bunyan/units";
import type { Formula } from "@bunyan/calculations";
import type { Bilingual, Calculation, Measurement } from "./model.ts";

function text(value: string) {
  if (typeof value !== "string" || !value.trim())
    throw new TypeError("Expected non-empty text");
  return value.trim();
}

export function bilingual(value: Bilingual): Bilingual {
  return Object.freeze({ ar: text(value.ar), en: text(value.en) });
}

// Keep the original spelling for display. Compare each language independently.
export function nameKey(value: string) {
  return value
    .normalize("NFKC")
    .replace(/[\u0640\u064B-\u0652\u0670\p{Cf}]/gu, "")
    .trim()
    .replace(/\s+/gu, " ")
    .toLowerCase();
}

export function citation(ref: Reference): Reference {
  if (!Object.hasOwn(referenceStates, ref.status))
    throw new TypeError("Unknown reference status");
  const meta = {
    id: text(ref.id),
    family: text(ref.family),
    jurisdiction: text(ref.jurisdiction),
    scope: text(ref.scope),
  };
  if (ref.status === "verified") {
    return Object.freeze({
      ...meta,
      status: ref.status,
      number: text(ref.number),
      edition: text(ref.edition),
      source: text(ref.source),
      clause: text(ref.clause),
    });
  }
  return Object.freeze({
    ...meta,
    status: ref.status,
    number: ref.number === null ? null : text(ref.number),
    edition: ref.edition === null ? null : text(ref.edition),
    source: ref.source === null ? null : text(ref.source),
  });
}

export function measurement(
  value: Measurement,
  ref: Reference | null,
): Measurement {
  const { source, method, deductions } = value;
  if (source === "unspecified") {
    if (method !== null || deductions !== null)
      throw new TypeError("Unspecified measurement must have empty rules");
    return Object.freeze({ source, method, deductions });
  }
  if (source !== "project" && source !== "reference")
    throw new TypeError("Invalid measurement source");
  if (source === "reference" && ref?.status !== "verified")
    throw new Error("Measurement requires a verified reference");
  return Object.freeze({
    source,
    method: bilingual(method),
    deductions: deductions === null ? null : bilingual(deductions),
  });
}

export function calculation(
  value: Calculation,
  unit: UnitId,
  formulas: readonly Formula[],
): Calculation {
  const target = lookup(unit);
  const { mode, link } = value;
  if (mode === "manual") {
    if (link !== null)
      throw new TypeError("Manual items cannot bind a formula");
    return Object.freeze({ mode, link });
  }
  if ((mode !== "automatic" && mode !== "both") || !link)
    throw new TypeError("A calculation mode and link are required");
  const { formulaId, version, output, mapping } = link;
  const formula = formulas.find(
    (f) => f.id === formulaId && f.version === version,
  );
  if (!formula?.outputs.includes(output))
    throw new RangeError("Unknown formula version or output");
  const field = [...formula.inputs, ...formula.steps].find(
    (f) => f.name === output,
  )!;
  const from = lookup(field.unit);
  // This validates the declared mapping only. No contractual conversion or pricing runs here.
  const valid =
    mapping === "compatible"
      ? compatible(field.unit, unit)
      : mapping === "physical-to-contractual" &&
        target.kind === "contractual" &&
        from.kind !== "contractual" &&
        from.dimension === target.dimension;
  if (!valid) throw new RangeError("Incompatible formula output or mapping");
  return Object.freeze({
    mode,
    link: Object.freeze({ formulaId, version, output, mapping }),
  });
}
