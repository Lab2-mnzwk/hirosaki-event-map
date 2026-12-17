import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/admin-session";
import { getDataStore } from "@/lib/data";

export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const store = await getDataStore().snapshot();
  return NextResponse.json({
    reviewQueue: store.events.filter((e) => e.publishStatus === "needs_review"),
    publishedEvents: store.events
      .filter((e) => e.publishStatus === "published")
      .sort((a, b) => new Date(a.firstStartAt).getTime() - new Date(b.firstStartAt).getTime()),
    publishedCount: store.events.filter((e) => e.publishStatus === "published").length,
    excludedPrivateCount: store.events.filter((e) => e.publishStatus === "excluded_private").length,
    organizers: store.organizers,
    officialSources: store.officialSources,
    venues: store.venues,
    cronRuns: store.cronRuns,
  });
}
