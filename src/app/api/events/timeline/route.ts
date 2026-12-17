import { toPublicEvent } from "@/lib/public-event";
import { NextRequest, NextResponse } from "next/server";
import { getDataStore } from "@/lib/data";
import { MUNICIPALITIES } from "@/data/municipalities";
import type { EventCategory, MunicipalityCode, SourceTrustTier } from "@/types/domain";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");
  const municipalitiesParam = searchParams.get("municipalities");
  const sourcesParam = searchParams.get("sources");
  const categoriesParam = searchParams.get("categories");
  const query = (searchParams.get("q") ?? "").trim().toLowerCase();


  const muniFilter = municipalitiesParam
    ? (municipalitiesParam.split(",").filter(Boolean) as MunicipalityCode[])
    : null;
  const sourceFilter = sourcesParam
    ? (sourcesParam.split(",").filter(Boolean) as SourceTrustTier[])
    : null;
  const categoryFilter = categoriesParam
    ? (categoriesParam.split(",").filter(Boolean) as EventCategory[])
    : null;

  const fromMs = fromParam ? new Date(`${fromParam}T00:00:00+09:00`).getTime() : null;
  const toMs = toParam ? new Date(`${toParam}T23:59:59+09:00`).getTime() : null;
  if ((fromMs !== null && Number.isNaN(fromMs)) || (toMs !== null && Number.isNaN(toMs))) {
    return NextResponse.json({ error: "from / to は YYYY-MM-DD 形式で指定してください。" }, { status: 400 });
  }

  // DB側で期間の外枠（開始〜全日程の終端）を絞り込み、開催日程単位の重なり判定は下で行う
  const published = await getDataStore().listPublishedEvents({
    fromIso: fromMs !== null ? new Date(fromMs).toISOString() : null,
    toIso: toMs !== null ? new Date(toMs).toISOString() : null,
  });

  const events = published
    .filter((ev) => ev.publishStatus === "published" && ev.visibilityScope === "open_public" && !ev.scheduleNote?.includes("仮設定"))
    .filter((ev) => {
      if (muniFilter && muniFilter.length > 0 && (!ev.municipalityCode || !muniFilter.includes(ev.municipalityCode))) {
        return false;
      }
      if (sourceFilter && sourceFilter.length > 0 && !sourceFilter.includes(ev.sourceTrustTier)) {
        return false;
      }
      if (categoryFilter && categoryFilter.length > 0 && !categoryFilter.includes(ev.category)) {
        return false;
      }
      if (query) {
        const hay = `${ev.title} ${ev.summary} ${ev.venueName} ${ev.organizerName} ${ev.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      if (fromMs !== null && toMs !== null) {
        const hasOverlap = ev.occurrences.some((occ) => {
          const s = new Date(occ.startAt).getTime();
          const e = occ.endAt ? new Date(occ.endAt).getTime() : s;
          return s <= toMs && e >= fromMs;
        });
        if (!hasOverlap) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(a.firstStartAt).getTime() - new Date(b.firstStartAt).getTime());

  return NextResponse.json(
    {
      municipalities: MUNICIPALITIES,
      total: events.length,
      events: events.map(toPublicEvent),
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
