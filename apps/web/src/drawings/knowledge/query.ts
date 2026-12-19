import {
  other,
  type GraphReader,
  type Kind,
  type Node,
  type Predicate,
} from "./graph.ts";
import { instanceKey } from "../spatial/review.ts";
export type Rule = (graph: GraphReader, n: Node) => string[];
export const rules: Rule[] = [
  (g, n) =>
    !Array.from(g.links(n.id, "APPEARS_IN")).length &&
    ![...g.links(n.id, "INSTANCE_OF")].some((x) => x.to === n.id)
      ? ["occurrence"]
      : [],
  (g, n) =>
    n.facts.item &&
    ![...g.links(n.id, "MAPPED_TO_BOQ")].some((r) => r.status !== "posted")
      ? ["library_item_id"]
      : [],
  (g, n) =>
    n.facts.calculation === "transferred" &&
    ![...g.links(n.id, "MAPPED_TO_BOQ")].some((r) => r.status === "posted")
      ? ["BOQ"]
      : [],
];
export type State =
  | "missing"
  | "conflict"
  | "review"
  | "ready"
  | "awaiting_calculator"
  | "approved"
  | "transferred"
  | "rejected";
export function inspect(
  g: GraphReader,
  n: Node,
  held: Set<string>,
  checks = rules,
) {
  const states = new Set<State>(),
    f = n.facts;
  const absent = new Set([
    ...(f.missing as string[]),
    ...checks.flatMap((rule) => rule(g, n)),
  ]);
  const conflicts = new Set(f.conflicts as string[]),
    values = new Map<string, unknown>();
  for (const r of g.links(n.id)) {
    if (r.kind === "CONFLICTS_WITH" && r.status !== "approved")
      conflicts.add(r.source);
    if (r.kind === "HAS_DIMENSION" || r.kind === "HAS_SPECIFICATION") {
      const fact = g.node(r.to)!,
        k = String(fact.facts.field ?? "specification"),
        v = fact.facts.value ?? fact.name;
      if (values.has(k) && values.get(k) !== v) conflicts.add(k);
      values.set(k, v);
    }
  }
  if (f.calculator && ![...g.links(n.id, "USES_CALCULATOR")].length)
    absent.add("calculator");
  if (held.has(instanceKey(n.file!, String(f.element))))
    conflicts.add("Spatial");
  if (absent.size) states.add("missing");
  if (conflicts.size) states.add("conflict");
  if (!f.calculator) states.add("awaiting_calculator");
  if (f.review === "rejected") states.add("rejected");
  else if (f.review === "pending") states.add("review");
  else {
    states.add("approved");
    if (f.calculation === "transferred") states.add("transferred");
    else if (
      f.calculator &&
      !absent.size &&
      !conflicts.size &&
      !(f.settings as string[]).length &&
      !(f.uncertain as string[]).length
    )
      states.add("ready");
  }
  return { states, absent, conflicts };
}
export type Filter = {
  text?: string;
  kind?: Kind;
  state?: State;
  discipline?: string;
  level?: string;
  type?: string;
  zone?: string;
  related?: string;
  predicate?: Predicate;
};
export function* query(g: GraphReader, held: Set<string>, filter: Filter = {}) {
  const kind = filter.kind ?? "ElementInstance",
    q = filter.text?.trim().toLowerCase();
  const ids = filter.related
    ? new Set(
        Array.from(g.links(filter.related, filter.predicate), (r) =>
          other(r, filter.related!),
        ),
      )
    : g.byKind(kind);
  const seen = new Set<string>();
  for (const k of ids) {
    if (seen.has(k)) continue;
    const n = g.node(k)!;
    if (n.kind !== kind || (q && !n.name.toLowerCase().includes(q))) continue;
    if (
      filter.state &&
      (kind !== "ElementInstance" ||
        !inspect(g, n, held).states.has(filter.state))
    )
      continue;
    if (
      (filter.type && n.facts.type !== filter.type) ||
      (filter.discipline && n.facts.discipline !== filter.discipline) ||
      (filter.level && n.facts.level !== filter.level)
    )
      continue;
    if (
      filter.zone &&
      ![...g.links(k, "LOCATED_IN")].some(
        (r) =>
          g.node(r.to)?.kind === "Zone" && g.node(r.to)?.name === filter.zone,
      )
    )
      continue;
    if (kind === "ElementInstance")
      for (const match of aliases(g, k)) seen.add(match);
    yield n;
  }
}
// A confirmed match groups appearances for retrieval; no field or quantity is rewritten.
export function aliases(g: GraphReader, start: string) {
  const group = new Set([start]);
  for (const n of group)
    for (const r of g.links(n, "SAME_INSTANCE"))
      if (r.status === "approved") group.add(other(r, n));
  return group;
}
export function* relationships(g: GraphReader, start: string) {
  const seen = new Set<string>();
  for (const k of aliases(g, start))
    for (const edge of g.links(k)) {
      if (seen.has(edge.id)) continue;
      seen.add(edge.id);
      const n = g.node(other(edge, k))!;
      yield { edge, node: n, owner: k };
    }
}
