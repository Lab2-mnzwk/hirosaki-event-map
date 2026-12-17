"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MapPin, UserPlus, CalendarPlus, ShieldCheck } from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "広域マップ×時系列", icon: MapPin },
  { href: "/register", label: "Instagram連携登録", icon: UserPlus },
  { href: "/submit", label: "単発イベント投稿", icon: CalendarPlus },
  { href: "/admin", label: "管理・外部AI連携", icon: ShieldCheck },
];

export function Navbar() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-[1100] border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
      <div className="max-w-[1600px] mx-auto px-4 h-14 flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2.5 shrink-0 group">
          <span className="w-8 h-8 rounded-xl bg-[#162a42] text-white flex items-center justify-center shadow-sm group-hover:bg-[#c84b31] transition-colors">
            <MapPin className="w-4 h-4" />
          </span>
          <div className="leading-tight">
            <div className="text-sm font-bold tracking-tight text-[#162a42]">
              弘前・周辺9市町村 イベントマップ
            </div>
            <div className="text-[11px] text-slate-500 hidden sm:block">
              弘前市＋隣接8市町村｜自治体・公的 × 地域・民間
            </div>
          </div>
        </Link>

        <nav className="flex items-center gap-1 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-colors ${
                  active
                    ? "bg-[#162a42] text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-[#162a42]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
