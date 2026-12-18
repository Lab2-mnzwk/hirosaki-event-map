import type { Metadata } from "next";
import Link from "next/link";
import {
  MapPin,
  UserPlus,
  CalendarPlus,
  AlertTriangle,
  HelpCircle,
  BookOpen,
  Mail,
  ExternalLink,
} from "lucide-react";
import { InstagramGuideSlides } from "@/components/InstagramGuideSlides";
import { InstagramProGuide } from "@/components/InstagramProGuide";
import { LAB2_CONTACT_URL, LAB2_URL } from "@/components/SiteFooter";

export const metadata: Metadata = {
  title: "使い方・掲載ガイド｜弘前・周辺9市町村 イベントマップ",
  description:
    "弘前・周辺9市町村イベントマップの使い方、Instagramからの自動掲載手順（全5枚スライド）、ご利用時のご注意・よくある質問、現在対応中の課題をご案内します。",
  openGraph: {
    title: "使い方・掲載ガイド｜弘前・周辺9市町村 イベントマップ",
    description:
      "Instagramからの自動掲載手順（スライド案内）や、1日4回の自動巡回ルール・ご注意・よくある質問をまとめています。",
    type: "website",
    locale: "ja_JP",
  },
};

export default function GuidePage() {
  return (
    <div className="max-w-3xl mx-auto w-full px-4 py-6 sm:py-9 space-y-8">
      {/* 冒頭 */}
      <header className="space-y-3">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full bg-slate-100 text-[#162a42]">
          <BookOpen className="w-3.5 h-3.5" />
          使い方・掲載ガイド
        </span>
        <h1 className="text-2xl font-bold text-[#162a42] leading-snug">
          弘前・周辺9市町村 イベントマップについて
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          弘前市と隣接8市町村（黒石市・平川市・つがる市・大鰐町・藤崎町・板柳町・鶴田町・西目屋村）の
          自治体・施設・地域団体の公開情報をもとに、個人でまとめて試験運用している非公式のイベントマップです。
          登録不要・無料でどなたでも閲覧できます。
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-xl bg-[#162a42] hover:bg-[#1e3a5f] text-white text-xs font-bold transition-colors"
          >
            <MapPin className="w-4 h-4" />
            <span>地図でイベントを見る</span>
          </Link>
          <Link
            href="/register"
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors"
          >
            <UserPlus className="w-4 h-4" />
            <span>Instagram連携を申請</span>
          </Link>
          <Link
            href="/submit"
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[#162a42] text-xs font-bold transition-colors"
          >
            <CalendarPlus className="w-4 h-4" />
            <span>1件ずつイベント投稿</span>
          </Link>
        </div>
      </header>

      {/* Instagram スライド手順案内 */}
      <InstagramGuideSlides />

      {/* Instagram プロアカウント切替手順（画像付き） */}
      <InstagramProGuide />

      {/* 現在まだ完全でない点・試行運用中のご案内 */}
      <section aria-label="現在対応が完全でない点について" className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-amber-950 font-bold text-base">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
          <h2>現在まだ完全でない点（試行運用中のご案内）</h2>
        </div>
        <p className="text-xs sm:text-sm text-amber-950/90 leading-relaxed">
          できる限り誤情報が出ないよう工夫していますが、現在も改善を続けながら試験運用しています。あらかじめ以下の点をご了承ください。
        </p>
        <ul className="space-y-2 text-xs sm:text-sm text-amber-950 leading-relaxed list-disc pl-5">
          <li>
            <strong>最新情報の追従について：</strong>
            天候による急な中止・延期・時間変更・定員締切などは追いきれない場合があります。お出かけの際は、必ず各イベント詳細のリンク先（一次情報）で最新情報をご確認ください。
          </li>
          <li>
            <strong>画像・PDFのみの告知について：</strong>
            自治体の広報誌PDFは現時点では自動読み取りに未対応です。Instagram投稿で本文に日時・会場がない場合はチラシ画像の補助解析も試行しますが、誤読防止のため運営確認待ちとなり反映に時間がかかる場合があります（本文への明記が最も確実です）。
          </li>
          <li>
            <strong>自治体ごとの掲載件数の偏り：</strong>
            公式サイトや施設ページの更新形式によって、時期により掲載が少ない市町村があります。地域イベントの情報提供や投稿フォームからの申請も大歓迎です。
          </li>
          <li>
            <strong>Instagram投稿の修正・削除の反映：</strong>
            一度取り込んだInstagram投稿は、後から元投稿を修正・削除してもマップ側へ自動反映されません（変更時は元投稿を更新のうえ必要に応じて
            <a
              href={LAB2_CONTACT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold hover:text-amber-950"
            >
              運営への連絡フォーム ↗
            </a>
            よりご連絡ください）。
          </li>
          <li>
            <strong>地図上のピンの位置について：</strong>
            9市町村の主要施設（約70施設）や住所が明記された投稿は正確な位置へピンを表示しますが、未登録の店舗・公民館・屋外会場などで住所が特定できない場合は、開催市町村の中心付近に「おおよその位置」として表示される場合があります。お出かけ前に詳細画面の「Googleマップで開く」や一次情報で正確な会場をご確認ください。
          </li>
          <li>
            <strong>自動抽出の読み取りズレ：</strong>
            公的サイト等からの自動抽出のため、まれに時刻や会場にズレが生じることがあります。お気づきの点や、地図へ追加してほしい定番会場があれば
            <a
              href={LAB2_CONTACT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold hover:text-amber-950"
            >
              お問い合わせフォーム ↗
            </a>
            からお知らせいただけると助かります。
          </li>
        </ul>
      </section>

      {/* ご利用時のご注意・よくある質問 */}
      <section aria-label="ご利用時のご注意・よくある質問" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-4 shadow-2xs">
        <div className="flex items-center gap-2 text-[#162a42] font-bold text-base">
          <HelpCircle className="w-5 h-5 text-[#162a42] shrink-0" />
          <h2>ご利用時のご注意・よくある質問</h2>
        </div>

        <dl className="divide-y divide-slate-100 text-xs sm:text-sm">
          <div className="py-3 first:pt-0 space-y-1">
            <dt className="font-bold text-[#162a42]">Q. イベントはどのくらいの頻度で更新されますか？</dt>
            <dd className="text-slate-600 leading-relaxed">
              公的サイト・登録済みInstagramともに、<strong>1日4回（6時間ごと：5時・11時・17時・23時ごろ）</strong>の定期巡回で自動反映しています。
            </dd>
          </div>

          <div className="py-3 space-y-1">
            <dt className="font-bold text-[#162a42]">Q. Instagramで投稿したあと、本文を修正したり投稿を削除したらどうなりますか？</dt>
            <dd className="text-slate-600 leading-relaxed">
              一度マップに取り込んだ投稿は、管理側の確認状態を保つため自動上書き・自動削除されません。大幅な日時変更や中止・取り下げがある場合は、元投稿を修正のうえ
              <a
                href={LAB2_CONTACT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-bold text-[#162a42]"
              >
                運営への連絡フォーム ↗
              </a>
              よりご連絡ください（終了日を過ぎるとタイムラインには表示されなくなります）。なお、投稿時にタグを付け忘れた場合は、直近8投稿以内であれば後から <code>#弘前周辺イベントマップ</code> を追記すると次回の巡回で自動取得されます。
            </dd>
          </div>

          <div className="py-3 space-y-1">
            <dt className="font-bold text-[#162a42]">Q. 同じイベントを2回投稿したら（事前告知＋前日リマインド等）2重に載りますか？</dt>
            <dd className="text-slate-600 leading-relaxed">
              同じ主催者・開催日・会場の投稿は自動重複チェックが働き、2回目は自動公開せず確認待ちへ保留されます。リマインド投稿にはタグを付けずに投稿いただくとより確実です。
            </dd>
          </div>

          <div className="py-3 space-y-1">
            <dt className="font-bold text-[#162a42]">Q. Instagramの普段の投稿やフォロワー限定告知は拾われませんか？</dt>
            <dd className="text-slate-600 leading-relaxed">
              事前登録・承認されたアカウントのうち、指定ハッシュタグ（<code>#弘前周辺イベントマップ</code> または <code>#弘前イベントマップ</code>）を付けた投稿のみが対象です。タグのない投稿や、「フォロワー限定」「会員限定」「身内向け」等の記載がある投稿は収集しません。
            </dd>
          </div>

          <div className="py-3 space-y-1">
            <dt className="font-bold text-[#162a42]">Q. 個人アカウントや、今回だけの単発イベントでも載せられますか？</dt>
            <dd className="text-slate-600 leading-relaxed">
              はい。アカウント登録不要の{" "}
              <Link href="/submit" className="underline font-bold text-[#162a42]">
                イベント投稿フォーム
              </Link>{" "}
              から1件ずつ申請いただけます（複数日開催にも対応・運営が確認のうえ掲載します）。Instagram告知文を貼り付けて自動入力することもできます。
            </dd>
          </div>

          <div className="py-3 space-y-1">
            <dt className="font-bold text-[#162a42]">Q. 地図のピンが実際の会場とずれていることがあるのはなぜですか？</dt>
            <dd className="text-slate-600 leading-relaxed">
              現在は9市町村の主要施設（約70施設）を登録した会場辞書や住所情報をもとに座標を割り当てています。辞書に未登録で住所も特定できない店舗や地域施設などは、開催市町村の中心付近に「おおよその位置」として仮表示されます（詳細画面やツールチップにも注記が出ます）。定番会場の追加リクエストは
              <a
                href={LAB2_CONTACT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-bold text-[#162a42]"
              >
                お問い合わせフォーム ↗
              </a>
              よりお寄せください。
            </dd>
          </div>

          <div className="py-3 last:pb-0 space-y-1">
            <dt className="font-bold text-[#162a42]">Q. 対象エリアはどこまでですか？</dt>
            <dd className="text-slate-600 leading-relaxed">
              青森県内の全9市町村（弘前市・黒石市・平川市・つがる市・大鰐町・藤崎町・板柳町・鶴田町・西目屋村）で開催される一般公開イベントが対象です。
            </dd>
          </div>
        </dl>
      </section>

      {/* 運営・お問い合わせ */}
      <section aria-label="運営・お問い合わせ" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-3 shadow-2xs">
        <div className="flex items-center gap-2 text-[#162a42] font-bold text-base">
          <Mail className="w-5 h-5 text-[#162a42] shrink-0" />
          <h2>運営・お問い合わせ</h2>
        </div>
        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
          このサイトは <strong>Lab_2</strong> が個人で制作・試験運用している非公式のイベントマップです。
          掲載内容の修正・取り下げのご依頼、追加してほしい公式サイトの情報、使いづらい点やご要望などがありましたら、以下のフォームよりお気軽にご連絡ください。
        </p>
        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <a
            href={LAB2_CONTACT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-xl bg-[#162a42] hover:bg-[#1e3a5f] text-white text-xs sm:text-sm font-bold transition-colors"
          >
            <Mail className="w-4 h-4" />
            <span>運営への連絡フォーム（Lab_2）</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-80" />
          </a>
          <a
            href={LAB2_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[#162a42] text-xs sm:text-sm font-bold transition-colors"
          >
            <span>Lab_2 トップページ（他のツール・サイト）</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-70" />
          </a>
        </div>
      </section>
    </div>
  );
}
