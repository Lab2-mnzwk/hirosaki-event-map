import type { RuntimeStoreData } from "@/types/domain";
import type { DataBackend, DataStore } from "@/lib/data/types";
import { jsonDataStore } from "@/lib/data/json-store";
import { supabaseDataStore } from "@/lib/data/supabase-store";

export type { DataStore, DataBackend, JobLockResult, PublishedEventQuery } from "@/lib/data/types";

/**
 * 永続化先の選択。DATA_BACKEND=json（既定・ローカルMVP）| supabase（本番）。
 * 自動判定はしない：.env.local に Supabase キーを入れただけでローカル開発が本番DBへ書き込む事故を防ぐため。
 */
export function resolveDataBackend(): DataBackend {
  const raw = (process.env.DATA_BACKEND ?? "json").trim().toLowerCase();
  if (raw === "json" || raw === "supabase") return raw;
  throw new Error(`DATA_BACKEND の値が不正です（json または supabase）: ${process.env.DATA_BACKEND}`);
}

export function getDataStore(): DataStore {
  return resolveDataBackend() === "supabase" ? supabaseDataStore : jsonDataStore;
}

/**
 * 公的サイト巡回・IG巡回（/api/cron/pipeline と /api/admin/crawl-official）で共有するロック。
 * 両方とも同じサイト群へアクセスするため、どちらか1本だけを同時に実行する。
 * 期限は関数の上限（maxDuration 60秒）より長くし、解放漏れがあっても2分で自動解除される。
 */
export const CRAWL_JOB_LOCK = "crawl_pipeline";
export const CRAWL_JOB_LOCK_TTL_MS = 120_000;
export const CRAWL_BUSY_MESSAGE = "巡回または更新処理が実行中です。完了まで1〜2分待ってから再実行してください。";

// 巡回と同じロックの取得後にスナップショットを読む。停止と公開・取込を直列化する。
export function withPublicationLock<T>(fn: (store: RuntimeStoreData) => Promise<T> | T, onlyOrganizerId?: string) {
  const db = getDataStore();
  return db.withJobLock(CRAWL_JOB_LOCK, CRAWL_JOB_LOCK_TTL_MS, () => db.transact(fn, onlyOrganizerId));
}
