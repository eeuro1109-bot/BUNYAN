import { validate, type Analysis } from "./schema.ts";
export type RecordSet = {
  data: Analysis;
  pages: number;
  version: number;
  at: string;
  event: string;
};
function db() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("bunyan.drawings.v1", 1);
    req.onupgradeneeded = () => {
      for (const store of ["files", "latest", "versions"])
        req.result.createObjectStore(store);
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}
export async function save(
  data: Analysis,
  pages: number,
  event: string,
  version: number,
  file?: File,
) {
  const record = {
    data: validate(data, pages),
    pages,
    event,
    version: version + 1,
    at: new Date().toISOString(),
  };
  const conn = await db(),
    tx = conn.transaction(["files", "latest", "versions"], "readwrite"),
    id = data.drawing.id;
  return new Promise<RecordSet>((resolve, reject) => {
    tx.oncomplete = () => {
      conn.close();
      resolve(record);
    };
    tx.onabort = () => {
      conn.close();
      reject(tx.error);
    };
    if (file) tx.objectStore("files").add(file, id);
    tx.objectStore("versions").add(record, [id, record.version]);
    tx.objectStore("latest").put(record, id);
  });
}
async function read<T>(store: string, key?: string) {
  const conn = await db(),
    s = conn.transaction(store).objectStore(store);
  return new Promise<T>((resolve, reject) => {
    const q = key ? s.get(key) : s.getAll();
    q.onsuccess = () => {
      conn.close();
      resolve(q.result);
    };
    q.onerror = () => {
      conn.close();
      reject(q.error);
    };
  });
}
export const fileFor = (id: string) => read<File>("files", id);
export async function records(history = false) {
  const rows = await read<RecordSet[]>(history ? "versions" : "latest");
  return rows
    .map((r) => ({ ...r, data: validate(r.data, r.pages) }))
    .sort((a, b) => b.at.localeCompare(a.at));
}
