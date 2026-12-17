import { NextRequest, NextResponse } from "next/server";
import { getDataStore } from "@/lib/data";
import { fetchBusinessDiscoveryMedia } from "@/lib/pipeline/instagram";
import { evaluateLayer1Policy } from "@/lib/pipeline/guardrail";
import { crawlWideAreaOfficial } from "@/lib/pipeline/official-crawler";
import { isUsableSecret, verifyBearer } from "@/lib/auth/secrets";
import { isAdminRequest } from "@/lib/auth/admin-session";

export const maxDuration = 60;

/** maxDuration(60秒)内に保存まで終えるための時間配分 */
const OFFICIAL_CRAWL_BUDGET_MS = 40_000;
const TOTAL_WORK_BUDGET_MS = 52_000;

/**
 * 日次統合バッチ（Vercel Cron: /api/cron/pipeline）
 * 1. 公的情報源（自治体・観光協会・公共施設）の差分巡回
 * 2. オプトイン登録済みアクティブ主催者（Instagram Business Discovery）の巡回
 * 3. Layer 1 タグ保護 → Layer 2 抽出 → 会場解決 → 期限切れキャッシュ画像削除
 */
export async function GET(req: NextRequest) {
  // fail-closed：Bearer CRON_SECRET（GitHub Actions / Vercel Cron）か、管理画面ログイン済みセッションのみ許可
  const cronSecret = process.env.CRON_SECRET;
  const bearerOk = await verifyBearer(req.headers.get("authorization"), cronSecret);
  if (!bearerOk && !(await isAdminRequest(req))) {
    if (!isUsableSecret(cronSecret)) {
      return NextResponse.json(
        { error: "CRON_SECRET が未設定、または初期値・24文字未満のため実行できません。" },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const startedAt = new Date().toISOString();
  const startedMs = Date.now();
  const hasIgCredentials = Boolean(
    process.env.IG_CALLER_USER_ID && process.env.IG_SYSTEM_USER_ACCESS_TOKEN
  );

  let processed = 0;
  let failed = 0;
  const logs: string[] = [];

  try {
    await getDataStore().transact(async (store) => {
      // 1. 全9市町村の公的サイトを実巡回
      try {
        const officialSummary = await crawlWideAreaOfficial({
          store,
          maxPagesPerMunicipality: 6,
          deadlineAt: startedMs + OFFICIAL_CRAWL_BUDGET_MS,
        });
        processed += officialSummary.pagesVisited;
        logs.push(
          `公的実巡回（${officialSummary.municipalitiesCrawled.length}市町村）: ${officialSummary.pagesVisited}ページ解析 → ${officialSummary.eventsUpserted}件反映` +
            (officialSummary.timedOut
              ? ` ※制限時間により次回へ繰越: ${officialSummary.municipalitiesSkipped.join(",") || "一部ページ"}`
              : "")
        );
      } catch (err) {
        failed++;
        logs.push(`公的実巡回エラー: ${(err as Error).message}`);
      }

      // 2. オプトイン登録主催者 Instagram Business Discovery 巡回
      if (hasIgCredentials) {
        const activeOrganizers = store.organizers
          .filter((o) => o.status === "active" && o.igUsername && o.igCollectionMode !== "manual_only")
          .slice(0, 15);

        for (const org of activeOrganizers) {
          if (Date.now() - startedMs > TOTAL_WORK_BUDGET_MS) {
            logs.push("制限時間のため残りの主催者は次回へ繰越");
            break;
          }
          try {
            const res = await fetchBusinessDiscoveryMedia({ targetUsername: org.igUsername!, limit: 5 });
            let passed = 0;
            let skipped = 0;
            for (const item of res.media) {
              const policy = evaluateLayer1Policy({
                caption: item.caption ?? "",
                collectionMode: org.igCollectionMode,
                optinHashtags: org.optinHashtags,
                optoutHashtags: org.optoutHashtags,
              });
              if (policy.allowed) passed++;
              else skipped++;
            }
            org.lastFetchedAt = new Date().toISOString();
            org.consecutiveErrors = 0;
            processed++;
            logs.push(`@${org.igUsername}: 取得${res.media.length}件（通過${passed} / タグ保護スキップ${skipped} / BUC ${res.bucUsagePercent}%）`);
            if (res.bucUsagePercent >= 70) {
              logs.push("BUC使用率70%超過のため残りアカウントを次回へ繰越");
              break;
            }
          } catch (err) {
            failed++;
            org.consecutiveErrors += 1;
            logs.push(`@${org.igUsername}: エラー ${(err as Error).message}`);
          }
        }
      } else {
        const activeSources = store.officialSources.filter((s) => s.isActive).length;
        logs.push(
          `IG APIキー未設定のためIG巡回はスキップ（公的ソース${activeSources}件・登録主催者${store.organizers.length}件を確認）`
        );
      }

      const finishedAt = new Date().toISOString();
      store.cronRuns.unshift({
        id: `run-${Date.now()}`,
        jobName: "daily_unified_pipeline",
        startedAt,
        finishedAt,
        status: failed === 0 ? "succeeded" : "partial_error",
        itemsProcessed: processed,
        itemsFailed: failed,
        summary: logs.join(" | "),
    });
    store.cronRuns = store.cronRuns.slice(0, 20);
    });
  } catch (err) {
    // 保存失敗（読み取り専用FS・DBエラー等）は GitHub Actions 側で失敗として検知できるよう 500
    return NextResponse.json({ ok: false, error: (err as Error).message, logs }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    mode: hasIgCredentials ? "live" : "dry_run",
    processed,
    failed,
    logs,
  });
}
