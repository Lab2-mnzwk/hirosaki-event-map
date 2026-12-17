import crypto from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { RuntimeStoreData, Venue } from "@/types/domain";
import type { DataStore } from "@/lib/data/types";
import { SEED_VENUES } from "@/data/venues";
import { SEED_OFFICIAL_SOURCES } from "@/data/official-sources";
import {
  computeStoreChanges,
  cronRunFromRow,
  eventFromRow,
  eventToRow,
  isEmptyChanges,
  occurrenceToRow,
  officialSourceFromRow,
  officialSourceToRow,
  organizerFromRow,
  organizerToRow,
  venueFromRow,
  venueToRow,
  type Row,
  type StoreChanges,
} from "@/lib/data/supabase-mapping";

/**
 * Supabase（PostgreSQL）実装。サーバー専用（service_role キーで RLS をバイパスする）。
 * ブラウザへ露出する anon キーは使わない。書き込みはすべて RPC apply_store_changes 経由（1トランザクション）。
 */

/** snapshot() に含めるイベント：終了からこの日数以内（古い開催済みはパイプライン処理に不要） */
const SNAPSHOT_EVENT_WINDOW_DAYS = 30;
const PAGE_SIZE = 1000;
const EVENT_SELECT = "*, event_occurrences(*)";

let cachedClient: SupabaseClient | null = null;

function getClient(): SupabaseClient {
  if (cachedClient) return cachedClient;
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error(
      "DATA_BACKEND=supabase ですが SUPABASE_URL（または NEXT_PUBLIC_SUPABASE_URL）/ SUPABASE_SERVICE_ROLE_KEY が未設定です。"
    );
  }
  cachedClient = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedClient;
}

/** Supabase のエラーを、コード（23505 等）を保ったまま例外化する */
class SupabaseStoreError extends Error {
  readonly code: string | undefined;

  constructor(context: string, error: { message: string; code?: string }) {
    super(`Supabase ${context}: ${error.message}`);
    this.name = "SupabaseStoreError";
    this.code = error.code;
  }
}

type PageResult = PromiseLike<{ data: Row[] | null; error: { message: string; code?: string } | null }>;

/** PostgREST の1回あたり上限（既定1000行）を超えて全件取得する */
async function fetchAllRows(context: string, buildPage: (from: number, to: number) => PageResult): Promise<Row[]> {
  const all: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await buildPage(from, from + PAGE_SIZE - 1);
    if (error) throw new SupabaseStoreError(context, error);
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < PAGE_SIZE) return all;
  }
}

async function applyChanges(changes: StoreChanges): Promise<void> {
  if (isEmptyChanges(changes)) return;
  const { error } = await getClient().rpc("apply_store_changes", { changes });
  if (error) throw new SupabaseStoreError("apply_store_changes", error);
}

/**
 * コード側のシード会場・公的情報源のうち DB に無いものを追加する（既存行は変更しない）。
 * 新しい会場や巡回先をコードに追加しても、マイグレーションなしで本番に反映される。
 */
async function ensureMasterData(venues: Venue[], sourceIds: Set<string>): Promise<{ addedVenues: Venue[]; addedSourceIds: string[] }> {
  const venueIds = new Set(venues.map((v) => v.id));
  const missingVenues = SEED_VENUES.filter((v) => !venueIds.has(v.id));
  const missingSources = SEED_OFFICIAL_SOURCES.filter((s) => !sourceIds.has(s.id));
  if (missingVenues.length === 0 && missingSources.length === 0) return { addedVenues: [], addedSourceIds: [] };
  await applyChanges({
    inserts: {
      ...(missingVenues.length > 0 ? { venues: missingVenues.map(venueToRow) } : {}),
      ...(missingSources.length > 0 ? { official_sources: missingSources.map(officialSourceToRow) } : {}),
    },
    patches: {},
    occurrences: [],
  });
  return { addedVenues: missingVenues, addedSourceIds: missingSources.map((s) => s.id) };
}

async function loadVenues(): Promise<Venue[]> {
  const rows = await fetchAllRows("venues", (from, to) =>
    getClient().from("venues").select("*").order("id").range(from, to)
  );
  return rows.map(venueFromRow);
}

async function loadSnapshot(onlyOrganizerId?: string): Promise<RuntimeStoreData> {
  const client = getClient();
  const windowStartIso = new Date(Date.now() - SNAPSHOT_EVENT_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();

  const [venues, sourceRows, organizerRows, eventRows, cronRes] = await Promise.all([
    loadVenues(),
    fetchAllRows("official_sources", (from, to) =>
      client.from("official_sources").select("*").order("id").range(from, to)
    ),
    fetchAllRows("organizers", (from, to) =>
      client.from("organizers").select("*").order("created_at", { ascending: false }).range(from, to)
    ),
    fetchAllRows("events", (from, to) => {
      const query = client.from("events").select(EVENT_SELECT);
      // 主催者の停止時は過去分も直接読取の対象外にするため、当該主催者の全期間を読む。
      const scoped = onlyOrganizerId
        ? query.eq("organizer_id", onlyOrganizerId)
        : query.or(`window_end_at.gte.${windowStartIso},window_end_at.is.null`);
      return scoped.order("created_at", { ascending: false }).order("id").range(from, to);
    }),
    client.from("cron_runs").select("*").order("started_at", { ascending: false }).limit(20),
  ]);
  if (cronRes.error) throw new SupabaseStoreError("cron_runs", cronRes.error);

  const officialSources = sourceRows.map(officialSourceFromRow);
  const { addedVenues, addedSourceIds } = await ensureMasterData(
    venues,
    new Set(officialSources.map((s) => s.id))
  );
  const addedSourceSet = new Set(addedSourceIds);

  return {
    venues: [...venues, ...addedVenues.map((v) => structuredClone(v))],
    officialSources: [
      ...officialSources,
      ...SEED_OFFICIAL_SOURCES.filter((s) => addedSourceSet.has(s.id)).map((s) => structuredClone(s)),
    ],
    organizers: organizerRows.map(organizerFromRow),
    events: eventRows.map(eventFromRow),
    cronRuns: (cronRes.data ?? []).map((r) => cronRunFromRow(r as Row)),
  };
}

/** ilike のワイルドカード（% _ \）をエスケープ。IGユーザー名は "_" を含むため必須 */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export const supabaseDataStore: DataStore = {
  backend: "supabase",

  async listPublishedEvents({ fromIso, toIso }) {
    const client = getClient();
    const rows = await fetchAllRows("events(published)", (from, to) => {
      let query = client.from("events").select("*, event_occurrences(*), organizers(status)").eq("publish_status", "published");
      if (toIso) query = query.lte("first_start_at", toIso);
      if (fromIso) query = query.gte("window_end_at", fromIso);
      return query.order("first_start_at").order("id").range(from, to);
    });
    return rows.filter(row => !row.organizer_id || (row.organizers as { status?: string } | null)?.status === "active").map(eventFromRow);
  },

  async listVenues() {
    const venues = await loadVenues();
    if (venues.length === 0) {
      const { addedVenues } = await ensureMasterData(venues, new Set(SEED_OFFICIAL_SOURCES.map((s) => s.id)));
      return addedVenues;
    }
    return venues;
  },

  async insertEvent(event) {
    await applyChanges({
      inserts: { events: [eventToRow(event)] },
      patches: {},
      occurrences: [{ event_id: event.id, rows: event.occurrences.map((o) => occurrenceToRow(event.id, o)) }],
    });
  },

  async insertOrganizer(organizer) {
    if (organizer.igUsername) {
      const { data, error } = await getClient()
        .from("organizers")
        .select("id")
        .ilike("ig_username", escapeLike(organizer.igUsername))
        .limit(1);
      if (error) throw new SupabaseStoreError("organizers(lookup)", error);
      if (data && data.length > 0) return "duplicate_ig_username";
    }
    try {
      await applyChanges({ inserts: { organizers: [organizerToRow(organizer)] }, patches: {}, occurrences: [] });
      return "inserted";
    } catch (err) {
      // 同時登録で一意制約（ig_username）に当たった場合
      if (err instanceof SupabaseStoreError && err.code === "23505") return "duplicate_ig_username";
      throw err;
    }
  },

  async snapshot() {
    return loadSnapshot();
  },

  async transact(fn, onlyOrganizerId) {
    const before = await loadSnapshot(onlyOrganizerId);
    const working = structuredClone(before);
    const result = await fn(working);
    await applyChanges(computeStoreChanges(before, working));
    return result;
  },

  async withJobLock(name, ttlMs, fn) {
    const client = getClient();
    const holder = crypto.randomUUID();
    const { data, error } = await client.rpc("try_acquire_job_lock", {
      p_name: name,
      p_holder: holder,
      p_ttl_seconds: Math.max(1, Math.ceil(ttlMs / 1000)),
    });
    // 0006 未適用などでロックを確認できない場合は、巡回を重ねて走らせないよう実行しない（fail-closed）
    if (error) throw new SupabaseStoreError("try_acquire_job_lock（0006_job_locks 未適用の可能性）", error);
    if (data !== true) return { acquired: false };
    try {
      return { acquired: true, value: await fn() };
    } finally {
      const { error: releaseError } = await client.rpc("release_job_lock", { p_name: name, p_holder: holder });
      // 解放に失敗しても期限で自動解除されるため、ログのみ
      if (releaseError) console.error("[job-lock] release_job_lock 失敗（期限切れで自動解除されます）:", releaseError.message);
    }
  },
};
