import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDataStore } from "@/lib/data";
import type { MunicipalityCode, Organizer } from "@/types/domain";
import { requireAdmin } from "@/lib/auth/admin-session";
import { enforceSubmissionLimit } from "@/lib/submission-limit";

const registerSchema = z.object({
  displayName: z.string().min(2).max(80),
  igUsername: z.string().max(60).optional().nullable(),
  igAccountType: z.enum(["BUSINESS", "CREATOR", "PERSONAL", "UNKNOWN"]).default("BUSINESS"),
  igCollectionMode: z.enum(["hashtag_optin_only", "all_public_with_optout", "manual_only"]).default("hashtag_optin_only"),
  optinHashtags: z.array(z.string()).default(["弘前周辺イベントマップ", "弘前イベントマップ"]),
  optoutHashtags: z.array(z.string()).default(["フォロワー限定", "掲載不要", "身内向け"]),
  genres: z.array(z.string()).default([]),
  primaryMunicipalities: z.array(z.string()).min(1),
  defaultVenueId: z.string().optional().nullable(),
  consentAgreed: z.literal(true),
  consentImageCache: z.boolean().default(false),
});

const patchSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["pending", "active", "paused", "rejected"]).optional(),
  igCollectionMode: z.enum(["hashtag_optin_only", "all_public_with_optout", "manual_only"]).optional(),
});

/** 主催者一覧（IGユーザー名・同意情報を含むため管理者のみ） */
export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const store = await getDataStore().snapshot();
  return NextResponse.json({ organizers: store.organizers, venues: store.venues });
}

export async function POST(req: NextRequest) {
  const limited = await enforceSubmissionLimit(req, "register", 3);
  if (limited) return limited;
  try {
    const body = await req.json();
    const parsed = registerSchema.parse(body);
    const dataStore = getDataStore();

    const cleanUsername = parsed.igUsername ? parsed.igUsername.replace(/^@/, "").trim() || null : null;
    // 既定会場は会場マスターに存在するものだけ受け付ける
    const defaultVenueId =
      parsed.defaultVenueId && (await dataStore.listVenues()).some((v) => v.id === parsed.defaultVenueId)
        ? parsed.defaultVenueId
        : null;

    // なりすまし申請による無断収集を防ぐため、公開登録フォームからの初回申請は明示タグ限定モードに固定する
    const effectiveMode =
      parsed.igAccountType === "PERSONAL" ? "manual_only" : "hashtag_optin_only";

    const created: Organizer = {
      id: `org-${crypto.randomUUID()}`,
      igUsername: cleanUsername,
      igUserId: null,
      igAccountType: parsed.igAccountType,
      igCollectionMode: effectiveMode,
      optinHashtags: parsed.optinHashtags.map((t) => t.replace(/^#/, "").trim()).filter(Boolean),
      optoutHashtags: parsed.optoutHashtags.map((t) => t.replace(/^#/, "").trim()).filter(Boolean),
      displayName: parsed.displayName.trim(),
      genres: parsed.genres,
      primaryMunicipalities: parsed.primaryMunicipalities as MunicipalityCode[],
      defaultVenueId,
      consentVersion: "2026.12",
      consentImageCache: parsed.consentImageCache,
      consentAgreedAt: new Date().toISOString(),
      status: "pending",
      lastFetchedAt: null,
      consecutiveErrors: 0,
    };

    const outcome = await dataStore.insertOrganizer(created);
    if (outcome === "duplicate_ig_username") {
      return NextResponse.json(
        { error: `@${cleanUsername} はすでに登録申請されています。` },
        { status: 409 }
      );
    }

    return NextResponse.json({ organizer: created }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "入力内容を確認してください。", details: err.flatten() }, { status: 400 });
    }
    console.error("[organizers] 登録処理に失敗しました。", err);
    return NextResponse.json({ error: "登録処理に失敗しました。" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = patchSchema.parse(body);

    const outcome = await getDataStore().transact((store) => {
      const target = store.organizers.find((o) => o.id === parsed.id);
      if (!target) return null;

      if (parsed.status) target.status = parsed.status;
      if (parsed.igCollectionMode) target.igCollectionMode = parsed.igCollectionMode;

      // 停止（paused）・却下（rejected）時は、該当主催者の「開催中・今後」のイベントを即時非公開化（オプトアウト即時反映）。
      // 判定は終了日基準：開始済みでも会期中の複数日イベントを取り残さない。
      let archivedCount = 0;
      if (parsed.status === "paused" || parsed.status === "rejected") {
        const nowMs = Date.now();
        for (const ev of store.events) {
          if (ev.organizerId !== target.id || ev.publishStatus === "archived") continue;
          if (new Date(ev.lastEndAt ?? ev.firstStartAt).getTime() >= nowMs) {
            ev.publishStatus = "archived";
            archivedCount++;
          }
        }
      }

      return { organizer: target, archivedEvents: archivedCount };
    });

    if (!outcome) {
      return NextResponse.json({ error: "主催者が見つかりません。" }, { status: 404 });
    }
    return NextResponse.json(outcome);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "不正な更新パラメータです。" }, { status: 400 });
    }
    console.error("[organizers] 更新に失敗しました。", err);
    return NextResponse.json({ error: "更新に失敗しました。" }, { status: 500 });
  }
}
