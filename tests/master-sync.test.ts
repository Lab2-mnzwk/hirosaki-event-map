import test from "node:test";
import assert from "node:assert/strict";
import { SEED_OFFICIAL_SOURCES } from "@/data/official-sources";
import { SEED_VENUES } from "@/data/venues";
import { isEmptyMasterSync, syncMasterData } from "@/lib/data/master-sync";
import type { RuntimeStoreData } from "@/types/domain";

function storeFromSeed(): RuntimeStoreData {
  return {
    events: [],
    organizers: [],
    cronRuns: [],
    venues: structuredClone(SEED_VENUES),
    officialSources: structuredClone(SEED_OFFICIAL_SOURCES),
  };
}

test("マスター同期：コードと同じなら差分なし", () => {
  assert.ok(isEmptyMasterSync(syncMasterData(storeFromSeed())));
});

test("マスター同期：既存会場の別名・座標を更新し、未登録は追加、独自追加の行は残す", () => {
  const store = storeFromSeed();
  const target = store.venues[0];
  target.aliases = [];
  target.latitude = 0;
  const removed = store.venues.splice(1, 1)[0];
  store.venues.push({ ...structuredClone(target), id: "v-admin-added" });

  const report = syncMasterData(store);
  assert.deepEqual(report.updatedVenues, [{ id: target.id, fields: ["aliases", "latitude"] }]);
  assert.deepEqual(report.addedVenues, [removed.id]);
  assert.deepEqual(report.unknownVenueIds, ["v-admin-added"]);
  assert.deepEqual(store.venues[0].aliases, SEED_VENUES[0].aliases);
  assert.ok(store.venues.some((v) => v.id === "v-admin-added"));
});

test("マスター同期：情報源の巡回状態と稼働フラグは運用側の値を残す", () => {
  const store = storeFromSeed();
  const source = store.officialSources[0];
  source.lastFetchedAt = "2026-12-17T00:00:00.000Z";
  source.consecutiveErrors = 3;
  source.isActive = !source.isActive;
  source.name = "古い名前";

  const report = syncMasterData(store);
  assert.deepEqual(report.updatedSources, [{ id: source.id, fields: ["name"] }]);
  assert.equal(source.name, SEED_OFFICIAL_SOURCES[0].name);
  assert.equal(source.consecutiveErrors, 3);
  assert.equal(source.isActive, !SEED_OFFICIAL_SOURCES[0].isActive);
});
