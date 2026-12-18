"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  ShieldCheck,
  Instagram,
  Clock,
  Sparkles,
  UserCheck,
  LayoutList,
  Presentation,
  ArrowRight,
} from "lucide-react";

interface SlideItem {
  step: string;
  title: string;
  lead: string;
  points: string[];
  accentBg: string;
  accentBorder: string;
  badgeText: string;
  visual: "overview" | "account" | "apply" | "post" | "safety";
}

const SLIDES: SlideItem[] = [
  {
    step: "SLIDE 1",
    title: "タグを付けた投稿「のみ」が地図に載ります",
    lead: "普段の営業案内やフォロワー向けの投稿は一切拾われません。イベント告知の投稿に指定タグを付けた場合のみ、自動でマップに掲載されます。",
    points: [
      "対象エリア：弘前市＋隣接8市町村の一般公開イベント",
      "掲載は無料・元投稿（Instagram）へ直接リンクします",
      "タグを付けなければ普段の投稿は対象外なので安心です",
    ],
    accentBg: "bg-emerald-50/80",
    accentBorder: "border-emerald-200",
    badgeText: "オプトイン方式",
    visual: "overview",
  },
  {
    step: "SLIDE 2",
    title: "事前確認：公開プロアカウントかチェック",
    lead: "Instagramの仕様上、自動連携できるのは「公開のビジネス／クリエイターアカウント（プロアカウント）」です。",
    points: [
      "プロアカウントへの切替はInstagramアプリ設定から無料・数分で完了",
      "非公開（鍵）アカウント・個人アカウントは自動取得の対象外です",
      "個人アカウントや1回のみの開催は、登録不要の投稿フォームをご利用ください",
    ],
    accentBg: "bg-sky-50/80",
    accentBorder: "border-sky-200",
    badgeText: "事前準備",
    visual: "account",
  },
  {
    step: "SLIDE 3",
    title: "フォームから申請 → 運営が承認",
    lead: "Instagram連携ページからアカウント名と主な活動エリアを送るだけ（約1分）。運営が確認して承認すると連携がスタートします。",
    points: [
      "ご自身が管理するアカウントをご申請ください",
      "なりすまし防止のため、初回のみInstagram DMで確認する場合があります",
      "掲載停止したいときはいつでも取り下げ可能です",
    ],
    accentBg: "bg-indigo-50/80",
    accentBorder: "border-indigo-200",
    badgeText: "初回のみ",
    visual: "apply",
  },
  {
    step: "SLIDE 4",
    title: "本文に「日時・会場」とタグを書いて投稿",
    lead: "承認後は普段どおりInstagramに投稿するのみです。1日4回（5時・11時・17時・23時ごろ）の自動巡回で地図に反映されます。本文に日時・会場がない場合はチラシ画像の解析も試みます（運営確認後に公開）。",
    points: [
      "キャプション本文に「開催日・時間・会場名」と #弘前周辺イベントマップ を記載",
      "チラシ画像の中のみに書かれた場合も補助解析しますが、本文への明記が最も正確で速く反映されます",
      "対象はフィード・リール投稿（直近8件）。ストーリーズは対象外です",
    ],
    accentBg: "bg-amber-50/80",
    accentBorder: "border-amber-200",
    badgeText: "1日4回自動反映",
    visual: "post",
  },
  {
    step: "SLIDE 5",
    title: "安心ルールと運用上のポイント",
    lead: "地域の主催者さまが安心して使えるよう、誤収集や2重掲載を防ぐ仕組みを入れています。",
    points: [
      "「フォロワー限定」「会員限定」「身内向け」等の表現がある投稿は自動除外",
      "事前告知＋前日リマインド等で2回投稿しても、重複チェックで2重掲載を防止",
      "投稿後の修正・削除は自動反映されないため、変更時は元投稿更新＋必要に応じてご連絡ください",
    ],
    accentBg: "bg-rose-50/70",
    accentBorder: "border-rose-200",
    badgeText: "安心設計",
    visual: "safety",
  },
];

function SlideVisual({ kind }: { kind: SlideItem["visual"] }) {
  if (kind === "overview") {
    return (
      <div className="rounded-xl bg-white border border-emerald-200 p-3 text-xs space-y-2 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-bold text-[#162a42]">
            <Instagram className="w-4 h-4 text-[#c84b31]" />
            イベント告知投稿
          </span>
          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-bold text-[10px]">
            タグ付きのみ取得
          </span>
        </div>
        <div className="rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-700 leading-relaxed">
          週末マルシェを開催します！
          <br />
          <span className="font-bold text-emerald-800">#弘前周辺イベントマップ</span>
        </div>
        <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          タグなし投稿・日常投稿はスキップされます
        </div>
      </div>
    );
  }
  if (kind === "account") {
    return (
      <div className="rounded-xl bg-white border border-sky-200 p-3 text-xs space-y-2 shadow-2xs">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2">
            <div className="font-bold text-emerald-900 text-[11px]">◎ 自動連携OK</div>
            <div className="text-[11px] text-slate-700 mt-0.5">
              公開ビジネス／クリエイター（プロアカウント）
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
            <div className="font-bold text-slate-700 text-[11px]">△ 自動連携対象外</div>
            <div className="text-[11px] text-slate-600 mt-0.5">
              個人アカウント・非公開（鍵）→ 投稿フォーム利用可
            </div>
          </div>
        </div>
        <a
          href="#ig-pro-guide"
          className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-800 hover:text-sky-950 underline underline-offset-2 pt-0.5"
        >
          <span>プロアカウントへの無料切替手順（画像付き）を下で見る ↓</span>
        </a>
      </div>
    );
  }
  if (kind === "apply") {
    return (
      <div className="rounded-xl bg-white border border-indigo-200 p-3 text-xs space-y-2 shadow-2xs">
        <div className="flex items-center gap-2 text-[#162a42] font-bold">
          <UserCheck className="w-4 h-4 text-indigo-600" />
          申請 → 確認・承認 → 連携スタート
        </div>
        <p className="text-[11px] text-slate-600 leading-relaxed">
          入力は「主催者名・Instagramユーザー名・主な活動市町村」の3点が中心。承認後すぐに対象となります。
        </p>
      </div>
    );
  }
  if (kind === "post") {
    return (
      <div className="rounded-xl bg-white border border-amber-200 p-3 text-xs space-y-2 shadow-2xs">
        <div className="flex items-center justify-between text-[11px] font-bold text-[#162a42]">
          <span className="inline-flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-amber-600" />
            本文の書き方イメージ
          </span>
          <span className="inline-flex items-center gap-1 text-amber-800">
            <Clock className="w-3.5 h-3.5" />
            5時 / 11時 / 17時 / 23時
          </span>
        </div>
        <div className="rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-700 font-mono leading-relaxed">
          【冬の手づくりマルシェ】
          <br />
          日時：1月18日(日) 10:00〜15:00
          <br />
          会場：中町こみせ通り 松の湯交流館
          <br />
          入場無料・親子歓迎！
          <br />
          <span className="font-bold text-emerald-800">#弘前周辺イベントマップ</span>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-xl bg-white border border-rose-200 p-3 text-xs space-y-1.5 shadow-2xs">
      <div className="font-bold text-[#162a42] flex items-center gap-1.5">
        <ShieldCheck className="w-4 h-4 text-[#c84b31]" />
        安心のための3つの仕組み
      </div>
      <div className="grid grid-cols-3 gap-1.5 text-[10px] text-center pt-1">
        <div className="rounded-lg bg-slate-50 p-2 font-semibold text-slate-700">限定投稿は<br />自動除外</div>
        <div className="rounded-lg bg-slate-50 p-2 font-semibold text-slate-700">2重投稿を<br />自動チェック</div>
        <div className="rounded-lg bg-slate-50 p-2 font-semibold text-slate-700">元投稿へ<br />直接リンク</div>
      </div>
    </div>
  );
}

export function InstagramGuideSlides() {
  const [index, setIndex] = useState(0);
  const [listMode, setListMode] = useState(false);
  const [copied, setCopied] = useState(false);
  const touchStartX = useRef<number | null>(null);

  const slide = SLIDES[index];
  const prev = () => setIndex((i) => Math.max(0, i - 1));
  const next = () => setIndex((i) => Math.min(SLIDES.length - 1, i + 1));

  const copyTag = async () => {
    try {
      await navigator.clipboard.writeText("#弘前周辺イベントマップ");
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <section aria-label="Instagram掲載のスライド手順ガイド" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-[#162a42]">
            Instagramから掲載する手順（全5枚）
          </h2>
          <p className="text-xs text-slate-500">
            お店・団体でイベント告知をされている方向けのスライドガイドです
          </p>
        </div>
        <button
          type="button"
          onClick={() => setListMode((v) => !v)}
          className="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
        >
          {listMode ? <Presentation className="w-4 h-4" /> : <LayoutList className="w-4 h-4" />}
          <span>{listMode ? "スライド表示に戻す" : "全5枚を一覧で見る"}</span>
        </button>
      </div>

      {listMode ? (
        <div className="space-y-3">
          {SLIDES.map((item) => (
            <article
              key={item.step}
              className={`rounded-2xl border ${item.accentBorder} ${item.accentBg} p-4 sm:p-5 space-y-3`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-[#162a42] text-white text-[11px] font-bold">
                  {item.step}
                </span>
                <span className="text-[11px] font-semibold text-slate-600">{item.badgeText}</span>
              </div>
              <h3 className="text-base font-bold text-[#162a42]">{item.title}</h3>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">{item.lead}</p>
              <SlideVisual kind={item.visual} />
              <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                {item.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      ) : (
        <div
          className={`rounded-2xl border ${slide.accentBorder} ${slide.accentBg} p-4 sm:p-6 space-y-4 transition-colors`}
          onTouchStart={(e) => {
            touchStartX.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (touchStartX.current === null) return;
            const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
            touchStartX.current = null;
            if (dx < -45) next();
            if (dx > 45) prev();
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#162a42] text-white text-[11px] font-bold">
                {index + 1} / {SLIDES.length}
              </span>
              <span className="text-xs font-semibold text-slate-600">{slide.badgeText}</span>
            </div>
            <button
              type="button"
              onClick={copyTag}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-[#162a42] hover:bg-slate-50"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? "コピーしました" : "#弘前周辺イベントマップ"}</span>
            </button>
          </div>

          <div className="space-y-2">
            <h3 className="text-lg font-bold text-[#162a42] leading-snug">{slide.title}</h3>
            <p className="text-sm text-slate-700 leading-relaxed">{slide.lead}</p>
          </div>

          <SlideVisual kind={slide.visual} />

          <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 list-disc pl-5">
            {slide.points.map((p) => (
              <li key={p} className="leading-relaxed">{p}</li>
            ))}
          </ul>

          {/* スライド操作バー */}
          <div className="pt-2 flex items-center justify-between gap-2 border-t border-slate-900/10">
            <button
              type="button"
              onClick={prev}
              disabled={index === 0}
              className="inline-flex items-center gap-1 min-h-11 px-3 rounded-xl bg-white border border-slate-200 text-xs font-bold text-[#162a42] disabled:opacity-35 hover:bg-slate-50"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>前へ</span>
            </button>

            <div className="flex items-center gap-1.5" role="tablist" aria-label="スライド切替">
              {SLIDES.map((s, i) => (
                <button
                  key={s.step}
                  type="button"
                  role="tab"
                  aria-selected={i === index}
                  aria-label={`スライド ${i + 1}: ${s.title}`}
                  onClick={() => setIndex(i)}
                  className={`h-2.5 rounded-full transition-all ${
                    i === index ? "w-6 bg-[#162a42]" : "w-2.5 bg-slate-300 hover:bg-slate-400"
                  }`}
                />
              ))}
            </div>

            {index < SLIDES.length - 1 ? (
              <button
                type="button"
                onClick={next}
                className="inline-flex items-center gap-1 min-h-11 px-3.5 rounded-xl bg-[#162a42] text-white text-xs font-bold hover:bg-[#1e3a5f]"
              >
                <span>次へ</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <Link
                href="/register"
                className="inline-flex items-center gap-1 min-h-11 px-3.5 rounded-xl bg-[#c84b31] text-white text-xs font-bold hover:bg-rose-800"
              >
                <span>登録申請へ</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
