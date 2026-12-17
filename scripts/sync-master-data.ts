// 会場・公的情報源マスター（src/data/venues.ts・official-sources.ts）を、保存先（DATA_BACKEND）の既存行へ反映する。
//
//   npm run sync:master                 … 差分の表示だけ（※Supabase は読み込み時に未登録の会場・情報源を自動追加する既存仕様あり）
//   npm run sync:master -- --apply      … 差分を保存する
//
// 環境変数は .env.local から読む。本番DBへ反映するときは DATA_BACKEND=supabase と
// SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY を設定して実行する（詳細は README）。
import { getDataStore, resolveDataBackend } from "@/lib/data";
import { isEmptyMasterSync, syncMasterData, type MasterSyncReport } from "@/lib/data/master-sync";

function printReport(report: MasterSyncReport) {
  const list = (label: string, items: string[]) => {
    console.log(`${label}: ${items.length}件`);
    for (const item of items) console.log(`  - ${item}`);
  };
  list("会場の追加", report.addedVenues);
  list("会場の更新", report.updatedVenues.map((u) => `${u.id}（${u.fields.join(", ")}）`));
  list("情報源の追加", report.addedSources);
  list("情報源の更新", report.updatedSources.map((u) => `${u.id}（${u.fields.join(", ")}）`));
  if (report.unknownVenueIds.length > 0 || report.unknownSourceIds.length > 0) {
    console.log("※ コードに定義が無いため触らないID（削除はしません）:");
    for (const id of [...report.unknownVenueIds, ...report.unknownSourceIds]) console.log(`  - ${id}`);
  }
}

async function main() {
  const apply = process.argv.includes("--apply");
  const backend = resolveDataBackend();
  console.log(`保存先: ${backend}${backend === "supabase" ? `（${process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL}）` : ""}`);
  const store = getDataStore();

  if (!apply) {
    const report = syncMasterData(structuredClone(await store.snapshot()));
    printReport(report);
    console.log(isEmptyMasterSync(report) ? "差分はありません。" : "\n書き込むには --apply を付けて再実行してください。");
    return;
  }

  const report = await store.transact((data) => syncMasterData(data));
  printReport(report);
  console.log(isEmptyMasterSync(report) ? "差分はありません。" : "反映しました。");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
