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
      <div className="space-y-2.5">
        <h1 className="text-2xl font-bold text-[#162a42]">Instagramでイベントを掲載</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          お店や団体で継続的にイベント告知する方向けの登録です。承認後、Instagramの投稿に指定ハッシュタグを付けるだけで地図へ自動掲載されます。
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Link href="/submit" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-bold text-[#af3a24] underline underline-offset-4">
            今回のみの掲載・個人アカウントの方はこちら（投稿フォーム） <ArrowRight size={16} />
          </Link>
          <Link href="/guide" className="inline-flex min-h-10 items-center gap-1.5 text-xs font-bold text-slate-600 underline underline-offset-4 hover:text-[#162a42]">
            スライドで詳しい手順・注意点を見る <ArrowRight size={14} />
          </Link>
        </div>
      </div>
      <div className="rounded-2xl p-4 bg-emerald-50 text-emerald-950 space-y-2 border border-emerald-200">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="flex items-center gap-1.5 text-base"><ShieldCheck size={18} />#弘前周辺イベントマップ</strong>
          <button type="button" className="flex items-center gap-1 rounded-lg min-h-10 px-3 bg-white border border-emerald-300 font-bold text-xs"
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
        <p className="text-xs text-emerald-900 leading-relaxed">
          このタグを付けた投稿<strong>のみ</strong>を掲載します（<code>#弘前イベントマップ</code> も自動対応）。タグを付けていない普段の投稿やフォロワー向け発信は拾われません。
        </p>
      </div>

      {/* 掲載までの3ステップ */}
      <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <li className="rounded-xl border border-slate-200 bg-white p-3 space-y-1">
          <span className="inline-block px-2 py-0.5 rounded-full bg-[#162a42] text-white text-[10px] font-bold">STEP 1</span>
          <div className="font-bold text-[#162a42]">アカウントを申請</div>
          <p className="text-slate-600 leading-relaxed">下のフォームから公開プロアカウント（ビジネス／クリエイター）を申請します。</p>
        </li>
        <li className="rounded-xl border border-slate-200 bg-white p-3 space-y-1">
          <span className="inline-block px-2 py-0.5 rounded-full bg-[#162a42] text-white text-[10px] font-bold">STEP 2</span>
          <div className="font-bold text-[#162a42]">運営が確認・承認</div>
          <p className="text-slate-600 leading-relaxed">内容を確認し承認します（初回のみ Instagram DM でご本人確認を行う場合があります）。</p>
        </li>
        <li className="rounded-xl border border-slate-200 bg-white p-3 space-y-1">
          <span className="inline-block px-2 py-0.5 rounded-full bg-[#162a42] text-white text-[10px] font-bold">STEP 3</span>
          <div className="font-bold text-[#162a42]">タグ付きで投稿</div>
          <p className="text-slate-600 leading-relaxed">本文に日時・会場と <strong>#弘前周辺イベントマップ</strong> を書いて投稿。1日4回（6時間ごと）の巡回で自動反映されます。</p>
        </li>
      </ol>

      {/* ご利用時のご注意・よくある質問（フォームの邪魔にならないよう折りたたみ） */}
      <details className="rounded-2xl border border-slate-200 bg-[#faf9f6] px-4 py-3 text-xs text-slate-700">
        <summary className="cursor-pointer font-bold text-[#162a42]">
          ご利用時のご注意・よくある質問（反映タイミング／修正・削除／2回投稿したとき）
        </summary>
        <dl className="mt-3 space-y-2.5 leading-relaxed border-t border-slate-200/80 pt-3">
          <div>
            <dt className="font-bold text-[#162a42]">・いつマップに反映されますか？</dt>
            <dd className="text-slate-600 mt-0.5">
              1日4回（5時・11時・17時・23時ごろ）に最新のフィード・リール投稿（直近8件）を自動確認して反映します。ストーリーズは対象外です。
            </dd>
          </div>
          <div>
            <dt className="font-bold text-[#162a42]">・投稿の書き方にコツはありますか？</dt>
            <dd className="text-slate-600 mt-0.5">
              キャプション（本文）のテキストから日時と会場を読み取ります。チラシ画像の中だけに書かれている場合は読み取れないため、本文にも「開催日・時間・会場名」をご記入ください。
            </dd>
          </div>
          <div>
            <dt className="font-bold text-[#162a42]">・投稿後にキャプションを修正・削除した場合は？</dt>
            <dd className="text-slate-600 mt-0.5">
              一度取り込んだ投稿は自動上書き・自動削除されません。日時変更や中止・取り下げがある場合は、元投稿を更新のうえ必要に応じて運営へご連絡ください（マップ上でも常に元投稿で最新情報を確認するよう案内しています）。なお、投稿時にタグを付け忘れた場合は、直近8投稿以内であれば後からタグを追記すると次回巡回で取り込まれます。
            </dd>
          </div>
          <div>
            <dt className="font-bold text-[#162a42]">・同じイベントを2回投稿した場合（事前告知＋前日リマインド等）は？</dt>
            <dd className="text-slate-600 mt-0.5">
              同じ主催者・開催日・会場の投稿は重複チェックが働き、2重掲載にならないよう自動保留されます。リマインド投稿にはタグを付けない運用がもっとも確実です。
            </dd>
          </div>
          <div>
            <dt className="font-bold text-[#162a42]">・個人アカウントや1回だけの告知の場合は？</dt>
            <dd className="text-slate-600 mt-0.5">
              Instagramの仕様上、個人アカウントは自動連携できません。プロアカウントへ無料切替いただくか、<Link href="/submit" className="underline font-semibold text-[#162a42]">イベント投稿フォーム</Link>から1件ずつご申請ください。
            </dd>
          </div>
        </dl>
      </details>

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
            <span className="text-xs font-bold text-slate-700">主な開催場所（任意・場所省略時の補完用）</span>
            <select
              value={defaultVenueId}
              onChange={(e) => setDefaultVenueId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
            >
              <option value="">指定なし（投稿ごとに判定）</option>
              {MUNICIPALITIES.map((m) => {
                const venues = SEED_VENUES.filter((v) => v.municipalityCode === m.code);
                if (venues.length === 0) return null;
                return (
                  <optgroup key={m.code} label={m.name}>
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </label>
        </div>

        {igAccountType === "PERSONAL" ? (
          <p className="text-sm bg-amber-50 border border-amber-200 rounded-xl p-3">
            個人アカウントはInstagramの仕様上、自動連携の対象外です。<Link className="underline font-bold" href="/submit">イベント投稿フォーム</Link>から1件ずつお送りください（またはInstagram設定からプロアカウントへ無料切替すると自動連携できます）。
          </p>
        ) : (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <p className="text-xs text-slate-600 leading-relaxed">
              ※ご自身が運営・管理しているアカウントをご申請ください。確認のため、初回承認前に Instagram DM でご連絡する場合があります。
            </p>
            <details className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
              <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                詳細設定（掲載タグ・除外タグをカスタマイズする場合）
              </summary>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">掲載対象にするタグ（カンマ区切り）</span>
                  <input
                    type="text"
                    value={optinTags}
                    onChange={(e) => setOptinTags(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">除外するタグ（最優先でスキップ）</span>
                  <input
                    type="text"
                    value={optoutTags}
                    onChange={(e) => setOptoutTags(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </label>
              </div>
            </details>
          </div>
        )}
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
              <strong>【必須】掲載への同意：</strong>指定タグ付き投稿の要約・日時・会場と、元のInstagram投稿へのリンクをこのマップに掲載することに同意します（掲載停止はいつでも可能です）。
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
              <strong>【任意】画像表示の許可：</strong>一覧カード用に投稿画像を小さく表示することに同意します（イベント終了7日後に自動削除。チェックなしでもテキストと元投稿リンクで掲載されます）。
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
