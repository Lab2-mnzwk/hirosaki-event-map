"use client";

import { useState } from "react";
import Link from "next/link";
import { ShieldCheck, CheckCircle2, Info, ArrowRight, Copy } from "lucide-react";
import { MUNICIPALITIES } from "@/data/municipalities";
import { SEED_VENUES } from "@/data/venues";
import type { IgAccountType, IgCollectionMode, MunicipalityCode } from "@/types/domain";

export default function RegisterOrganizerPage() {
  const [displayName, setDisplayName] = useState("");
  const [igUsername, setIgUsername] = useState("");
  const [igAccountType, setIgAccountType] = useState<IgAccountType>("BUSINESS");
  const [igCollectionMode, setIgCollectionMode] = useState<IgCollectionMode>("hashtag_optin_only");
  const [optinTags, setOptinTags] = useState("弘前イベントマップ, 弘前周辺イベントマップ");
  const [optoutTags, setOptoutTags] = useState("フォロワー限定, 掲載不要, 身内向け, クローズド");
  const [copiedGuide, setCopiedGuide] = useState(false);
  const [selectedMunis, setSelectedMunis] = useState<MunicipalityCode[]>(["hirosaki"]);
  const [defaultVenueId, setDefaultVenueId] = useState("");
  const [consentAgreed, setConsentAgreed] = useState(false);
  const [consentImageCache, setConsentImageCache] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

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
          `「${json.organizer?.displayName}」の登録申請を受け付けました。管理画面で承認後に収集対象となります。`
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
    <div className="max-w-3xl mx-auto w-full px-4 py-8 space-y-6">
      <div className="space-y-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900">
          <ShieldCheck className="w-3.5 h-3.5" />
          オプトイン方式・コミュニティ限定投稿の保護設計
        </span>
        <h1 className="text-2xl font-bold text-[#162a42]">
          主催者・店舗アカウント登録（Instagram連携）
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          弘前市および隣接8市町村で開催される一般公開イベントを、広域イベントマップへ掲載するための主催者登録フォームです。
          <strong>Instagram コミュニティ内だけに留めたい投稿（フォロワー限定・常連向け等）を誤って拾わない</strong>よう、デフォルトでは「明示ハッシュタグ限定モード」を採用しています。
        </p>
      </div>

      <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-4 text-xs text-emerald-950 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="font-bold flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            <span>標準ハッシュタグ運用：「#弘前イベントマップ」（補助：「#弘前周辺イベントマップ」）</span>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(
                "【イベント掲載のご案内】弘前市および隣接8市町村（黒石・平川・大鰐・藤崎・板柳・鶴田・つがる・西目屋）で開催される一般公開イベントを地図上で紹介しています。掲載OKの告知投稿に「#弘前イベントマップ」を付けて投稿いただくと、要約・日時・会場と元投稿へのリンクをマップへ掲載します（フォロワー限定・身内向け投稿は対象外です）。"
              );
              setCopiedGuide(true);
              setTimeout(() => setCopiedGuide(false), 2500);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-900 font-semibold hover:bg-emerald-100 shrink-0"
          >
            <Copy className="w-3 h-3" />
            <span>{copiedGuide ? "コピー済み" : "周知文をコピー"}</span>
          </button>
        </div>
        <p className="text-emerald-900 leading-relaxed">
          サービス固有のハッシュタグを付けていただいた投稿を「広域マップへ掲載OK」の意思表示として受け取ります。
          タグを付けていない日常投稿やフォロワー向け告知は自動でスキップされ、さらに「フォロワー限定」「DMで場所案内」などの表現も自動除外します。
        </p>
      </div>

      <div className="bg-amber-50/90 border border-amber-200 rounded-2xl p-4 text-xs text-amber-950 space-y-1.5">
        <div className="font-bold flex items-center gap-1.5">
          <Info className="w-4 h-4 text-amber-700" />
          <span>自動取得の対象アカウントについて（プロアカウントは無料です）</span>
        </div>
        <ul className="list-disc pl-5 space-y-1 text-amber-900">
          <li>
            自動取得には公開設定の <strong>プロアカウント（ビジネス／クリエイター）</strong> が必要です。
            <span className="block text-[11px] text-amber-800 mt-0.5">
              ※ 有料プラン（青い認証バッジ等）ではありません。Instagram アプリの「設定 → アカウントの種類とツール」から<strong>誰でも無料・約30秒</strong>で切り替えられ、飲食店・マルシェ・地域団体の多くがすでに利用しています。
            </span>
          </li>
          <li>
            <strong>個人アカウントのまま運用したい方</strong> や <strong>年齢制限付きアカウント（酒蔵・シードル工房・バー等）</strong> は、
            <Link href="/submit" className="underline font-semibold mx-1">
              単発イベント投稿フォーム（告知文コピペ自動入力対応）
            </Link>
            から約10秒で申請いただけます（管理者確認後に公開）。
          </li>
        </ul>
      </div>

      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-start gap-3 text-sm text-emerald-900">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-bold">{successMsg}</div>
            <Link href="/admin" className="inline-flex items-center gap-1 text-xs font-semibold underline">
              管理画面で承認状態を確認する <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 font-medium">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-5">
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
            <span className="text-xs font-bold text-slate-700">Instagram ユーザー名（@なし）</span>
            <input
              type="text"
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

        {/* 収集モード（コミュニティ保護の核） */}
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <div className="text-xs font-bold text-slate-700">収集モード（公開範囲コントロール） *</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setIgCollectionMode("hashtag_optin_only")}
              className={`text-left p-3.5 rounded-xl border transition-all ${
                igCollectionMode === "hashtag_optin_only"
                  ? "border-[#2d6a4f] bg-emerald-50/70 ring-2 ring-[#2d6a4f]/20"
                  : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <div className="text-xs font-bold text-[#162a42] flex items-center justify-between">
                <span>明示タグ限定モード</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900">推奨・最も安全</span>
              </div>
              <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                指定ハッシュタグ（例：<strong>#弘前イベントマップ</strong>）を付けた投稿<strong>だけ</strong>を収集します。フォロワー向けの普段の告知が誤って拾われる心配がありません。
              </p>
            </button>

            <button
              type="button"
              onClick={() => setIgCollectionMode("all_public_with_optout")}
              className={`text-left p-3.5 rounded-xl border transition-all ${
                igCollectionMode === "all_public_with_optout"
                  ? "border-[#162a42] bg-slate-50 ring-2 ring-[#162a42]/20"
                  : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <div className="text-xs font-bold text-[#162a42]">通常公開モード＋除外タグ</div>
              <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                一般イベント告知を自動抽出し、「#フォロワー限定」「#掲載不要」等のタグや限定表現がある投稿のみ自動除外します。
              </p>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-600">オプトイン対象ハッシュタグ（カンマ区切り）</span>
              <input
                type="text"
                value={optinTags}
                onChange={(e) => setOptinTags(e.target.value)}
                disabled={igCollectionMode !== "hashtag_optin_only"}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-400"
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
          {submitting ? "送信中..." : "主催者オプトイン登録を申請する"}
        </button>
      </form>
    </div>
  );
}
