import {
  Component,
  type ReactNode,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { boq } from "../../boq/store.ts";
import type { Translate } from "../../preferences.tsx";
import type { Position } from "../schema.ts";
import { changes, type RecordSet } from "../archive.ts";
import { apiOrigin, knowledgeAccess } from "../vision.ts";
import type { Spatial } from "../spatial/model.ts";
import { label } from "../labels.ts";
import {
  nodeKinds,
  type Kind,
  type Predicate,
  type Scope,
  type Node,
} from "./graph.ts";
import { createGraph, update, type Change } from "./engine.ts";
import { inspect, query, relationships, type State } from "./query.ts";
import "./style.css";

const names: Record<Kind, string> = {
  Project: "المشروع",
  Structure: "المنشآت",
  Zone: "المناطق والقطاعات",
  Level: "الطوابق والمناسيب",
  EngineeringSystem: "الأنظمة والتخصصات",
  Drawing: "المخططات والإصدارات",
  DrawingView: "مشاهد اللوحات",
  ElementType: "أنواع العناصر",
  ElementInstance: "العناصر",
  ElementOccurrence: "مواضع الظهور",
  Dimension: "الأبعاد",
  Material: "المواد",
  Specification: "المواصفات",
  TechnicalNote: "الملاحظات الفنية",
  StandardReference: "المراجع",
  Evidence: "الأدلة",
  BOQCategory: "أبواب الأعمال",
  BOQItem: "بنود الكميات",
  CalculatorReference: "الحاسبات",
};
const relations: Record<Predicate, string> = {
  BELONGS_TO: "يتبع",
  INSTANCE_OF: "نسخة من",
  CONTAINS: "يحتوي",
  CONNECTED_TO: "متصل بـ",
  LOCATED_IN: "يقع في",
  HAS_DIMENSION: "بُعد",
  HAS_MATERIAL: "مادة",
  HAS_SPECIFICATION: "مواصفة",
  REFERENCED_IN: "إحالة",
  APPEARS_IN: "يظهر في",
  DERIVED_FROM: "مشتق من",
  GOVERNED_BY: "مرجع موثّق",
  CLASSIFIED_AS: "تصنيف",
  MAPPED_TO_BOQ: "بند كميات",
  SUPPORTED_BY_EVIDENCE: "دليل",
  CONFLICTS_WITH: "تعارض",
  SUPERSEDES: "يحل محل",
  SAME_INSTANCE: "نفس العنصر",
  SPATIAL_LINK: "علاقة مكانية",
  INHERITS_FROM: "يرث من",
  USES_CALCULATOR: "الحاسبة",
};
const states: Record<State, string> = {
  missing: "بيانات ناقصة",
  conflict: "تعارض",
  review: "بانتظار المراجعة",
  ready: "مكتمل المدخلات للحساب",
  awaiting_calculator: "بانتظار حاسبة",
  approved: "اعتمده المهندس",
  transferred: "مرحّل",
  rejected: "مرفوض",
};
const labels: Record<string, string> = {
  required: "الخصائص المطلوبة",
  settings: "إعدادات الحساب",
  uncertain: "غير مؤكّد",
  review: "المراجعة",
  calculation: "الحساب",
  discipline: "التخصص",
  level: "الطابق",
  version: "الإصدار",
  edition: "الطبعة",
  current: "حالي",
  processing: "مسار التحليل",
  vector: "البيانات المتجهية",
  ocr: "التعرّف الضوئي",
  family: "عائلة المرجع",
  jurisdiction: "النطاق الجغرافي",
  method: "الطريقة",
  zone: "المنطقة",
  properties: "الخصائص",
  dimensions: "الأبعاد بالمتر",
  specification: "المواصفة",
  number: "الرقم",
  scope: "النطاق",
  source: "المصدر",
  status: "الحالة",
  clause: "الفقرة",
  field: "الخاصية",
  value: "القيمة",
  spatial: "العلاقات المكانية",
  partial: "جزئية",
  stale: "تحتاج إعادة تحليل",
  unavailable: "غير متوفر",
  pending: "قيد المراجعة",
  verified: "موثّق",
  inherited: "موروث",
  recorded: "مسجّل",
  posted: "مرحّل",
  calculated: "محسوب",
  awaiting_inputs: "بانتظار المدخلات",
  code: "الرمز",
  event: "التعديل",
  confidence: "ترجيح تقديري",
  at: "التاريخ",
  type: "النوع",
  sources: "المصادر",
  relation: "العلاقة",
  revision: "المراجعة",
  calculator: "الحاسبة",
};
type Props = {
  rows: RecordSet[];
  spatial: Spatial | undefined;
  t: Translate;
  credential: () => string;
  locate: (file: string, p: Position) => void;
};
type Grant = Scope & { expires: number | null };
class Boundary extends Component<{ children: ReactNode; t: Translate }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p role="alert">
        {this.props.t(
          "تعذّر بناء المعرفة. راجع بيانات الجلسة وأعد فتح المستكشف.",
          "Knowledge unavailable. Check the session and reopen the explorer.",
        )}
      </p>
    ) : (
      this.props.children
    );
  }
}
export function KnowledgePanel(props: Props) {
  const { t, rows } = props,
    session = rows[0]?.session ?? "";
  const [open, toggle] = useState(false),
    [grant, set] = useState<Grant>(),
    [error, warn] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    if (!open || !session) return;
    let live = true,
      timer: number | undefined;
    warn(false);
    void knowledgeAccess(boq.projectId, session, props.credential())
      .then((g) => {
        if (!live) return;
        set(g);
        if (g.expires)
          timer = window.setTimeout(
            () => {
              set(undefined);
              warn(true);
            },
            Math.max(0, g.expires - Date.now()),
          );
      })
      .catch(() => {
        if (live) warn(true);
      });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, session, attempt]);
  return (
    <details
      className="knowledge"
      onToggle={(e) => {
        toggle(e.currentTarget.open);
        if (!e.currentTarget.open) set(undefined);
      }}
    >
      <summary>
        {t("استكشاف المعرفة الهندسية", "Engineering knowledge explorer")}
      </summary>
      <p>
        {apiOrigin
          ? t(
              "صلاحية الخادم مطلوبة لهذه الجلسة",
              "Server permission required for this session",
            ) +
            " · " +
            session
          : t(
              "مساحة محلية خاصة بملف المتصفح. لا يوجد تسجيل دخول للخادم.",
              "Local browser profile. No server sign-in.",
            )}
      </p>
      {error ? (
        <p role="alert">
          {t(
            "تعذّر التحقق من إذن الجلسة. راجع التصريح وإعداد الخادم.",
            "Cannot verify session access. Check pass and server configuration.",
          )}{" "}
          <button onClick={() => retry((x) => x + 1)}>
            {t("إعادة المحاولة", "Retry")}
          </button>
        </p>
      ) : open && grant && grant.session === session ? (
        <Boundary t={t}>
          <Explorer {...props} grant={grant} />
        </Boundary>
      ) : open ? (
        <p role="status">{t("جارٍ التحقق…", "Checking access…")}</p>
      ) : null}
    </details>
  );
}
function Explorer({
  grant,
  t,
  rows,
  spatial,
  locate,
}: Props & { grant: Grant }) {
  const graph = useMemo(() => createGraph(grant), [grant]);
  const revision = useSyncExternalStore(boq.subscribe, boq.revision);
  const [logs, save] = useState(new Map<string, Change[]>()),
    [failed, warn] = useState(false);
  const stamp = JSON.stringify(
    rows.map((x) => [x.data.drawing.id, x.version, x.at]),
  );
  const held = useMemo(
    () => update(graph, rows, spatial, logs),
    [graph, stamp, revision, spatial, logs],
  );
  const [kind, choose] = useState<Kind>("ElementInstance"),
    [q, search] = useState(""),
    [selected, select] = useState(""),
    [state, filter] = useState<State | "">(""),
    [max, more] = useState(30),
    [limit, expand] = useState(15),
    [facets, narrow] = useState<Record<string, string>>({});
  const ar = t("ar", "en") === "ar";
  const title = (x: string) =>
    ar
      ? Object.hasOwn(labels, x)
        ? labels[x]!
        : Object.hasOwn(states, x)
          ? states[x as State]
          : label(x, t)
      : x.replaceAll("_", " ");
  const name = (k: Kind) => t(names[k], k.replace(/([a-z])([A-Z])/g, "$1 $2"));
  const options = useMemo(() => {
    const facets: Record<string, Set<string>> = {
      discipline: new Set(),
      type: new Set(),
      level: new Set(),
      zone: new Set(),
    };
    for (const k of graph.byKind("ElementInstance")) {
      const f = graph.node(k)!.facts;
      for (const key of ["discipline", "type", "level"])
        if (f[key]) facets[key]!.add(String(f[key]));
    }
    for (const k of graph.byKind("Zone")) facets.zone!.add(graph.node(k)!.name);
    return facets;
  }, [held]);
  const results: Node[] = [];
  for (const n of query(graph, held, {
    kind,
    text: q,
    ...(kind === "ElementInstance"
      ? { ...facets, ...(state ? { state } : {}) }
      : {}),
  })) {
    results.push(n);
    if (results.length > max) break;
  }
  const active = graph.node(selected) ?? results[0];
  const links = [];
  if (active)
    for (const r of relationships(graph, active.id)) {
      links.push(r);
      if (links.length > limit) break;
    }
  const info =
    active?.kind === "ElementInstance" ? inspect(graph, active, held) : null;
  const reset = () => {
    select("");
    more(30);
    expand(15);
  };
  const focus = (n: Node) => {
    select(n.id);
    expand(15);
  };
  const file = rows.find((r) => r.data.drawing.id === active?.file);
  const format = (v: unknown, depth = 0): string => {
    if (v == null) return "—";
    if (typeof v === "boolean") return v ? t("نعم", "Yes") : t("لا", "No");
    if (Array.isArray(v)) return v.map((x) => format(x, depth + 1)).join(" · ");
    if (typeof v === "object" && depth < 3)
      return Object.entries(v)
        .filter(([, x]) => x != null)
        .map(([k, x]) => title(k) + " " + format(x, depth + 1))
        .join(" · ");
    return String(v);
  };
  const spatialState = String(graph.node("project")!.facts.spatial);
  return (
    <>
      <div className="planBar">
        <select
          aria-label={t("العقد", "Nodes")}
          value={kind}
          onChange={(e) => {
            choose(e.target.value as Kind);
            reset();
            search("");
          }}
        >
          {nodeKinds.map((k) => (
            <option key={k} value={k}>
              {name(k)}
            </option>
          ))}
        </select>
        <input
          type="search"
          placeholder={t("بحث بالاسم أو الرمز", "Search name or tag")}
          value={q}
          onChange={(e) => {
            search(e.target.value);
            reset();
          }}
        />
        {kind === "ElementInstance" && (
          <>
            <select
              aria-label={t("حالة العنصر", "Element status")}
              value={state}
              onChange={(e) => {
                filter(e.target.value as State);
                reset();
              }}
            >
              <option value="">{t("كل الحالات", "All states")}</option>
              {Object.keys(states).map((k) => (
                <option key={k} value={k}>
                  {t(states[k as State], k.replaceAll("_", " "))}
                </option>
              ))}
            </select>
            {Object.entries(options).map(
              ([k, items]) =>
                !!items.size && (
                  <select
                    key={k}
                    aria-label={title(k)}
                    value={facets[k] ?? ""}
                    onChange={(e) => {
                      narrow({ ...facets, [k]: e.target.value });
                      reset();
                    }}
                  >
                    <option value="">
                      {k === "zone" ? name("Zone") : title(k)}
                    </option>
                    {[...items].sort().map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                ),
            )}
          </>
        )}
        <button
          onClick={() => {
            reset();
            search("");
            filter("");
            narrow({});
            choose("ElementInstance");
          }}
        >
          {t("إعادة ضبط", "Reset")}
        </button>
      </div>
      <p>
        {title("spatial")} · {title(spatialState)} —{" "}
        {t(
          "العرض للاستكشاف فقط. الاعتماد والحساب من سجل العناصر.",
          "Read only. Review and calculate in the element register.",
        )}
      </p>
      <div className="kgBrowser">
        <nav aria-label={t("نتائج البحث", "Search results")}>
          {results.slice(0, max).map((n) => (
            <button
              key={n.id}
              aria-current={active === n ? "true" : undefined}
              onClick={() => focus(n)}
            >
              {n.name} {n.position && <small>p.{n.position.page}</small>}
            </button>
          ))}
          {!results.length && t("لا توجد نتائج", "No matches")}
          {results.length > max && (
            <button onClick={() => more(max + 30)}>
              {t("المزيد", "More")}
            </button>
          )}
        </nav>
        {active && (
          <article>
            <small>
              {name(active.kind)} · {active.source} · {active.at?.slice(0, 16)}{" "}
              · {file?.data.drawing.file_name}
            </small>
            <h3>{active.name}</h3>
            {active.position && active.file && (
              <button onClick={() => locate(active.file!, active.position!)}>
                {t("عرض موضع الدليل", "Locate on sheet")} ·{" "}
                {active.position.page}
              </button>
            )}
            {active.kind === "Drawing" &&
              file &&
              file.version > 1 &&
              (logs.get(file.data.drawing.id)?.length ?? 0) <
                file.version - 1 && (
                <button
                  onClick={() =>
                    void changes(
                      file,
                      (logs.get(file.data.drawing.id)?.length ?? 0) + 20,
                    )
                      .then((v) =>
                        save(new Map(logs).set(file.data.drawing.id, v)),
                      )
                      .catch(() => warn(true))
                  }
                >
                  {t("تحميل الإصدارات السابقة", "Load earlier revisions")}
                </button>
              )}
            {failed && (
              <p role="alert">{t("تعذر تحميل السجل", "History unavailable")}</p>
            )}
            {info && (
              <>
                <strong>
                  {[...info.states].map((k) => t(states[k], k)).join(" · ")}
                </strong>
                {!!info.absent.size && (
                  <p>
                    {t("النواقص", "Missing")} ·{" "}
                    {[...info.absent].map(title).join("، ")}
                  </p>
                )}
                {!!info.conflicts.size && (
                  <p>⚠ {[...info.conflicts].map(title).join(" · ")}</p>
                )}
              </>
            )}
            <dl>
              {Object.entries(active.facts)
                .filter(
                  ([k, v]) =>
                    ![
                      "element",
                      "category",
                      "item",
                      "libraryItemId",
                      "missing",
                      "conflicts",
                    ].includes(k) &&
                    v != null &&
                    format(v),
                )
                .map(([k, v]) => (
                  <div key={k}>
                    <dt>{title(k)}</dt>
                    <dd>
                      {["review", "status", "calculation", "spatial"].includes(
                        k,
                      )
                        ? k === "status" && v === "review"
                          ? t("يحتاج إلى مراجعة", "Needs review")
                          : title(String(v))
                        : format(v)}
                    </dd>
                  </div>
                ))}
            </dl>
            <h4>{t("العلاقات والأدلة", "Relationships and evidence")}</h4>
            <small>
              {t(
                "↗ صادرة من العقدة الحالية · ↙ واردة إليها",
                "↗ Outgoing · ↙ Incoming",
              )}
            </small>
            {links.slice(0, limit).map(({ edge, node, owner }) => (
              <button
                className="kgLink"
                key={edge.id + owner}
                onClick={() => focus(node)}
              >
                <small>
                  {edge.from === owner ? "↗" : "↙"}{" "}
                  {t(relations[edge.kind], edge.kind.replaceAll("_", " "))} ·{" "}
                  {title(edge.status)}{" "}
                  {edge.kind === "SPATIAL_LINK" && edge.source}
                </small>{" "}
                <span>{node.name}</span>
              </button>
            ))}
            {links.length > limit && (
              <button onClick={() => expand(limit + 15)}>
                {t("تحميل روابط إضافية", "More links")}
              </button>
            )}
          </article>
        )}
      </div>
    </>
  );
}
