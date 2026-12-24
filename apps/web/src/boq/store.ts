import { allCategories, openCatalogue } from "../library/catalog.ts";
import { z } from "zod";
import { Decimal } from "decimal.js";
import { divisions, type Category } from "@bunyan/boq-library";
import {
  units,
  type UnitId,
  convert,
  input,
  lookup,
  references,
  referenceStates,
} from "@bunyan/units";
export const D = Decimal.clone({ precision: 800 });
const num = z
  .string()
  .regex(/^\d+(?:\.\d+)?$/)
  .max(256);
const text = z.string();
const unit = z.custom<UnitId>(
  (v) => typeof v === "string" && Object.hasOwn(units, v),
);
const material = z.object({
  materialId: text.min(1),
  name: text.min(1),
  specification: text.default(""),
  grade: text.default(""),
  variant: text.default(""),
  unit,
  netQuantity: num,
  wastePercentage: num.default("0"),
  supplyQuantity: num.optional(),
  quantityBasis: z.enum(["net", "inclusive"]),
  sourceItemId: text.default(""),
  assembly: text.default(""),
  role: z.enum(["component", "composite"]).default("component"),
});
export type Material = z.input<typeof material>;
const schema = z.object({
  id: z.uuid(),
  categoryId: text,
  libraryItemId: text.default(""),
  version: z.int().positive().default(1),
  calculatorId: text.default(""),
  recordId: text.default(""),
  elementId: text.default(""),
  source: text.default("manual"),
  ar: text.min(1),
  en: text.default(""),
  specification: text.default(""),
  unit,
  gross: num,
  supplyAddition: num.optional(),
  workMembers: z.array(z.uuid()).optional(),
  workSample: text.optional(),
  workClaims: z
    .array(
      z.object({ zone: text.min(1), work: text.min(1), stage: text.min(1) }),
    )
    .optional(),
  deductions: num.default("0"),
  waste: num.default("0"),
  payable: num.nullable().default(null),
  price: num.nullable().default(null),
  actual: num.nullable().default(null),
  reason: text.default(""),
  evidence: text.default(""),
  materials: z.array(material).default([]),
  method: text.default(""),
  reference: text.default(""),
  status: z.enum(["verified", "review", "unavailable"]).default("unavailable"),
  inputs: text.default(""),
  formula: text.default(""),
  snapshot: text.default(""),
  created: z.iso.datetime(),
  modified: z.iso.datetime(),
});
export type NewEntry = Omit<
  z.input<typeof schema>,
  "id" | "created" | "modified"
>;
const now = () => new Date().toISOString();
const zero = () => new D(0);
const str = (x: Decimal) => x.toFixed();
export function derive(raw: unknown) {
  const x = schema.parse(raw);
  const net = new D(x.gross).minus(x.deductions);
  if (
    net.lt(0) ||
    (x.payable !== null && (!x.reason.trim() || !x.evidence.trim())) ||
    !x.ar.trim()
  )
    throw Error("Invalid quantity or payment evidence");
  const supply = net
    .add(x.supplyAddition ?? "0")
    .mul(new D(x.waste).plus(100))
    .div(100);
  const pending =
    x.calculatorId === "drawing" &&
    x.source !== "override" &&
    (x.payable === null ||
      (x.payable === "0" && x.reason === "Pending contractual approval"));
  if (pending) x.payable = null;
  const payment = pending ? "" : (x.payable ?? str(net));
  if (
    !Object.hasOwn(referenceStates, x.status) ||
    (x.status === "verified" &&
      !references.some((r) => r.id === x.reference && r.status === "verified"))
  )
    throw Error("Reference");
  const materials = x.materials.map((m) => {
    const qty =
      m.quantityBasis === "net"
        ? str(
            new D(m.netQuantity)
              .mul(new D(m.wastePercentage).plus(100))
              .div(100),
          )
        : num.parse(m.supplyQuantity);
    if (new D(qty).lt(m.netQuantity)) throw Error("Material quantity");
    return { ...m, supplyQuantity: qty, sourceItemId: x.id };
  });
  return {
    ...x,
    materials,
    net: str(net),
    supply: str(supply),
    payment,
    amount:
      pending || x.price === null ? null : str(new D(payment).mul(x.price)),
  };
}
export type BOQEntry = ReturnType<typeof derive>;
export function materialTotals(rows: BOQEntry[]) {
  const groups = new Map<
    string,
    { name: string; unit: UnitId; spec: string; net: Decimal; supply: Decimal }
  >();
  const components = new Set<string>();
  for (const x of rows)
    for (const m of x.materials)
      if (m.assembly && m.role === "component") components.add(m.assembly);
  for (const x of rows) {
    for (const m of x.materials) {
      if (m.assembly && m.role === "composite" && components.has(m.assembly))
        continue;
      const info = lookup(m.unit);
      const target =
        info.kind === "physical"
          ? info.base
          : m.unit === "boq.t"
            ? "boq.kg"
            : m.unit;
      const key = JSON.stringify([
        m.materialId,
        m.specification,
        m.grade,
        m.variant,
        target,
      ]);
      const g = groups.get(key) ?? {
        name: m.name,
        unit: target,
        spec: [m.specification, m.grade, m.variant].filter(Boolean).join(" · "),
        net: zero(),
        supply: zero(),
      };
      function normalized(v: string) {
        if (target === m.unit) return new D(v);
        const q = convert(input("1", m.unit), target);
        return new D(v).mul(String(q.numerator)).div(String(q.denominator));
      }
      g.net = g.net.plus(normalized(m.netQuantity));
      g.supply = g.supply.plus(normalized(m.supplyQuantity));
      groups.set(key, g);
    }
  }
  return [...groups.values()];
}
export function ordered(
  categories: readonly Category[] = divisions,
  parent: string | null = null,
): Category[] {
  return categories
    .filter((c) => c.parentId === parent)
    .flatMap((c) => [c, ...ordered(categories, c.id)]);
}
const meta = z
  .object({
    project: text,
    client: text,
    report: text,
    date: text,
    discount: num,
    tax: num,
    reserve: num,
    lump: num,
    contract: text,
  })
  .refine(
    (info) =>
      !!info.contract.trim() ||
      [info.tax, info.reserve, info.lump, info.discount].every((v) =>
        new D(v).isZero(),
      ),
  );
type Meta = z.infer<typeof meta>;
export function drawingId(r: BOQEntry): string {
  if (r.calculatorId !== "drawing") return "";
  try {
    return JSON.parse(r.inputs).drawing?.id ?? "";
  } catch {
    return "";
  }
}
const history = z.array(z.object({ at: text, event: text }));
const sourceKey = (x: NewEntry) =>
  x.calculatorId && x.recordId
    ? JSON.stringify([x.calculatorId, x.recordId])
    : null;
// Compare only declared scope keys. A matching description or quantity is not an identity.
export function assertWorkScopes(rows: readonly NewEntry[]) {
  const claims = new Map<string, { sample: string; members: Set<string> }[]>(),
    existing = new Set<string>();
  const key = (...parts: string[]) =>
    JSON.stringify(parts.map((s) => s.trim().normalize("NFKC").toLowerCase()));
  for (const r of rows) {
    if (r.workClaims || !r.elementId) continue;
    for (const work of [r.libraryItemId, r.calculatorId])
      if (work) existing.add(key(r.elementId, work));
  }
  for (const r of rows)
    for (const c of r.workClaims ?? []) {
      const k = key(c.zone, c.work, c.stage);
      const sample = key(r.workSample ?? "");
      const prior = claims.get(k) ?? [];
      const members = new Set(r.workMembers ?? []);
      const duplicate = prior.some(
        (prev) =>
          (!r.workSample ||
            prev.sample === key("") ||
            prev.sample === sample) &&
          (!members.size ||
            !prev.members.size ||
            r.workMembers?.some((id) => prev.members.has(id))),
      );
      if (
        duplicate ||
        existing.has(key(c.zone, c.work)) ||
        r.workMembers?.some((id) => existing.has(key(id, c.work)))
      )
        throw Error(
          "نطاق العمل محجوز لبند آخر أو مشمول بسعر مركب. راجع المرجع والمكونات.",
        );
      prior.push({ sample, members });
      claims.set(k, prior);
    }
}
export function createBOQ(
  projectId = "workspace",
  storage?: Storage,
  source: readonly Category[] | typeof allCategories = divisions,
  storageScope = projectId,
  user = "local",
) {
  const categories = () => (typeof source === "function" ? source() : source);
  const key = "bunyan.boq:" + encodeURIComponent(storageScope);
  let rows: BOQEntry[] = [],
    log: z.infer<typeof history> = [],
    settings: Meta = {
      project: "",
      client: "",
      report: "",
      date: now().slice(0, 10),
      discount: "0",
      tax: "0",
      reserve: "0",
      lump: "0",
      contract: "",
    };
  const undoStack: { rows: BOQEntry[]; settings: Meta }[] = [];
  const listeners = new Set<() => void>();
  let revision = 0,
    warning = "";
  function validate(list: unknown[]) {
    const seen = new Set<string>(),
      allowed = new Set(categories().map((c) => c.id));
    const validated = list.map((raw) => {
      const x = derive(raw),
        k = sourceKey(x);
      if (!allowed.has(x.categoryId) || seen.has(x.id) || (k && seen.has(k)))
        throw Error("Duplicate or unknown category");
      seen.add(x.id);
      if (k) seen.add(k);
      return x;
    });
    assertWorkScopes(validated);
    return validated;
  }
  try {
    const data = storage?.getItem(key);
    if (data) {
      const parsed = JSON.parse(data);
      if (![1, 2].includes(parsed.version)) throw Error();
      const list = validate(parsed.version === 1 ? parsed.items : parsed.rows);
      const info = meta.parse(parsed.settings ?? settings),
        events = history.parse(parsed.log ?? []);
      rows = list;
      settings = info;
      log = events;
      if (parsed.version === 1)
        storage?.setItem(
          key,
          JSON.stringify({ version: 2, rows, settings, log }),
        );
    }
  } catch {
    warning = "restore";
    try {
      storage?.setItem(
        key + ".backup." + Date.now(),
        storage.getItem(key) ?? "",
      );
    } catch {
      storage = undefined;
    }
  }
  function commit(
    next: unknown[],
    event: string,
    info = settings,
    saveUndo = true,
  ) {
    const valid = validate(next);
    const events = [{ at: now(), event }, ...log];
    try {
      if (warning === "restore") throw Error("Recovery required");
      storage?.setItem(
        key,
        JSON.stringify({
          version: 2,
          rows: valid,
          settings: info,
          log: events,
        }),
      );
      if (storage && warning === "save") warning = "";
    } catch {
      if (warning !== "restore") warning = "save";
      revision++;
      listeners.forEach((fn) => fn());
      throw Error("BOQ persistence failed");
    }
    if (saveUndo) {
      undoStack.push({ rows, settings });
      if (undoStack.length > 25) undoStack.shift();
    }
    rows = valid;
    settings = info;
    log = events;
    revision++;
    listeners.forEach((fn) => fn());
  }
  function addBOQItem(data: NewEntry | NewEntry[]) {
    const list = [...rows],
      ids: string[] = [],
      events: string[] = [];
    for (const item of Array.isArray(data) ? data : [data]) {
      if (item.calculatorId === "drawing") {
        const proof = JSON.parse(item.inputs ?? "");
        if (
          proof.validation?.action !== "post" ||
          proof.validation.user !== user ||
          !z.uuid().safeParse(proof.validation.id).success ||
          !proof.validation.ids?.includes(item.elementId) ||
          proof.validation.file !== proof.drawing?.id ||
          proof.validation.session !== proof.session ||
          proof.element?.review_status !== "approved" ||
          list.some(
            (r) =>
              r.calculatorId === "drawing" &&
              ((drawingId(r) === proof.drawing.id &&
                r.elementId === item.elementId) ||
                r.recordId === item.recordId),
          )
        )
          throw Error("Drawing validation required");
      }
      const k = sourceKey(item),
        idx = k ? list.findIndex((x) => sourceKey(x) === k) : -1;
      const prev = list[idx],
        id =
          item.calculatorId === "drawing"
            ? JSON.parse(item.inputs!).validation.id
            : (prev?.id ?? crypto.randomUUID());
      const next = derive({
        ...item,
        id,
        created: prev?.created ?? now(),
        modified: now(),
        price: prev ? prev.price : item.price,
        ...(prev?.source === "override"
          ? {
              source: prev.source,
              payable: prev.payable,
              reason: prev.reason,
              evidence: prev.evidence,
            }
          : {}),
      });
      if (prev) list[idx] = next;
      else list.push(next);
      ids.push(id);
      events.push(
        (prev ? "↻ " : "+ ") + id + " " + next.ar + " " + next.recordId,
      );
    }
    const posting = list.some(
      (r) => r.calculatorId === "drawing" && ids.includes(r.id),
    );
    commit(list, events.join(", "), settings, !posting);
    if (posting) undoStack.length = 0;
    return ids;
  }
  function updateMany(edits: Map<string, Partial<NewEntry>>) {
    if ([...edits.keys()].some((id) => !rows.some((x) => x.id === id)))
      throw Error("Unknown entry");
    const next = rows.map((old) => {
      const patch = edits.get(old.id);
      if (!patch) return old;
      const x = {
        ...old,
        ...patch,
        id: old.id,
        created: old.created,
        modified: now(),
      };
      if (old.calculatorId === "drawing" || x.calculatorId === "drawing") {
        for (const k of [
          "elementId",
          "calculatorId",
          "recordId",
          "categoryId",
          "libraryItemId",
          "inputs",
          "gross",
          "deductions",
          "unit",
          "waste",
          "materials",
          "snapshot",
        ] as const)
          if (JSON.stringify(old[k]) !== JSON.stringify(x[k]))
            throw Error("Revalidate drawing");
      }
      if (patch.reference !== undefined && patch.reference !== old.reference)
        x.status = patch.reference ? "review" : "unavailable";
      if (patch.payable !== undefined && patch.payable !== null) {
        if (!patch.reason?.trim() || !patch.evidence?.trim())
          throw Error("Payment evidence required");
        x.source = "override";
      }
      // A changed takeoff cannot safely rescale discrete units or fixed losses.
      if (
        !patch.materials &&
        old.materials.length &&
        (old.gross !== x.gross ||
          old.deductions !== x.deductions ||
          old.waste !== x.waste ||
          old.unit !== x.unit)
      ) {
        x.materials = [];
      }
      return x;
    });
    commit(next, JSON.stringify([...edits]));
  }
  function updateBOQItem(id: string, changes: Partial<NewEntry>) {
    updateMany(new Map([[id, changes]]));
  }
  function removeBOQItem(id: string) {
    commit(
      rows.filter((x) => x.id !== id),
      "− " + id,
    );
  }
  function duplicateBOQItem(id: string) {
    const row = rows.find((x) => x.id === id);
    if (!row || row.calculatorId === "drawing")
      throw Error("Unknown or protected item");
    return addBOQItem({
      ...row,
      source: "copy",
      calculatorId: "",
      recordId: "",
    });
  }
  function getCategoryTotals() {
    return ordered(categories()).map((category) => {
      const items = rows
        .filter((x) => x.categoryId === category.id)
        .map((x, i) => ({
          ...x,
          number: category.code + "-" + String(i + 1).padStart(3, "0"),
        }));
      return {
        category,
        items,
        total: items.reduce((s, x) => s.plus(x.amount ?? 0), zero()),
        unpriced: items.filter((x) => x.amount === null).length,
      };
    });
  }
  function getProjectTotal() {
    const subtotal = getCategoryTotals().reduce(
      (s, c) => s.plus(c.total),
      zero(),
    );
    return {
      subtotal,
      total: subtotal
        .minus(settings.discount)
        .plus(settings.tax)
        .plus(settings.reserve)
        .plus(settings.lump),
      priced: rows.filter((x) => x.amount !== null).length,
      unpriced: rows.filter((x) => x.amount === null).length,
    };
  }
  function refreshStorage() {
    const raw = storage?.getItem(key);
    if (!raw || warning) return;
    const parsed = JSON.parse(raw);
    if (parsed.version !== 2) return;
    const list = validate(parsed.rows),
      metaInfo = meta.parse(parsed.settings),
      events = history.parse(parsed.log);
    if (
      JSON.stringify([list, metaInfo, events]) ===
      JSON.stringify([rows, settings, log])
    )
      return;
    rows = list;
    settings = metaInfo;
    log = events;
    undoStack.length = 0;
    revision++;
    listeners.forEach((fn) => fn());
  }
  function detachDrawings(files: string[], remove: boolean, session: string) {
    refreshStorage();
    if (warning) throw Error("Storage");
    const linked = (r: BOQEntry) => files.includes(drawingId(r));
    if (!rows.some(linked)) return;
    const next = rows.flatMap((r) => {
      if (!linked(r)) return [r];
      if (remove) return [];
      return [
        {
          ...r,
          modified: now(),
          source: "deleted-drawing",
          ar: r.ar + " · مصدر محذوف",
          en: r.en + " · Deleted source",
          inputs: JSON.stringify({ deleted: true, session }),
          snapshot: "",
        },
      ];
    });
    const event = remove
      ? "Removed linked drawing items"
      : "Retained items · source deleted";
    commit(next, event, settings, false);
    undoStack.length = 0;
  }
  return {
    projectId,
    storageScope,
    user,
    refreshStorage,
    detachDrawings,
    addBOQItem,
    updateMany,
    updateBOQItem,
    removeBOQItem,
    duplicateBOQItem,
    getBOQItems: () => rows,
    getCategoryTotals,
    getMaterialTotals: () => materialTotals(rows),
    getProjectTotal,
    get settings() {
      return settings;
    },
    get log() {
      return log;
    },
    get warning() {
      return warning;
    },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    revision: () => revision,
    configure(patch: Partial<Meta>) {
      const info = meta.parse({ ...settings, ...patch });
      commit(rows, JSON.stringify(patch), info);
    },
    undo() {
      const last = undoStack.at(-1);
      if (last) {
        commit(last.rows, "↶", last.settings, false);
        undoStack.pop();
      }
    },
    move(id: string, by: number) {
      const list = [...rows],
        i = list.findIndex((x) => x.id === id),
        x = list[i]!,
        group = list.filter((r) => r.categoryId === x.categoryId),
        other = group[group.indexOf(x) + by];
      if (other) {
        list[i] = other;
        list[rows.indexOf(other)] = x;
        commit(list, "↕ " + id);
      }
    },
  };
}
export let boq = createBOQ();
export function openWorkspace(project: string, user: string, scope: string) {
  openCatalogue(scope);
  boq = createBOQ(project, localStorage, allCategories, scope, user);
}

if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key === "bunyan.boq:" + encodeURIComponent(boq.storageScope))
      boq.refreshStorage();
  });
