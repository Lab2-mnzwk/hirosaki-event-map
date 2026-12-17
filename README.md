# 津軽9市町村 イベントタイムラインマップ（`hirosaki-event-map`）

弘前市および隣接8市町村（黒石市・平川市・つがる市・大鰐町・藤崎町・板柳町・鶴田町・西目屋村）の**公的イベント情報（自治体・観光協会・公共施設）**と**オプトイン登録主催者の Instagram 情報**を統合し、広域地図上で**時系列の流れ（タイムライン再生・スクラブ）**として閲覧できる地域イベント情報基盤 MVP です。

## 主な特徴

1. **公的情報＋オプトイン Instagram の統合・広域時系列マップ（`/`）**
   * 9市町村エリアフィルター、情報源（公式・自治体 / IGオプトイン）切替、カテゴリ検索
   * 画面下部の **タイムライン・スクラバー**（日別件数ヒストグラム・▶自動再生・+2日予告ピン表示）
   * 地理院地図（淡色）／ライト地図切替、延期・中止ステータスの明示
2. **Instagram コミュニティ限定投稿を拾わない「3層ガードレール」**
   * **Layer 1：** 主催者登録時に収集モードを選択（デフォルトは指定タグ付き投稿のみ拾う `hashtag_optin_only` ＋ 除外タグ `#フォロワー限定` `#掲載不要` 等）
   * **Layer 2：** 抽出時に「フォロワー限定」「常連限定」「会員限定」「DMで場所をお伝え」などの限定表現を自動検知し `excluded_private` へ除外
   * **Layer 3：** 登録停止（`paused`）時の即時非公開化・元投稿パーマリンク送客
3. **外部AIエージェント連携受け口（Muse AI / n8n / Zapier 等）**
   * **Webhook API：** `POST /api/ingest/webhook`（Bearer トークン認証・スキーマ確認 `GET /api/ingest/webhook`）
   * **一括取込 UI（`/admin`）：** JSON / CSV / Markdown の貼り付け取り込み対応
   * プライバシー最小化モード（投稿者名・全文を省いた要約＋URL＋日時＋会場のみの送信）に対応
   * ガードレールはサーバー側で固定（標準タグ必須・送信側の `requireOptinHashtag` 等は無視）。Webhook 経由は**全件レビュー後に公開**
   * 外部AIは元投稿を見た公開範囲判定 `items[].visibility`（`open_public` / `community_limited` / `unclear`）を送ること。`community_limited` は自動除外
4. **個人アカウント・年齢制限アカウント向け単発投稿（`/submit`）**
   * Instagram API の制約上自動取得できない個人・酒蔵・シードル工房等の告知を手動フォームから受付

## ローカル起動方法

```bash
npm install
npm run dev
```

### 管理画面・定期実行の認証（fail-closed）

`.env.example` を `.env.local` にコピーし、以下を設定してください。**未設定・24文字未満（管理パスワードは12文字未満）・`change-me` 等の初期値のままの場合、該当機能は拒否されます**（以前のように認証なしで通ることはありません）。

| 変数 | 用途 | 未設定時 |
| :--- | :--- | :--- |
| `ADMIN_PASSWORD` / `ADMIN_SESSION_SECRET` | `/admin` ログイン（`/admin/login`）・管理API | `/admin` 系はすべて 503 |
| `CRON_SECRET` | GitHub Actions / Vercel Cron からの `/api/cron/pipeline` | 503（管理画面ログイン中の手動実行は可） |
| `INGEST_WEBHOOK_SECRET` | 外部AI Webhook `POST /api/ingest/webhook` | 503 |

ランダム値の生成：`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`

> **注意：** `data/runtime-store.json`（`DATA_BACKEND=json`・既定）はローカル専用です。Vercel 等の読み取り専用環境では保存に失敗し、投稿・管理操作は 500 エラーになります（データ消失を黙って起こさないため）。本番は下記「Supabase への切替」を行ってから公開してください。

ブラウザで `http://localhost:3000` を開くと、DB設定なしで9市町村の主要会場、公的情報源、公開・要確認のサンプルを確認できます。データは `data/runtime-store.json` へ自動保存されます。

### 公的サイトの巡回を検証する

* `npm test` は固定の日時とサンプルHTMLで日付解析、複数回開催、公開判断の維持などを検証します。外部通信は行いません。
* `npm run crawl:preview` は公開サイトにアクセスし、空のメモリ上のストアで過去2日から先90日までを巡回します。定期実行と同じ40秒枠を使います。Supabaseやローカルの保存データには接続しません。
* `npm run crawl:preview -- --verbose` では取得できなかったページや対象期間外のURLも確認できます。集計は重複をまとめた企画単位です。公開判定数には既存の企画も含まれるため、本番での純増数とは異なります。

弘前市のお知らせ・行事・観光協会・ヒロロには詳細ページの巡回枠を順番に配分します。青森県中南地域、弘前市民会館、百石町展示館、弘前文化センター、弘前れんが倉庫美術館は別枠です。各一覧の起点は `src/data/official-sources.ts`、月別リンクの選択と企画ごとの解析は `src/lib/pipeline/official-schedules.ts` にあります。

## 本番環境（Supabase / Vercel / GitHub Actions）向け構成ファイル

### Supabase への切替（`DATA_BACKEND=supabase`）

1. `supabase/migrations/` の SQL を **0001 → 0006 の順にすべて**適用（Supabase CLI の `supabase db push`、または SQL Editor）
   * `0002_enable_rls.sql`：全テーブル RLS 有効化。anon キーでは「公開済みイベント・会場・市町村」の公開列しか読めません
   * `0003_crawl_tracking.sql`：巡回の最終確認日時・連続未検出回数
   * `0004_app_model_alignment.sql`：ID を text 化（`evt-off-…` 等の決定的IDで UPSERT するため）、表示用列の追加、差分保存 RPC `apply_store_changes`（service_role 専用）
   * `0005_submission_limits.sql`：投稿・下書き解析・主催者登録の送信回数制限（10分枠。IPはハッシュ化して保存）。**未適用だとサーバーごとのメモリ制限に落ち、実質無効**になります（Vercel ログに `[submission-limit]` が出ます）
   * `0006_job_locks.sql`：巡回の同時実行防止ロック。**未適用だと巡回（定期・手動とも）は 500 で止まります**
2. 環境変数：`DATA_BACKEND=supabase`・`SUPABASE_URL`・`SUPABASE_SERVICE_ROLE_KEY`（サーバー専用。`NEXT_PUBLIC_` を付けない）
3. 初回アクセス時に、コード側のシード会場・公的情報源のうち DB に無いものが自動追加されます。サンプルイベント・サンプル主催者は投入されません

保存方式：ルートは `getDataStore()`（`src/lib/data/`）経由で永続化します。巡回・取込・管理操作は「読み込み → 処理 → **変更された列だけ**を1トランザクションで反映」するため、数十秒かかる巡回の途中で管理者が行った非公開化などを巡回結果で上書きしません。公開API（タイムライン・投稿・主催者登録）は全件読み込みをせず、期間指定のクエリ／1件挿入のみを行います。

### 会場・公的情報源マスターを変更したとき

自動追加されるのは **DB に無いID だけ**です。`src/data/venues.ts`・`src/data/official-sources.ts` の**既存行**（名前・別名・座標・巡回設定など）を直しても、それだけでは本番DBに反映されません。デプロイ後に次を実行してください。

```bash
npm run sync:master            # 差分を表示するだけ
npm run sync:master -- --apply # 反映する
```

* 保存先は `.env.local` の `DATA_BACKEND` に従います。本番へ反映するときだけ `DATA_BACKEND=supabase` と Supabase の接続情報を設定して実行してください
* コードで定義している列だけを上書きします。情報源の巡回状態（最終取得日時・連続エラー数）と稼働フラグ（`isActive`）は DB の値を残します
* コードから消した会場・情報源は削除しません（参考として一覧表示します）。不要なら、紐づくイベントが無いことを確かめてから SQL で削除してください

### 定期実行（GitHub Actions）

* `.github/workflows/sync-events.yml` が 6時間おき（JST 5:00 / 11:00 / 17:00 / 23:00）に `/api/cron/pipeline` を呼びます。Actions タブから手動実行も可能です
* Vercel Cron は使っていません（`vercel.json` に設定なし）
* リポジトリの `Settings → Secrets and variables → Actions` に登録：
  * `APP_BASE_URL`：デプロイ先 URL（例：`https://hirosaki-event-map.vercel.app`）
  * `CRON_SECRET`：Vercel の環境変数と同じランダム文字列
* 巡回は同時に1本だけです。定期実行・管理画面の手動巡回が重なった場合、後から来た方は 409（別の巡回が実行中）で何もせず終わります。Actions 側は 409 を成功（スキップ）扱いにします
* **公開リポジトリの定期実行は、リポジトリに60日間コミット等の活動が無いと GitHub が自動停止します。** 停止すると Actions タブに案内が出るので「Enable workflow」で再開してください

### 障害時に見る場所

* 巡回結果：`/admin` の実行ログ（Supabase の `cron_runs` テーブル。DB からは削除されず残ります）
* エラー詳細：Vercel の Runtime Logs。API の失敗は `[cron/pipeline]`・`[admin/crawl-official]`・`[submissions]`・`[submission-limit]` などの接頭辞付きで出力されます
* ロックが残った場合：期限（2分）で自動解除されます。急ぐ場合は Supabase で `delete from job_locks where name = 'crawl_pipeline';`

### 構成ファイル

* PostgreSQL スキーマ：`supabase/migrations/0001〜0006`
* 環境変数テンプレート：`.env.example`
* 定期実行：`.github/workflows/sync-events.yml`
