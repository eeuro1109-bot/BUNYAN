export function dimensions(width: number, height: number) {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    Math.max(width, height) > 40000 ||
    width * height > 4e7
  )
    throw Error("40 MP");
  return { width, height };
}
export async function checkRaster(file: File, png: boolean) {
  const v = new DataView(
    await file.slice(0, png ? 24 : 1024 ** 2).arrayBuffer(),
  );
  if (png) return dimensions(v.getUint32(16), v.getUint32(20));
  for (let i = 2; i + 9 < v.byteLength;) {
    if (v.getUint8(i++) !== 255) break;
    while (v.getUint8(i) === 255) i++;
    const tag = v.getUint8(i++),
      n = v.getUint16(i);
    if (n < 2) break;
    if (
      [
        192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207,
      ].includes(tag)
    )
      return dimensions(v.getUint16(i + 5), v.getUint16(i + 3));
    i += n;
  }
  throw Error("JPEG");
}
export async function tiffSource(file: File) {
  const v = new DataView(await file.arrayBuffer()),
    le = v.getUint8(0) === 73;
  const u16 = (i: number) => v.getUint16(i, le),
    u32 = (i: number) => v.getUint32(i, le);
  const sizes: ReturnType<typeof dimensions>[] = [];
  const seen = new Set<number>();
  let entries = 0;
  for (let pos = u32(4); pos;) {
    if (seen.has(pos) || sizes.length >= 300) throw Error("TIFF");
    seen.add(pos);
    const n = u16(pos);
    entries += n;
    if (entries > 30000) throw Error("TIFF");
    const tags = new Map<number, number>();
    for (let j = 0; j < n; j++) {
      const k = pos + 2 + 12 * j,
        tag = u16(k),
        count = u32(k + 4);
      if (
        count > 1e6 ||
        (tag === 258 && count > 4) ||
        [330, 34665, 34853, 40965].includes(tag)
      )
        throw Error("TIFF");
      if (count === 1)
        tags.set(tag, u16(k + 2) === 3 ? u16(k + 8) : u32(k + 8));
    }
    const size = dimensions(tags.get(256)!, tags.get(257)!);
    if (
      (tags.get(277) ?? 1) > 4 ||
      (tags.get(258) ?? 1) > 16 ||
      ![1, 3, 4, 5, 8, 32773].includes(tags.get(259) ?? 1)
    )
      throw Error("TIFF");
    sizes.push(size);
    pos += 2 + 12 * n;
    pos = u32(pos);
  }
  if (!sizes.length) throw Error("TIFF");
  let last: ImageBitmap | undefined,
    index = 0,
    closed = false;
  const active = new Set<() => void>();
  async function fetchPage(page: number, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (closed) throw Error("TIFF");
    if (last && index === page) return last;
    return new Promise<ImageBitmap>((resolve, reject) => {
      const worker = new Worker(new URL("./tiff.worker.ts", import.meta.url), {
        type: "module",
      });
      function finish() {
        clearTimeout(timer);
        active.delete(cancel);
        signal?.removeEventListener("abort", cancel);
        worker.terminate();
      }
      function cancel() {
        finish();
        reject(signal?.reason ?? Error("TIFF"));
      }
      const timer = setTimeout(cancel, 30000);
      active.add(cancel);
      signal?.addEventListener("abort", cancel, { once: true });
      worker.onerror = cancel;
      worker.onmessage = ({ data }) => {
        if (!(data instanceof ImageBitmap)) return cancel();
        finish();
        last?.close();
        last = data;
        index = page;
        resolve(data);
      };
      worker.postMessage({ file, page });
    });
  }
  return {
    sizes,
    fetchPage,
    close() {
      closed = true;
      for (const stop of active) stop();
      last?.close();
    },
  };
}
