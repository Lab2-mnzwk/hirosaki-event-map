import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDataStore } from "@/lib/data";
import { MUNICIPALITY_MAP } from "@/data/municipalities";
import type { EventRecord, MunicipalityCode } from "@/types/domain";
import { isSafeHttpUrl } from "@/lib/html-safety";
import { enforceSubmissionLimit } from "@/lib/submission-limit";
import { resolveEventLocation } from "@/lib/pipeline/location";

const submissionSchema = z.object({
  organizerName: z.string().min(2).max(80),
  title: z.string().min(2).max(100),
  summary: z.string().min(10).max(400),
  category: z.enum([
    "marche",
    "workshop",
    "exhibition",
    "music_stage",
    "kids_family",
    "food_drink",
    "sports_outdoor",
    "community",
    "festival",
    "other",
  ]),
  date: z.string().date(),
  endDate: z.string().date().optional().or(z.literal("")),
  startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional().or(z.literal("")),
  municipalityCode: z.enum([
    "hirosaki",
    "kuroishi",
    "hirakawa",
    "tsugaru",
    "owani",
    "fujisaki",
    "itayanagi",
    "tsuruta",
    "nishimeya",
  ]),
  venueId: z.string().optional().or(z.literal("")),
  customVenueName: z.string().max(100).optional().or(z.literal("")),
  customAddress: z.string().max(160).optional().or(z.literal("")),
  sourceUrl: z.string().url().refine(isSafeHttpUrl, "http/https のURLのみ指定できます").optional().or(z.literal("")),
  priceText: z.string().max(80).optional().or(z.literal("")),
  isFree: z.boolean().default(true),
  isPublicEventConfirmed: z.literal(true),
  /** スパムボット対策用ハニーポット（人間は空のまま送信） */
  websiteTrap: z.string().optional().or(z.literal("")),
});

export async function POST(req: NextRequest) {
  const limited = await enforceSubmissionLimit(req, "submit", 5);
  if (limited) return limited;
  try {
    const body = await req.json();
    // ハニーポットに値が入っていればボットとみなし、検知されにくいよう200で静かに破棄する
    if (body && typeof body.websiteTrap === "string" && body.websiteTrap.trim().length > 0) {
      return NextResponse.json({ ok: true, event: { title: "" } }, { status: 200 });
    }
    const parsed = submissionSchema.parse(body);
    const dataStore = getDataStore();
    const venues = await dataStore.listVenues();

    const matchedVenue = parsed.venueId ? venues.find((v) => v.id === parsed.venueId) : null;
    const muni = MUNICIPALITY_MAP[parsed.municipalityCode as MunicipalityCode];

    const endDate = parsed.endDate?.trim() || "";
    if (endDate && endDate < parsed.date) {
      return NextResponse.json(
        { error: "終了日は開催日（開始日）以降の日付を指定してください。" },
        { status: 400 }
      );
    }

    const isMultiDay = Boolean(endDate && endDate > parsed.date);
    if (!isMultiDay && parsed.endTime && parsed.endTime <= parsed.startTime) {
      return NextResponse.json({ error: "終了時刻は開始時刻より後にしてください。日をまたぐ場合は終了日も指定してください。" }, { status: 400 });
    }
    if (parsed.venueId && matchedVenue?.municipalityCode !== parsed.municipalityCode) {
      return NextResponse.json({ error: "市町村と会場の組み合わせを確認してください。" }, { status: 400 });
    }
    const startAt = `${parsed.date}T${parsed.startTime}:00+09:00`;
    const endAt = isMultiDay
      ? `${endDate}T${parsed.endTime || "23:59"}:00+09:00`
      : parsed.endTime
        ? `${parsed.date}T${parsed.endTime}:00+09:00`
        : null;
    const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
    const timeRange = parsed.endTime ? `${parsed.startTime}〜${parsed.endTime}` : `${parsed.startTime}〜`;
    const scheduleNote = isMultiDay ? `${md(parsed.date)}〜${md(endDate)}（会期） ${timeRange}` : timeRange;

    // 会場一覧にない手入力の場合も、会場辞書照合＋住所があれば無料の国土地理院APIで座標を自動解決する
    let resolvedManual = null as Awaited<ReturnType<typeof resolveEventLocation>> | null;
    if (!matchedVenue && (parsed.customVenueName?.trim() || parsed.customAddress?.trim())) {
      const candidate = await resolveEventLocation({
        rawText: `${parsed.customVenueName ?? ""} ${parsed.customAddress ?? ""}`,
        rawVenueName: parsed.customVenueName?.trim() || null,
        rawAddress: parsed.customAddress?.trim() || null,
        hintedMunicipality: parsed.municipalityCode,
        venues: venues.filter((v) => v.municipalityCode === parsed.municipalityCode),
        enableExternalGeocoding: Boolean(parsed.customAddress?.trim()),
      });
      if (
        candidate.status === "resolved" &&
        candidate.municipalityCode === parsed.municipalityCode &&
        candidate.latitude !== null &&
        candidate.longitude !== null
      ) {
        resolvedManual = candidate;
      }
    }

    const newEvent: EventRecord = {
      id: `evt-manual-${crypto.randomUUID()}`,
      organizerId: null,
      organizerName: parsed.organizerName.trim(),
      sourceTrustTier: "community_manual",
      visibilityScope: "open_public",
      title: parsed.title.trim(),
      summary: parsed.summary.trim(),
      category: parsed.category,
      tags: [...(parsed.isFree ? ["無料"] : []), "手動投稿"],
      isFree: parsed.isFree,
      priceText: parsed.priceText || (parsed.isFree ? "入場・参加無料" : null),
      municipalityCode: parsed.municipalityCode,
      venueId: matchedVenue?.id ?? resolvedManual?.venueId ?? null,
      venueName: matchedVenue?.name ?? parsed.customVenueName?.trim() ?? resolvedManual?.venueName ?? `${muni.name}内会場`,
      rawLocationText: parsed.customVenueName?.trim() || matchedVenue?.name || null,
      resolvedAddress: matchedVenue?.address ?? parsed.customAddress?.trim() ?? resolvedManual?.address ?? `青森県${muni.name}`,
      resolvedLat: matchedVenue?.latitude ?? resolvedManual?.latitude ?? muni.centerLat,
      resolvedLng: matchedVenue?.longitude ?? resolvedManual?.longitude ?? muni.centerLng,
      locationSource: matchedVenue ? "master_dict" : resolvedManual?.locationSource ?? "manual",
      scheduleNote,
      firstStartAt: startAt,
      lastEndAt: endAt,
      occurrences: [
        {
          id: `occ-manual-${crypto.randomUUID()}`,
          startAt,
          endAt,
          isAllDay: false,
          datePrecision: isMultiDay ? "multi_day_range" : "exact_time",
        },
      ],
      primarySourceUrl: parsed.sourceUrl || null,
      attributionText: `単発イベント投稿フォーム（${parsed.organizerName.trim()}）`,
      sources: parsed.sourceUrl ? [
        {
          sourceType: "manual_form",
          sourceRole: "manual",
          label: "単発イベント投稿フォーム",
          url: parsed.sourceUrl,
          publishedAt: new Date().toISOString(),
        },
      ] : [],
      eventStatus: "scheduled",
      extractionConfidence: 0.9,
      reviewReasons: ["単発手動投稿のため公開前確認キューへ登録"],
      possibleDuplicateOf: null,
      publishStatus: "needs_review",
      createdAt: new Date().toISOString(),
    };

    await dataStore.insertEvent(newEvent);

    return NextResponse.json({ event: newEvent }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "入力内容を確認してください。", details: err.flatten() }, { status: 400 });
    }
    console.error("[submissions] 投稿処理に失敗しました。", err);
    return NextResponse.json({ error: "投稿処理に失敗しました。" }, { status: 500 });
  }
}
