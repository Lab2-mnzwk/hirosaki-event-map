import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDataStore } from "@/lib/data";
import { extractEventsFromText } from "@/lib/pipeline/extractor";
import { resolveEventLocation } from "@/lib/pipeline/location";
import { enforceSubmissionLimit } from "@/lib/submission-limit";

const parseSchema = z.object({
  rawText: z.string().min(5).max(4000),
});

/**
 * 単発投稿フォーム用：Instagram告知文やチラシ文章を貼り付けるだけで
 * タイトル・日時・市町村・会場・料金を自動抽出しフォームへ下書き反映するエンドポイント
 */
export async function POST(req: NextRequest) {
  const limited = await enforceSubmissionLimit(req, "parse", 20);
  if (limited) return limited;
  try {
    const body = await req.json();
    const parsed = parseSchema.parse(body);
    const venues = await getDataStore().listVenues();

    const extraction = await extractEventsFromText({
      text: parsed.rawText,
      postedAtIso: new Date().toISOString(),
      organizerName: "",
    });

    const first = extraction.events[0];
    if (!first) {
      return NextResponse.json({
        ok: false,
        warning: "イベント開催告知（日時・内容）として読み取れませんでした。手動でご入力ください。",
      });
    }

    const loc = await resolveEventLocation({
      rawText: parsed.rawText,
      rawVenueName: first.rawVenueName,
      rawAddress: first.rawAddress,
      hintedMunicipality: first.municipalityHint,
      venues,
      defaultVenueId: null,
      enableExternalGeocoding: false,
    });

    const warnings: string[] = [];
    if (first.visibilityScope === "community_limited") {
      warnings.push(
        `フォロワー限定・クローズド表現（${first.visibilityReason ?? "限定開催"}）が含まれています。一般公開イベントのみ投稿してください。`
      );
    }
    if (loc.status === "out_of_area") {
      warnings.push(
        `対象9市町村外（${loc.outsideAreaName ?? "エリア外"}）の記載が見つかりました。弘前市および隣接8市町村のイベントが対象です。`
      );
    }

    const date = first.startAt ? first.startAt.slice(0, 10) : "";
    const endDate = first.endAt && first.endAt.slice(0, 10) > date ? first.endAt.slice(0, 10) : "";
    if (!date) warnings.push("開催日を入力してください。");
    if (!first.hasTime) warnings.push("開始時刻を入力してください。");
    const startTime = first.hasTime && first.startAt ? first.startAt.slice(11, 16) : "";
    const rawEndTime = first.endAt ? first.endAt.slice(11, 16) : "";
    const endTime = rawEndTime && rawEndTime !== "23:59" ? rawEndTime : "";

    return NextResponse.json({
      ok: true,
      warnings,
      draft: {
        title: first.title,
        summary: first.summary,
        category: first.category,
        date,
        endDate,
        startTime,
        endTime,
        municipalityCode: loc.municipalityCode ?? "hirosaki",
        venueId: loc.venueId ?? "",
        customVenueName: loc.venueId ? "" : loc.venueName ?? first.rawVenueName ?? "",
        customAddress: loc.venueId ? "" : loc.address ?? first.rawAddress ?? "",
        isFree: first.isFree ?? true,
        priceText: first.priceText ?? "",
      },
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "5文字以上の告知文を入力してください。" }, { status: 400 });
    }
    console.error("[submissions/parse] 自動解析に失敗しました。", err);
    return NextResponse.json({ error: "自動解析に失敗しました。" }, { status: 500 });
  }
}
