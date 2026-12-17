import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDataStore } from "@/lib/data";
import { requireAdmin } from "@/lib/auth/admin-session";

const reviewSchema = z.object({
  eventId: z.string().min(1),
  action: z.enum(["publish", "exclude_private", "archive", "mark_cancelled", "mark_postponed"]),
});

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = reviewSchema.parse(body);
    const updated = await getDataStore().transact((store) => {
      const target = store.events.find((e) => e.id === parsed.eventId);
      if (!target) return null;

      // 管理者の判断が優先：自動非公開の印を外し、再巡回で自動復帰させない
      target.autoHiddenReason = null;

      switch (parsed.action) {
        case "publish":
          target.publishStatus = "published";
          target.visibilityScope = "open_public";
          target.reviewReasons = [];
          break;
        case "exclude_private":
          target.publishStatus = "excluded_private";
          target.visibilityScope = "community_limited";
          break;
        case "archive":
          target.publishStatus = "archived";
          break;
        case "mark_cancelled":
          target.eventStatus = "cancelled";
          target.publishStatus = "published";
          break;
        case "mark_postponed":
          target.eventStatus = "postponed";
          target.publishStatus = "published";
          break;
      }
      return target;
    });

    if (!updated) {
      return NextResponse.json({ error: "対象イベントが見つかりません。" }, { status: 404 });
    }
    return NextResponse.json({ event: updated });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "不正なレビューアクションです。" }, { status: 400 });
    }
    console.error("[admin/review] レビュー更新に失敗しました。", err);
    return NextResponse.json({ error: "レビュー更新に失敗しました。" }, { status: 500 });
  }
}
