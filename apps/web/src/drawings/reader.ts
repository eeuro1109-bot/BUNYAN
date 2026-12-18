import { blank, fields, type Position, type Analysis } from "./schema.ts";
export type Mark = Position & { text: string; kind: string };
export async function openFile(file: File) {
  if (!file.size || file.size > 30 * 1024 ** 2) throw Error("30 MB");
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const sig = Array.from(header, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  const format = sig.startsWith("255044462d")
    ? "pdf"
    : sig.startsWith("89504e470d0a1a0a")
      ? "png"
      : sig.startsWith("ffd8ff")
        ? "jpeg"
        : null;
  if (
    !format ||
    (!file.name.toLowerCase().endsWith("." + format) &&
      !(format === "jpeg" && /\.jpg$/i.test(file.name))) ||
    (file.type &&
      file.type !== (format === "pdf" ? "application/pdf" : "image/" + format))
  )
    throw Error("PDF / PNG / JPEG");
  if (format !== "pdf") {
    const bitmap = await createImageBitmap(file);
    if (bitmap.width * bitmap.height > 4e7) {
      bitmap.close();
      throw Error("40 MP");
    }
    return {
      pages: 1,
      close: () => bitmap.close(),
      async render(canvas: HTMLCanvasElement, _page: number) {
        const s = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height));
        canvas.width = bitmap.width * s;
        canvas.height = bitmap.height * s;
        canvas
          .getContext("2d")!
          .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return [] as Mark[];
      },
    };
  }
  const pdf = await import("pdfjs-dist");
  pdf.GlobalWorkerOptions.workerSrc = (
    await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
  ).default;
  const task = pdf.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    maxImageSize: 40000000,
    stopAtErrors: true,
    enableXfa: false,
  });
  const doc = await task.promise;
  if (doc.numPages > 300) {
    await task.destroy();
    throw Error("300 pages");
  }
  return {
    pages: doc.numPages,
    close: () => void task.destroy(),
    async render(canvas: HTMLCanvasElement, page: number) {
      const sheet = await doc.getPage(page),
        base = sheet.getViewport({ scale: 1 }),
        viewport = sheet.getViewport({
          scale: 2600 / Math.max(base.width, base.height),
        });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await sheet.render({
        canvas,
        viewport,
        annotationMode: pdf.AnnotationMode.DISABLE,
      }).promise;
      const marks: Mark[] = [];
      for (const item of (await sheet.getTextContent()).items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const [x, y] = viewport.convertToViewportPoint(
          item.transform[4],
          item.transform[5],
        );
        if (x! < 0 || y! < 0 || x! > canvas.width || y! > canvas.height)
          continue;
        const text = item.str.trim().slice(0, 2000);
        const kind = /section|مقطع/i.test(text)
          ? "section"
          : /detail|تفصيل/i.test(text)
            ? "detail"
            : /level|منسوب|[±+]/i.test(text)
              ? "level"
              : /Ø|⌀|Φ/.test(text)
                ? "symbol"
                : /\d|[٠-٩]/.test(text)
                  ? "dimension"
                  : "text";
        marks.push({
          x: x! / canvas.width,
          y: y! / canvas.height,
          page,
          text,
          kind,
        });
        if (marks.length >= 10000) throw Error("10,000");
      }
      sheet.cleanup();
      return marks;
    },
  };
}
export type Reader = Awaited<ReturnType<typeof openFile>>;
export function extract(mark: Mark) {
  const { page, x, y, text } = mark,
    p = { page, x, y },
    e = blank(p);
  e.extraction_method = "written";
  e.tag_or_name = text.split(
    /\s+(?=(?:length|width|height|thickness|depth|diameter|count|طول|عرض|ارتفاع|سمك|عمق|قطر|عدد)\s*[:=])/iu,
  )[0]!;
  const names = ["طول", "عرض", "ارتفاع", "سمك", "عمق", "قطر"];
  const normalized = text
    .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
    .replaceAll("٫", ".");
  for (const [i, key] of [...fields, "count" as const].entries()) {
    const found = normalized.match(
      new RegExp(
        "(?:^|\\s)(" +
          key +
          "|" +
          (names[i] ?? "عدد") +
          ")\\s*[:=]\\s*(\\d+(?:\\.\\d+)?)\\s*(mm|cm|m|ملم|سم|م)?(?=\\s|$)",
        "iu",
      ),
    );
    if (!found || !Number(found[2])) continue;
    const n = Number(found[2]),
      unit = found[3]?.toLowerCase();
    if (key === "count") {
      if (!Number.isInteger(n) || unit) continue;
      e.count = n;
    } else if (unit)
      e.dimensions_m[key] =
        n / { mm: 1000, ملم: 1000, cm: 100, سم: 100, m: 1, م: 1 }[unit]!;
    else continue;
    e.field_evidence.push({ ...p, field: key, method: "written", quote: text });
  }
  e.field_evidence.push({
    ...p,
    field: "tag_or_name",
    method: "written",
    quote: text,
  });
  return e;
}
export function titleBlock(marks: Mark[]) {
  const result: Partial<Analysis["drawing"]> = {};
  for (const m of marks) {
    const match = m.text.match(
      /^(sheet|لوحة|revision|rev|إصدار|floor|طابق|scale|مقياس|unit|وحدة|type|نوع)\s*[:=]\s*(.+)$/i,
    );
    if (!match) continue;
    const [, key, value] = match;
    if (/sheet|لوحة/i.test(key!)) result.sheet_number = value!;
    else if (/rev|إصدار/i.test(key!)) result.revision = value!;
    else if (/floor|طابق/i.test(key!)) result.floor_level = value!;
    else if (/scale|مقياس/i.test(key!)) result.scale = value!;
    else if (/type|نوع/i.test(key!)) result.drawing_type = value!;
    else if (/^(m|cm|mm|ft|in)$/.test(value!))
      result.original_unit = value as Analysis["drawing"]["original_unit"];
  }
  return result;
}

// Preserve PDF tokens with their exact coordinates. Horizontal proximity
// alone does not establish a semantic relation between table columns.
export function pageIndex(marks: Mark[]) {
  const groups = new Map<number, Mark[]>();
  for (const m of marks) {
    const y = Math.round(m.y * 600);
    if (!groups.has(y)) groups.set(y, []);
    groups.get(y)!.push(m);
  }
  return [...groups.values()]
    .filter((x) => x.length > 1)
    .map((line) =>
      line
        .sort((a, b) => a.x - b.x)
        .map((x) => x.text)
        .join(" | ")
        .slice(0, 3000),
    );
}
