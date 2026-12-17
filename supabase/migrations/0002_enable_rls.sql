-- 0002: Row Level Security（全テーブル既定拒否 → 公開に必要な最小限のみ許可）
--
-- 前提：
--   * NEXT_PUBLIC_SUPABASE_ANON_KEY はブラウザに露出する。RLS が無いと PostgREST 経由で
--     主催者情報・レビュー待ちイベント・取込生データまで誰でも読み書きできてしまう。
--   * 書き込み（巡回・投稿・管理操作）はすべてサーバー側の service_role キー経由で行う。
--     service_role は RLS をバイパスするため、ここでは anon / authenticated 向けの許可だけを定義する。
--   * 今後テーブルを追加する場合も、必ず ENABLE ROW LEVEL SECURITY を同じマイグレーションに含めること。

-- 1. 全テーブルで RLS を有効化（ポリシーの無いテーブルは anon / authenticated から一切見えない）
ALTER TABLE municipalities    ENABLE ROW LEVEL SECURITY;
ALTER TABLE venues            ENABLE ROW LEVEL SECURITY;
ALTER TABLE official_sources  ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizers        ENABLE ROW LEVEL SECURITY;
ALTER TABLE ingested_items    ENABLE ROW LEVEL SECURITY;
ALTER TABLE events            ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_sources     ENABLE ROW LEVEL SECURITY;
ALTER TABLE cron_runs         ENABLE ROW LEVEL SECURITY;

-- 2. クライアントからの書き込み権限を剥奪（RLS に加えた二重防御）
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON
  municipalities, venues, official_sources, organizers, ingested_items,
  events, event_occurrences, event_sources, cron_runs
FROM anon, authenticated;

-- 非公開テーブルは SELECT 権限自体も外す
REVOKE SELECT ON organizers, official_sources, ingested_items, event_sources, cron_runs
FROM anon, authenticated;

-- 3. 公開読み取りポリシー
CREATE POLICY municipalities_public_read ON municipalities
  FOR SELECT TO anon, authenticated
  USING (is_active);

CREATE POLICY venues_public_read ON venues
  FOR SELECT TO anon, authenticated
  USING (true);

CREATE POLICY events_public_read_published ON events
  FOR SELECT TO anon, authenticated
  USING (publish_status = 'published');

CREATE POLICY event_occurrences_public_read_published ON event_occurrences
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM events e
      WHERE e.id = event_occurrences.event_id
        AND e.publish_status = 'published'
    )
  );

-- 4. events は公開列のみ読めるよう列単位で制限（レビュー理由・抽出信頼度・重複候補などの内部情報を隠す）
REVOKE SELECT ON events FROM anon, authenticated;
GRANT SELECT (
  id,
  source_trust_tier,
  title,
  summary,
  category,
  tags,
  is_free,
  price_text,
  municipality_code,
  venue_id,
  resolved_address,
  resolved_lat,
  resolved_lng,
  location_source,
  schedule_note,
  first_start_at,
  last_end_at,
  primary_source_url,
  attribution_text,
  cached_thumbnail_path,
  event_status,
  publish_status,
  created_at,
  updated_at
) ON events TO anon, authenticated;
-- ※ 列単位 GRANT のため、anon キーで `select=*` は権限エラーになる。必要な列を明示して取得すること。
