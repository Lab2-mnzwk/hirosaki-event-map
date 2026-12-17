"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const LAB2_URL = "https://lab-2.jp/";
export const LAB2_CONTACT_URL = "https://lab-2.jp/profile#contact";

export function SiteFooter() {
  const pathname = usePathname();
  // 地図トップ（/）は 100dvh 固定レイアウトのため、一覧フッターとモバイルメニュー側に表示する
  if (pathname === "/") return null;

  return (
    <footer className="mt-auto border-t border-slate-200/80 bg-white/80">
      <div className="max-w-3xl mx-auto px-4 py-5 space-y-2.5 text-xs text-slate-500">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-center sm:text-left">
            運営：
            <a
              href={LAB2_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-slate-700 underline underline-offset-2 hover:text-[#162a42]"
            >
              Lab_2 ↗
            </a>
            <span className="ml-1.5 text-slate-400">（個人運営・非公式）</span>
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <Link href="/guide" className="hover:text-[#162a42] hover:underline underline-offset-2">
              使い方・ご注意
            </Link>
            <a
              href={LAB2_CONTACT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-slate-700 hover:text-[#162a42] underline underline-offset-2"
            >
              運営への連絡フォーム ↗
            </a>
          </div>
        </div>
        <p className="text-[11px] text-slate-400 text-center sm:text-left">
          閲覧数の集計に Vercel Web Analytics を使っています。Cookie は使わず、個人を特定できる情報は収集しません。
        </p>
      </div>
    </footer>
  );
}
