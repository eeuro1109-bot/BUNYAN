import type { Journal } from "./validation/gate.ts";
import { snapshot, prune, type Spatial } from "./spatial/model.ts";
import { validate, type Analysis } from "./schema.ts";
import { boq, drawingId, type BOQEntry } from "../boq/store.ts";
const project = boq.projectId,
  scope = "bunyan.analysis:" + encodeURIComponent(boq.storageScope) + ":";
export const activeKey = scope + "active";
export const notesKey = (id: string) => scope + "notes:" + id;
export const signalKey = scope + "revision";
export type Session = {
  id: string;
  project: string;
  created: string;
  name: string;
};
export type RecordSet = {
  validation?: Journal;
  data: Analysis;
  pages: number;
  version: number;
  at: string;
  event: string;
  session: string;
  project: string;
  hash: string;
  edition: number;
};
type Removal = {
  id: string;
  files: string[];
  session: string;
  remove: boolean;
  project: string;
  clear: boolean;
};
function db() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(
      "bunyan.drawings.v1" +
        (boq.storageScope === "workspace"
          ? ""
          : ":" + encodeURIComponent(boq.storageScope)),
      3,
    );
    req.onupgradeneeded = (event) => {
      for (const store of [
        "files",
        "latest",
        "versions",
        "sessions",
        "pending",
        "regions",
      ])
        if (!req.result.objectStoreNames.contains(store))
          req.result.createObjectStore(store);
      if (event.oldVersion >= 2) return;
      // Pre-session archives remain accessible without silently merging unrelated files.
      const c = req.transaction!.objectStore("latest").openCursor();
      c.onsuccess = () => {
        const cursor = c.result;
        if (!cursor) return;
        const row = cursor.value,
          id = row.data.drawing.id;
        req.transaction!.objectStore("sessions").put(
          {
            id,
            project: "workspace",
            created: row.at,
            name: row.data.drawing.file_name,
          },
          id,
        );
        cursor.continue();
      };
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}
async function write(stores: string[], fn: (tx: IDBTransaction) => void) {
  const conn = await db();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = conn.transaction(stores, "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? Error("Stale archive"));
      try {
        fn(tx);
      } catch (err) {
        tx.abort();
        reject(err);
      }
    });
  } finally {
    conn.close();
  }
}
async function read<T>(store: string, key?: IDBValidKey) {
  const conn = await db();
  try {
    return await new Promise<T>((resolve, reject) => {
      const s = conn.transaction(store).objectStore(store),
        q = key ? s.get(key) : s.getAll();
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    });
  } finally {
    conn.close();
  }
}
const notify = () => localStorage.setItem(signalKey, crypto.randomUUID());
export const fileFor = (id: string) => read<File>("files", id);
export async function fingerprint(file: File) {
  if (!file.size || file.size > 30 * 1024 ** 2) throw Error("30 MB");
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
    ),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
}
export async function sessions() {
  await reconcile();
  return (await read<Session[]>("sessions"))
    .filter((x) => x.project === project)
    .sort((a, b) => b.created.localeCompare(a.created));
}
export async function startSession(name: string) {
  const s = {
    id: crypto.randomUUID(),
    name,
    project,
    created: new Date().toISOString(),
  };
  await write(["sessions"], (tx) => tx.objectStore("sessions").add(s, s.id));
  localStorage.setItem(activeKey, s.id);
  notify();
  return s;
}
export async function records(history = false) {
  const rows = await read<RecordSet[]>(history ? "versions" : "latest");
  return rows
    .filter((r) => (r.project ?? "workspace") === project)
    .map((r) => {
      const data = validate(r.data, r.pages),
        session = r.session ?? data.drawing.id;
      data.session_id = session;
      return { ...r, project, session, data, edition: r.edition ?? 1 };
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}
type PendingPost = {
  id: string;
  project: string;
  session: string;
  item: BOQEntry;
};
async function reconcile() {
  for (const action of await read<(Removal | PendingPost)[]>("pending")) {
    if (action.project !== project) continue;
    if ("item" in action) {
      boq.refreshStorage();
      const existing = boq.getBOQItems().find((r) => r.id === action.item.id);
      if (existing) {
        if (
          drawingId(existing) !== drawingId(action.item) ||
          existing.elementId !== action.item.elementId
        )
          throw Error("Receipt mismatch");
      } else boq.addBOQItem(action.item);
    } else {
      boq.detachDrawings(action.files, action.remove, action.session);
      if (action.clear) localStorage.removeItem(notesKey(action.session));
    }
    await write(["pending"], (tx) =>
      tx.objectStore("pending").delete(action.id),
    );
  }
}
export async function persist(
  session: string,
  entry: RecordSet | null,
  file?: File,
  drop: RecordSet[] = [],
  remove = false,
  clear = false,
  signal?: AbortSignal,
) {
  if (drop.length) await reconcile();
  const files = drop.map((r) => r.data.drawing.id);
  if (
    !session ||
    drop.some((r) => r.session !== session || r.project !== project)
  )
    throw Error("Scope");
  const task: Removal = {
    id: crypto.randomUUID(),
    files,
    session,
    remove,
    project,
    clear,
  };
  await write(
    ["latest", "versions", "files", "pending", "sessions", "regions"],
    (tx) => {
      signal?.throwIfAborted();
      signal?.addEventListener(
        "abort",
        () => {
          try {
            tx.abort();
          } catch {}
        },
        { once: true },
      );
      const latest = tx.objectStore("latest"),
        versions = tx.objectStore("versions"),
        blobs = tx.objectStore("files");
      const check = tx.objectStore("sessions").get(session);
      check.onsuccess = () => {
        if (check.result?.project !== project) {
          tx.abort();
          return;
        }
        if (
          clear ||
          drop.some((x) => x.data.drawing.file_name === check.result.name)
        )
          tx.objectStore("sessions").put(
            {
              ...check.result,
              name: entry?.data.drawing.file_name ?? "BUNYAN",
            },
            session,
          );
      };
      if (clear) {
        const list = latest.getAll();
        list.onsuccess = () => {
          if (
            list.result.some(
              (r) =>
                (r.session ?? r.data.drawing.id) === session &&
                !files.includes(r.data.drawing.id),
            )
          )
            tx.abort();
        };
      }
      if (clear || files.length) {
        const store = tx.objectStore("regions"),
          key = spatialKey(session);
        if (clear) store.delete(key);
        else {
          const q = store.get(key);
          q.onsuccess = () => {
            const parsed = snapshot.safeParse(q.result);
            if (parsed.success) {
              prune(parsed.data, files);
              store.put(parsed.data, key);
            }
          };
        }
      }
      for (const row of drop) {
        const id = row.data.drawing.id,
          prior = latest.get(id);
        prior.onsuccess = () => {
          if (prior.result?.version !== row.version) tx.abort();
        };
        tx.objectStore("regions").delete(
          IDBKeyRange.bound([project, id], [project, id, []]),
        );
        latest.delete(id);
        blobs.delete(id);
        versions.delete(
          IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]),
        );
      }
      if (clear || files.length) tx.objectStore("pending").add(task, task.id);
      if (entry) {
        const id = entry.data.drawing.id;
        if (file) blobs.add(file, id);
        else {
          const previous = latest.get(id);
          previous.onsuccess = () => {
            const r = previous.result;
            if (
              !r ||
              r.version !== entry.version - 1 ||
              (r.session ?? id) !== session
            )
              tx.abort();
          };
        }
        // Approval and posting do not move anchors or change drawing evidence.
        if (!file && /^(Approved|BOQ|BOQ queued) · /u.test(entry.event)) {
          const store = tx.objectStore("regions"),
            key = spatialKey(session),
            q = store.get(key);
          q.onsuccess = () => {
            const saved = q.result as Spatial | undefined;
            const f = saved?.files.find((x) => x.id === id);
            if (saved && f && f.version === entry.version - 1) {
              f.version = entry.version;
              store.put(saved, key);
            }
          };
        }
        // Commit receipt and delivery intent together. Reconcile is idempotent after reload.
        for (const audit of Object.values(entry.validation ?? {})) {
          const item = audit.mirror;
          if (!item) continue;
          if (
            item.id !== audit.receipt?.id ||
            drawingId(item) !== id ||
            audit.receipt.session !== session
          )
            throw Error("Scope");
          tx.objectStore("pending").put(
            { project, session, id: item.id, item } satisfies PendingPost,
            item.id,
          );
          delete audit.mirror;
        }
        latest.put(entry, id);
        versions.add(entry, [id, entry.version]);
      }
    },
  );
  await reconcile();
  notify();
}
export async function save(
  data: Analysis,
  pages: number,
  event: string,
  prior: RecordSet,
  signal?: AbortSignal,
  validation?: Journal,
) {
  const record = {
    ...prior,
    validation: { ...prior.validation, ...validation },
    data: validate(data, pages),
    pages,
    event,
    version: prior.version + 1,
    at: new Date().toISOString(),
  };
  await persist(prior.session, record, undefined, [], false, false, signal);
  return record;
}

export function regionCache(row: RecordSet, signal: AbortSignal) {
  const key = (id: string) => [
    project,
    row.data.drawing.id,
    row.session,
    row.hash,
    row.edition,
    id,
  ];
  return {
    async get<T = Analysis>(id: string, parse?: (data: unknown) => T) {
      if (!row.hash) return;
      try {
        const result = await read<unknown>("regions", key(id));
        if (result)
          return parse ? parse(result) : (validate(result, row.pages) as T);
      } catch {
        return;
      }
    },
    async put(
      id: string,
      value:
        | Analysis
        | import("./schema.ts").OCRWord[]
        | import("./vector/model.ts").VectorPage,
    ) {
      if (!row.hash) return;
      await write(["latest", "regions"], (tx) => {
        const q = tx.objectStore("latest").get(row.data.drawing.id);
        q.onsuccess = () => {
          const current = q.result;
          if (
            signal.aborted ||
            current?.project !== project ||
            current.session !== row.session ||
            current.hash !== row.hash ||
            current.version !== row.version
          ) {
            tx.abort();
            return;
          }
          tx.objectStore("regions").put(value, key(id));
        };
      });
    },
  };
}

const spatialKey = (session: string) => [project, "spatial-v1", session];
export async function spatialFor(session: string) {
  const value = await read<unknown>("regions", spatialKey(session));
  if (value === undefined) return;
  const s = snapshot.parse(value);
  if (s.project !== project || s.session !== session) throw Error("Scope");
  return s;
}
export async function saveSpatial(s: Spatial, previous?: string) {
  if (s.project !== project || !s.files.length) throw Error("Scope");
  const value = snapshot.parse(s);
  await write(["latest", "regions"], (tx) => {
    const store = tx.objectStore("regions"),
      key = spatialKey(s.session),
      q = store.get(key);
    q.onsuccess = () => {
      if (q.result?.revision !== previous) tx.abort();
      else store.put(value, key);
    };
    for (const file of s.files) {
      const f = tx.objectStore("latest").get(file.id);
      f.onsuccess = () => {
        if (
          f.result?.project !== project ||
          f.result.session !== s.session ||
          file.version !== f.result.version
        )
          tx.abort();
      };
    }
  });
  notify();
}

// Read only revision metadata for one selected file, newest first.
export async function changes(row: RecordSet, limit: number) {
  if (row.project !== project) throw Error("Scope");
  const conn = await db();
  try {
    const file = row.data.drawing.id;
    const log: Pick<RecordSet, "at" | "event" | "version" | "edition">[] = [];
    await new Promise<void>((resolve, reject) => {
      const q = conn
        .transaction("versions")
        .objectStore("versions")
        .openCursor(
          IDBKeyRange.bound([file, 0], [file, row.version], false, true),
          "prev",
        );
      q.onerror = () => reject(q.error);
      q.onsuccess = () => {
        const c = q.result;
        if (!c || log.length >= limit) {
          resolve();
          return;
        }
        const v: RecordSet = c.value;
        if (
          (v.project ?? "workspace") === project &&
          (v.session ?? file) === row.session &&
          v.data.drawing.id === file
        )
          log.push({
            at: v.at,
            event: v.event,
            version: v.version,
            edition: v.edition ?? 1,
          });
        c.continue();
      };
    });
    return log;
  } finally {
    conn.close();
  }
}
