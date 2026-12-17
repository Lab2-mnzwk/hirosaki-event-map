"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MapPin, UserPlus, CalendarPlus, ShieldCheck, BookOpen, Menu, X } from "lucide-react";
import { LAB2_CONTACT_URL, LAB2_URL } from "@/components/SiteFooter";

const NAV_ITEMS = [
  { href: "/", label: "地図で探す", icon: MapPin },
  { href: "/guide", label: "使い方", icon: BookOpen },
  { href: "/register", label: "Instagramで掲載", icon: UserPlus },
  { href: "/submit", label: "イベントを投稿", icon: CalendarPlus },
  { href: "/admin", label: "管理者用", icon: ShieldCheck },
];

export function Navbar() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header onKeyDown={e => { if (e.key === "Escape") setMenuOpen(false); }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setMenuOpen(false); }} className="sticky top-0 z-[1100] border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
      <div className="max-w-[1600px] mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
        <Link href="/" onClick={() => setMenuOpen(false)} className="flex items-center gap-2 min-w-0 group">
          <span className="shrink-0 w-8 h-8 rounded-xl bg-[#162a42] text-white flex items-center justify-center shadow-sm group-hover:bg-[#c84b31] transition-colors">
            <MapPin className="w-4 h-4" />
          </span>
          <div className="leading-tight">
            <div className="text-sm max-[360px]:text-xs font-bold tracking-tight text-[#162a42]">
              <span className="sm:hidden">弘前イベントマップ</span><span className="hidden sm:inline">弘前・周辺9市町村 イベントマップ</span>
            </div>
            <div className="text-[11px] text-slate-500 hidden sm:block">
              弘前市＋隣接8市町村｜自治体・公的 × 地域・民間
            </div>
          </div>
        </Link>

        <Link href="/submit" onClick={() => setMenuOpen(false)}
          className="ml-auto lg:hidden shrink-0 min-h-11 inline-flex items-center gap-1 font-bold text-xs text-[#af3a24] px-1.5">
          <CalendarPlus size={16} />投稿
        </Link>
        <button className="grid lg:hidden size-11 shrink-0 place-items-center rounded-lg hover:bg-slate-100"
          type="button" aria-expanded={menuOpen} aria-controls="main-navigation" aria-label={menuOpen ? "メニューを閉じる" : "メニューを開く"}
          onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
        <nav id="main-navigation" className={`items-stretch gap-1 max-lg:absolute max-lg:inset-x-0 max-lg:top-full max-lg:bg-white max-lg:p-3 max-lg:shadow-lg max-lg:flex-col lg:flex lg:items-center lg:overflow-x-auto ${menuOpen ? "flex" : "hidden"}`}>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            const isAdmin = item.href === "/admin";
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={`flex max-lg:min-h-11 items-center gap-1.5 rounded-lg whitespace-nowrap transition-colors ${
                  isAdmin ? "lg:ml-2 px-2 py-1 text-[11px] font-normal" : "px-3 py-1.5 text-xs sm:text-sm font-medium"
                } ${
                  active
                    ? "bg-[#162a42] text-white shadow-xs"
                    : isAdmin
                      ? "text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                      : "text-slate-600 hover:bg-slate-100 hover:text-[#162a42]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <div className="lg:hidden mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-3 px-2 text-xs text-slate-500">
            <a
              href={LAB2_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMenuOpen(false)}
              className="min-h-10 inline-flex items-center font-medium text-slate-600 underline underline-offset-2 hover:text-[#162a42]"
            >
              運営：Lab_2 ↗
            </a>
            <a
              href={LAB2_CONTACT_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMenuOpen(false)}
              className="min-h-10 inline-flex items-center font-medium text-slate-600 underline underline-offset-2 hover:text-[#162a42]"
            >
              お問い合わせ ↗
            </a>
          </div>
        </nav>
      </div>
    </header>
  );
}
