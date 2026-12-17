import type { DataBackend, DataStore } from "@/lib/data/types";
import { jsonDataStore } from "@/lib/data/json-store";
import { supabaseDataStore } from "@/lib/data/supabase-store";

export type { DataStore, DataBackend, PublishedEventQuery } from "@/lib/data/types";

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
