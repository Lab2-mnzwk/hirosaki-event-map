import { NextResponse, type NextRequest } from "next/server";
import { isUsableSecret, safeEqual, signHmac, verifyHmac } from "@/lib/auth/secrets";

/**
 * 管理者セッション（MVP 用の単一パスワード方式）
 *
 * - ADMIN_PASSWORD でログイン → HMAC 署名付き HttpOnly Cookie を発行
 * - middleware.ts と各 Route Handler の両方で検証する（middleware 単独に依存しない二重化）
 * - 将来 Supabase Auth（app_metadata.role = 'admin'）へ置き換える場合も、
 *   isAdminRequest / requireAdmin の中身を差し替えるだけで呼び出し側は変更不要。
 */

export const ADMIN_COOKIE_NAME = "hem_admin_session";
export const ADMIN_SESSION_TTL_SEC = 12 * 60 * 60;

interface AdminAuthConfig {
  password: string;
  sessionSecret: string;
}

export function getAdminAuthConfig(): AdminAuthConfig | null {
  const password = process.env.ADMIN_PASSWORD;
  const sessionSecret = process.env.ADMIN_SESSION_SECRET;
  if (!isUsableSecret(password, 12) || !isUsableSecret(sessionSecret, 32)) return null;
  return { password, sessionSecret };
}

export async function createAdminSessionToken(sessionSecret: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ADMIN_SESSION_TTL_SEC;
  const payload = `admin.${exp}`;
  return `${payload}.${await signHmac(sessionSecret, payload)}`;
}

export async function verifyAdminSessionToken(token: string, sessionSecret: string): Promise<boolean> {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "admin") return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
  return verifyHmac(sessionSecret, `${parts[0]}.${parts[1]}`, parts[2]);
}

export async function verifyAdminPassword(input: string): Promise<boolean> {
  const config = getAdminAuthConfig();
  if (!config) return false;
  return safeEqual(input, config.password);
}

export async function isAdminRequest(req: NextRequest): Promise<boolean> {
  const config = getAdminAuthConfig();
  if (!config) return false;
  const token = req.cookies.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) return false;
  return verifyAdminSessionToken(token, config.sessionSecret);
}

/**
 * Route Handler 冒頭で呼ぶ。認証 OK なら null、NG ならそのまま返すべきレスポンス。
 *   const denied = await requireAdmin(req); if (denied) return denied;
 */
export async function requireAdmin(req: NextRequest): Promise<NextResponse | null> {
  if (!getAdminAuthConfig()) {
    return NextResponse.json(
      { error: "管理者認証が未設定です（ADMIN_PASSWORD / ADMIN_SESSION_SECRET を設定してください）。" },
      { status: 503 }
    );
  }
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: "管理者ログインが必要です。" }, { status: 401 });
  }
  return null;
}
