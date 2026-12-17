"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";

/** ログイン後の遷移先は /admin 配下に限定（オープンリダイレクト防止） */
function resolveNextPath(): string {
  if (typeof window === "undefined") return "/admin";
  const next = new URLSearchParams(window.location.search).get("next") ?? "/admin";
  return /^\/admin(?:\/|$)/.test(next) && !next.startsWith("/admin/login") ? next : "/admin";
}

export default function AdminLoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "ログインに失敗しました。");
        return;
      }
      window.location.href = resolveNextPath();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-sm mx-auto w-full px-4 py-16">
      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
        <h1 className="text-lg font-bold text-[#162a42] flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#2d6a4f]" />
          管理コンソール ログイン
        </h1>
        <label className="block text-xs font-semibold text-slate-600">
          管理者パスワード
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#162a42]/20"
            required
          />
        </label>
        {error && <p className="text-xs text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={submitting || !password}
          className="w-full py-2 rounded-lg bg-[#162a42] text-white text-sm font-semibold disabled:opacity-50"
        >
          {submitting ? "確認中…" : "ログイン"}
        </button>
      </form>
    </div>
  );
}
