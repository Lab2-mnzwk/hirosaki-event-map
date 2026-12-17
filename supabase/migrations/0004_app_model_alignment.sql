-- 0004: アプリのドメインモデルとの整合 ＋ 差分保存用 RPC
--
-- 1. ID を uuid → text に変更
--    アプリは決定的な文字列ID（巡回イベント "evt-off-<hash>"・会場 "v-komise" 等）で UPSERT するため。
--    既定値は従来どおり gen_random_uuid()（文字列化）なので、ID 未指定の挿入も可能。
-- 2. 画面表示に必要な列（主催者表示名・会場表示名・出典リンク・期間終端）と cron_runs.summary を追加
-- 3. ingested_items.source_type に external_ai_webhook を追加（TS 型との不一致を解消）
-- 4. apply_store_changes(jsonb)：アプリの変更差分を1トランザクションで反映する RPC（service_role 専用）

-- ---------------------------------------------------------------------------
-- 1. ID 型の変更（外部キー・列を使う RLS ポリシーを一旦外してから付け直す）
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS event_occurrences_public_read_published ON event_occurrences;

ALTER TABLE organizers        DROP CONSTRAINT IF EXISTS organizers_default_venue_id_fkey;
ALTER TABLE events            DROP CONSTRAINT IF EXISTS events_venue_id_fkey;
ALTER TABLE events            DROP CONSTRAINT IF EXISTS events_organizer_id_fkey;
ALTER TABLE events            DROP CONSTRAINT IF EXISTS events_possible_duplicate_of_fkey;
ALTER TABLE event_occurrences DROP CONSTRAINT IF EXISTS event_occurrences_event_id_fkey;
ALTER TABLE event_sources     DROP CONSTRAINT IF EXISTS event_sources_event_id_fkey;
ALTER TABLE ingested_items    DROP CONSTRAINT IF EXISTS ingested_items_organizer_id_fkey;
ALTER TABLE ingested_items    DROP CONSTRAINT IF EXISTS ingested_items_official_source_id_fkey;

ALTER TABLE venues
  ALTER COLUMN id DROP DEFAULT,
  ALTER COLUMN id TYPE text USING id::text,
  ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;

ALTER TABLE official_sources
  ALTER COLUMN id DROP DEFAULT,
  ALTER COLUMN id TYPE text USING id::text,
  ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;

ALTER TABLE organizers
  ALTER COLUMN id DROP DEFAULT,
  ALTER COLUMN id TYPE text USING id::text,
  ALTER COLUMN id SET DEFAULT gen_random_uuid()::text,
  ALTER COLUMN default_venue_id TYPE text USING default_venue_id::text;

ALTER TABLE events
  ALTER COLUMN id DROP DEFAULT,
  ALTER COLUMN id TYPE text USING id::text,
  ALTER COLUMN id SET DEFAULT gen_random_uuid()::text,
  ALTER COLUMN organizer_id TYPE text USING organizer_id::text,
  ALTER COLUMN venue_id TYPE text USING venue_id::text,
  ALTER COLUMN possible_duplicate_of TYPE text USING possible_duplicate_of::text;

ALTER TABLE event_occurrences
  ALTER COLUMN id DROP DEFAULT,
  ALTER COLUMN id TYPE text USING id::text,
  ALTER COLUMN id SET DEFAULT gen_random_uuid()::text,
  ALTER COLUMN event_id TYPE text USING event_id::text;

ALTER TABLE event_sources
  ALTER COLUMN event_id TYPE text USING event_id::text;

ALTER TABLE ingested_items
  ALTER COLUMN organizer_id TYPE text USING organizer_id::text,
  ALTER COLUMN official_source_id TYPE text USING official_source_id::text;

ALTER TABLE cron_runs
  ALTER COLUMN id DROP DEFAULT,
  ALTER COLUMN id TYPE text USING id::text,
  ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;

ALTER TABLE organizers
  ADD CONSTRAINT organizers_default_venue_id_fkey
  FOREIGN KEY (default_venue_id) REFERENCES venues(id) ON DELETE SET NULL;
ALTER TABLE events
  ADD CONSTRAINT events_venue_id_fkey
  FOREIGN KEY (venue_id) REFERENCES venues(id) ON DELETE SET NULL;
ALTER TABLE events
  ADD CONSTRAINT events_organizer_id_fkey
  FOREIGN KEY (organizer_id) REFERENCES organizers(id) ON DELETE SET NULL;
ALTER TABLE events
  ADD CONSTRAINT events_possible_duplicate_of_fkey
  FOREIGN KEY (possible_duplicate_of) REFERENCES events(id) ON DELETE SET NULL;
ALTER TABLE event_occurrences
  ADD CONSTRAINT event_occurrences_event_id_fkey
  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE;
ALTER TABLE event_sources
  ADD CONSTRAINT event_sources_event_id_fkey
  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE;
ALTER TABLE ingested_items
  ADD CONSTRAINT ingested_items_organizer_id_fkey
  FOREIGN KEY (organizer_id) REFERENCES organizers(id) ON DELETE SET NULL;
ALTER TABLE ingested_items
  ADD CONSTRAINT ingested_items_official_source_id_fkey
  FOREIGN KEY (official_source_id) REFERENCES official_sources(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_event_occurrences_event ON event_occurrences (event_id);

CREATE POLICY event_occurrences_public_read_published ON event_occurrences
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM events e
      WHERE e.id = event_occurrences.event_id
        AND e.publish_status = 'published'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. 追加列
-- ---------------------------------------------------------------------------
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS organizer_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS venue_name     text NOT NULL DEFAULT '',
  -- 出典・送客リンク（[{sourceType, sourceRole, label, url, publishedAt}]）
  ADD COLUMN IF NOT EXISTS source_links   jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- 全開催日程の終端（期間検索用。アプリが保存時に計算）
  ADD COLUMN IF NOT EXISTS window_end_at  timestamptz;

UPDATE events SET window_end_at = coalesce(last_end_at, first_start_at) WHERE window_end_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_events_public_window
  ON events (first_start_at, window_end_at)
  WHERE publish_status = 'published';
CREATE INDEX IF NOT EXISTS idx_events_window_end ON events (window_end_at);

GRANT SELECT (organizer_name, venue_name, source_links, window_end_at) ON events TO anon, authenticated;

ALTER TABLE cron_runs ADD COLUMN IF NOT EXISTS summary text NOT NULL DEFAULT '';

-- ---------------------------------------------------------------------------
-- 3. ingested_items.source_type
-- ---------------------------------------------------------------------------
ALTER TABLE ingested_items DROP CONSTRAINT IF EXISTS ingested_items_source_type_check;
ALTER TABLE ingested_items ADD CONSTRAINT ingested_items_source_type_check
  CHECK (source_type IN ('instagram_api', 'external_ai_webhook', 'official_web', 'official_rss', 'official_ics', 'open_data', 'manual_form'));

-- ---------------------------------------------------------------------------
-- 4. 差分保存 RPC
-- ---------------------------------------------------------------------------
-- changes の形式（アプリの src/lib/data/supabase-mapping.ts が生成）：
-- {
--   "inserts":     { "<table>": [ {列: 値, ...}, ... ] },          -- 新規行（全列）
--   "patches":     { "<table>": [ {"id": "...", "set": {列: 値}} ] }, -- 既存行の「変更された列だけ」
--   "occurrences": [ {"event_id": "...", "rows": [ {...}, ... ]} ]   -- 指定イベントの開催日程を置き換え
-- }
-- 列単位の更新にすることで、巡回（数十秒）中に管理者が変更した公開状態などを巡回結果で上書きしない。
CREATE OR REPLACE FUNCTION apply_store_changes(changes jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  tbl text;
  rows_json jsonb;
  col_list text;
  patch jsonb;
  set_clause text;
  occ jsonb;
BEGIN
  -- 1) INSERT（外部キーの親テーブルから順に）。列はペイロードに含まれるものだけ（未指定列は既定値）
  FOREACH tbl IN ARRAY ARRAY['venues', 'official_sources', 'organizers', 'events', 'cron_runs'] LOOP
    rows_json := changes -> 'inserts' -> tbl;
    IF rows_json IS NULL OR jsonb_typeof(rows_json) <> 'array' OR jsonb_array_length(rows_json) = 0 THEN
      CONTINUE;
    END IF;
    SELECT string_agg(format('%I', key), ', ') INTO col_list
      FROM jsonb_object_keys(rows_json -> 0) AS key;
    -- organizers は ig_username の一意制約違反（23505）を呼び出し側へ伝えるため id の衝突のみ無視
    EXECUTE format(
      'INSERT INTO %I (%s) SELECT %s FROM jsonb_populate_recordset(NULL::%I, $1) ON CONFLICT %s DO NOTHING',
      tbl, col_list, col_list, tbl,
      CASE WHEN tbl IN ('organizers', 'events') THEN '(id)' ELSE '' END
    ) USING rows_json;
  END LOOP;

  -- 2) PATCH（変更された列だけ）
  FOREACH tbl IN ARRAY ARRAY['venues', 'official_sources', 'organizers', 'events'] LOOP
    FOR patch IN SELECT value FROM jsonb_array_elements(coalesce(changes -> 'patches' -> tbl, '[]'::jsonb)) LOOP
      SELECT string_agg(format('%1$I = (jsonb_populate_record(NULL::%2$I, $2)).%1$I', key, tbl), ', ')
        INTO set_clause
        FROM jsonb_object_keys(patch -> 'set') AS key
        WHERE key NOT IN ('id', 'created_at', 'updated_at');
      IF set_clause IS NULL THEN
        CONTINUE;
      END IF;
      EXECUTE format('UPDATE %I SET %s, updated_at = now() WHERE id = $1', tbl, set_clause)
        USING patch ->> 'id', patch -> 'set';
    END LOOP;
  END LOOP;

  -- 3) 開催日程の置き換え
  FOR occ IN SELECT value FROM jsonb_array_elements(coalesce(changes -> 'occurrences', '[]'::jsonb)) LOOP
    DELETE FROM event_occurrences WHERE event_id = occ ->> 'event_id';
    IF jsonb_array_length(coalesce(occ -> 'rows', '[]'::jsonb)) > 0 THEN
      INSERT INTO event_occurrences (id, event_id, start_at, end_at, is_all_day, date_precision)
      SELECT id, event_id, start_at, end_at, is_all_day, date_precision
        FROM jsonb_populate_recordset(NULL::event_occurrences, occ -> 'rows');
    END IF;
  END LOOP;
END;
$$;

-- anon キー（ブラウザ露出）から呼べないよう service_role 専用にする
REVOKE ALL ON FUNCTION apply_store_changes(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION apply_store_changes(jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION apply_store_changes(jsonb) TO service_role;
