import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ADMIN_COOKIE_NAME,
  ADMIN_SESSION_TTL_SEC,
  createAdminSessionToken,
  getAdminAuthConfig,
  verifyAdminPassword,
} from "@/lib/auth/admin-session";

const loginSchema = z.object({ password: z.string().min(1).max(200) });

export async function POST(req: NextRequest) {
  const config = getAdminAuthConfig();
  if (!config) {
    return NextResponse.json(
      { error: "管理者認証が未設定です（ADMIN_PASSWORD / ADMIN_SESSION_SECRET を設定してください）。" },
      { status: 503 }
    );
  }

  const parsed = loginSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !(await verifyAdminPassword(parsed.data.password))) {
    // 総当たりを遅らせる
    await new Promise((resolve) => setTimeout(resolve, 800));
    return NextResponse.json({ error: "パスワードが違います。" }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE_NAME, await createAdminSessionToken(config.sessionSecret), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SEC,
  });
  return res;
}

/** ログアウト */
export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return res;
}
