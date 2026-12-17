import { NextRequest, NextResponse } from "next/server";
import { CRAWL_BUSY_MESSAGE, CRAWL_JOB_LOCK, CRAWL_JOB_LOCK_TTL_MS, getDataStore } from "@/lib/data";
import { fetchBusinessDiscoveryMedia } from "@/lib/pipeline/instagram";
import { evaluateLayer1Policy } from "@/lib/pipeline/guardrail";
import { extractEventsFromText } from "@/lib/pipeline/extractor";
import {
  extractEventFromInstagramImages,
  getGeminiImageMaxPerRun,
  isGeminiImageFallbackEnabled,
  mergeTextAndImageCandidate,
  shouldRunImageFallback,
} from "@/lib/pipeline/gemini-image-extractor";
import { resolveEventLocation } from "@/lib/pipeline/location";
import { findDuplicateCandidate, sameSourceEvent } from "@/lib/pipeline/dedup";
import { crawlWideAreaOfficial } from "@/lib/pipeline/official-crawler";
import { isUsableSecret, verifyBearer } from "@/lib/auth/secrets";
import { isAdminRequest } from "@/lib/auth/admin-session";
import { MUNICIPALITY_MAP } from "@/data/municipalities";
import { toSafeHttpUrl } from "@/lib/html-safety";
import type { EventRecord } from "@/types/domain";

export const maxDuration = 60;

/** maxDuration(60秒)内に保存まで終えるための時間配分 */
const OFFICIAL_CRAWL_BUDGET_MS = 40_000;
const TOTAL_WORK_BUDGET_MS = 52_000;

/**
 * 日次統合バッチ（Vercel Cron / GitHub Actions: /api/cron/pipeline）
 * 1. 公的情報源（自治体・観光協会・公共施設）の差分巡回
 * 2. オプトイン登録済みアクティブ主催者（Instagram Business Discovery）の巡回・抽出・登録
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

  const scope = new URL(req.url).searchParams.get("scope") ?? "all";
  const startedAt = new Date().toISOString();
  const startedMs = Date.now();
  const hasIgCredentials = Boolean(
    process.env.IG_CALLER_USER_ID && process.env.IG_SYSTEM_USER_ACCESS_TOKEN
  );

  let processed = 0;
  let failed = 0;
  let officialFailed = false;
  const runStatus = () => officialFailed || (failed > 0 && !processed) ? "failed" : failed ? "partial_error" : "succeeded";
  const logs: string[] = [];

  const dataStore = getDataStore();
  try {
    const locked = await dataStore.withJobLock(CRAWL_JOB_LOCK, CRAWL_JOB_LOCK_TTL_MS, () => dataStore.transact(async (store) => {
      // 1. 全9市町村の公的サイトを実巡回（scope=instagram の場合はスキップして即座にIGのみ実行）
      if (scope !== "instagram") {
        try {
          const officialSummary = await crawlWideAreaOfficial({
            store,
            deadlineAt: startedMs + OFFICIAL_CRAWL_BUDGET_MS,
          });
          processed += officialSummary.pagesVisited;
          const errors = Object.values(officialSummary.perMunicipality).reduce((n, area) => n + area.errors, 0);
          officialFailed = officialSummary.pagesVisited === 0;
          failed += Math.max(errors, officialFailed || officialSummary.timedOut ? 1 : 0);
          if (errors || officialFailed) logs.push(`公的巡回の取得エラー ${errors}件（成功 ${officialSummary.pagesVisited}ページ）`);
          logs.push(
            `公的実巡回（${officialSummary.municipalitiesCrawled.length}市町村）: ${officialSummary.pagesVisited}ページ解析 → ${officialSummary.eventsUpserted}件反映` +
              (officialSummary.timedOut
                ? ` ※制限時間により次回へ繰越: ${officialSummary.municipalitiesSkipped.join(",") || "一部ページ"}`
                : "")
          );
        } catch (err) {
          officialFailed = true;
          failed++;
          logs.push(`公的実巡回エラー: ${(err as Error).message}`);
        }
      }

      // 2. オプトイン登録主催者 Instagram Business Discovery 巡回 → 抽出 → 保存
      if (hasIgCredentials) {
        const imageFallbackEnabled = isGeminiImageFallbackEnabled();
        const maxImageAnalysesPerRun = getGeminiImageMaxPerRun();
        let imageAnalysesUsed = 0;

        const activeOrganizers = store.organizers
          .filter((o) => o.status === "active" && o.igUsername && o.igCollectionMode !== "manual_only")
          .sort((a, b) => (a.lastFetchedAt ?? "").localeCompare(b.lastFetchedAt ?? ""))
          .slice(0, 15);

        for (const org of activeOrganizers) {
          if (Date.now() - startedMs > TOTAL_WORK_BUDGET_MS) {
            logs.push("制限時間のため残りの主催者は次回へ繰越");
            break;
          }
          try {
            const res = await fetchBusinessDiscoveryMedia({ targetUsername: org.igUsername!, limit: 8 });
            org.igUserId = res.igUserId;

            let passed = 0;
            let skipped = 0;
            let saved = 0;
            let imageEnriched = 0;

            for (const item of res.media) {
              const caption = item.caption ?? "";
              const policy = evaluateLayer1Policy({
                caption,
                collectionMode: org.igCollectionMode,
                optinHashtags: org.optinHashtags,
                optoutHashtags: org.optoutHashtags,
              });
              if (!policy.allowed) {
                skipped++;
                continue;
              }
              passed++;

              const safePermalink = toSafeHttpUrl(item.permalink);
              const stableId = `evt-ig-${item.id}`;
              // 既存イベントは管理者判断を尊重するため、すでに取り込み済みならスキップ
              if (store.events.some(e => e.id === stableId)) continue;

              const extraction = await extractEventsFromText({
                text: caption,
                postedAtIso: item.timestamp || new Date().toISOString(),
                organizerName: org.displayName,
              });
              if (
                extraction.postClassification === "past_event_recap" ||
                extraction.postClassification === "regular_business_or_daily"
              ) {
                continue;
              }
              let cand = extraction.events[0];
              if (!cand || cand.visibilityScope === "community_limited") {
                continue;
              }

              let loc = await resolveEventLocation({
                rawText: caption,
                rawVenueName: cand.rawVenueName,
                rawAddress: cand.rawAddress,
                hintedMunicipality: cand.municipalityHint,
                venues: store.venues,
                defaultVenueId: org.defaultVenueId,
                enableExternalGeocoding: Boolean(cand.rawAddress),
              });
              if (loc.status === "out_of_area") {
                continue;
              }

              // フォールバック：本文のみで日時または会場が不足している新規投稿のみ、チラシ画像を Gemini で解析
              let usedImageFallback = false;
              if (
                imageFallbackEnabled &&
                imageAnalysesUsed < maxImageAnalysesPerRun &&
                Date.now() - startedMs <= TOTAL_WORK_BUDGET_MS - 12_000 &&
                shouldRunImageFallback({ candidate: cand, location: loc })
              ) {
                imageAnalysesUsed++;
                try {
                  const imgResult = await extractEventFromInstagramImages({
                    item,
                    caption,
                    postedAtIso: item.timestamp || new Date().toISOString(),
                    organizerName: org.displayName,
                  });
                  if (imgResult) {
                    if (!imgResult.isEventAnnouncement || imgResult.visibilityScope === "community_limited") {
                      skipped++;
                      continue;
                    }
                    cand = mergeTextAndImageCandidate({
                      textCandidate: cand,
                      imageResult: imgResult,
                      organizerName: org.displayName,
                    });
                    usedImageFallback = true;
                    imageEnriched++;

                    const enrichedLocationText = [
                      caption,
                      imgResult.rawMunicipalityText ?? "",
                      imgResult.rawVenueName ?? "",
                      imgResult.rawAddress ?? "",
                      imgResult.extractedTextSnippet ?? "",
                    ].join("\n");
                    loc = await resolveEventLocation({
                      rawText: enrichedLocationText,
                      rawVenueName: cand.rawVenueName,
                      rawAddress: cand.rawAddress,
                      hintedMunicipality: cand.municipalityHint,
                      venues: store.venues,
                      defaultVenueId: org.defaultVenueId,
                      enableExternalGeocoding: Boolean(cand.rawAddress),
                    });
                    if (loc.status === "out_of_area") {
                      skipped++;
                      continue;
                    }
                  }
                } catch (imgErr) {
                  logs.push(`@${org.igUsername} 画像解析スキップ: ${(imgErr as Error).message}`);
                }
              }

              const startAt = cand.startAt;
              if (!startAt) {
                skipped++;
                logs.push("開催日未確定のため登録を保留。日付追記後の巡回で再判定します。");
                continue;
              }
              if (safePermalink && store.events.some(e => sameSourceEvent(e, safePermalink, cand.title, startAt, loc.venueId, loc.venueName))) continue;
              const dup = findDuplicateCandidate({
                title: cand.title,
                startAt,
                municipalityCode: loc.municipalityCode,
                venueId: loc.venueId,
                organizerId: org.id,
                existingEvents: store.events,
              });

              const muni = loc.municipalityCode ? MUNICIPALITY_MAP[loc.municipalityCode] : null;
              const canAutoPublish =
                !usedImageFallback &&
                cand.visibilityScope === "open_public" &&
                cand.eventStatus === "scheduled" &&
                Boolean(loc.municipalityCode) &&
                (loc.locationSource === "master_dict" || loc.locationSource === "geocoding") &&
                cand.hasTime &&
                cand.confidence.overall >= 0.85 &&
                !dup;

              const reviewReasons = [...cand.needsReviewReasons];
              if (dup) reviewReasons.push(`重複候補イベントあり：「${dup.title}」（類似度 ${dup.score}）`);
              if (loc.locationSource === "organizer_default" || loc.locationSource === "unresolved") {
                reviewReasons.push(...loc.notes);
              }

              const record: EventRecord = {
                id: stableId,
                organizerId: org.id,
                organizerName: org.displayName,
                sourceTrustTier: "verified_organizer",
                visibilityScope: cand.visibilityScope,
                title: cand.title.slice(0, 80),
                summary: cand.summary.slice(0, 180),
                category: cand.category,
                tags: Array.from(new Set([...cand.tags, ...policy.matchedHashtags.map((t) => `#${t}`)])),
                isFree: cand.isFree,
                priceText: cand.priceText,
                municipalityCode: loc.municipalityCode,
                venueId: loc.venueId,
                venueName: loc.venueName ?? (muni ? `${muni.name}内（要確認）` : "会場未確定"),
                rawLocationText: cand.rawVenueName,
                resolvedAddress: loc.address ?? (muni ? `青森県${muni.name}` : null),
                resolvedLat: loc.latitude ?? muni?.centerLat ?? null,
                resolvedLng: loc.longitude ?? muni?.centerLng ?? null,
                locationSource: loc.locationSource,
                scheduleNote: null,
                firstStartAt: startAt,
                lastEndAt: cand.endAt,
                occurrences: [
                  {
                    id: `occ-${stableId}`,
                    startAt,
                    endAt: cand.endAt,
                    isAllDay: !cand.hasTime,
                    datePrecision: cand.datePrecision,
                  },
                ],
                primarySourceUrl: safePermalink,
                attributionText: `Instagram連携登録（@${org.igUsername}）`,
                sources: safePermalink ? [
                  {
                    sourceType: "instagram_api",
                    sourceRole: "primary",
                    label: `Instagram @${org.igUsername}`,
                    url: safePermalink,
                    publishedAt: item.timestamp || new Date().toISOString(),
                  },
                ] : [],
                eventStatus: cand.eventStatus,
                extractionConfidence: cand.confidence.overall,
                reviewReasons,
                possibleDuplicateOf: dup?.eventId ?? null,
                publishStatus: canAutoPublish ? "published" : "needs_review",
                createdAt: new Date().toISOString(),
              };

              store.events.unshift(record);
              saved++;
            }

            org.lastFetchedAt = new Date().toISOString();
            org.consecutiveErrors = 0;
            processed++;
            logs.push(
              `@${org.igUsername}: 取得${res.media.length}件（タグ通過${passed} / スキップ${skipped} / 新規登録${saved}${imageEnriched > 0 ? ` / 画像補完${imageEnriched}` : ""} / BUC ${res.bucUsagePercent}%）`
            );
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
        id: `run-${crypto.randomUUID()}`,
        jobName: scope === "instagram" ? "instagram_only_sync" : "daily_unified_pipeline",
        startedAt,
        finishedAt,
        status: runStatus(),
        itemsProcessed: processed,
        itemsFailed: failed,
        summary: logs.join(" | "),
      });
      store.cronRuns = store.cronRuns.slice(0, 20);
    }));
    if (!locked.acquired) {
      // 同時実行は行わない。GitHub Actions 側は 409 を「スキップ」として成功扱いにする
      return NextResponse.json({ ok: false, skipped: true, error: CRAWL_BUSY_MESSAGE }, { status: 409 });
    }
  } catch (err) {
    // 保存失敗（読み取り専用FS・DBエラー等）は GitHub Actions 側で失敗として検知できるよう 500
    console.error("[cron/pipeline] 失敗:", err);
    return NextResponse.json({ ok: false, error: (err as Error).message, logs }, { status: 500 });
  }

  return NextResponse.json({
    ok: runStatus() !== "failed",
    status: runStatus(),
    mode: hasIgCredentials ? "live" : "dry_run",
    processed,
    failed,
    logs,
  }, { status: runStatus() === "failed" ? 502 : 200 });
}
