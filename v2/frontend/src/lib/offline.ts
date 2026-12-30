/** Field work saved on the device (IndexedDB) until the server confirms it. */
import { useEffect, useState } from "react";
import { api, ApiError, currentUser } from "../kit/api";

export interface Op {
  id: string;
  type: "farmer.create" | "farmer.update" | "case.create";
  target?: string;
  data: any;
  label: string;
  user: string;
  at: number;
  problem?: string;
}

const open = (): Promise<IDBDatabase> =>
  new Promise((ok, no) => {
    const r = indexedDB.open("agriconnect", 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("queue", { keyPath: "id" });
      r.result.createObjectStore("cache");
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, no) => {
      const t = db.transaction(store, mode);
      const r = fn(t.objectStore(store));
      t.oncomplete = () => ok(r.result);
      t.onerror = () => no(t.error);
    });
  } finally {
    db.close();
  }
}
const changed = new EventTarget();
const ping = () => changed.dispatchEvent(new Event("x"));
export const uid = () =>
  crypto.randomUUID?.().replaceAll("-", "") ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

export async function pending(): Promise<Op[]> {
  const me = currentUser()?.id;
  return (await tx<Op[]>("queue", "readonly", (s) => s.getAll())).filter((o) => o.user === me).sort((a, b) => a.at - b.at);
}
export async function enqueue(op: Pick<Op, "type" | "target" | "data" | "label"> & { id?: string }) {
  const full: Op = { ...op, id: op.id ?? uid(), user: currentUser()!.id, at: Date.now() };
  await tx("queue", "readwrite", (s) => s.put(full));
  ping();
  return full;
}
export async function discard(id: string) {
  await tx("queue", "readwrite", (s) => s.delete(id));
  ping();
}

let running = false;
export async function syncNow(): Promise<{ applied: number; problems: number } | null> {
  if (running || !currentUser()) return null;
  running = true;
  try {
    let applied = 0,
      problems = 0;
    const all = await pending();
    for (let i = 0; i < all.length; i += 50) {
      const batch = all.slice(i, i + 50);
      const { results } = await api("/sync", "POST", { ops: batch.map(({ id, type, target, data }) => ({ id, type, target, data })) });
      for (const r of results) {
        if (r.status === "applied") {
          await tx("queue", "readwrite", (s) => s.delete(r.id));
          applied++;
        } else {
          const op = batch.find((b) => b.id === r.id);
          if (op) await tx("queue", "readwrite", (s) => s.put({ ...op, problem: r.message }));
          problems++;
        }
      }
    }
    return { applied, problems };
  } finally {
    running = false;
    ping();
  }
}
export function useQueue() {
  const [ops, set] = useState<Op[]>([]);
  useEffect(() => {
    const f = () => {
      pending()
        .then(set)
        .catch(() => {});
    };
    f();
    changed.addEventListener("x", f);
    return () => changed.removeEventListener("x", f);
  }, []);
  return ops;
}
/** Read from the server; fall back to the last copy on this device when there is no signal. */
export async function cached<T>(path: string): Promise<T> {
  const key = `${currentUser()?.id}:${path}`;
  try {
    const d = await api<T>(path);
    tx("cache", "readwrite", (s) => s.put(d, key)).catch(() => {});
    return d;
  } catch (e) {
    if ((e as ApiError).status === 0) {
      const old = await tx<T | undefined>("cache", "readonly", (s) => s.get(key));
      if (old) return old;
    }
    throw e;
  }
}
/** Farmer lists and NIDs must not stay on a shared phone after sign-out. Unsent work is kept. */
export const clearCache = () => tx("cache", "readwrite", (s) => s.clear()).catch(() => {});
