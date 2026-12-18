import Link from "next/link";
import { Smartphone, CheckCircle2, ArrowRight, Info } from "lucide-react";

const PRO_STEPS = [
  {
    step: "STEP 1",
    title: "プロフィール画面の右上「≡」をタップ",
    caption:
      "Instagramアプリでご自身のプロフィールを開き、右上の三本線メニュー（≡）をタップします。すでに「プロフェッショナルダッシュボード」が表示されている場合は切替不要です。",
    img: "/images/ig-pro-step-1.svg",
    alt: "Instagramプロフィール画面の右上にある三本線メニューをタップする手順図",
  },
  {
    step: "STEP 2",
    title: "「アカウントの種類とツール」を開く",
    caption:
      "「設定とアクティビティ」画面を下のほうへスクロールし、「プロフェッショナル向け」欄にある「アカウントの種類とツール」をタップします。",
    img: "/images/ig-pro-step-2.svg",
    alt: "設定とアクティビティ画面を下にスクロールしてアカウントの種類とツールをタップする手順図",
  },
  {
    step: "STEP 3",
    title: "「プロアカウントに切り替える」をタップ",
    caption:
      "青文字の「プロアカウントに切り替える」をタップします。機能紹介の画面が数枚表示されるので「次へ」で進めます。",
    img: "/images/ig-pro-step-3.svg",
    alt: "プロアカウントに切り替えるをタップして次へ進む手順図",
  },
  {
    step: "STEP 4",
    title: "カテゴリと種別を選んで完了",
    caption:
      "活動に近いカテゴリを選び、「クリエイター」または「ビジネス」を選択して完了です。途中でFacebook連携の案内が出た場合はスキップして問題ありません。",
    img: "/images/ig-pro-step-4.svg",
    alt: "カテゴリ選択後にクリエイターまたはビジネスを選んで切替を完了する手順図",
  },
] as const;

export function InstagramProGuide() {
  return (
    <section
      id="ig-pro-guide"
      aria-label="Instagram プロアカウント切替手順（画像付き）"
      className="scroll-mt-20 rounded-2xl border border-sky-200 bg-white p-4 sm:p-6 space-y-5 shadow-2xs"
    >
      <div className="space-y-1.5">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-900">
          <Smartphone className="w-3.5 h-3.5" />
          スマホ画面つき手順ガイド（所要 約2分・無料）
        </span>
        <h2 className="text-lg font-bold text-[#162a42] leading-snug">
          Instagram プロアカウント（ビジネス／クリエイター）への切替方法
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
          自動連携をご利用いただくには、Instagramアカウントを「公開プロアカウント」に設定していただく必要があります。
          料金は無料・Facebookページとの連携も不要で、いつでも元の個人アカウントへ戻せます。
        </p>
      </div>

      {/* 4ステップ画像カード */}
      <ol className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {PRO_STEPS.map((item) => (
          <li
            key={item.step}
            className="rounded-2xl border border-slate-200 bg-[#faf9f6] p-3.5 flex flex-col gap-3"
          >
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-full bg-[#162a42] text-white text-[10px] font-bold shrink-0">
                {item.step}
              </span>
              <h3 className="text-xs sm:text-sm font-bold text-[#162a42] leading-snug">
                {item.title}
              </h3>
            </div>
            <div className="bg-white rounded-xl border border-slate-200/80 p-2 flex justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.img}
                alt={item.alt}
                width={220}
                height={330}
                loading="lazy"
                className="w-full max-w-[215px] h-auto"
              />
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{item.caption}</p>
          </li>
        ))}
      </ol>

      {/* 安心ポイント・注意点 */}
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 sm:p-4 space-y-2 text-xs text-emerald-950">
        <div className="font-bold flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          切替前のよくある疑問・安心ポイント
        </div>
        <ul className="space-y-1.5 list-disc pl-5 leading-relaxed">
          <li>
            <strong>完全無料・いつでも戻せます：</strong>
            プロアカウントへの切替や維持に費用はかかりません。「アカウントの種類とツール」からいつでも個人アカウントに戻せます。
          </li>
          <li>
            <strong>「クリエイター」「ビジネス」はどちらも対応：</strong>
            個人活動やサークルは「クリエイター」、お店や施設は「ビジネス」がおすすめですが、当マップの自動連携はどちらでも動作します。
          </li>
          <li>
            <strong>Facebookページとの連携は不要です：</strong>
            切替の途中でFacebook連携を勧められたら「スキップ／今はしない」で進めて問題ありません。
          </li>
          <li>
            <strong>公開アカウントになります：</strong>
            プロアカウントは非公開（鍵アカウント）にできません。普段のアカウントを非公開のままにしたい場合は、登録不要の{" "}
            <Link href="/submit" className="underline font-bold">
              イベント投稿フォーム
            </Link>{" "}
            をご利用ください。
          </li>
        </ul>
      </div>

      <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
        <p className="text-slate-600 flex items-start gap-1.5 leading-relaxed">
          <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <span>
            ※Instagramアプリのアップデートにより、メニュー名称や位置が一部異なる場合があります。切替が終わったら申請フォームからお申し込みください。
          </span>
        </p>
        <Link
          href="/register"
          className="inline-flex items-center justify-center gap-1 min-h-10 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold shrink-0 transition-colors"
        >
          <span>Instagram連携を申請</span>
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    </section>
  );
}
