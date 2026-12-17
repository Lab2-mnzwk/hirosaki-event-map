import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withPublicationLock, CRAWL_BUSY_MESSAGE } from "@/lib/data";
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
    const lock = await withPublicationLock((store) => {
      const target = store.events.find((e) => e.id === parsed.eventId);
      if (!target) return null;

      const conflict = "状態が変わりました。一覧を更新して確認してください。";
      if (target.publishStatus !== "needs_review" && target.publishStatus !== "published") return conflict;

      if (parsed.action === "archive") {
        target.publishStatus = "archived";
      } else if (parsed.action === "exclude_private") {
        target.publishStatus = "excluded_private";
        target.visibilityScope = "community_limited";
      } else {
        if (target.publishStatus !== "needs_review" || target.visibilityScope === "community_limited") return conflict;
        if (target.organizerId && !store.organizers.some(o => o.id === target.organizerId && o.status === "active")) {
          return "主催者が承認済みでないため公開できません。";
        }
        if (!target.occurrences.length || target.scheduleNote?.includes("仮設定")) {
          return "開催日が未確定です。日付を確認して再登録してください。";
        }
        if (parsed.action === "mark_cancelled") target.eventStatus = "cancelled";
        if (parsed.action === "mark_postponed") target.eventStatus = "postponed";
        target.publishStatus = "published";
        target.visibilityScope = "open_public";
        target.reviewReasons = [];
        target.possibleDuplicateOf = null;
      }
      target.autoHiddenReason = null;
      return target;
    });
    if (!lock.acquired) return NextResponse.json({ error: CRAWL_BUSY_MESSAGE }, { status: 409 });
    const updated = lock.value;
    if (typeof updated === "string") return NextResponse.json({ error: updated }, { status: 409 });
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
