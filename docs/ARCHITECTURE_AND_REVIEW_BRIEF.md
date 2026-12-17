# 弘前・周辺9市町村 イベントマップ｜設計概要・レビュー依頼メモ

## 1. プロジェクト概要
* **名称：** 弘前・周辺9市町村 イベントマップ（`hirosaki-event-map`）
* **対象エリア（全9市町村）：** 弘前市 ＋ 隣接8市町村（黒石市・平川市・つがる市・大鰐町・藤崎町・板柳町・鶴田町・西目屋村）
  * ※「津軽」は青森市・五所川原市・田舎館村等を含む広域を指すため、実態と齟齬がないよう「弘前・周辺9市町村」と明示。
* **目的：** 自治体・観光協会等の **「自治体・公的」** イベントと、許諾を得た店舗・団体の **「地域・民間」** イベント（Instagram連携・単発投稿）を統合し、広域マップ上の **時系列タイムライン（スクラブ・自動再生・+2日予告）** として閲覧できる地域基盤を構築する。

---

## 2. これまでに確定した設計方針

| 領域 | 確定方針 | 実装箇所 |
| :--- | :--- | :--- |
| **地図UI** | 無料日本語道路地図（OpenStreetMap Japan「OSM Bright JA」既定／シンプル／地理院地図切替）＋ Googleマップ風ティアドロップピン（`公` / `民`）＋ 詳細パネルから「Googleマップで開く・経路を見る」リンク | `src/components/TsugaruTimelineMap.tsx`<br>`src/components/EventExplorer.tsx` |
| **情報源のUI区分** | 閲覧者向けに `自治体・公的` / `地域・民間` の2軸へ統一（詳細出典欄に公式サイトURL・Instagramアカウント・単発投稿を明記） | `src/components/EventExplorer.tsx`<br>`src/components/TimelineScrubber.tsx` |
| **Instagram プライバシー保護（3層ガードレール）** | コミュニティ限定発信（フォロワー限定・常連限定・DMで場所案内等）を誤って拾わない設計：<br>①標準タグ **`#弘前イベントマップ`**（補助 `#弘前周辺イベントマップ`）付きのみ収集（`hashtag_optin_only` 既定）＋除外タグ<br>②抽出時に限定表現を検知して `excluded_private` へ自動除外<br>③登録停止時の即時非公開化・元投稿送客 | `src/lib/pipeline/guardrail.ts`<br>`src/app/register/page.tsx` |
| **外部AI連携受け口** | Muse AI 等の外部AIエージェントから直接送信できる `POST /api/ingest/webhook`（Bearer認証・最小データ送信 `minimizedMode` 対応）＋ `/admin` での JSON/CSV/Markdown 一括取込 | `src/lib/pipeline/external-ingest.ts`<br>`src/app/api/ingest/webhook/route.ts`<br>`src/app/api/ingest/import/route.ts` |
| **単発手動投稿＆悪用防止** | 個人アカウント・年齢制限アカウント（酒蔵・シードル工房等）向け。告知文コピペ自動入力（`/api/submissions/parse`・AIトークン消費ゼロ）＋ハニーポット＋**全件管理者承認後に公開（`needs_review`）** | `src/app/submit/page.tsx`<br>`src/app/api/submissions/route.ts` |
| **全9市町村の公的サイト実巡回** | 弘前市 `/oshirase/`・`/kurashi/event/` および隣接8市町村の公式・観光協会サイトを HTTP 実取得。行政事務ノイズ（審議会・採用・パブコメ等）除外、和暦（令和〇年）・和式時刻・1ページ複数回シリーズ（例：`plat-machidukuri.html`）分割に対応 | `src/lib/pipeline/official-crawler.ts`<br>`src/data/official-sources.ts`<br>`src/data/venues.ts` |
| **定期実行（無料運用）** | GitHub Actions（`.github/workflows/sync-events.yml`）で6時間おき（JST 5/11/17/23時）に `/api/cron/pipeline` を実行（Vercel Cron `vercel.json` も併用可） | `.github/workflows/sync-events.yml`<br>`src/app/api/cron/pipeline/route.ts` |
| **永続化** | ローカル MVP は `data/runtime-store.json` でDB不要起動。本番用 PostgreSQL/Supabase DDL は `supabase/migrations/0001_initial_schema.sql` に整備済み | `src/lib/store.ts`<br>`supabase/migrations/0001_initial_schema.sql` |

---

## 3. Claude レビューで特に確認してほしい観点（候補）

1. **本番移行（Supabase / Vercel）のセキュリティ・永続化設計**
   * `src/lib/store.ts`（ローカルJSON）から Supabase 実装への切り替えインターフェース設計
   * `/admin`・`/api/admin/*`・`PATCH /api/organizers` への管理者認証ミドルウェア導入方針
   * `/api/submissions` の IP ベースレート制限・スパム対策の妥当性
2. **全9市町村クローラーの堅牢性**
   * `official-crawler.ts` の HTML 抽出・和暦／複数日期間（「12月12日〜1月12日」等の範囲日程）・文字コード（UTF-8 以外の自治体サイトが混ざる可能性）への耐性
   * 既存イベント更新・削除（公式ページから取り下げられたイベントの扱い）
3. **Instagram 本番連携（Phase 2）**
   * Gemini API マルチモーダル抽出（チラシ画像最大3枚）を `src/lib/pipeline/extractor.ts` へ本実装する際のコスト・タイムアウト制御
   * サムネイル画像の一時キャッシュ（Supabase Storage / R2）と終了7日後自動削除バッチ
4. **UX・地域性のブラッシュアップ**
   * 隣接する田舎館村（中弘南黒の中央）を将来10市町村として追加する場合の拡張性
   * モバイル画面（スマホ縦持ち）での地図×タイムライン・ドロワー操作性
