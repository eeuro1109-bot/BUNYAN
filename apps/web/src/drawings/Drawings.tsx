import { Panel as CadPanel, initialCAD } from "./cad/Panel.tsx";
import { Center } from "./validation/Center.tsx";
import { registry } from "./validation/registry.ts";
import { contexts, evaluate } from "./validation/engine.ts";
import { authorize, type Journal } from "./validation/gate.ts";
import { useMemo, useSyncExternalStore } from "react";
import { KnowledgePanel } from "./knowledge/Panel.tsx";
import { SpatialPanel } from "./spatial/Panel.tsx";
import { resolveSpatial } from "./spatial/engine.ts";
import { currentSnapshot, type Spatial } from "./spatial/model.ts";
import { blocked, instanceKey } from "./spatial/review.ts";
import { spatialFor, saveSpatial } from "./archive.ts";
import { classifyDocument } from "./classification/engine.ts";
import { ClassificationPanel, Decision } from "./classification/Panel.tsx";
import { information } from "./classification/information.ts";
import { caption } from "./classification/labels.ts";
import VectorPanel, { vectorStatus } from "./vector/Panel.tsx";
import { extractPages } from "./vector/engine.ts";
import OCRPanel from "./ocr/Panel.tsx";
import { LocalOCR } from "./ocr/provider.ts";
import { scanOCR, reviewOCR, type Options } from "./ocr/engine.ts";
import type { Box } from "./schema.ts";
import Management, { type Mode, type Request } from "./Management.tsx";
import {
  sessions,
  startSession,
  activeKey,
  signalKey,
  persist,
  fingerprint,
  type Session,
} from "./archive.ts";
import { analyzeFile, summarize } from "./extraction.ts";
import type { VisionJob, Work, Scope } from "./engineering-vision.ts";
import { statusText, pageDetails, regionLabel } from "./status.ts";
import { uncertain } from "./review.ts";
import { useEffect, useRef, useState } from "react";
import { units } from "@bunyan/units";
import type { Translate } from "../preferences.tsx";
import {
  empty,
  blank,
  fields,
  jsonSchema,
  validate,
  type Element,
  type Analysis,
  type Position,
} from "./schema.ts";
import {
  openFile,
  extract,
  titleBlock,
  pageIndex,
  type Reader,
  type Mark,
} from "./reader.ts";
import { fileFor, records, save, type RecordSet } from "./archive.ts";
import {
  missing,
  calculationMissing,
  conflicts,
  calculate,
  calculatorFor,
  categories,
  choices,
  checkLinks,
} from "./bridge.ts";
import { label, issueLabel } from "./labels.ts";
import Editor from "./Editor.tsx";
import {
  apiOrigin,
  connect,
  health,
  usable,
  type Metric,
  type Health,
} from "./vision.ts";
import { D, boq } from "../boq/store.ts";
import "./style.css";
function download(value: unknown, name: string) {
  const a = document.createElement("a");
  a.download = name + ".json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const center = { x: 0.5, y: 0.5, page: 1 };
export default function Drawings({ t }: { t: Translate }) {
  const [session, setSessionId] = useState(""),
    [sessionsList, setSessions] = useState<Session[]>([]),
    [request, pending] = useState<Request>(),
    [running, progress] = useState(0),
    [provider, status] = useState<Health | null>(null),
    [useVision, enableVision] = useState(false);
  const [accessEpoch, invalidate] = useState(0);
  const pass = useRef<HTMLInputElement>(null),
    checkId = useRef(0);
  const [dpi, setDpi] = useState(180),
    [work, track] = useState<Work>(),
    [highlight, focusRegion] = useState("");
  const selectedTarget = useRef("");
  const [metrics, measure] = useState<Metric[]>([]);
  const ready = usable(provider);
  const display = (n: number | null) => n ?? "—";
  const messages: Record<Health["state"], string> = {
    disabled: t(
      "لم يُضبط عنوان خادم التحليل.",
      "Analysis server not configured.",
    ),
    unreachable: t("تعذر الاتصال الآمن بالخادم.", "Secure connection failed."),
    unauthorized: t(
      "الخادم يطلب تصريح وصول صالحاً.",
      "A valid access pass is required.",
    ),
    forbidden: t("غير مخوّل لهذا المشروع.", "Project access denied."),
    limited: t(
      "بلغت حد الطلبات. حاول لاحقاً.",
      "Rate limit reached. Retry later.",
    ),
    offline: t(
      "الخادم متصل والمزود غير متاح.",
      "Server online. Provider unavailable.",
    ),
    model_missing: t("النموذج غير مثبت لدى المزود.", "Model not installed."),
    unsupported: t(
      "لم يؤكد المزود دعم النموذج للصور.",
      "Vision capability not confirmed.",
    ),
    unconfigured: t(
      "الخادم متصل دون نموذج مهيأ.",
      "Server online. No model configured.",
    ),
    ready: t("دعم الصور متاح", "Vision available"),
    unverified: t(
      "النموذج متصل. يتأكد دعم الصور عند أول تحليل بموافقتك.",
      "Model reachable. Vision will be verified on your first authorized analysis.",
    ),
    credentials: t(
      "تحقق من صلاحيات المزود ومفتاح الخادم.",
      "Check server credentials and provider permissions.",
    ),
    invalid: t("استجابة غير صالحة", "Invalid response"),
    rejected: t("رفض المزود الطلب", "Provider rejected request"),
    timeout: t("انتهت المهلة", "Timed out"),
  };
  async function checkProvider() {
    const id = ++checkId.current;
    status(null);
    const result = await health(
      boq.projectId,
      pass.current?.value.trim() ?? "",
      selectedTarget.current,
    );
    if (id === checkId.current) {
      status(result);
      if (!usable(result)) enableVision(false);
    }
  }
  async function authorizeVision(scope?: Scope) {
    if (
      !ready ||
      !provider?.target ||
      !confirm(
        (scope?.region
          ? t("إعادة إرسال المنطقة المحددة إلى ", "Resend selected region to ")
          : scope
            ? t(
                "إعادة إرسال الصفحة ومناطقها إلى ",
                "Resend this page and its regions to ",
              )
            : t(
                "إرسال الصفحات والمناطق غير المحفوظة إلى ",
                "Send pages and uncached regions to ",
              )) +
          apiOrigin +
          " → " +
          provider.target +
          t(
            "؟ قد تتطلب كل لوحة عدة طلبات. ",
            "? Each sheet may require multiple requests. ",
          ) +
          (provider.external
            ? t(
                "مزود خارجي قد يفرض رسوماً.",
                "External provider. Charges may apply.",
              )
            : ""),
      )
    )
      throw new DOMException("Cancelled", "AbortError");
    measure([]);
    const read = await connect(
      boq.projectId,
      pass.current?.value.trim() ?? "",
      provider,
      (id) =>
        confirm(
          t(
            "تعذر التحليل. هل تسمح بإرسال الصفحة والصفحات المتبقية إلى المزود البديل؟ قد تترتب رسوم إضافية. ",
            "Analysis failed. Send this and remaining pages to the fallback? Extra charges may apply. ",
          ) + id,
        ),
      (row) => measure((list) => [...list, row]),
    );
    if (!read) {
      void checkProvider();
      warn(
        t(
          "تعذر الاتصال بالنموذج. ستستمر المراجعة المحلية.",
          "Model unavailable. Continuing locally.",
        ),
      );
      return null;
    }
    return read;
  }
  const fresh = useRef("");
  const [ocrStatus, stateOCR] = useState<
    "idle" | "starting" | "ready" | "failed"
  >("idle");
  const [outline, draw] = useState<Box>();
  const job = useRef<AbortController | null>(null);
  const [all, list] = useState<RecordSet[]>([]),
    [current, select] = useState<RecordSet>(),
    [reader, open] = useState<Reader>(),
    [page, go] = useState(1),
    [zoom, scale] = useState(100),
    [marks, show] = useState<Mark[]>([]),
    [point, pin] = useState(center),
    [edit, editor] = useState<Element>(),
    [ids, choose] = useState<string[]>([]),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [loading, rendering] = useState(false),
    [retry, reload] = useState(0),
    [query, search] = useState(""),
    [history, versions] = useState<RecordSet[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null),
    target = useRef<HTMLSpanElement>(null);
  const data = current?.data,
    d = data?.drawing,
    rows = data?.extracted_elements ?? [],
    group = all.filter((x) => x.session === session),
    docs = group.map((x) => x.data);
  const [snapshot, cache] = useState<Spatial>(),
    [spatialJob, setSpatialJob] = useState(false);
  useEffect(() => {
    let live = true;
    if (session)
      void spatialFor(session)
        .then((s) => {
          if (live) cache(s);
        })
        .catch(() => warn(problem));
    return () => {
      live = false;
    };
  }, [session, all]);
  const prior = snapshot?.session === session ? snapshot : undefined,
    spatial = currentSnapshot(prior, group),
    holds = blocked(prior);
  const boqRevision = useSyncExternalStore(boq.subscribe, boq.revision);
  const rulesVersion = useSyncExternalStore(
    registry.subscribe,
    registry.revision,
  );
  const previousValidation = useRef<ReturnType<typeof contexts> | undefined>(
    undefined,
  );
  const validation = useMemo(
    () => contexts(group, prior, boq.getBOQItems(), previousValidation.current),
    [all, session, prior, boqRevision, rulesVersion],
  );
  useEffect(() => {
    previousValidation.current = validation;
  }, [validation]);
  const consent = () =>
    confirm(
      t(
        "إرسال بيانات العناصر والأدلة والعلاقات لهذه الجلسة إلى خادم التحقق المخوّل دون ملفات المخططات الأصلية؟",
        "Send session elements, evidence and links to the authorised validation server without original files?",
      ) +
        " " +
        apiOrigin,
    );
  async function checkSpatial(ids: string[]) {
    const saved = await spatialFor(session);
    if (!saved) return;
    const held = blocked(saved);
    if (ids.some((id) => held.has(instanceKey(data!.drawing.id, id))))
      throw Error("Review");
  }
  function buildSpatial(tol: number, m: number) {
    void run(async () => {
      const token = new AbortController();
      job.current = token;
      setSpatialJob(true);
      try {
        const result = await resolveSpatial(
          group,
          tol,
          m,
          prior,
          token.signal,
          progress,
        );
        token.signal.throwIfAborted();
        await saveSpatial(result, prior?.revision);
        cache(result);
      } finally {
        progress(0);
        setSpatialJob(false);
      }
    });
  }
  const divisionList = categories();
  const lang = t("ar", "en") as "ar" | "en";
  const problem = t(
    "تعذرت العملية. تحقق من الملف والقيم والمعرفات ومساحة التخزين.",
    "Operation failed. Check file, values, identifiers and storage.",
  );
  async function run(fn: () => Promise<void>) {
    wait(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      const reason = e instanceof Error ? e.message : "";
      warn(
        reason.startsWith("Validation")
          ? t(
              "تعذر إقرار الطلب على الخادم. تحقق من الصلاحية وإصدار الاعتماد وسجل الترحيل.",
              "Validation server declined the request. Check permissions, approval and posting history.",
            ) +
              " " +
              reason
          : reason === "OCR"
            ? t(
                "لا توجد نصوص قابلة للاستخراج. استخدم OCR المحلي أو الإدخال اليدوي أو مزود الرؤية.",
                "No text layer. Use local OCR, manual entry or vision.",
              )
            : reason === "Review"
              ? t(
                  "راجع الحقول الناقصة والأدلة والتكرارات في سجل العناصر.",
                  "Resolve missing fields, uncertain evidence and duplicates in the register.",
                )
              : reason === "429"
                ? t(
                    "بلغت حد الاستخدام. أعد المحاولة بعد دقيقة.",
                    "Usage limit reached. Retry in a minute.",
                  )
                : ["503", "502", "403", "404", "405"].includes(reason)
                  ? t(
                      "مزود التحليل البصري غير متاح. يمكنك متابعة المراجعة المحلية.",
                      "Vision provider unavailable. Local review remains available.",
                    )
                  : problem +
                    " " +
                    (/^[\w /,.]{1,40}$/.test(reason) ? reason : ""),
      );
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void refresh().catch(() => warn(problem));
    const sync = (ev: StorageEvent) => {
      if (ev.key === signalKey) {
        resetView();
        void refresh().catch(() => warn(problem));
      }
    };
    window.addEventListener("storage", sync);
    void checkProvider();
    return () => {
      window.removeEventListener("storage", sync);
      job.current?.abort();
    };
  }, []);
  useEffect(() => () => reader?.close(), [reader]);
  useEffect(() => {
    if (!reader) return;
    let stop = false;
    rendering(true);
    show([]);
    warn("");
    const temp = document.createElement("canvas");
    reader
      .render(temp, page)
      .then((items) => {
        if (stop || !canvas.current) return;
        const dest = canvas.current;
        dest.width = temp.width;
        dest.height = temp.height;
        dest.getContext("2d")!.drawImage(temp, 0, 0);
        show(items);
      })
      .catch(() => {
        if (!stop) {
          if (canvas.current) canvas.current.width = 0;
          warn(problem);
        }
      })
      .finally(() => {
        if (!stop) rendering(false);
      });
    return () => {
      stop = true;
    };
  }, [reader, page, retry]);
  useEffect(() => {
    if (!loading && reader)
      target.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [point, loading]);
  function jump(p: Position) {
    draw(undefined);
    focusRegion("");
    go(p.page);
    pin({ page: p.page, x: p.x, y: p.y });
  }
  function activate(record: RecordSet, r: Reader) {
    r.cad?.restore(record.data);
    open(r);
    select(record);
    jump(center);
    scale(100);
    choose([]);
    editor(undefined);
    versions([]);
    search("");
  }
  function resetView() {
    measure([]);
    job.current?.abort();
    select(undefined);
    open(undefined);
    editor(undefined);
    show([]);
    choose([]);
    versions([]);
    rendering(false);
    pending(undefined);
    wait(false);
    progress(0);
  }
  function switchSession(id: string) {
    resetView();
    setSessionId(id);
    localStorage.setItem(activeKey, id);
  }
  async function refresh() {
    const sessionsList = await sessions(),
      entries = await records();
    list(entries);
    setSessions(sessionsList);
    const active = localStorage.getItem(activeKey);
    setSessionId(
      sessionsList.find((s) => s.id === active)?.id ??
        sessionsList[0]?.id ??
        "",
    );
  }
  async function pick(file: File) {
    const hash = await fingerprint(file);
    const matches: RecordSet[] = [];
    for (const row of all) {
      const stored =
        row.hash ?? (await fingerprint(await fileFor(row.data.drawing.id)));
      if (stored === hash) matches.push(row);
    }
    const duplicate =
      matches.find((x) => x.session === session) ??
      matches.sort((a, b) => b.edition - a.edition)[0];
    pending({ file, hash, ...(duplicate ? { duplicate } : {}) });
  }
  async function apply(mode: Mode, remove: boolean) {
    const { file, hash, duplicate } = request!;
    pending(undefined);
    const drop =
      mode === "clear"
        ? group
        : current && ["replace", "delete"].includes(mode)
          ? [current]
          : [];
    if (!file) {
      await persist(session, null, undefined, drop, remove, mode === "clear");
      resetView();
      await refresh();
      return;
    }
    measure([]);
    const token = new AbortController();
    job.current = token;
    if (/\.dxf$/i.test(file.name)) progress(1);
    const r = await openFile(file, token.signal).finally(() => progress(0));
    let opened = false;
    try {
      let data = empty(file.name);
      const read = useVision && ready ? await authorizeVision() : null;
      if (r.cad) data.cad = initialCAD(r.cad);
      if (r.cad || file.name.toLowerCase().endsWith(".pdf"))
        data = await analyzeFile(r, data, token.signal, null, progress);
      else {
        await r.render(document.createElement("canvas"), 1);
        data.sheets = Array.from({ length: r.pages }, (_, i) => ({
          id: crypto.randomUUID(),
          page: i + 1,
          number: null,
          floor: null,
          revision: null,
          unit: null,
          processing: "image",
        }));
      }
      token.signal.throwIfAborted();
      if (
        mode === "replace" &&
        data.sheets?.every((s) => s.processing === "failed")
      )
        throw Error("PDF");
      const id =
        mode === "new" &&
        (!session || fresh.current !== session || group.length)
          ? (await startSession(file.name)).id
          : session;
      data.session_id = id;
      const entry: RecordSet = {
        session: id,
        hash: hash!,
        edition: Math.max(duplicate?.edition ?? 0, drop[0]?.edition ?? 0) + 1,
        project: boq.projectId,
        data: validate(data, r.pages),
        pages: r.pages,
        event: mode === "replace" ? "Replace" : "Upload",
        at: new Date().toISOString(),
        version: 1,
      };
      await classifyDocument(entry, entry.data, token.signal);
      summarize(entry.data);
      entry.data = validate(entry.data, r.pages);
      await persist(id, entry, file, drop, remove, false, token.signal);
      token.signal.throwIfAborted();
      await refresh();
      setSessionId(id);
      fresh.current = "";
      activate(entry, r);
      opened = true;
      if (read) {
        const jobData: VisionJob = {
          reader: read,
          row: entry,
          progress: track,
          dpi,
        };
        const result = await analyzeFile(
          r,
          structuredClone(data),
          token.signal,
          jobData,
          progress,
        );
        token.signal.throwIfAborted();
        await classifyDocument(entry, result, token.signal);
        summarize(result);
        checkLinks(result);
        const saved = await save(
          result,
          r.pages,
          result.sheets?.some((s) => s.regions?.some((b) => b.state === "done"))
            ? "AI"
            : "Text",
          entry,
          token.signal,
        );
        token.signal.throwIfAborted();
        await refresh();
        select(saved);
        if (jobData.storageFailed)
          warn(
            t(
              "تعذر حفظ بعض المناطق للاستئناف.",
              "Some regions could not be cached.",
            ),
          );
      }
    } catch (error) {
      if (!opened) r.close();
      throw error;
    } finally {
      progress(0);
      track(undefined);
      if (useVision) void checkProvider();
    }
  }
  async function commit(
    next: Analysis,
    event: string,
    signal?: AbortSignal,
    journal?: Journal,
  ) {
    next = structuredClone(next);
    if (!/^(Approved|Rejected|BOQ)/.test(event)) {
      await classifyDocument(
        current!,
        next,
        signal ?? new AbortController().signal,
      );
    }
    checkLinks(next);
    summarize(next);
    const drawingEvidence = next.drawing_evidence ?? [];
    for (const k of [
      "sheet_number",
      "revision",
      "original_unit",
      "scale",
      "drawing_type",
      "floor_level",
    ] as const) {
      if (next.drawing[k] === d?.[k] || signal || event.startsWith("OCR"))
        continue;
      const from = marks.find((m) => titleBlock([m])[k] === next.drawing[k]);
      drawingEvidence.push({
        ...point,
        x: from?.x ?? point.x,
        y: from?.y ?? point.y,
        field: k,
        quote: from?.text ?? next.drawing[k],
        method: from
          ? "written"
          : event.startsWith("AI")
            ? "inferred"
            : "manual",
      });
    }
    next.drawing_evidence = drawingEvidence;
    const updated = [
      next,
      ...docs.filter((v) => v.drawing.id !== next.drawing.id),
    ];
    next.project_report.dimension_conflicts = [
      ...next.project_report.dimension_conflicts.filter(
        (x) => !x.startsWith("↔ "),
      ),
      ...next.extracted_elements.flatMap((e) =>
        conflicts(next, e, updated).map(
          (x) => "↔ " + e.tag_or_name + " · " + x,
        ),
      ),
    ].slice(0, 500);
    next.project_report.missing_data_alerts = [
      ...next.project_report.missing_data_alerts.filter(
        (x) => !x.startsWith("⊘ "),
      ),
      ...next.extracted_elements
        .filter((e) => e.missing_fields.length)
        .map(
          (e) =>
            "⊘ " +
            (e.tag_or_name ?? e.element_id) +
            " · " +
            e.missing_fields.join(", "),
        ),
    ].slice(0, 500);
    if (marks.length && !signal)
      next.page_index = [
        ...(next.page_index ?? []).filter((p) => p.page !== page),
        { page, marks, table_candidates: pageIndex(marks) },
      ];
    if (event.startsWith("Edit · ")) {
      const id = event.slice(7);
      const c = contexts(
        group.map((r) =>
          r.data.drawing.id === next.drawing.id ? { ...r, data: next } : r,
        ),
        prior,
        boq.getBOQItems(),
      ).get(instanceKey(next.drawing.id, id));
      if (c)
        journal = {
          [id]: {
            actor: "local",
            at: new Date().toISOString(),
            action: "edit",
            findings: evaluate(c).findings,
          },
        };
    }
    const entry = await save(
      next,
      current!.pages,
      event,
      current!,
      signal,
      journal,
    );
    select(entry);
    list([
      entry,
      ...all.filter((x) => x.data.drawing.id !== entry.data.drawing.id),
    ]);
    choose([]);
    editor(undefined);
    versions([]);
  }
  function put(e: Element) {
    const next = {
      ...data!,
      extracted_elements: [
        ...rows.filter((x) => x.element_id !== e.element_id),
        {
          ...e,
          review_status: "pending" as const,
          calculation_status: "pending" as const,
        },
      ],
    };
    void run(() =>
      commit(validate(next, current!.pages), "Edit · " + e.element_id),
    );
  }
  function review(selected: string[], accept: boolean) {
    void run(async () => {
      if (accept) await checkSpatial(selected);
      const next = structuredClone(data!);
      for (const e of next.extracted_elements.filter((x) =>
        selected.includes(x.element_id),
      )) {
        if (e.calculation_status === "transferred") throw Error("BOQ");
        e.review_status = accept ? "approved" : "rejected";
        e.calculation_status = "pending";
      }
      const batch = group.map((r) =>
        r.data.drawing.id === next.drawing.id ? { ...r, data: next } : r,
      );
      const evaluated = contexts(
        batch,
        await spatialFor(session),
        boq.getBOQItems(),
      );
      const journal: Journal = Object.create(null);
      for (const id of selected) {
        const c = evaluated.get(instanceKey(next.drawing.id, id))!;
        const assessment = evaluate(c);
        if (accept) {
          if (!assessment.canApprove) throw Error("Review");
          c.e.calculation_status = !calculatorFor(c.e)
            ? "awaiting_calculator"
            : assessment.ready
              ? "calculated"
              : "awaiting_inputs";
        } else
          journal[id] = {
            at: new Date().toISOString(),
            actor: "local",
            action: "reject",
            findings: assessment.findings,
          };
      }
      if (accept)
        Object.assign(
          journal,
          await authorize(
            batch,
            current!,
            selected,
            "approve",
            pass.current?.value.trim() ?? "",
            consent,
          ),
        );
      await commit(
        next,
        (accept ? "Approved" : "Rejected") + " · " + selected.join(", "),
        undefined,
        journal,
      );
    });
  }
  async function scan(visual = false, scope?: Scope) {
    measure([]);
    if (!reader || !data) throw Error("PDF");
    const token = new AbortController();
    job.current = token;
    try {
      const read = visual ? await authorizeVision(scope) : null;
      if (visual && !read) return;
      const jobData: VisionJob | null = read
        ? {
            reader: read,
            row: current!,
            progress: track,
            dpi,
            ...(scope ? { scope } : {}),
          }
        : null;
      const next = await analyzeFile(
        reader,
        structuredClone(data),
        token.signal,
        jobData,
        progress,
      );
      if (jobData?.storageFailed)
        warn(
          t(
            "تعذر حفظ بعض المناطق للاستئناف.",
            "Some regions could not be cached.",
          ),
        );
      token.signal.throwIfAborted();
      await commit(
        next,
        (visual &&
        next.sheets?.some(
          (s) =>
            (!scope || scope.page === s.page) &&
            s.regions?.some(
              (b) =>
                (!scope?.region || scope.region.id === b.id) &&
                ["done", "cached"].includes(b.state),
            ),
        )
          ? "AI"
          : "Text") +
          " · " +
          (scope ? scope.page + " " + (scope.region?.id ?? "") : reader.pages),
        token.signal,
      );
    } finally {
      progress(0);
      track(undefined);
      if (visual) void checkProvider();
    }
  }
  function vectorScan(all: boolean) {
    if (!current || !reader) return;
    void run(async () => {
      const token = new AbortController();
      job.current = token;
      try {
        const next = await extractPages(
          current,
          reader,
          all ? null : page,
          token.signal,
          progress,
        );
        token.signal.throwIfAborted();
        await commit(
          validate(next, current.pages),
          (reader.cad ? "CAD vector · " : "PDF vector · ") + (all ? "*" : page),
          token.signal,
        );
      } finally {
        progress(0);
      }
    });
  }
  function startOCR(opt?: Options) {
    if (!current || !reader) return;
    void run(async () => {
      const token = new AbortController(),
        provider = new LocalOCR();
      job.current = token;
      progress(opt?.page ?? 1);
      stateOCR("starting");
      try {
        await provider.start(token.signal);
        stateOCR("ready");
        if (!opt) return;
        const next = await scanOCR(
          current,
          reader,
          provider,
          opt,
          token.signal,
          (w) => {
            progress(w.page);
            track(w);
          },
        );
        token.signal.throwIfAborted();
        await commit(
          validate(next, current.pages),
          "OCR · " + (opt.page ?? reader.pages),
          token.signal,
        );
      } catch (err) {
        stateOCR(token.signal.aborted ? "idle" : "failed");
        throw err;
      } finally {
        provider.close();
        progress(0);
        track(undefined);
      }
    });
  }
  const currentSheet = data?.sheets?.find((s) => s.page === page);
  const regions = currentSheet?.regions ?? [],
    activeRegion = regions.find((r) => r.id === highlight);
  const selected = rows.filter((e) => ids.includes(e.element_id));
  const locate = (p: Position) => ({
    left: p.x * 100 + "%",
    top: p.y * 100 + "%",
  });
  return (
    <div className="plans">
      <section className="card planBar">
        <label>
          {t("فتح مخطط محلي", "Open local drawing")}
          <input
            type="file"
            accept=".dxf,.pdf,.png,.jpeg,.jpg,.tiff,.tif"
            disabled={busy}
            onChange={(ev) => {
              const f = ev.target.files?.[0];
              ev.target.value = "";
              if (f) void run(() => pick(f));
            }}
          />
        </label>
        <label>
          {t("أرشيف المخططات", "Drawing archive")}
          <select
            disabled={busy}
            value={d?.id ?? ""}
            onChange={(ev) => {
              const row = group.find(
                (r) => r.data.drawing.id === ev.target.value,
              );
              if (row)
                void run(async () =>
                  activate(
                    row,
                    await openFile(await fileFor(row.data.drawing.id)),
                  ),
                );
            }}
          >
            <option value="" disabled>
              —
            </option>
            {group.map((x) => (
              <option key={x.data.drawing.id} value={x.data.drawing.id}>
                {x.data.drawing.file_name} · {x.data.drawing.revision ?? "—"} ·
                v{x.edition}.{x.version}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("جلسة التحليل", "Analysis session")}
          <select
            value={session}
            disabled={busy || !sessionsList.length}
            onChange={(ev) => switchSession(ev.target.value)}
          >
            {sessionsList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {new Date(s.created).toLocaleString()}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const s = await startSession(t("تحليل جديد", "New analysis"));
              fresh.current = s.id;
              switchSession(s.id);
              await refresh();
            })
          }
        >
          {t("تحليل جديد", "New analysis")}
        </button>
        <button
          disabled={!current || (busy && !running)}
          onClick={() => {
            job.current?.abort();
            pending({});
          }}
        >
          {t("حذف مخطط", "Delete drawing")}
        </button>
        <button
          disabled={!session || (busy && !running)}
          onClick={() => {
            job.current?.abort();
            pending({ clear: true });
          }}
        >
          {t("مسح جميع بيانات التحليل", "Clear all")}
        </button>
        {request && (
          <Management
            t={t}
            request={request}
            current={current}
            group={group}
            close={() => pending(undefined)}
            apply={(mode, remove) => void run(() => apply(mode, remove))}
          />
        )}
        <a href="#/reports">
          {t("التقارير الهندسية", "Engineering reports")} ↗
        </a>
        <small>
          DXF · PDF · PNG · JPEG · TIFF · 30 MB · 300{" "}
          {t(
            "صفحة. DXF نصي فقط. حوّل DWG إلى DXF قبل الرفع.",
            "pages. Text DXF only. Export DWG to DXF first.",
          )}
        </small>
      </section>
      <section className="card planBar">
        <strong>{t("طريقة التحليل عند الرفع", "Upload analysis")}</strong>
        <label>
          <input
            type="checkbox"
            checked={useVision && ready}
            disabled={busy || !ready}
            onChange={(ev) => enableVision(ev.target.checked)}
          />
          {t("إضافة التحليل البصري", "Include vision")}
        </label>
        <small>
          {t(
            "الافتراضي نصوص PDF وDXF محلياً وإدخال يدوي للصور.",
            "Default: local PDF and DXF text and manual image review.",
          )}
        </small>
        {apiOrigin && (
          <>
            <bdi>{apiOrigin}</bdi>
            <label>
              {t("تصريح الوصول المؤقت", "Temporary access pass")}
              <input
                type="password"
                autoComplete="off"
                ref={pass}
                disabled={busy}
                maxLength={2100}
                onChange={() => {
                  invalidate((x) => x + 1);
                  ++checkId.current;
                  selectedTarget.current = "";
                  measure([]);
                  enableVision(false);
                  status({ state: "unauthorized" });
                }}
              />
            </label>
            <button
              disabled={busy || !provider}
              onClick={() => void checkProvider()}
            >
              {t("تحديث حالة المزود", "Refresh provider status")}
            </button>
          </>
        )}
        {provider?.admin && provider.choices?.length ? (
          <label>
            {t("إدارة المزود والنموذج", "Provider and model settings")}
            <select
              disabled={busy}
              value={provider.target ?? ""}
              onChange={(e) => {
                selectedTarget.current = e.target.value;
                enableVision(false);
                void checkProvider();
              }}
            >
              <option value="">{t("إعداد الخادم", "Server default")}</option>
              {provider.choices.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {provider?.fallback && provider.fallback !== provider.target && (
          <button
            disabled={busy}
            onClick={() => {
              selectedTarget.current = provider.fallback!;
              enableVision(false);
              void checkProvider();
            }}
          >
            {t("فحص البديل", "Check fallback")} · {provider.fallback}
          </button>
        )}
        {selectedTarget.current && (
          <button
            disabled={busy}
            onClick={() => {
              selectedTarget.current = "";
              enableVision(false);
              void checkProvider();
            }}
          >
            {t("العودة للمزود الافتراضي", "Use default provider")}
          </button>
        )}
        {ready && (
          <label>
            {t("دقة تفاصيل PDF", "PDF detail resolution")}
            <select
              disabled={busy}
              value={dpi}
              onChange={(ev) => setDpi(Number(ev.target.value))}
            >
              {[144, 180, 240].map((value) => (
                <option key={value} value={value}>
                  {value} dpi
                </option>
              ))}
            </select>
          </label>
        )}
        <span role="status">
          {provider
            ? [
                messages[provider.state],
                provider.provider,
                provider.model,
                provider.rpm
                  ? provider.rpm + t(" صفحات/دقيقة", " pages/min")
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")
            : t("فحص الاتصال…", "Checking connection…")}
        </span>
      </section>
      {metrics.length > 0 && (
        <details className="card">
          <summary>
            {t(
              "استهلاك آخر تحليل بصري · طلبات المزود",
              "Last vision analysis · provider requests",
            )}{" "}
            {metrics.reduce((n, r) => n + r.requests, 0)} ·{" "}
            {metrics.reduce((n, r) => n + r.ms, 0)} ms
          </summary>
          <p>
            {t(
              "الرموز الواردة والصادرة حسب بيانات المزود. الشرطة تعني أن البيان غير متوفر.",
              "Input and output tokens reported by provider. A dash means unavailable.",
            )}
          </p>
          {metrics.map((r, i) => (
            <p key={i}>
              {t("صفحة ", "Page ")}
              {r.page} · <bdi>{r.id}</bdi> ·{" "}
              {r.state === "ready" ? t("نجح", "Success") : messages[r.state]} ·{" "}
              {r.requests} {t("طلب", "requests")} · {r.ms} ms ·{" "}
              {t("وارد", "In")} {display(r.input)} · {t("صادر", "Out")}{" "}
              {display(r.output)} · {t("التقدير", "Estimate")} USD{" "}
              {display(r.cost)} {r.source && <bdi>{r.source}</bdi>}
            </p>
          ))}
        </details>
      )}
      {running > 0 && (
        <div className="planBar">
          <bdi>
            {t("الصفحة", "Page")} {running}{" "}
            {!spatialJob && <>/ {reader?.pages ?? running}</>}
            {work && work.page === running && (
              <>
                {" "}
                · {t("المنطقة", "Region")} {work.id} ({work.index}/{work.total})
                · {t("مستعاد", "Cached")} {work.cached}
              </>
            )}
          </bdi>
          <button onClick={() => job.current?.abort()}>
            {t("إلغاء التحليل", "Cancel analysis")}
          </button>
        </div>
      )}
      {(busy || loading) && (
        <p role="status">{t("جارٍ المعالجة…", "Processing…")}</p>
      )}
      {error && <p role="alert">{error}</p>}
      {!current && (
        <section className="card planEmpty">
          <h2>{t("مراجعة المخططات", "Drawing review")}</h2>
          <p>
            {t(
              "افتح لوحة أو اختر نسخة محفوظة في هذا المتصفح. استخرج النصوص المكتوبة وحدّد مصدر كل بُعد قبل اعتماده.",
              "Open a sheet or select one saved in this browser. Inspect written dimensions and locate their sources before approval.",
            )}
          </p>
        </section>
      )}
      {data && reader && d && (
        <fieldset disabled={busy} className="planShell">
          <div className="planBar card">
            <button
              disabled={page === 1}
              onClick={() => jump({ ...center, page: page - 1 })}
            >
              −
            </button>
            <bdi>
              {page} / {reader.pages}
            </bdi>
            <button
              disabled={page === reader.pages}
              onClick={() => jump({ ...center, page: page + 1 })}
            >
              +
            </button>
            <label>
              {t("تكبير", "Zoom")} {zoom}%
              <input
                type="range"
                min="50"
                max="500"
                step="25"
                value={zoom}
                onChange={(ev) => scale(+ev.target.value)}
              />
            </label>
            <button onClick={() => reload(retry + 1)}>
              {t("إعادة تحميل الصفحة", "Retry page")}
            </button>
            {d.file_name.toLowerCase().endsWith(".pdf") && (
              <button disabled={loading} onClick={() => void run(scan)}>
                {t(
                  "فهرسة كل الصفحات واستخراج الأبعاد المكتوبة",
                  "Index pages and extract labelled dimensions",
                )}
              </button>
            )}
            <button
              disabled={loading || !ready}
              onClick={() => void run(() => scan(true))}
            >
              {t("تحليل بصري / استئناف", "Vision analysis / resume")}
            </button>
            <button data-variant="primary" onClick={() => editor(blank(point))}>
              + {t("عنصر عند المؤشر", "Element at pin")}
            </button>
          </div>
          <div className="planBar">
            <bdi>{currentSheet?.paper}</bdi>
            {ready && (
              <button
                disabled={busy || loading}
                onClick={() => void run(() => scan(true, { page }))}
              >
                {t("إعادة تحليل الصفحة الحالية", "Reanalyze current page")}
              </button>
            )}
            {!!regions.length && (
              <>
                <label>
                  {t("مناطق اللوحة", "Sheet regions")}
                  <select
                    value={highlight}
                    onChange={(ev) => {
                      const item = regions.find(
                        (r) => r.id === ev.target.value,
                      );
                      if (item)
                        jump({
                          page,
                          x: item.box.x + item.box.w / 2,
                          y: item.box.y + item.box.h / 2,
                        });
                      focusRegion(ev.target.value);
                    }}
                  >
                    <option value="">{t("عرض اللوحة", "Sheet view")}</option>
                    {regions.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.id} · {regionLabel(b.kind, t)} ·{" "}
                        {regionLabel(b.state, t)}{" "}
                        {b.confidence != null
                          ? Math.round(b.confidence * 100) + "%"
                          : ""}
                      </option>
                    ))}
                  </select>
                </label>
                {activeRegion && ready && (
                  <button
                    disabled={busy || loading}
                    onClick={() =>
                      void run(() => scan(true, { page, region: activeRegion }))
                    }
                  >
                    {t("إعادة تحليل المنطقة", "Reanalyze region")}
                  </button>
                )}
              </>
            )}
          </div>
          {current && (
            <Center
              t={t}
              rows={group}
              contexts={validation}
              locate={(file, p) =>
                void run(async () => {
                  const row = group.find((r) => r.data.drawing.id === file);
                  if (!row || p.page > row.pages) throw Error("Scope");
                  if (file !== d.id)
                    activate(row, await openFile(await fileFor(file)));
                  jump(p);
                })
              }
            />
          )}
          {current && (
            <KnowledgePanel
              key={JSON.stringify([session, accessEpoch])}
              t={t}
              rows={group}
              spatial={prior}
              credential={() => pass.current?.value.trim() ?? ""}
              locate={(file, p) =>
                void run(async () => {
                  const row = group.find((x) => x.data.drawing.id === file);
                  if (!row || p.page > row.pages) throw Error("Scope");
                  if (file !== d.id)
                    activate(row, await openFile(await fileFor(file)));
                  jump(p);
                })
              }
            />
          )}
          {current && currentSheet && (
            <SpatialPanel
              key={session}
              rows={group}
              file={d.id}
              page={page}
              host={canvas.current?.parentElement ?? null}
              s={spatial}
              stale={!!prior && !spatial}
              t={t}
              start={buildSpatial}
              save={(fn) =>
                void run(async () => {
                  const next = fn();
                  await saveSpatial(next, prior?.revision);
                  cache(next);
                })
              }
              go={(v, o) =>
                void run(async () => {
                  if (v.file !== d.id) {
                    const row = group.find((r) => r.data.drawing.id === v.file);
                    if (!row) throw Error("Scope");
                    activate(row, await openFile(await fileFor(v.file)));
                  }
                  jump({ page: v.page, x: o.x, y: o.y });
                })
              }
            />
          )}
          {current && currentSheet && (
            <ClassificationPanel
              key={current.project}
              project={current.project}
              sheet={currentSheet}
              t={t}
              refresh={() => void run(() => commit(data, "Classification"))}
            />
          )}
          {reader.vectors && current && currentSheet && (
            <VectorPanel
              key={d.id + "/" + page + "/" + currentSheet.vector?.key}
              row={current}
              sheet={currentSheet}
              point={point}
              host={canvas.current?.parentElement ?? null}
              region={activeRegion?.box}
              start={vectorScan}
              t={t}
              locate={(p) => jump({ ...p, page })}
              save={(meta) =>
                void run(async () => {
                  const next = structuredClone(data);
                  next.sheets!.find((s) => s.page === page)!.vector = meta;
                  await commit(
                    validate(next, current.pages),
                    "Vector review · " + page,
                  );
                })
              }
            />
          )}
          {current && (
            <OCRPanel
              key={[d.id, current.version, page].join("/")}
              t={t}
              data={data}
              page={page}
              point={point}
              area={activeRegion?.box}
              status={
                {
                  idle: t("لم يُفحص", "Not checked"),
                  starting: t("جارٍ تحميل المحرك", "Loading engine"),
                  ready: t(
                    "نجح تحميل المحرك واللغتين",
                    "Engine and both languages loaded",
                  ),
                  failed: t(
                    "تعذّر التحميل أو المعالجة",
                    "Load or processing failed",
                  ),
                }[ocrStatus]
              }
              start={startOCR}
              locate={(b) => {
                jump({ page, x: b.x + b.w / 2, y: b.y + b.h / 2 });
                draw(b);
              }}
              save={(changes) =>
                void run(async () => {
                  await commit(
                    validate(
                      reviewOCR(structuredClone(data), page, changes),
                      current.pages,
                    ),
                    "OCR review · " + page,
                  );
                })
              }
            />
          )}
          <details open>
            <summary>
              {t("نتائج معالجة الصفحات", "Page processing results")}
            </summary>
            <div style={{ maxHeight: "14rem", overflow: "auto" }}>
              {pageDetails(data, t).map((s) => (
                <div className="planBar" key={s.id}>
                  <button onClick={() => jump({ ...center, page: s.page })}>
                    {t("صفحة", "Page")} {s.page}
                  </button>
                  <span>
                    {s.message} · {t("العناصر", "Elements")} {s.elements.length}
                  </span>
                  {reader.vectors && (
                    <small>
                      {t("متجهات", "Vectors")} · {vectorStatus(s.vector, t)}
                    </small>
                  )}
                  {s.ocr && <small>OCR · {s.ocr.words.length}</small>}
                  {s.regions && (
                    <small>
                      {t("المناطق المكتملة", "Completed regions")}{" "}
                      {
                        s.regions.filter((b) =>
                          ["done", "cached"].includes(b.state),
                        ).length
                      }{" "}
                      / {s.regions.filter((b) => b.state !== "located").length}
                    </small>
                  )}
                  {s.elements.map((e) => (
                    <button
                      key={e.element_id}
                      onClick={() =>
                        jump(
                          [...e.source_references, ...e.field_evidence].find(
                            (f) => f.page === s.page,
                          )!,
                        )
                      }
                    >
                      {e.tag_or_name ?? e.element_type ?? "—"} ↗
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </details>
          {data.project_report.executive_summary && (
            <p>{data.project_report.executive_summary}</p>
          )}
          {reader.cad && data.cad && (
            <CadPanel
              key={d.id + "/" + page}
              t={t}
              page={page}
              cad={reader.cad}
              data={data}
              point={point}
              jump={jump}
              edit={editor}
              group={group}
              redraw={() => reload((n) => n + 1)}
              save={(next) =>
                void run(async () => {
                  const ctrl = new AbortController();
                  job.current = ctrl;
                  const before = new Set(reader.cad!.hide);
                  reader.cad!.restore(next);
                  try {
                    const out = await analyzeFile(
                      reader,
                      next,
                      ctrl.signal,
                      null,
                      progress,
                    );
                    await commit(out, "CAD", ctrl.signal);
                    reload((n) => n + 1);
                  } catch (err) {
                    reader.cad!.hide.clear();
                    before.forEach((k) => reader.cad!.hide.add(k));
                    throw err;
                  } finally {
                    progress(0);
                  }
                })
              }
            />
          )}
          <div className="planColumns">
            <section className="planViewport" dir="ltr">
              <div style={{ width: zoom + "%" }}>
                <canvas
                  ref={canvas}
                  style={{ visibility: loading ? "hidden" : "visible" }}
                  onPointerDown={(ev) => {
                    if (reader.cad && ev.button === 0)
                      ev.currentTarget.setPointerCapture(ev.pointerId);
                  }}
                  onPointerMove={(ev) => {
                    if (reader.cad && ev.buttons === 1) {
                      ev.currentTarget
                        .closest(".planViewport")
                        ?.scrollBy(-ev.movementX, -ev.movementY);
                    }
                  }}
                  onClick={(ev) => {
                    const rect = ev.currentTarget.getBoundingClientRect();
                    draw(undefined);
                    pin({
                      page,
                      x: (ev.clientX - rect.left) / rect.width,
                      y: (ev.clientY - rect.top) / rect.height,
                    });
                  }}
                />
                {activeRegion && (
                  <div
                    style={{
                      position: "absolute",
                      pointerEvents: "none",
                      outline: "2px solid var(--warning)",
                      left: activeRegion.box.x * 100 + "%",
                      top: activeRegion.box.y * 100 + "%",
                      width: activeRegion.box.w * 100 + "%",
                      height: activeRegion.box.h * 100 + "%",
                    }}
                  />
                )}
                {outline && (
                  <span
                    style={{
                      pointerEvents: "none",
                      position: "absolute",
                      outline: "2px solid var(--warning)",
                      left: outline.x * 100 + "%",
                      top: outline.y * 100 + "%",
                      width: outline.w * 100 + "%",
                      height: outline.h * 100 + "%",
                    }}
                  />
                )}
                <span className="planPin" ref={target} style={locate(point)} />
                {rows.map((e, i) => {
                  const p = e.source_references.find((x) => x.page === page);
                  return (
                    p && (
                      <button
                        key={e.element_id}
                        className="planMarker"
                        style={locate(p)}
                        title={e.tag_or_name ?? ""}
                        onClick={() => {
                          jump(p);
                          document
                            .getElementById("row-" + e.element_id)
                            ?.scrollIntoView({ block: "nearest" });
                        }}
                      >
                        {i + 1}
                      </button>
                    )
                  );
                })}
              </div>
            </section>
            <section className="card planTools">
              {edit ? (
                <Editor
                  key={edit.element_id}
                  t={t}
                  initial={edit}
                  point={point}
                  jump={jump}
                  commit={put}
                  cancel={() => editor(undefined)}
                />
              ) : (
                <>
                  <h3>
                    {t("بيانات اللوحة", "Sheet details")} · v{current.version}
                  </h3>
                  <form
                    key={d.id + current.version}
                    onSubmit={(ev) => {
                      ev.preventDefault();
                      const next = structuredClone(data);
                      for (const [k, v] of new FormData(ev.currentTarget))
                        Object.assign(next.drawing, {
                          [k]: String(v).trim() || null,
                        });
                      if (
                        next.drawing.floor_level !== d.floor_level &&
                        rows.some((e) => e.review_status === "approved")
                      )
                        return warn(
                          t(
                            "راجع العناصر المعتمدة قبل تغيير الطابق",
                            "Review approved elements before changing floor",
                          ),
                        );
                      void run(() => commit(next, "Sheet · " + page));
                    }}
                  >
                    <div className="planGrid">
                      {(
                        [
                          "sheet_number",
                          "drawing_type",
                          "revision",
                          "floor_level",
                          "scale",
                          "original_unit",
                        ] as const
                      ).map((k, i) => (
                        <label key={k}>
                          {t(
                            [
                              "رقم اللوحة",
                              "التخصص",
                              "الإصدار",
                              "الطابق",
                              "المقياس",
                              "الوحدة الأصلية",
                            ][i]!,
                            k.replaceAll("_", " "),
                          )}
                          {k === "original_unit" ? (
                            <select
                              disabled={!!data.cad}
                              name={k}
                              defaultValue={d[k] ?? ""}
                            >
                              <option value="">—</option>
                              {["m", "mm", "cm", "ft", "in"].map((x) => (
                                <option key={x}>{x}</option>
                              ))}
                            </select>
                          ) : (
                            <input name={k} defaultValue={d[k] ?? ""} />
                          )}
                        </label>
                      ))}
                    </div>
                    <button>{t("حفظ البيانات", "Save metadata")}</button>
                  </form>
                  <details>
                    <summary>
                      {t("مصادر بيانات اللوحة", "Sheet evidence")}
                    </summary>
                    {data.drawing_evidence?.map((v, i) => (
                      <button
                        key={i}
                        onClick={() => {
                          jump(v);
                          focusRegion(v.region_id ?? "");
                        }}
                      >
                        {label(v.field, t)} · {statusText(v.method, t)} ·{" "}
                        {v.quote} ↗ {v.page} {v.region_id} {v.model}{" "}
                        {v.confidence == null
                          ? ""
                          : Math.round(v.confidence * 100) + "%"}
                      </button>
                    ))}
                  </details>
                  <button
                    disabled={!Object.keys(titleBlock(marks)).length}
                    onClick={() =>
                      void run(() =>
                        commit(
                          {
                            ...data,
                            drawing: {
                              ...d,
                              ...Object.fromEntries(
                                Object.entries(titleBlock(marks)).filter(
                                  ([k]) =>
                                    !d[k as keyof typeof d] &&
                                    !(
                                      k === "floor_level" &&
                                      rows.some(
                                        (e) => e.review_status === "approved",
                                      )
                                    ),
                                ),
                              ),
                            },
                          },
                          "Text · " + page,
                        ),
                      )
                    }
                  >
                    {t(
                      "تعبئة الحقول الفارغة من نص اللوحة",
                      "Fill blank fields from sheet text",
                    )}
                  </button>
                  <details>
                    <summary>
                      {t("صفوف جداول محتملة", "Candidate table rows")} ·{" "}
                      {pageIndex(marks).length}
                    </summary>
                    {pageIndex(marks)
                      .slice(0, 200)
                      .map((x, i) => (
                        <p key={i}>{x}</p>
                      ))}
                  </details>
                  <h3>
                    {t("نصوص الصفحة", "Page text")} · {marks.length}
                  </h3>
                  <input
                    aria-label={t("بحث", "Search")}
                    placeholder={t(
                      "بحث في الأبعاد والرموز",
                      "Search dimensions and symbols",
                    )}
                    value={query}
                    onChange={(ev) => search(ev.target.value)}
                  />
                  {!loading && !marks.length && (
                    <p>
                      {t(
                        "لا توجد طبقة نصية. استخدم OCR المحلي أو الإدخال اليدوي أو مزود الرؤية.",
                        "No text layer. Use local OCR, manual entry or vision.",
                      )}
                    </p>
                  )}
                  {marks
                    .filter((x) =>
                      x.text.toLowerCase().includes(query.toLowerCase()),
                    )
                    .slice(0, 200)
                    .map((x, i) => (
                      <div key={i} className="planBar">
                        {information(x.text) !== "unknown" && (
                          <small>{caption(information(x.text), t)}</small>
                        )}
                        <button title={x.kind} onClick={() => jump(x)}>
                          {x.text}
                        </button>
                        <button
                          disabled={[
                            "grade",
                            "sheet",
                            "scale",
                            "legend",
                            "revision",
                            "axis",
                            "schedule",
                            "space",
                            "note",
                          ].includes(information(x.text))}
                          onClick={() => {
                            jump(x);
                            const linked = rows.filter((e) =>
                              [
                                ...e.source_references,
                                ...e.field_evidence,
                              ].some(
                                (p) =>
                                  p.page === x.page &&
                                  p.x === x.x &&
                                  p.y === x.y,
                              ),
                            );
                            if (linked.length === 1) {
                              if (
                                linked[0]!.calculation_status === "transferred"
                              )
                                document
                                  .getElementById(
                                    "row-" + linked[0]!.element_id,
                                  )
                                  ?.scrollIntoView();
                              else editor(linked[0]);
                            } else editor(extract(x));
                          }}
                        >
                          + {t("عنصر", "Element")}
                        </button>
                      </div>
                    ))}
                </>
              )}
            </section>
          </div>
          <section className="card">
            <div className="planBar">
              <h3>
                {t("سجل العناصر", "Element register")} · {rows.length}
              </h3>
              <button
                disabled={!selected.length}
                onClick={() => review(ids, true)}
              >
                {t("اعتماد المحدد", "Approve selection")}
              </button>
              <button
                disabled={!selected.length}
                onClick={() => review(ids, false)}
              >
                {t("رفض المحدد", "Reject selection")}
              </button>
              <button onClick={() => download(data, "drawing")}>JSON</button>
              <button onClick={() => download(jsonSchema, "schema")}>
                JSON Schema
              </button>
            </div>
            <div className="planScroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "#",
                      t("الوسم", "Tag"),
                      t("الأبعاد بالمتر", "Dimensions in m"),
                      t("العدد", "Count"),
                      t("المواصفة", "Specification"),
                      t("المراجعة", "Review"),
                      t("نتيجة الحصر", "Takeoff"),
                      t("الإجراء", "Action"),
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e, i) => {
                    const id = e.element_id,
                      locked = e.calculation_status === "transferred",
                      issues = conflicts(data, e, docs);
                    if (holds.has(instanceKey(data.drawing.id, id)))
                      issues.push(
                        t("راجع العلاقات المكانية", "Check spatial links"),
                      );
                    let result = null;
                    try {
                      if (!issues.length && e.review_status === "approved")
                        result = calculate(
                          validation.get(instanceKey(d.id, id))!,
                        );
                    } catch {}
                    return (
                      <tr key={id} id={"row-" + id}>
                        <td>
                          <label>
                            {i + 1}
                            <input
                              type="checkbox"
                              checked={ids.includes(id)}
                              disabled={locked}
                              onChange={() =>
                                choose(
                                  ids.includes(id)
                                    ? ids.filter((k) => k !== id)
                                    : [...ids, id],
                                )
                              }
                            />
                          </label>
                        </td>
                        <td>
                          <button onClick={() => jump(e.source_references[0]!)}>
                            {e.tag_or_name ?? "—"} ↗{" "}
                            {e.source_references[0]!.page}
                          </button>
                          <br />
                          {e.floor_level ?? d.floor_level} ·{" "}
                          {
                            divisionList.find((c) => c.id === e.category_id)
                              ?.name[lang]
                          }
                          {e.category_id && (
                            <div>
                              {
                                choices(e.category_id).find(
                                  (i) => i.id === e.library_item_id,
                                )?.[lang]
                              }
                            </div>
                          )}
                          <Decision e={e} jump={jump} edit={editor} t={t} />
                          {e.source_references.slice(1).map((ref, i) => (
                            <button key={i} onClick={() => jump(ref)}>
                              ↗ {ref.page}
                            </button>
                          ))}
                        </td>
                        <td>
                          {e.element_type && <div>{e.element_type}</div>}
                          {e.additional_properties.size != null && (
                            <div>
                              {label("size", t)}{" "}
                              <bdi>{String(e.additional_properties.size)}</bdi>
                            </div>
                          )}
                          {e.additional_properties.level != null && (
                            <div>
                              {label("level", t)}{" "}
                              {String(e.additional_properties.level)}
                            </div>
                          )}
                          {fields
                            .filter((k) => e.dimensions_m[k] != null)
                            .map((k) => (
                              <div key={k}>
                                {label(k, t)} {e.dimensions_m[k]}
                              </div>
                            ))}
                        </td>
                        <td>{e.count ?? "—"}</td>
                        <td>{e.material_spec}</td>
                        <td>
                          {statusText(e.review_status, t)} ·{" "}
                          {statusText(e.calculation_status, t)}
                          <br />
                          {statusText(e.extraction_method ?? "unknown", t)}{" "}
                          {e.confidence}
                          {uncertain(e).length > 0 && (
                            <p role="alert">
                              {t("دليل غير مؤكد", "Unconfirmed evidence")} ·{" "}
                              {uncertain(e)
                                .map((k) => label(k, t))
                                .join(" · ")}
                            </p>
                          )}
                          {!!e.conflicting_fields?.length && (
                            <p role="alert">
                              {t("تعارض بين المصادر", "Conflicting sources")} ·{" "}
                              {e.conflicting_fields
                                .map((k) => label(k, t))
                                .join(" · ")}
                            </p>
                          )}
                          {!!calculationMissing(e).length && (
                            <p>
                              {t(
                                "إعدادات لازمة للحساب",
                                "Calculation settings needed",
                              )}{" "}
                              ·{" "}
                              {calculationMissing(e)
                                .map((k) => label(k, t))
                                .join(" · ")}
                            </p>
                          )}
                          {missing(e).length > 0 && (
                            <p>
                              {t("ناقص", "Missing")} ·{" "}
                              {missing(e)
                                .map((k) => label(k, t))
                                .join(", ")}
                            </p>
                          )}
                          {issues.map((x, j) => (
                            <p key={j} role="alert">
                              {t("تعارض أو تكرار", "Conflict or duplicate")} ·{" "}
                              {issueLabel(x, t)}
                            </p>
                          ))}
                          <details>
                            <summary>{t("الأدلة", "Evidence")}</summary>
                            {e.field_evidence.map((x, j) => (
                              <button
                                key={j}
                                onClick={() => {
                                  jump(x);
                                  focusRegion(x.region_id ?? "");
                                }}
                              >
                                {label(x.field, t)} · {statusText(x.method, t)}{" "}
                                · {x.quote} ↗ {x.page} {x.region_id}{" "}
                                {x.origin === "vision"
                                  ? x.model
                                  : x.origin === "ocr"
                                    ? "OCR"
                                    : x.origin === "cad"
                                      ? "CAD"
                                      : x.origin === "pdf"
                                        ? "PDF"
                                        : ""}{" "}
                                {x.confidence != null
                                  ? Math.round(x.confidence * 100) + "%"
                                  : ""}
                              </button>
                            ))}
                          </details>
                        </td>
                        <td>
                          {result && (
                            <>
                              <bdi>
                                {new D(result.gross)
                                  .minus(result.deductions ?? 0)
                                  .toFixed()}{" "}
                                {
                                  units[result.unit].symbol[
                                    t("ar", "en") as "ar" | "en"
                                  ]
                                }
                              </bdi>
                              <p>{result.formula}</p>
                            </>
                          )}
                        </td>
                        <td>
                          {locked ? (
                            <a href="#/boq">BOQ ↗</a>
                          ) : (
                            <div className="planBar">
                              <button
                                onClick={() => {
                                  jump(e.source_references[0]!);
                                  editor(e);
                                }}
                              >
                                {t("تعديل", "Edit")}
                              </button>
                              <button onClick={() => review([id], true)}>
                                {t("اعتماد وحساب", "Approve and calculate")}
                              </button>
                              <button onClick={() => review([id], false)}>
                                {t("رفض", "Reject")}
                              </button>
                              {current?.validation?.[id]?.action ===
                                "queued" && (
                                <a href="#/reports">
                                  {t(
                                    "طلب معلّق خارج BOQ · عرض الحصر",
                                    "Pending outside BOQ · View takeoff",
                                  )}
                                </a>
                              )}
                              {result && !apiOrigin && (
                                <small>
                                  {t(
                                    "الخادم غير مهيأ. يُحفظ الطلب محلياً دون ترحيل.",
                                    "No server. Request saved locally without posting.",
                                  )}
                                </small>
                              )}
                              {result && (
                                <button
                                  disabled={!!issues.length}
                                  data-variant="primary"
                                  onClick={() =>
                                    void run(async () => {
                                      await checkSpatial([e.element_id]);
                                      const journal = await authorize(
                                        group,
                                        current!,
                                        [id],
                                        "post",
                                        pass.current?.value.trim() ?? "",
                                        consent,
                                      );
                                      const next = structuredClone(data);
                                      if (journal[id]?.receipt)
                                        next.extracted_elements[
                                          i
                                        ]!.calculation_status = "transferred";
                                      await commit(
                                        next,
                                        (journal[id]?.receipt
                                          ? "BOQ · "
                                          : "BOQ queued · ") + id,
                                        undefined,
                                        journal,
                                      );
                                    })
                                  }
                                >
                                  {t("إضافة إلى جدول الكميات", "Add to BOQ")}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <button
              onClick={() =>
                void run(async () =>
                  versions(
                    (await records(true)).filter(
                      (r) => r.data.drawing.id === d.id,
                    ),
                  ),
                )
              }
            >
              {t("عرض الإصدارات", "Version history")}
            </button>
            {history.map((h) => (
              <button
                key={h.version}
                onClick={() => download(h.data, "v" + h.version)}
              >
                v{h.version} · {h.at} · {h.event}
              </button>
            ))}
          </section>
        </fieldset>
      )}
    </div>
  );
}
