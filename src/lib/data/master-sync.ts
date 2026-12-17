import { SEED_VENUES } from "@/data/venues";
import { SEED_OFFICIAL_SOURCES } from "@/data/official-sources";
import type { OfficialSource, RuntimeStoreData, Venue } from "@/types/domain";

/**
 * コード側のマスター（src/data/venues.ts・official-sources.ts）を作業用データへ反映する。
 *
 * 初回アクセス時の自動投入は「DBに無い行の追加」だけなので、既存の会場・情報源を
 * コードで修正しても本番DBには入らない。その差分を埋めるのがこの関数
 * （scripts/sync-master-data.ts から transact() 内で呼ぶ）。
 *
 * - コードで定義している列だけを上書きする
 * - 巡回の実行状態（lastFetchedAt・consecutiveErrors）と稼働フラグ（isActive）は運用側の値を残す
 * - コードに無いID（管理画面などで追加した行）や、コードから消した行には触らない（削除しない）
 */

const SOURCE_RUNTIME_FIELDS = new Set<keyof OfficialSource>(["lastFetchedAt", "consecutiveErrors", "isActive"]);

export interface MasterSyncReport {
  addedVenues: string[];
  updatedVenues: Array<{ id: string; fields: string[] }>;
  addedSources: string[];
  updatedSources: Array<{ id: string; fields: string[] }>;
  /** DBにあるがコードに定義が無いID（参考表示のみ。削除はしない） */
  unknownVenueIds: string[];
  unknownSourceIds: string[];
}

function changedFields<T extends object>(current: T, seed: T, skip: Set<keyof T>): Array<keyof T> {
  return (Object.keys(seed) as Array<keyof T>).filter(
    (key) => !skip.has(key) && JSON.stringify(current[key]) !== JSON.stringify(seed[key])
  );
}

export function syncMasterData(store: RuntimeStoreData): MasterSyncReport {
  const report: MasterSyncReport = {
    addedVenues: [],
    updatedVenues: [],
    addedSources: [],
    updatedSources: [],
    unknownVenueIds: [],
    unknownSourceIds: [],
  };

  const seedVenueIds = new Set(SEED_VENUES.map((v) => v.id));
  for (const seed of SEED_VENUES) {
    const current = store.venues.find((v) => v.id === seed.id);
    if (!current) {
      store.venues.push(structuredClone(seed));
      report.addedVenues.push(seed.id);
      continue;
    }
    const fields = changedFields<Venue>(current, seed, new Set(["id"]));
    if (fields.length === 0) continue;
    for (const key of fields) (current as unknown as Record<string, unknown>)[key] = structuredClone(seed[key]);
    report.updatedVenues.push({ id: seed.id, fields: fields.map(String) });
  }
  report.unknownVenueIds = store.venues.filter((v) => !seedVenueIds.has(v.id)).map((v) => v.id);

  const seedSourceIds = new Set(SEED_OFFICIAL_SOURCES.map((s) => s.id));
  for (const seed of SEED_OFFICIAL_SOURCES) {
    const current = store.officialSources.find((s) => s.id === seed.id);
    if (!current) {
      store.officialSources.push(structuredClone(seed));
      report.addedSources.push(seed.id);
      continue;
    }
    const fields = changedFields<OfficialSource>(current, seed, new Set<keyof OfficialSource>(["id", ...SOURCE_RUNTIME_FIELDS]));
    if (fields.length === 0) continue;
    for (const key of fields) (current as unknown as Record<string, unknown>)[key] = structuredClone(seed[key]);
    report.updatedSources.push({ id: seed.id, fields: fields.map(String) });
  }
  report.unknownSourceIds = store.officialSources.filter((s) => !seedSourceIds.has(s.id)).map((s) => s.id);

  return report;
}

export function isEmptyMasterSync(report: MasterSyncReport): boolean {
  return (
    report.addedVenues.length === 0 &&
    report.updatedVenues.length === 0 &&
    report.addedSources.length === 0 &&
    report.updatedSources.length === 0
  );
}
