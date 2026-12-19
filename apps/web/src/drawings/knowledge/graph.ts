import type { Position } from "../schema.ts";
export const nodeKinds = [
  "Project",
  "Structure",
  "Zone",
  "Level",
  "EngineeringSystem",
  "Drawing",
  "DrawingView",
  "ElementType",
  "ElementInstance",
  "ElementOccurrence",
  "Dimension",
  "Material",
  "Specification",
  "TechnicalNote",
  "StandardReference",
  "Evidence",
  "BOQCategory",
  "BOQItem",
  "CalculatorReference",
] as const;
export type Kind = (typeof nodeKinds)[number];
export const predicates = [
  "BELONGS_TO",
  "INSTANCE_OF",
  "CONTAINS",
  "CONNECTED_TO",
  "LOCATED_IN",
  "HAS_DIMENSION",
  "HAS_MATERIAL",
  "HAS_SPECIFICATION",
  "REFERENCED_IN",
  "APPEARS_IN",
  "DERIVED_FROM",
  "GOVERNED_BY",
  "CLASSIFIED_AS",
  "MAPPED_TO_BOQ",
  "SUPPORTED_BY_EVIDENCE",
  "CONFLICTS_WITH",
  "SUPERSEDES",
  "SAME_INSTANCE",
  "SPATIAL_LINK",
  "INHERITS_FROM",
  "USES_CALCULATOR",
] as const;
export type Predicate = (typeof predicates)[number];
export type Origin = {
  source: string;
  at: string | null;
  file?: string;
  position?: Position;
};
export type Node = Origin & {
  id: string;
  kind: Kind;
  name: string;
  facts: Record<string, unknown>;
};
export type Edge = Origin & {
  id: string;
  from: string;
  to: string;
  kind: Predicate;
  status: string;
};
export type Scope = { project: string; session: string; user: string };
export const id = (...parts: unknown[]) => JSON.stringify(parts);
export type Piece = { nodes: Node[]; edges: Edge[] };
export function fragment(origin: Origin) {
  const nodes = new Map<string, Node>(),
    edges = new Map<string, Edge>();
  return {
    node(
      kind: Kind,
      ref: string,
      name: string,
      facts: Node["facts"] = {},
      proof = origin,
    ) {
      nodes.set(ref, { id: ref, kind, name, facts, ...proof });
      return ref;
    },
    edge(
      from: string,
      kind: Predicate,
      to: string,
      status = "recorded",
      proof = origin,
    ) {
      const k = id(from, kind, to, proof.source);
      edges.set(k, { id: k, from, kind, to, status, ...proof });
    },
    finish(): Piece {
      return { nodes: [...nodes.values()], edges: [...edges.values()] };
    },
  };
}
export type Writer = ReturnType<typeof fragment>;
export interface GraphReader {
  readonly scope: Scope;
  node(key: string): Node | undefined;
  byKind(kind: Kind): Iterable<string>;
  links(key: string, kind?: Predicate): Iterable<Edge>;
}
function index(
  map: Map<string, Set<string>>,
  key: string,
  value: string,
  add: boolean,
) {
  const bucket = map.get(key) ?? new Set<string>();
  if (add) bucket.add(value);
  else bucket.delete(value);
  if (bucket.size) map.set(key, bucket);
  else map.delete(key);
}
// Each source owns its facts. Cross-source edges only resolve while both ends exist.
export class Graph implements GraphReader {
  readonly scope: Scope;
  private nodes = new Map<string, Node>();
  private edges = new Map<string, Edge>();
  private kinds = new Map<string, Set<string>>();
  private adjacent = new Map<string, Set<string>>();
  private pieces = new Map<string, { stamp: string; piece: Piece }>();
  constructor(scope: Scope) {
    this.scope = Object.freeze({ ...scope });
  }
  node(key: string) {
    return this.nodes.get(key);
  }
  byKind(kind: Kind) {
    return this.kinds.get(kind)?.values() ?? [].values();
  }
  *links(key: string, kind?: Predicate) {
    for (const k of this.adjacent.get(key) ?? []) {
      const r = this.edges.get(k)!;
      if (
        (!kind || r.kind === kind) &&
        this.nodes.has(r.from) &&
        this.nodes.has(r.to)
      )
        yield r;
    }
  }
  private apply(piece: Piece, add: boolean) {
    for (const n of piece.nodes) {
      if (add) this.nodes.set(n.id, n);
      else this.nodes.delete(n.id);
      index(this.kinds, n.kind, n.id, add);
    }
    for (const e of piece.edges) {
      if (add) this.edges.set(e.id, e);
      else this.edges.delete(e.id);
      index(this.adjacent, e.from, e.id, add);
      index(this.adjacent, e.to, e.id, add);
    }
  }
  sync(parts: Map<string, { stamp: string; build: () => Piece }>) {
    const changed = new Map<string, { stamp: string; piece: Piece }>();
    for (const [k, p] of parts)
      if (this.pieces.get(k)?.stamp !== p.stamp)
        changed.set(k, { stamp: p.stamp, piece: p.build() });
    for (const [k, p] of this.pieces)
      if (!parts.has(k) || changed.has(k)) {
        this.apply(p.piece, false);
        this.pieces.delete(k);
      }
    for (const [k, p] of changed) {
      this.apply(p.piece, true);
      this.pieces.set(k, p);
    }
  }
}
export const other = (edge: Edge, key: string) =>
  edge.from === key ? edge.to : edge.from;
