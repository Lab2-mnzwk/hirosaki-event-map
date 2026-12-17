"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarPlus, CheckCircle2, ArrowRight, Sparkles, ShieldCheck, AlertTriangle } from "lucide-react";
import { CATEGORY_LABELS, MUNICIPALITIES } from "@/data/municipalities";
import { SEED_VENUES } from "@/data/venues";
import { getTodayJstKey } from "@/lib/date-utils";
import type { EventCategory, MunicipalityCode } from "@/types/domain";

export default function SubmitEventPage() {
  const [organizerName, setOrganizerName] = useState("");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [category, setCategory] = useState<EventCategory>("marche");
  const [date, setDate] = useState(getTodayJstKey());
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("15:00");
  const [municipalityCode, setMunicipalityCode] = useState<MunicipalityCode>("hirosaki");
  const [venueId, setVenueId] = useState("");
  const [customVenueName, setCustomVenueName] = useState("");
  const [customAddress, setCustomAddress] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [isFree, setIsFree] = useState(true);
  const [priceText, setPriceText] = useState("");
  const [isPublicEventConfirmed, setIsPublicEventConfirmed] = useState(false);
  const [websiteTrap, setWebsiteTrap] = useState("");

  // 告知文コピペ自動入力用
  const [pasteText, setPasteText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [parseNotice, setParseNotice] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdTitle, setCreatedTitle] = useState<string | null>(null);

  const muniVenues = SEED_VENUES.filter((v) => v.municipalityCode === municipalityCode);

  const handleAutoFill = async () => {
    if (pasteText.trim().length < 5) return;
    setParsing(true);
    setParseWarnings([]);
    setParseNotice(null);
    try {
      const res = await fetch("/api/submissions/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText: pasteText }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setParseWarnings([json.warning ?? json.error ?? "自動読み取りできませんでした。"]);
      } else {
        const d = json.draft;
        if (d.title) setTitle(d.title);
        if (d.summary) setSummary(d.summary);
        if (d.category) setCategory(d.category);
        if (d.date) setDate(d.date);
        if (d.startTime) setStartTime(d.startTime);
        if (d.endTime) setEndTime(d.endTime);
        if (d.municipalityCode) setMunicipalityCode(d.municipalityCode);
        setVenueId(d.venueId ?? "");
        setCustomVenueName(d.customVenueName ?? "");
        setCustomAddress(d.customAddress ?? "");
        setIsFree(Boolean(d.isFree));
        if (d.priceText) setPriceText(d.priceText);
        if (Array.isArray(json.warnings) && json.warnings.length > 0) {
          setParseWarnings(json.warnings);
        }
        setParseNotice("告知文から下のフォームへ自動入力しました。内容を確認・修正のうえ送信してください。");
      }
    } finally {
      setParsing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreatedTitle(null);
    if (!isPublicEventConfirmed) {
      setError("一般公開イベントであることの確認チェックが必要です。");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizerName,
          title,
          summary,
          category,
          date,
          startTime,
          endTime,
          municipalityCode,
          venueId,
          customVenueName,
          customAddress,
          sourceUrl,
          isFree,
          priceText,
          isPublicEventConfirmed: true,
          websiteTrap,
        }),
      });
      const json = (await res.json()) as { error?: string; event?: { title: string } };
      if (!res.ok) {
        setError(json.error ?? "投稿に失敗しました。");
      } else {
        setCreatedTitle(json.event?.title ?? title);
        setTitle("");
        setSummary("");
        setCustomVenueName("");
        setSourceUrl("");
      }
    } catch {
      setError("通信エラーが発生しました。");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto w-full px-4 py-8 space-y-6">
      <div className="space-y-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-900">
          <CalendarPlus className="w-3.5 h-3.5" />
          個人アカウント・年齢制限アカウント・単発開催向け
        </span>
        <h1 className="text-2xl font-bold text-[#162a42]">単発イベント手動投稿フォーム</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Instagram 個人アカウント運用の方、酒蔵・バーなど年齢制限アカウントの方、またはWebサイトや紙チラシ中心の単発イベントを直接申請できます。
        </p>
        <div className="flex items-center gap-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>
            <strong>悪用・いたずら防止のため承認制です：</strong>送信された内容は自動で地図に公開されず、管理者が内容を確認・承認した後に公開されます。
          </span>
        </div>
      </div>

      {/* 告知文コピペ自動入力ボックス */}
      <div className="bg-[#faf9f6] border border-slate-200 rounded-2xl p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-[#162a42] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#c84b31]" />
            <span>かんたん入力：Instagramの告知文をそのまま貼り付けて自動入力</span>
          </div>
          <button
            type="button"
            disabled={parsing || pasteText.trim().length < 5}
            onClick={handleAutoFill}
            className="px-3 py-1.5 rounded-lg bg-[#c84b31] hover:bg-rose-800 text-white text-xs font-bold disabled:opacity-40 transition-colors"
          >
            {parsing ? "読み取り中..." : "告知文から自動入力"}
          </button>
        </div>
        <textarea
          rows={3}
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          placeholder="例：【冬のこみせクラフト市】12月24日 10:00〜15:30 会場：黒石市中町こみせ通り 松の湯交流館 入場無料..."
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
        />
        {parseNotice && <div className="text-[11px] font-medium text-emerald-800">{parseNotice}</div>}
        {parseWarnings.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-[11px] text-amber-950 space-y-1">
            {parseWarnings.map((w, i) => (
              <div key={i} className="flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {createdTitle && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-start gap-3 text-sm text-emerald-900">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-bold">「{createdTitle}」をレビューキューへ登録しました！</div>
            <Link href="/admin" className="inline-flex items-center gap-1 text-xs font-semibold underline">
              管理画面のレビューキューで公開承認する <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 font-medium">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
        {/* スパムボット対策の非表示フィールド */}
        <input
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={websiteTrap}
          onChange={(e) => setWebsiteTrap(e.target.value)}
          className="hidden"
          aria-hidden="true"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">主催者名・団体名 *</span>
            <input
              type="text"
              required
              value={organizerName}
              onChange={(e) => setOrganizerName(e.target.value)}
              placeholder="例：岩木山ふもと珈琲クラブ"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">カテゴリ *</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as EventCategory)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
            >
              {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-bold text-slate-700">イベント名 *</span>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例：冬のあったかシードル＆焼き菓子マルシェ"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-bold text-slate-700">イベント概要（10〜400字） *</span>
          <textarea
            required
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="内容・見どころ・対象者・持ち物などを簡潔にご記入ください。"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">開催日 *</span>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">開始時刻 *</span>
            <input
              type="time"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">終了時刻（任意）</span>
            <input
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">開催市町村（9市町村） *</span>
            <select
              value={municipalityCode}
              onChange={(e) => {
                setMunicipalityCode(e.target.value as MunicipalityCode);
                setVenueId("");
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
            >
              {MUNICIPALITIES.map((m) => (
                <option key={m.code} value={m.code}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">主要会場から選択（任意）</span>
            <select
              value={venueId}
              onChange={(e) => setVenueId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
            >
              <option value="">一覧にない場合は下欄に手入力</option>
              {muniVenues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {!venueId && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">会場名（自由入力）</span>
              <input
                type="text"
                value={customVenueName}
                onChange={(e) => setCustomVenueName(e.target.value)}
                placeholder="例：〇〇公民館 2階"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">住所（任意）</span>
              <input
                type="text"
                value={customAddress}
                onChange={(e) => setCustomAddress(e.target.value)}
                placeholder="例：青森県弘前市〇〇1-2-3"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">元投稿 / 公式案内 URL（任意）</span>
            <input
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://www.instagram.com/p/..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </label>

          <div className="space-y-1">
            <span className="text-xs font-bold text-slate-700 block">参加費</span>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={isFree}
                  onChange={(e) => setIsFree(e.target.checked)}
                  className="accent-[#162a42]"
                />
                無料
              </label>
              <input
                type="text"
                value={priceText}
                onChange={(e) => setPriceText(e.target.value)}
                placeholder="例：入場無料（体験500円）"
                className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-xl"
              />
            </div>
          </div>
        </div>

        <label className="flex items-start gap-2.5 pt-2 border-t border-slate-100 cursor-pointer">
          <input
            type="checkbox"
            checked={isPublicEventConfirmed}
            onChange={(e) => setIsPublicEventConfirmed(e.target.checked)}
            className="mt-1 accent-[#162a42]"
          />
          <span className="text-xs text-slate-700 leading-relaxed">
            <strong>【必須】</strong>このイベントは一般公開イベントであり、フォロワー限定・会員限定・身内向けのクローズド企画ではありません。
          </span>
        </label>

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-2.5 rounded-xl bg-[#162a42] hover:bg-[#1e3a5f] text-white text-sm font-bold transition-colors disabled:opacity-50"
        >
          {submitting ? "送信中..." : "単発イベントを投稿申請する"}
        </button>
      </form>
    </div>
  );
}
