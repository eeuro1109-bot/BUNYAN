import {
  area,
  row,
  soilZone,
  strip,
  footing,
  excavate,
  stripFootings,
  raftExcavation,
  trenchExcavation,
  rockLayer,
  rockExcavation,
  bulkExcavation,
  fillZone,
  fillGeometry,
  floorZone,
  floorGeometry,
  importedGeometry,
  compactionBalance,
  gradeZone,
  siteSurvey,
  type Num,
} from "@bunyan/clearing";
import { earthworksDivision } from "@bunyan/boq-library";
import type { Element } from "./schema.ts";
import type { NewEntry } from "../boq/store.ts";
const earthFields = {
  topsoil: [],
  footings: ["profile"],
  strip: ["profile"],
  raft: ["profile"],
  bulk: ["profile"],
  rock: ["profile", "ground", "rockTop", "rockBottom"],
  trench: [
    "ground",
    "invert",
    "endGround",
    "endInvert",
    "wall",
    "bedding",
    "profile",
  ],
  backfill: ["material", "occupied"],
  underfloor: ["material", "occupied"],
  imported: ["material", "occupied"],
  subbase: ["material", "occupied"],
  compaction: [],
  grading: ["existing", "design", "slopeX", "slopeY", "material", "direction"],
};
export const earthKeys = Object.keys(earthFields);
export function earthParams(e: Element) {
  const out: Record<string, readonly string[]> = {};
  const key = e.library_item_id;
  if (!key || !Object.hasOwn(earthFields, key)) return out;
  for (const k of earthFields[key as keyof typeof earthFields])
    out[k] =
      k === "profile"
        ? ["vertical", "slope"]
        : k === "direction"
          ? ["cut", "fill"]
          : [];
  if (["footings", "strip", "raft", "bulk", "rock"].includes(key)) {
    for (const side of key === "strip"
      ? ["Left", "Right"]
      : ["Left", "Right", "Front", "Back"])
      out["work" + side + "M"] = [];
  }
  if (e.additional_properties.profile === "slope")
    for (const k of [
      "leftHV",
      "rightHV",
      ...(["strip", "trench"].includes(key) ? [] : ["frontHV", "backHV"]),
    ])
      out[k] = [];
  return out;
}
// One independent surveyed envelope. Excavation dimensions are the actual
// base limits. Request explicit clearances, including zero for measured bottom limits.
export function earthResult(e: Element, ar: string, en: string): NewEntry {
  const key = e.library_item_id!,
    d = e.dimensions_m,
    id = e.element_id,
    read = (k: string) => String(e.additional_properties[k] ?? "");
  const polygon = e.geometry.coordinates.length > 0;
  if (
    e.count !== 1 ||
    e.openings.length ||
    (polygon &&
      ![
        "topsoil",
        "strip",
        "compaction",
        "underfloor",
        "imported",
        "subbase",
      ].includes(key))
  )
    throw Error("Geometry");
  const length = String(d.length ?? ""),
    width = String(d.width ?? ""),
    height = String(d.thickness ?? ""),
    depth = String(d.depth ?? ""),
    points = e.geometry.coordinates.map((p) => p.join(" ")).join(";");
  const prior = { pits: [], strips: [], rafts: [], cells: [], unmapped: false };
  const zone = {
    ...soilZone(id),
    shape: polygon ? "polygon" : "rectangle",
    points,
    confirmed: true,
    a: length,
    b: width,
    depth: height,
  };
  const material = read("material"),
    occupied = read("occupied");
  // Legacy independent envelopes record finished bottom dimensions. Once one
  // allowance is supplied, require the entire set (including explicit zeros).
  const bottomEnvelope = !Object.keys(e.additional_properties).some((k) =>
    /^work(Left|Right|Front|Back)M$/.test(k),
  );
  const f = {
    ...footing(id),
    count: "1",
    length,
    width,
    depth,
    work: ["Left", "Right", "Front", "Back"].map((side) =>
      bottomEnvelope ||
      key === "trench" ||
      (key === "strip" && ["Front", "Back"].includes(side))
        ? "0"
        : read("work" + side + "M"),
    ),
    shape: read("profile"),
    slopes: ["leftHV", "rightHV", "frontHV", "backHV"].map(read),
    ground: read("ground"),
  };
  function result(net: Num, formula: string, gross = net): NewEntry {
    if (!net.gt(0)) throw Error("No positive quantity");
    return {
      categoryId: earthworksDivision.id,
      libraryItemId: key,
      unit: "boq.m3",
      gross: gross.toFixed(),
      deductions: gross.minus(net).toFixed(),
      formula,
      ar: ar + " · " + e.tag_or_name,
      en: en + " · " + e.tag_or_name,
    };
  }
  if (key === "topsoil") {
    const q = strip([zone], true);
    return result(q.bank, q.trace + " · V = A × t");
  }
  if (key === "compaction") {
    const q = compactionBalance({
      states: {},
      area: area(zone).value.toFixed(),
      height,
    });
    return result(q.states.compacted.volume!, q.trace.join("\n"));
  }
  if (key === "backfill") {
    const q = fillGeometry(
      [
        {
          ...fillZone(),
          id,
          material,
          source: "manual",
          gross: area(zone).value.mul(height).toFixed(),
          occupied,
          confirmed: true,
          bottom: "0",
          top: height,
        },
      ],
      [],
      [],
    );
    return result(q.net, "V = A × H − Voccupied", q.gross);
  }
  if (["underfloor", "subbase", "imported"].includes(key)) {
    const zones = [
      {
        ...floorZone(),
        id,
        shape: "direct",
        confirmed: true,
        area: area(zone).value.toFixed(),
        existing: "0",
        finished: height,
        bands: [{ material, occupied, thickness: height }],
      },
    ];
    const q =
      key === "underfloor"
        ? floorGeometry(zones, [])
        : importedGeometry(zones, [], []);
    return result(q.net, "V = A × t − Voccupied", q.gross);
  }
  if (key === "grading") {
    const q = siteSurvey(
      [
        {
          ...gradeZone(),
          id,
          station: "0",
          x: "0",
          y: "0",
          length,
          width,
          existing: read("existing"),
          design: read("design"),
          slopeX: read("slopeX"),
          slopeY: read("slopeY"),
          layers: [{ code: material, thickness: "" }],
          fill: material,
        },
      ],
      prior,
      [],
      true,
    );
    return result(
      read("direction") === "cut" ? q.cut : q.fill,
      "∫ max(0, ±ΔH) dA · " + read("direction"),
    );
  }
  const bulk = {
    forms: [{ ...f, raftType: "bulk" }],
    exclusions: "",
    stations: "",
    mode: "spatial",
    wet: false,
    confirmed: true,
  };
  if (key === "rock") {
    const layer = rockLayer();
    layer.geology.top = read("rockTop");
    layer.geology.bottom = read("rockBottom");
    bulk.forms[0]!.layers = [layer];
    const q = rockExcavation(
      { ...bulk, compare: false, surveyed: [], soilOnly: false },
      prior,
    );
    return result(q.geo.bank, "V = Vol(excavation ∩ rock)");
  }
  if (key === "trench") {
    const q = trenchExcavation(
      [
        {
          ...f,
          cx: "0",
          cy: "0",
          bottom: read("invert"),
          pipeline: {
            ...f.pipeline,
            network: "other",
            manualWidth: true,
            unit: "m",
            bearing: "0",
            endInvert: read("endInvert"),
            endGround: read("endGround"),
            bedding: read("bedding"),
            pipes: [
              { diameter: String(d.diameter), wall: read("wall"), gap: "" },
            ],
          },
        },
      ],
      [],
    );
    return result(q.bank, "Σ L × (A₁ + A₂) / 2 − overlap");
  }
  if (key === "strip" && polygon) {
    f.ground = "0";
    f.locations = points.split(";").join("\n");
  }
  const q =
    key === "strip"
      ? stripFootings([f], polygon, true, [])
      : key === "raft"
        ? raftExcavation([f], true, [], [], [])
        : key === "bulk"
          ? bulkExcavation(bulk, prior).data
          : excavate([f], false, true);
  return result(
    q.bank,
    key === "strip" ? "V = Σ L × A − overlap" : "V = Σ H/6 × (Ab + 4Am + At)",
  );
}
