/**
 * アプリのドメインモデル ⇔ Supabase(PostgreSQL) 行 の変換と、保存差分の計算。
 * ネットワークに依存しない純粋関数のみ（テスト容易性のため supabase-store.ts から分離）。
 */
import type {
  CronRunRecord,
  EventOccurrence,
  EventRecord,
  EventSourceLink,
  OfficialSource,
  Organizer,
  RuntimeStoreData,
  Venue,
} from "@/types/domain";

export type Row = Record<string, unknown>;

export type PatchableTable = "venues" | "official_sources" | "organizers" | "events";
export type InsertableTable = PatchableTable | "cron_runs";

export interface StoreChanges {
  inserts: Partial<Record<InsertableTable, Row[]>>;
  patches: Partial<Record<PatchableTable, Array<{ id: string; set: Row }>>>;
  occurrences: Array<{ event_id: string; rows: Row[] }>;
}

// ---------------------------------------------------------------------------
// 日時の正規化
// ---------------------------------------------------------------------------

/** timestamptz（UTC表記で返る）を、アプリ内の表記「YYYY-MM-DDTHH:mm:ss+09:00」へ揃える */
export function toJstIso(value: string): string;
export function toJstIso(value: string | null): string | null;
export function toJstIso(value: string | null): string | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  if (Number.isNaN(ms)) return value;
  const jst = new Date(ms + 9 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${jst.getUTCFullYear()}-${p(jst.getUTCMonth() + 1)}-${p(jst.getUTCDate())}` +
    `T${p(jst.getUTCHours())}:${p(jst.getUTCMinutes())}:${p(jst.getUTCSeconds())}+09:00`
  );
}

/** 開催日時以外の timestamptz は UTC の ISO 表記へ揃える */
function toUtcIso(value: string): string;
function toUtcIso(value: string | null): string | null;
function toUtcIso(value: string | null): string | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? value : new Date(ms).toISOString();
}

const str = (v: unknown): string => (v == null ? "" : String(v));
const strOrNull = (v: unknown): string | null => (v == null ? null : String(v));
const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v));
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

// ---------------------------------------------------------------------------
// 会場
// ---------------------------------------------------------------------------

export function venueToRow(v: Venue): Row {
  return {
    id: v.id,
    name: v.name,
    normalized_name: v.normalizedName,
    aliases: v.aliases,
    municipality_code: v.municipalityCode,
    address: v.address,
    latitude: v.latitude,
    longitude: v.longitude,
    is_verified: v.isVerified,
  };
}

export function venueFromRow(r: Row): Venue {
  return {
    id: str(r.id),
    name: str(r.name),
    normalizedName: str(r.normalized_name),
    aliases: arr<string>(r.aliases),
    municipalityCode: str(r.municipality_code) as Venue["municipalityCode"],
    address: str(r.address),
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    isVerified: Boolean(r.is_verified),
  };
}

// ---------------------------------------------------------------------------
// 公的情報源
// ---------------------------------------------------------------------------

export function officialSourceToRow(s: OfficialSource): Row {
  return {
    id: s.id,
    name: s.name,
    org_type: s.orgType,
    municipality_code: s.municipalityCode,
    fetch_type: s.fetchType,
    source_url: s.sourceUrl,
    parser_key: s.parserKey,
    attribution_text: s.attributionText,
    license_note: s.licenseNote,
    fetch_interval_h: s.fetchIntervalH,
    is_active: s.isActive,
    last_fetched_at: s.lastFetchedAt,
    consecutive_errors: s.consecutiveErrors,
  };
}

export function officialSourceFromRow(r: Row): OfficialSource {
  return {
    id: str(r.id),
    name: str(r.name),
    orgType: str(r.org_type) as OfficialSource["orgType"],
    municipalityCode: strOrNull(r.municipality_code) as OfficialSource["municipalityCode"],
    fetchType: str(r.fetch_type) as OfficialSource["fetchType"],
    sourceUrl: str(r.source_url),
    parserKey: str(r.parser_key),
    attributionText: str(r.attribution_text),
    licenseNote: str(r.license_note),
    fetchIntervalH: Number(r.fetch_interval_h ?? 24),
    isActive: Boolean(r.is_active),
    lastFetchedAt: toUtcIso(strOrNull(r.last_fetched_at)),
    consecutiveErrors: Number(r.consecutive_errors ?? 0),
  };
}

// ---------------------------------------------------------------------------
// 主催者
// ---------------------------------------------------------------------------

export function organizerToRow(o: Organizer): Row {
  return {
    id: o.id,
    ig_username: o.igUsername,
    ig_user_id: o.igUserId,
    ig_account_type: o.igAccountType,
    ig_collection_mode: o.igCollectionMode,
    optin_hashtags: o.optinHashtags,
    optout_hashtags: o.optoutHashtags,
    display_name: o.displayName,
    genres: o.genres,
    primary_municipalities: o.primaryMunicipalities,
    default_venue_id: o.defaultVenueId,
    consent_version: o.consentVersion,
    consent_image_cache: o.consentImageCache,
    consent_agreed_at: o.consentAgreedAt,
    status: o.status,
    last_fetched_at: o.lastFetchedAt,
    consecutive_errors: o.consecutiveErrors,
  };
}

export function organizerFromRow(r: Row): Organizer {
  return {
    id: str(r.id),
    igUsername: strOrNull(r.ig_username),
    igUserId: strOrNull(r.ig_user_id),
    igAccountType: str(r.ig_account_type) as Organizer["igAccountType"],
    igCollectionMode: str(r.ig_collection_mode) as Organizer["igCollectionMode"],
    optinHashtags: arr<string>(r.optin_hashtags),
    optoutHashtags: arr<string>(r.optout_hashtags),
    displayName: str(r.display_name),
    genres: arr<string>(r.genres),
    primaryMunicipalities: arr<string>(r.primary_municipalities) as Organizer["primaryMunicipalities"],
    defaultVenueId: strOrNull(r.default_venue_id),
    consentVersion: str(r.consent_version),
    consentImageCache: Boolean(r.consent_image_cache),
    consentAgreedAt: toUtcIso(str(r.consent_agreed_at)),
    status: str(r.status) as Organizer["status"],
    lastFetchedAt: toUtcIso(strOrNull(r.last_fetched_at)),
    consecutiveErrors: Number(r.consecutive_errors ?? 0),
  };
}

// ---------------------------------------------------------------------------
// イベント・開催日程
// ---------------------------------------------------------------------------

/** 全開催日程の終端（期間検索用） */
export function computeWindowEndAt(ev: EventRecord): string {
  let maxMs = new Date(ev.lastEndAt ?? ev.firstStartAt).getTime();
  for (const occ of ev.occurrences) {
    const ms = new Date(occ.endAt ?? occ.startAt).getTime();
    if (!Number.isNaN(ms) && ms > maxMs) maxMs = ms;
  }
  return Number.isNaN(maxMs) ? ev.firstStartAt : toJstIso(new Date(maxMs).toISOString());
}

export function eventToRow(ev: EventRecord): Row {
  return {
    id: ev.id,
    organizer_id: ev.organizerId,
    organizer_name: ev.organizerName,
    source_trust_tier: ev.sourceTrustTier,
    visibility_scope: ev.visibilityScope,
    title: ev.title,
    summary: ev.summary,
    category: ev.category,
    tags: ev.tags,
    is_free: ev.isFree,
    price_text: ev.priceText,
    municipality_code: ev.municipalityCode,
    venue_id: ev.venueId,
    venue_name: ev.venueName,
    raw_location_text: ev.rawLocationText,
    resolved_address: ev.resolvedAddress,
    resolved_lat: ev.resolvedLat,
    resolved_lng: ev.resolvedLng,
    location_source: ev.locationSource,
    schedule_note: ev.scheduleNote,
    first_start_at: ev.firstStartAt,
    last_end_at: ev.lastEndAt,
    window_end_at: computeWindowEndAt(ev),
    primary_source_url: ev.primarySourceUrl,
    attribution_text: ev.attributionText,
    source_links: ev.sources,
    event_status: ev.eventStatus,
    extraction_confidence: ev.extractionConfidence,
    review_reasons: ev.reviewReasons,
    possible_duplicate_of: ev.possibleDuplicateOf,
    publish_status: ev.publishStatus,
    created_at: ev.createdAt,
    last_seen_at: ev.lastSeenAt ?? null,
    missed_crawl_count: ev.missedCrawlCount ?? 0,
    auto_hidden_reason: ev.autoHiddenReason ?? null,
  };
}

export function occurrenceToRow(eventId: string, occ: EventOccurrence): Row {
  return {
    id: occ.id,
    event_id: eventId,
    start_at: occ.startAt,
    end_at: occ.endAt,
    is_all_day: occ.isAllDay,
    date_precision: occ.datePrecision,
  };
}

export function occurrenceFromRow(r: Row): EventOccurrence {
  return {
    id: str(r.id),
    startAt: toJstIso(str(r.start_at)),
    endAt: toJstIso(strOrNull(r.end_at)),
    isAllDay: Boolean(r.is_all_day),
    datePrecision: str(r.date_precision) as EventOccurrence["datePrecision"],
  };
}

/** events 行（event_occurrences を埋め込み取得したもの）→ EventRecord */
export function eventFromRow(r: Row): EventRecord {
  const occRows = arr<Row>(r.event_occurrences);
  const occurrences = occRows
    .map(occurrenceFromRow)
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
  return {
    id: str(r.id),
    organizerId: strOrNull(r.organizer_id),
    organizerName: str(r.organizer_name),
    sourceTrustTier: str(r.source_trust_tier) as EventRecord["sourceTrustTier"],
    visibilityScope: str(r.visibility_scope) as EventRecord["visibilityScope"],
    title: str(r.title),
    summary: str(r.summary),
    category: str(r.category) as EventRecord["category"],
    tags: arr<string>(r.tags),
    isFree: r.is_free == null ? null : Boolean(r.is_free),
    priceText: strOrNull(r.price_text),
    municipalityCode: strOrNull(r.municipality_code) as EventRecord["municipalityCode"],
    venueId: strOrNull(r.venue_id),
    venueName: str(r.venue_name),
    rawLocationText: strOrNull(r.raw_location_text),
    resolvedAddress: strOrNull(r.resolved_address),
    resolvedLat: numOrNull(r.resolved_lat),
    resolvedLng: numOrNull(r.resolved_lng),
    locationSource: str(r.location_source) as EventRecord["locationSource"],
    scheduleNote: strOrNull(r.schedule_note),
    firstStartAt: toJstIso(str(r.first_start_at)),
    lastEndAt: toJstIso(strOrNull(r.last_end_at)),
    occurrences,
    primarySourceUrl: strOrNull(r.primary_source_url),
    attributionText: strOrNull(r.attribution_text),
    sources: arr<EventSourceLink>(r.source_links),
    eventStatus: str(r.event_status) as EventRecord["eventStatus"],
    extractionConfidence: Number(r.extraction_confidence ?? 0),
    reviewReasons: arr<string>(r.review_reasons),
    possibleDuplicateOf: strOrNull(r.possible_duplicate_of),
    publishStatus: str(r.publish_status) as EventRecord["publishStatus"],
    createdAt: toUtcIso(str(r.created_at)),
    lastSeenAt: toUtcIso(strOrNull(r.last_seen_at)),
    missedCrawlCount: Number(r.missed_crawl_count ?? 0),
    autoHiddenReason: (strOrNull(r.auto_hidden_reason) as EventRecord["autoHiddenReason"]) ?? null,
  };
}

// ---------------------------------------------------------------------------
// 実行ログ
// ---------------------------------------------------------------------------

export function cronRunToRow(c: CronRunRecord): Row {
  return {
    id: c.id,
    job_name: c.jobName,
    started_at: c.startedAt,
    finished_at: c.finishedAt,
    status: c.status,
    items_processed: c.itemsProcessed,
    items_failed: c.itemsFailed,
    summary: c.summary,
  };
}

export function cronRunFromRow(r: Row): CronRunRecord {
  return {
    id: str(r.id),
    jobName: str(r.job_name),
    startedAt: toUtcIso(str(r.started_at)),
    finishedAt: toUtcIso(str(r.finished_at ?? r.started_at)),
    status: (str(r.status) === "running" ? "partial_error" : str(r.status)) as CronRunRecord["status"],
    itemsProcessed: Number(r.items_processed ?? 0),
    itemsFailed: Number(r.items_failed ?? 0),
    summary: str(r.summary),
  };
}

// ---------------------------------------------------------------------------
// 差分計算
// ---------------------------------------------------------------------------

function diffCollection<T extends { id: string }>(
  before: T[],
  after: T[],
  toRow: (item: T) => Row
): { inserts: Row[]; patches: Array<{ id: string; set: Row }> } {
  const beforeById = new Map(before.map((item) => [item.id, toRow(item)]));
  const inserts: Row[] = [];
  const patches: Array<{ id: string; set: Row }> = [];
  for (const item of after) {
    const next = toRow(item);
    const prev = beforeById.get(item.id);
    if (!prev) {
      inserts.push(next);
      continue;
    }
    const set: Row = {};
    for (const [col, value] of Object.entries(next)) {
      if (col === "id" || col === "created_at") continue;
      if (JSON.stringify(value) !== JSON.stringify(prev[col])) set[col] = value;
    }
    if (Object.keys(set).length > 0) patches.push({ id: item.id, set });
  }
  return { inserts, patches };
}

/**
 * transact() 前後の作業用データから保存すべき差分を求める。
 * - 新規行は全列を INSERT
 * - 既存行は「値が変わった列」だけを PATCH（他処理が並行して変更した列を上書きしない）
 * - 開催日程は変更があったイベント分だけ置き換え
 * - 削除は扱わない（cronRuns の切り詰めは表示用のため DB 側は保持）
 */
export function computeStoreChanges(before: RuntimeStoreData, after: RuntimeStoreData): StoreChanges {
  const changes: StoreChanges = { inserts: {}, patches: {}, occurrences: [] };

  const collections: Array<[PatchableTable, { inserts: Row[]; patches: Array<{ id: string; set: Row }> }]> = [
    ["venues", diffCollection(before.venues, after.venues, venueToRow)],
    ["official_sources", diffCollection(before.officialSources, after.officialSources, officialSourceToRow)],
    ["organizers", diffCollection(before.organizers, after.organizers, organizerToRow)],
    ["events", diffCollection(before.events, after.events, eventToRow)],
  ];
  for (const [table, diff] of collections) {
    if (diff.inserts.length > 0) changes.inserts[table] = diff.inserts;
    if (diff.patches.length > 0) changes.patches[table] = diff.patches;
  }

  const beforeCronIds = new Set(before.cronRuns.map((c) => c.id));
  const newRuns = after.cronRuns.filter((c) => !beforeCronIds.has(c.id)).map(cronRunToRow);
  if (newRuns.length > 0) changes.inserts.cron_runs = newRuns;

  const beforeOcc = new Map(before.events.map((e) => [e.id, JSON.stringify(e.occurrences)]));
  for (const ev of after.events) {
    if (beforeOcc.get(ev.id) !== JSON.stringify(ev.occurrences)) {
      changes.occurrences.push({ event_id: ev.id, rows: ev.occurrences.map((o) => occurrenceToRow(ev.id, o)) });
    }
  }

  return changes;
}

export function isEmptyChanges(changes: StoreChanges): boolean {
  return (
    Object.keys(changes.inserts).length === 0 &&
    Object.keys(changes.patches).length === 0 &&
    changes.occurrences.length === 0
  );
}
