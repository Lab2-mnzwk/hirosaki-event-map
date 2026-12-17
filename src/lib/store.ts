import fs from "node:fs";
import path from "node:path";
import type { RuntimeStoreData } from "@/types/domain";
import { SEED_OFFICIAL_SOURCES, SEED_ORGANIZERS } from "@/data/official-sources";
import { SEED_VENUES } from "@/data/venues";
import { buildSeedEvents } from "@/data/seed-events";

const STORE_FILE = path.join(process.cwd(), "data", "runtime-store.json");

function createInitialStore(): RuntimeStoreData {
  return {
    organizers: structuredClone(SEED_ORGANIZERS),
    officialSources: structuredClone(SEED_OFFICIAL_SOURCES),
    venues: structuredClone(SEED_VENUES),
    events: buildSeedEvents(),
    cronRuns: [
      {
        id: "run-001",
        jobName: "daily_unified_pipeline",
        startedAt: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(),
        finishedAt: new Date(Date.now() - 4 * 60 * 60 * 1000 + 28_000).toISOString(),
        status: "succeeded",
        itemsProcessed: 24,
        itemsFailed: 0,
        summary: "公的12ソース＋IGアクティブ4主催者を巡回（自動公開15件 / 要確認2件 / コミュニティ限定除外3件 / 対象外エリア除外4件）",
      },
    ],
  };
}

export function readStore(): RuntimeStoreData {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, "utf-8");
      const parsed = JSON.parse(raw) as RuntimeStoreData;
      if (parsed && Array.isArray(parsed.events) && Array.isArray(parsed.venues)) {
        // 新規追加されたシード会場・公的ソース定義を既存ストアへ自動マージ
        let dirty = false;
        const existingVenueIds = new Set(parsed.venues.map((v) => v.id));
        for (const sv of SEED_VENUES) {
          if (!existingVenueIds.has(sv.id)) {
            parsed.venues.push(structuredClone(sv));
            dirty = true;
          }
        }
        const existingSourceIds = new Set(parsed.officialSources.map((s) => s.id));
        for (const ss of SEED_OFFICIAL_SOURCES) {
          const found = parsed.officialSources.find((s) => s.id === ss.id);
          if (!found) {
            parsed.officialSources.push(structuredClone(ss));
            dirty = true;
          } else if (found.sourceUrl !== ss.sourceUrl) {
            found.sourceUrl = ss.sourceUrl;
            found.name = ss.name;
            found.attributionText = ss.attributionText;
            dirty = true;
          }
        }
        // 標準タグ #弘前イベントマップ を既存主催者シードへ同期
        for (const org of parsed.organizers) {
          if (org.optinHashtags.includes("弘前イベント掲載") && !org.optinHashtags.includes("弘前イベントマップ")) {
            org.optinHashtags = ["弘前イベントマップ", "津軽イベントマップ"];
            dirty = true;
          }
        }
        if (dirty) writeStoreBestEffort(parsed);
        return parsed;
      }
    }
  } catch {
    // Fallback to initial seed store if corrupted
  }
  const initial = createInitialStore();
  writeStoreBestEffort(initial);
  return initial;
}

/** 永続化に失敗したことを呼び出し側（API）へ伝えるためのエラー */
export class StoreWriteError extends Error {
  constructor(cause: unknown) {
    super(
      `データの保存に失敗しました（${(cause as Error)?.message ?? cause}）。` +
        "Vercel 等の読み取り専用ファイルシステムではローカルJSONストアは使えません。"
    );
    this.name = "StoreWriteError";
  }
}

/**
 * シード初期化・定義マージ用の書き込み。失敗してもメモリ上のデータで閲覧は続行できるため警告のみ。
 * （ユーザー投稿・管理操作・巡回結果の保存には必ず writeStore を使う）
 */
function writeStoreBestEffort(data: RuntimeStoreData): void {
  try {
    writeStore(data);
  } catch (err) {
    console.warn("[store] seed persistence skipped:", (err as Error).message);
  }
}

/**
 * ストアを保存する。失敗時は StoreWriteError を投げる。
 * 以前は失敗を握りつぶしていたため、投稿APIが 201 を返しつつデータが消える状態になっていた。
 */
export function writeStore(data: RuntimeStoreData): void {
  try {
    const dir = path.dirname(STORE_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    throw new StoreWriteError(err);
  }
}

export function resetStore(): RuntimeStoreData {
  const initial = createInitialStore();
  writeStore(initial);
  return initial;
}
