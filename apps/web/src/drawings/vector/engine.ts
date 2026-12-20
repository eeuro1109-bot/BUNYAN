import { regionCache, type RecordSet } from "../archive.ts";
import type { Reader } from "../reader.ts";
import {
  pageSchema,
  type Profile,
  type Sheet,
  type VectorPage,
} from "./model.ts";

export async function extractPages(
  row: RecordSet,
  reader: Reader,
  only: number | null,
  signal: AbortSignal,
  progress: (page: number) => void,
) {
  if (!reader.vectors || !row.hash || !row.data.drawing.id) throw Error("PDF");
  const next = structuredClone(row.data),
    cache = regionCache(row, signal);
  for (const s of next.sheets ?? []) {
    if (only && s.page !== only) continue;
    progress(s.page);
    const previous = s.vector;
    const profile: Profile = {
      state: "failed",
      key: null,
      count: 0,
      tolerance: previous?.tolerance ?? 0,
      calibrations: previous?.calibrations ?? [],
      reviews: previous?.reviews ?? {},
      comparisons: previous?.comparisons ?? [],
    };
    try {
      signal.throwIfAborted();
      const { raster, partial, ...paths } = await reader.vectors(
        s.page,
        signal,
      );
      const data = pageSchema.parse({
        ...paths,
        source: reader.cad ? "cad-vector" : "pdf-vector",
        project: row.project,
        file: row.data.drawing.id,
        page: s.page,
        sheet: s.id,
      });
      profile.count = data.shapes.length;
      profile.state = partial
        ? "partial"
        : profile.count
          ? "ready"
          : raster
            ? "raster"
            : "empty";
      // Immutable drawing edition and deterministic operator IDs allow a page to be replaced in place.
      const key = "vector-1/" + s.id;
      profile.key = key;
      await cache.put(key, data);
    } catch (e) {
      signal.throwIfAborted();
      profile.key = previous?.key ?? null;
      profile.count = previous?.count ?? 0;
      profile.state =
        e instanceof Error && e.message === "Vector limit" ? "limit" : "failed";
    }
    s.vector = profile;
  }
  signal.throwIfAborted();
  return next;
}
export async function loadPage(
  row: RecordSet,
  s: Sheet,
  signal: AbortSignal,
): Promise<VectorPage | undefined> {
  if (!s.vector?.key) return;
  const data = await regionCache(row, signal).get(s.vector.key, (x) =>
    pageSchema.parse(x),
  );
  signal.throwIfAborted();
  if (
    data &&
    data.project === row.project &&
    data.file === row.data.drawing.id &&
    data.page === s.page &&
    data.sheet === s.id &&
    data.shapes.every((shape) => shape.clips.every((i) => !!data.clips[i]))
  )
    return data;
}
