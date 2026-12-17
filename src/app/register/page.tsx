"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck, CheckCircle2, ArrowRight, Copy } from "lucide-react";
import { MUNICIPALITIES } from "@/data/municipalities";
import { SEED_VENUES } from "@/data/venues";
import type { IgAccountType, IgCollectionMode, MunicipalityCode } from "@/types/domain";

export default function RegisterOrganizerPage() {
  const [displayName, setDisplayName] = useState("");
  const [igUsername, setIgUsername] = useState("");
  const [igAccountType, setIgAccountType] = useState<IgAccountType>("BUSINESS");
  const igCollectionMode: IgCollectionMode = "hashtag_optin_only";
  const [optinTags, setOptinTags] = useState("弘前周辺イベントマップ, 弘前イベントマップ");
  const [optoutTags, setOptoutTags] = useState("フォロワー限定, 掲載不要, 身内向け, クローズド");
  const [copiedGuide, setCopiedGuide] = useState(false);
  const [selectedMunis, setSelectedMunis] = useState<MunicipalityCode[]>(["hirosaki"]);
  const [defaultVenueId, setDefaultVenueId] = useState("");
  const [consentAgreed, setConsentAgreed] = useState(false);
  const [consentImageCache, setConsentImageCache] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (successMsg || error) document.getElementById("registration-notice")?.focus();
  }, [successMsg, error]);

  const toggleMuni = (code: MunicipalityCode) => {
    setSelectedMunis((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!consentAgreed) {
      setError("掲載許諾への同意が必要です。");
      return;
    }
    if (selectedMunis.length === 0) {
      setError("主な活動市町村を1つ以上選択してください。");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/organizers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName,
          igUsername: igUsername || null,
          igAccountType,
          igCollectionMode,
          optinHashtags: optinTags.split(/[,、\s]+/).filter(Boolean),
          optoutHashtags: optoutTags.split(/[,、\s]+/).filter(Boolean),
          primaryMunicipalities: selectedMunis,
          defaultVenueId: defaultVenueId || null,
          consentAgreed: true,
          consentImageCache,
        }),
      });
      const json = (await res.json()) as { error?: string; organizer?: { displayName: string } };
      if (!res.ok) {
        setError(json.error ?? "登録に失敗しました。");
      } else {
        setSuccessMsg(
          `「${json.organizer?.displayName}」の申請を受け付けました。${igAccountType === "PERSONAL" ? "個人アカウントのイベントは投稿フォームからお送りください。" : "運営が内容を確認し、承認後に連携を開始します。"}`
        );
        setDisplayName("");
        setIgUsername("");
      }
    } catch {
      setError("通信エラーが発生しました。");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="public-entry max-w-3xl mx-auto w-full px-4 py-5 sm:py-8 space-y-5">
      <div className="space-y-3">
        <h1 className="text-2xl font-bold">Instagramでイベントを掲載</h1>
        <p className="text-sm leading-relaxed">定期的に告知するお店・団体の方向けです。公開のビジネス・クリエイターアカウントを申請し、承認後に一般向けの投稿で日時・会場をお知らせください。</p>
        <Link href="/submit" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold underline underline-offset-4">
          個人の方・今回だけの掲載は投稿フォームへ <ArrowRight size={16} />
        </Link>
      </div>
      <div className="rounded-2xl p-4 bg-emerald-50 text-emerald-950 space-y-3 border border-emerald-200">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="flex items-center gap-1"><ShieldCheck size={18} />#弘前周辺イベントマップ</strong>
          <button type="button" className="flex items-center gap-1 rounded-lg min-h-11 px-3 bg-white border border-emerald-300 font-bold text-xs"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText("#弘前周辺イベントマップ");
                setCopiedGuide(true);
                setTimeout(() => setCopiedGuide(false), 2500);
              } catch {
                setError("タグをコピーできませんでした。上のタグを長押ししてコピーしてください。");
              }
            }}>
            <Copy size={15} />{copiedGuide ? "コピーしました" : "タグをコピー"}
          </button>
        </div>
        <p className="text-sm leading-relaxed">初期設定では指定タグ付きの告知だけが対象です。フォロワーや会員限定の投稿にはタグを付けないでください。</p>
      </div>

      {successMsg && (
        <div tabIndex={-1} id="registration-notice" role="status" className="scroll-mt-20 bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-start gap-3 text-sm text-emerald-900">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-bold">{successMsg}</div>
            <Link href="/" className="inline-flex items-center gap-1 text-xs font-semibold underline">
              地図へ戻る <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}

      {error && !successMsg && (
        <div tabIndex={-1} id="registration-notice" role="alert" className="scroll-mt-20 bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 font-medium">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-xs space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">主催者名・団体名・店舗名 *</span>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="例：弘前てづくり市実行委員会"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162a42]/20"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">Instagram ユーザー名（@なし）{igAccountType !== "PERSONAL" && " *"}</span>
            <input
              type="text"
              required={igAccountType !== "PERSONAL"}
              autoCapitalize="none"
              pattern="@?[A-Za-z0-9._]+"
              value={igUsername}
              onChange={(e) => setIgUsername(e.target.value)}
              placeholder="例：hirosaki_craft_marche"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162a42]/20"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">Instagram アカウント種別</span>
            <select
              value={igAccountType}
              onChange={(e) => setIgAccountType(e.target.value as IgAccountType)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
            >
              <option value="BUSINESS">ビジネスアカウント</option>
              <option value="CREATOR">クリエイターアカウント</option>
              <option value="PERSONAL">個人アカウント（手動投稿運用）</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">基本の開催拠点（場所記載省略時の補完用・任意）</span>
            <select
              value={defaultVenueId}
              onChange={(e) => setDefaultVenueId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
            >
              <option value="">指定なし（投稿ごとに判定）</option>
              {SEED_VENUES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {igAccountType === "PERSONAL" ? (
          <p className="text-sm bg-amber-50 rounded-xl p-3">個人アカウントは手動投稿のみです。<Link className="underline font-bold" href="/submit">イベントを投稿する</Link></p>
        ) : <>
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <div className="text-xs font-bold text-slate-700">収集方式（明示タグ限定モード・安全運用）</div>
          <div className="p-3.5 rounded-xl border border-[#2d6a4f] bg-emerald-50/70 space-y-1.5">
            <div className="text-xs font-bold text-[#162a42] flex items-center justify-between gap-2">
              <span>明示タグ限定モード（標準）</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900">なりすまし・誤収集防止</span>
            </div>
            <p className="text-[11px] text-slate-700 leading-relaxed">
              指定ハッシュタグ（<strong>#弘前周辺イベントマップ</strong> ※<code>#弘前イベントマップ</code> も自動受理）を付けた投稿<strong>だけ</strong>を収集します。タグを付けていない普段の告知やフォロワー向け発信は拾われません。
            </p>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              ※ご自身が管理するアカウントのみ申請してください。初回承認前に Instagram DM 等でご本人確認を行う場合があります。
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-600">掲載したい投稿に付けるタグ（カンマ区切り）</span>
              <input
                type="text"
                value={optinTags}
                onChange={(e) => setOptinTags(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-600">除外ハッシュタグ（常に最優先でスキップ）</span>
              <input
                type="text"
                value={optoutTags}
                onChange={(e) => setOptoutTags(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </label>
          </div>
        </div>

        </>}
        {/* 主な活動市町村（9市町村） */}
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <div className="text-xs font-bold text-slate-700">主な活動市町村（複数選択可・全9市町村） *</div>
          <div className="flex flex-wrap gap-2">
            {MUNICIPALITIES.map((m) => {
              const active = selectedMunis.includes(m.code);
              return (
                <button
                  key={m.code}
                  type="button"
                  onClick={() => toggleMuni(m.code)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                    active
                      ? "bg-[#162a42] text-white border-[#162a42]"
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {m.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* 許諾チェック */}
        <div className="space-y-2.5 pt-3 border-t border-slate-100">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={consentAgreed}
              onChange={(e) => setConsentAgreed(e.target.checked)}
              className="mt-1 accent-[#162a42]"
            />
            <span className="text-xs text-slate-700 leading-relaxed">
              <strong>【必須】掲載許諾：</strong>対象投稿の要約作成・開催日時および会場情報の転載・元投稿（Instagram パーマリンク）へのリンク掲載に同意します。掲載停止を希望する場合はいつでも取り下げ可能です。
            </span>
          </label>

          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={consentImageCache}
              onChange={(e) => setConsentImageCache(e.target.checked)}
              className="mt-1 accent-[#162a42]"
            />
            <span className="text-xs text-slate-600 leading-relaxed">
              <strong>【任意】サムネイル一時キャッシュ許諾：</strong>一覧カード表示用に軽量リサイズしたサムネイル画像をサーバーへ一時保存し、イベント終了7日後に自動削除することに同意します（未同意の場合はテキスト＋元投稿リンクのみ表示されます）。
            </span>
          </label>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-2.5 rounded-xl bg-[#162a42] hover:bg-[#1e3a5f] text-white text-sm font-bold transition-colors disabled:opacity-50"
        >
          {submitting ? "送信中..." : "主催者登録を申請する"}
        </button>
      </form>
    </div>
  );
}
