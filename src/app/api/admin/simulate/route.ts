import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDataStore } from "@/lib/data";
import { evaluateLayer1Policy } from "@/lib/pipeline/guardrail";
import { extractEventsFromText } from "@/lib/pipeline/extractor";
import { resolveEventLocation } from "@/lib/pipeline/location";
import { findDuplicateCandidate } from "@/lib/pipeline/dedup";
import { requireAdmin } from "@/lib/auth/admin-session";

const simulateSchema = z.object({
  caption: z.string().min(5),
  collectionMode: z.enum(["hashtag_optin_only", "all_public_with_optout", "manual_only"]).default("hashtag_optin_only"),
  optinHashtags: z.array(z.string()).default(["弘前周辺イベントマップ", "弘前イベントマップ"]),
  optoutHashtags: z.array(z.string()).default(["フォロワー限定", "掲載不要", "身内向け", "クローズド"]),
  defaultVenueId: z.string().optional().nullable(),
  enableExternalGeocoding: z.boolean().default(false),
});

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = simulateSchema.parse(body);
    const store = await getDataStore().snapshot();

    // Layer 1: アカウント収集モード＆ハッシュタグ判定
    const layer1 = evaluateLayer1Policy({
      caption: parsed.caption,
      collectionMode: parsed.collectionMode,
      optinHashtags: parsed.optinHashtags,
      optoutHashtags: parsed.optoutHashtags,
    });

    if (!layer1.allowed) {
      return NextResponse.json({
        decision: "skipped_policy",
        decisionLabel: "Layer 1 で自動スキップ（LLM未実行・収集対象外）",
        layer1,
        extraction: null,
        location: null,
        duplicate: null,
      });
    }

    // Layer 2 & 構造化抽出
    const extraction = await extractEventsFromText({
      text: parsed.caption,
      postedAtIso: new Date().toISOString(),
      organizerName: "テスト主催者",
    });

    if (extraction.events.length === 0) {
      return NextResponse.json({
        decision: "not_event",
        decisionLabel: `イベント告知外として除外（分類: ${extraction.postClassification}）`,
        layer1,
        extraction,
        location: null,
        duplicate: null,
      });
    }

    const first = extraction.events[0];

    if (first.visibilityScope === "community_limited") {
      return NextResponse.json({
        decision: "excluded_private",
        decisionLabel: "Layer 2 コミュニティ限定検知により自動除外（非公開保護）",
        layer1,
        extraction,
        location: null,
        duplicate: null,
      });
    }

    // 4段階 位置情報・自治体解決
    const location = await resolveEventLocation({
      rawText: parsed.caption,
      rawVenueName: first.rawVenueName,
      rawAddress: first.rawAddress,
      hintedMunicipality: first.municipalityHint,
      venues: store.venues,
      defaultVenueId: parsed.defaultVenueId ?? null,
      enableExternalGeocoding: parsed.enableExternalGeocoding,
    });

    if (location.status === "out_of_area") {
      return NextResponse.json({
        decision: "out_of_area",
        decisionLabel: `対象9市町村外（${location.outsideAreaName ?? "エリア外"}）のため除外`,
        layer1,
        extraction,
        location,
        duplicate: null,
      });
    }

    const duplicate = first.startAt
      ? findDuplicateCandidate({
          title: first.title,
          startAt: first.startAt,
          municipalityCode: location.municipalityCode,
          venueId: location.venueId,
          organizerId: null,
          existingEvents: store.events,
        })
      : null;

    const canAutoPublish =
      first.visibilityScope === "open_public" &&
      first.eventStatus === "scheduled" &&
      Boolean(location.municipalityCode) &&
      (location.locationSource === "master_dict" || location.locationSource === "geocoding") &&
      first.hasTime &&
      first.confidence.overall >= 0.85 &&
      !duplicate;

    return NextResponse.json({
      decision: canAutoPublish ? "published" : "needs_review",
      decisionLabel: canAutoPublish
        ? "自動公開ゲート通過（publish_status = published）"
        : "管理画面レビューキューへ振分（publish_status = needs_review）",
      layer1,
      extraction,
      location,
      duplicate,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "シミュレーション入力が不正です。" }, { status: 400 });
    }
    console.error("[admin/simulate] シミュレーションに失敗しました。", err);
    return NextResponse.json({ error: "シミュレーションに失敗しました。" }, { status: 500 });
  }
}
