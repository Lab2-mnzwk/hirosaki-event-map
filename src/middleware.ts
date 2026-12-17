import { NextResponse, type NextRequest } from "next/server";
import { getAdminAuthConfig, isAdminRequest } from "@/lib/auth/admin-session";

/**
 * 管理画面・管理 API の入口ガード。
 * 各 Route Handler でも requireAdmin() で再検証しているため、ここは一次防御。
 */
const PUBLIC_PATHS = new Set(["/admin/login", "/api/admin/login"]);

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();

  // 主催者の新規登録申請（POST）だけは一般公開。一覧取得・更新は管理者のみ。
  if (pathname === "/api/organizers" && req.method === "POST") return NextResponse.next();

  if (await isAdminRequest(req)) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    const configured = Boolean(getAdminAuthConfig());
    return NextResponse.json(
      {
        error: configured
          ? "管理者ログインが必要です。"
          : "管理者認証が未設定です（ADMIN_PASSWORD / ADMIN_SESSION_SECRET を設定してください）。",
      },
      { status: configured ? 401 : 503 }
    );
  }

  const loginUrl = req.nextUrl.clone();
  loginUrl.pathname = "/admin/login";
  loginUrl.search = `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*", "/api/ingest/import", "/api/organizers"],
};
