import { openCAD } from "./cad/reader.ts";
import { checkRaster, tiffSource } from "./ocr/raster.ts";
import { observe, orientOpening } from "./observations.ts";
import { type Box, type Position, type Analysis } from "./schema.ts";
export type Mark = Position & {
  text: string;
  kind: string;
  bounds?: Box | undefined;
};
export async function openFile(file: File, signal?: AbortSignal) {
  if (!file.size || file.size > 30 * 1024 ** 2) throw Error("30 MB");
  const candidate = await openCAD(file, signal);
  if (candidate) return candidate;
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const sig = Array.from(header, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  if (/\.dwg$/i.test(file.name) || sig.startsWith("41433130"))
    throw Error("DWG unsupported / export DXF");
  const format = sig.startsWith("255044462d")
    ? "pdf"
    : sig.startsWith("89504e470d0a1a0a")
      ? "png"
      : sig.startsWith("ffd8ff")
        ? "jpeg"
        : /^(49492a00|4d4d002a)/.test(sig)
          ? "tiff"
          : null;
  if (
    !format ||
    (!file.name.toLowerCase().endsWith("." + format) &&
      !(format === "tiff" && /\.tif$/i.test(file.name)) &&
      !(format === "jpeg" && /\.jpg$/i.test(file.name))) ||
    (file.type &&
      file.type !== (format === "pdf" ? "application/pdf" : "image/" + format))
  )
    throw Error("PDF / PNG / JPEG / TIFF");
  if (format !== "pdf") {
    const tif = format === "tiff" ? await tiffSource(file) : null;
    if (!tif) await checkRaster(file, format === "png");
    const single = tif ? null : await createImageBitmap(file);
    if (single && single.width * single.height > 4e7) {
      single.close();
      throw Error("40 MP");
    }
    return {
      cad: undefined,
      pages: tif?.sizes.length ?? 1,
      async extent(page: number) {
        const { width, height } = single ?? tif!.sizes[page - 1]!;
        return { width, height, pdf: false };
      },
      async crop(
        canvas: HTMLCanvasElement,
        _page: number,
        b: Box,
        edge: number,
        signal: AbortSignal,
      ) {
        signal.throwIfAborted();
        const bitmap = single ?? (await tif!.fetchPage(_page, signal));
        const w = b.w * bitmap.width,
          h = b.h * bitmap.height,
          scale = Math.min(2, edge / Math.max(w, h));
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext("2d")!;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(
          bitmap,
          b.x * bitmap.width,
          b.y * bitmap.height,
          w,
          h,
          0,
          0,
          canvas.width,
          canvas.height,
        );
      },
      close: () => {
        single?.close();
        tif?.close();
      },
      async render(canvas: HTMLCanvasElement, _page: number) {
        const bitmap = single ?? (await tif!.fetchPage(_page));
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
  async function readPage(page: number, canvas?: HTMLCanvasElement) {
    const sheet = await doc.getPage(page),
      base = sheet.getViewport({ scale: 1 }),
      viewport = sheet.getViewport({
        scale: 2600 / Math.max(base.width, base.height),
      });
    try {
      if (canvas) {
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await sheet.render({
          canvas,
          viewport,
          annotationMode: pdf.AnnotationMode.ENABLE,
        }).promise;
      }
      const marks: Mark[] = [];
      for (const item of (await sheet.getTextContent()).items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const [x, y] = viewport.convertToViewportPoint(
          item.transform[4],
          item.transform[5],
        );
        if (x! < 0 || y! < 0 || x! > viewport.width || y! > viewport.height)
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
        const matrix = pdf.Util.transform(viewport.transform, item.transform);
        const width = (item.width * viewport.scale) / viewport.width,
          height = (item.height * viewport.scale) / viewport.height;
        const left = x! / viewport.width,
          top = Math.max(0, y! / viewport.height - height);
        const bounds =
          Math.abs(matrix[1]!) < 0.001 &&
          matrix[0]! > 0 &&
          width > 0 &&
          height > 0 &&
          height < 0.12 &&
          left + width <= 1 &&
          top + height <= 1
            ? { x: left, y: top, w: width, h: height }
            : undefined;
        marks.push({
          ...(bounds ? { bounds } : {}),
          x: x! / viewport.width,
          y: y! / viewport.height,
          page,
          text,
          kind,
        });
        if (marks.length >= 10000) throw Error("10,000");
      }
      return marks;
    } finally {
      sheet.cleanup();
    }
  }
  return {
    cad: undefined,
    pages: doc.numPages,
    async extent(page: number) {
      const { width, height } = (await doc.getPage(page)).getViewport({
        scale: 1,
      });
      return { width, height, pdf: true };
    },
    async crop(
      canvas: HTMLCanvasElement,
      page: number,
      b: Box,
      edge: number,
      signal: AbortSignal,
    ) {
      const sheet = await doc.getPage(page),
        base = sheet.getViewport({ scale: 1 });
      signal.throwIfAborted();
      const viewport = sheet.getViewport({
        scale: edge / Math.max(base.width * b.w, base.height * b.h),
      });
      canvas.width = Math.max(1, Math.round(viewport.width * b.w));
      canvas.height = Math.max(1, Math.round(viewport.height * b.h));
      const task = sheet.render({
        canvas,
        viewport,
        transform: [1, 0, 0, 1, -b.x * viewport.width, -b.y * viewport.height],
        annotationMode: pdf.AnnotationMode.ENABLE,
      });
      const stop = () => task.cancel();
      signal.addEventListener("abort", stop, { once: true });
      try {
        await task.promise;
      } finally {
        signal.removeEventListener("abort", stop);
        sheet.cleanup();
      }
    },
    close: () => void task.destroy(),
    async vectors(page: number, signal: AbortSignal) {
      const sheet = await doc.getPage(page);
      try {
        signal.throwIfAborted();
        const [{ extractPaths }, list, visibility] = await Promise.all([
          import("./vector/extract.ts"),
          sheet.getOperatorList({ annotationMode: pdf.AnnotationMode.DISABLE }),
          doc.getOptionalContentConfig(),
        ]);
        signal.throwIfAborted();
        return await extractPaths(
          list,
          sheet.getViewport({ scale: 1 }),
          (p) => visibility.isVisible(p),
          signal,
        );
      } finally {
        sheet.cleanup();
      }
    },
    async hasRaster(page: number) {
      const sheet = await doc.getPage(page);
      try {
        const ops = await sheet.getOperatorList();
        const images = new Set<number>([
          pdf.OPS.paintImageXObject,
          pdf.OPS.paintInlineImageXObject,
          pdf.OPS.paintImageMaskXObject,
          pdf.OPS.paintImageXObjectRepeat,
          pdf.OPS.paintInlineImageXObjectGroup,
        ]);
        return ops.fnArray.some((id: number) => images.has(id));
      } finally {
        sheet.cleanup();
      }
    },
    textPage: (page: number) => readPage(page),
    render: (canvas: HTMLCanvasElement, page: number) => readPage(page, canvas),
  };
}
export type Reader = Awaited<ReturnType<typeof openFile>>;
export function extract(mark: Mark) {
  const e = observe(mark);
  if (mark.kind.startsWith("cad:"))
    for (const f of e.field_evidence) {
      f.origin = "cad";
      f.region_id = mark.kind;
    }
  orientOpening(e);
  return e;
}
export function titleBlock(marks: Mark[]) {
  const result: Partial<Analysis["drawing"]> = {};
  const ambiguous = new Set<keyof Analysis["drawing"]>();
  for (const m of marks) {
    const before = { ...result };
    const title = m.text
      .trim()
      .replace(
        /^(?:(?:all )?dimensions? (?:are )?in|(?:جميع )?الأبعاد (?:بوحدة|بالـ?))\s*/iu,
        "Units: ",
      );
    const match = title.match(
      /^(sheet(?:\s+(?:no\.?|number))?|drawing\s+(?:no\.?|number)|رقم اللوحة|لوحة|revision|rev|إصدار|floor(?: level)?|storey|طابق|الطابق|الدور|scale|مقياس|مقياس الرسم|(?:drawing |dimension )?units?|الوحدة|وحدة|وحدة الأبعاد|drawing type|discipline|التخصص|نوع اللوحة|type|نوع)\s*[:=]\s*(.+)$/i,
    );
    if (!match) continue;
    const [, key, value] = match;
    if (/sheet|^drawing (?:no|number)|^(?:رقم )?لوحة|رقم اللوحة/i.test(key!))
      result.sheet_number = value!;
    else if (/rev|إصدار/i.test(key!)) result.revision = value!;
    else if (/floor|storey|طابق|الدور/i.test(key!)) result.floor_level = value!;
    else if (/scale|مقياس/i.test(key!)) result.scale = value!;
    else if (/type|نوع|discipline|التخصص/i.test(key!))
      result.drawing_type = value!;
    else {
      const units: Record<
        string,
        NonNullable<Analysis["drawing"]["original_unit"]>
      > = {
        millimeters: "mm",
        millimetres: "mm",
        meters: "m",
        metres: "m",
        متر: "m",
        مليمتر: "mm",
        mm: "mm",
        cm: "cm",
        m: "m",
        ft: "ft",
        in: "in",
        مم: "mm",
        ملم: "mm",
        سم: "cm",
        م: "m",
      };
      const u = units[value!.trim().toLowerCase()];
      if (typeof u === "string") result.original_unit = u;
    }
    for (const k of Object.keys(before) as (keyof Analysis["drawing"])[])
      if (before[k] !== result[k]) ambiguous.add(k);
  }
  for (const k of ambiguous) delete result[k];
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
