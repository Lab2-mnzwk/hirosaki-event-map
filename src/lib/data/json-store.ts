import { readStore, writeStore } from "@/lib/store";
import type { DataStore } from "@/lib/data/types";

/**
 * ローカル MVP 用：data/runtime-store.json を丸ごと読み書きする実装。
 * 同一プロセス内の書き込みは直列化する（複数インスタンス・読み取り専用FSでは使えない）。
 */
let queue: Promise<unknown> = Promise.resolve();

/** 同一プロセス内のロック（ローカル開発用。名前 → 期限の epoch ms） */
const jobLocks = new Map<string, number>();

function serialize<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

export const jsonDataStore: DataStore = {
  backend: "json",

  async listPublishedEvents() {
    // 期間の重なり判定は呼び出し側（開催日程単位）で行う
    const { events, organizers } = readStore();
    const active = new Set(organizers.filter(o => o.status === "active").map(o => o.id));
    return events.filter(e => e.publishStatus === "published" && (!e.organizerId || active.has(e.organizerId)));
  },

  async listVenues() {
    return readStore().venues;
  },

  insertEvent(event) {
    return serialize(async () => {
      const store = readStore();
      store.events.unshift(event);
      writeStore(store);
    });
  },

  insertOrganizer(organizer) {
    return serialize(async () => {
      const store = readStore();
      const username = organizer.igUsername?.toLowerCase();
      if (username && store.organizers.some((o) => o.igUsername?.toLowerCase() === username)) {
        return "duplicate_ig_username" as const;
      }
      store.organizers.unshift(organizer);
      writeStore(store);
      return "inserted" as const;
    });
  },

  async snapshot() {
    return readStore();
  },

  transact(fn) {
    return serialize(async () => {
      const store = readStore();
      const before = JSON.stringify(store);
      const result = await fn(store);
      if (JSON.stringify(store) !== before) writeStore(store);
      return result;
    });
  },

  async withJobLock(name, ttlMs, fn) {
    const now = Date.now();
    const lockedUntil = jobLocks.get(name);
    if (lockedUntil !== undefined && lockedUntil > now) return { acquired: false };
    const myUntil = now + ttlMs;
    jobLocks.set(name, myUntil);
    try {
      return { acquired: true, value: await fn() };
    } finally {
      if (jobLocks.get(name) === myUntil) jobLocks.delete(name);
    }
  },
};
