import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDataStore } from "@/lib/data";
import {
  crawlMunicipalityOfficial,
  crawlSingleOfficialPage,
  crawlWideAreaOfficial,
  findCrawlConfigForUrl,
} from "@/lib/pipeline/official-crawler";
import type { MunicipalityCode } from "@/types/domain";
import { requireAdmin } from "@/lib/auth/admin-session";

export const maxDuration = 60;

/** maxDuration(60秒)内に保存まで終えるための巡回時間上限 */
const CRAWL_BUDGET_MS = 50_000;

const crawlSchema = z.object({
  mode: z.enum(["all_9_municipalities", "hirosaki_index", "single_municipality", "single_url"]).default("all_9_municipalities"),
  municipalityCode: z
    .enum(["hirosaki", "kuroishi", "hirakawa", "tsugaru", "owani", "fujisaki", "itayanagi", "tsuruta", "nishimeya"])
    .optional(),
  url: z.string().url().optional(),
  maxPagesPerMunicipality: z.number().int().min(1).max(25).optional(),
});

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = crawlSchema.parse(body);
    const startedAt = new Date().toISOString();
    // 締め切りはリクエスト開始基準（DB読み込み・保存の時間も maxDuration 内に収める）
    const deadlineAt = Date.now() + CRAWL_BUDGET_MS;
    const dataStore = getDataStore();

    if (parsed.mode === "single_url" && parsed.url) {
      const crawlConfig = findCrawlConfigForUrl(parsed.url);
      if (!crawlConfig) {
        return NextResponse.json(
          { error: "登録済みの自治体・観光協会サイト（巡回設定の公式ホスト）のURLのみ指定できます。" },
          { status: 400 }
        );
      }
      // 月間予定への入口だけが掲載されている場合は、対象月のページも巡回する。
      if (crawlConfig.scheduleKey && crawlConfig.indexUrls.includes(new URL(parsed.url).href)) {
        const result = await dataStore.transact(async store => {
          const out = await crawlMunicipalityOfficial({ store, config: crawlConfig, deadlineAt });
          store.cronRuns.unshift({
            id: `run-official-${Date.now()}`, jobName: "official_single_url",
            startedAt, finishedAt: new Date().toISOString(), status: "succeeded",
            itemsProcessed: out.pagesVisited, itemsFailed: out.errors,
            summary: `${crawlConfig.organizerLabel}の一覧から${out.eventsUpserted}件を抽出（確認待ちを含む）`,
          });
          store.cronRuns = store.cronRuns.slice(0, 20);
          return out;
        });
        return NextResponse.json({ ok: true, mode: "single_url", ...result });
      }
      const pageRes = await dataStore.transact(async (store) => {
        const result = await crawlSingleOfficialPage({
          url: parsed.url!,
          store,
          defaultMunicipalityCode: parsed.municipalityCode ?? crawlConfig.municipalityCode,
          organizerLabel: crawlConfig.organizerLabel,
          attributionText: crawlConfig.attributionText,
          defaultVenueId: crawlConfig.defaultVenueId,
          allowedHosts: crawlConfig.allowedHosts,
          deadlineAt,
          lookbackDays: 2,
          lookaheadDays: 90,
        });
        store.cronRuns.unshift({
          id: `run-official-${Date.now()}`,
          jobName: "official_single_url",
          startedAt,
          finishedAt: new Date().toISOString(),
          status: "succeeded",
          itemsProcessed: 1,
          itemsFailed: 0,
          summary: `${result.pageTitle} (${parsed.url}) → ${result.extractedCount}件を抽出（確認待ちを含む）`,
        });
        return result;
      });

      return NextResponse.json({
        ok: true,
        mode: "single_url",
        pagesVisited: 1,
        eventsUpserted: pageRes.extractedCount,
        results: [pageRes],
      });
    }

    const municipalities: MunicipalityCode[] | undefined =
      parsed.mode === "hirosaki_index"
        ? ["hirosaki"]
        : parsed.mode === "single_municipality" && parsed.municipalityCode
          ? [parsed.municipalityCode]
          : undefined;

    const summary = await dataStore.transact(async (store) => {
      const result = await crawlWideAreaOfficial({
        store,
        municipalities,
        maxPagesPerMunicipality: parsed.maxPagesPerMunicipality,
        deadlineAt,
      });

      const scopeLabel = municipalities ? municipalities.join(",") : "全9市町村";
      store.cronRuns.unshift({
        id: `run-official-${Date.now()}`,
        jobName: municipalities ? `official_${scopeLabel}` : "official_all_9_municipalities",
        startedAt,
        finishedAt: new Date().toISOString(),
        status: "succeeded",
        itemsProcessed: result.pagesVisited,
        itemsFailed: 0,
        summary:
          `${scopeLabel}の公的サイトを実巡回：${result.pagesVisited}ページ解析 → ${result.eventsUpserted}件のイベントを抽出（確認待ちを含む）` +
          (result.timedOut ? `（制限時間により未巡回: ${result.municipalitiesSkipped.join(",") || "一部ページ"}）` : ""),
      });
      store.cronRuns = store.cronRuns.slice(0, 20);
      return result;
    });

    return NextResponse.json({
      ok: true,
      mode: parsed.mode,
      ...summary,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "巡回パラメータが不正です。" }, { status: 400 });
    }
    return NextResponse.json(
      { error: `公的サイト実巡回エラー: ${(err as Error).message}` },
      { status: 500 }
    );
  }
}
