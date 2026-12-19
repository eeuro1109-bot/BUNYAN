import type { Worker } from "tesseract.js";
export type Token = {
  raw: string | null;
  confidence: number | null;
  line: number;
  direction: "rtl" | "ltr";
  x0: number;
  y0: number;
  x1: number;
  y1: number;
};
export interface OCRProvider {
  readonly id: string;
  readonly local: boolean;
  start(signal: AbortSignal): Promise<void>;
  read(image: HTMLCanvasElement, signal: AbortSignal): Promise<Token[]>;
  close(): void;
}

// No general URL or file input. Only the caller's in-memory crop reaches the worker.
export class LocalOCR implements OCRProvider {
  readonly id = "tesseract-7.0.0-ara-eng-int-1";
  readonly local = true;
  private worker?: Worker | undefined;
  close() {
    void this.worker?.terminate();
    this.worker = undefined;
  }
  private async bounded<T>(task: Promise<T>, signal: AbortSignal) {
    const stop = AbortSignal.any([signal, AbortSignal.timeout(90000)]);
    let cancel = () => {};
    try {
      return await Promise.race([
        task,
        new Promise<never>((_, reject) => {
          cancel = () => {
            this.close();
            reject(stop.reason);
          };
          if (stop.aborted) cancel();
          else stop.addEventListener("abort", cancel, { once: true });
        }),
      ]);
    } finally {
      stop.removeEventListener("abort", cancel);
    }
  }
  async start(signal: AbortSignal) {
    signal.throwIfAborted();
    const { createWorker, OEM, PSM } = await import("tesseract.js");
    const base = new URL(import.meta.env.BASE_URL + "ocr/", location.origin)
      .href;
    const pending = createWorker(["ara", "eng"], OEM.LSTM_ONLY, {
      workerPath: base + "worker.js",
      workerBlobURL: false,
      corePath: base + "core.js",
      langPath: base.slice(0, -1),
      cacheMethod: "none",
      gzip: true,
      logger: () => {},
      errorHandler: () => {},
    });
    try {
      this.worker = await this.bounded(pending, signal);
      await this.bounded(
        this.worker.setParameters({
          tessedit_pageseg_mode: PSM.SPARSE_TEXT,
          user_defined_dpi: "300",
          preserve_interword_spaces: "1",
        }),
        signal,
      );
    } catch (error) {
      void pending.then((w) => w.terminate()).catch(() => {});
      throw error;
    }
  }
  async read(image: HTMLCanvasElement, signal: AbortSignal) {
    signal.throwIfAborted();
    if (!this.worker) throw Error("OCR offline");
    const { data } = await this.bounded(
      this.worker.recognize(image, {}, { blocks: true, text: true }),
      signal,
    );
    const tokens: Token[] = [];
    let line = 0;
    for (const block of data.blocks ?? [])
      for (const p of block.paragraphs)
        for (const l of p.lines) {
          line++;
          for (const w of l.words) {
            if (tokens.length >= 15000) throw Error("OCR limit");
            tokens.push({
              ...w.bbox,
              line,
              raw: w.text.trim() ? w.text : null,
              direction: /[ء-ي]/u.test(w.text) ? "rtl" : "ltr",
              confidence:
                Number.isFinite(w.confidence) &&
                w.confidence >= 0 &&
                w.confidence <= 100
                  ? w.confidence / 100
                  : null,
            });
          }
        }
    return tokens;
  }
}
