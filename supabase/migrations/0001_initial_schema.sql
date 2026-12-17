-- 弘前・周辺市町村イベント集約システム 初期スキーマ (PostgreSQL / Supabase)
CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- 拡張は public ではなく extensions スキーマへ（Supabase の推奨。Security Advisor の extension_in_public 対策）
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

-- 1. 対象自治体マスター（全9市町村）
CREATE TABLE IF NOT EXISTS municipalities (
  code            text PRIMARY KEY,
  jis_code        text UNIQUE NOT NULL,
  name            text NOT NULL,
  kana            text NOT NULL,
  ui_group        text NOT NULL,
  center_lat      double precision NOT NULL,
  center_lng      double precision NOT NULL,
  display_order   integer NOT NULL,
  is_active       boolean NOT NULL DEFAULT true
);

INSERT INTO municipalities (code, jis_code, name, kana, ui_group, center_lat, center_lng, display_order) VALUES
  ('hirosaki',  '022021', '弘前市',   'ひろさきし',     '弘前市',             40.6031, 140.4640, 10),
  ('hirakawa',  '022101', '平川市',   'ひらかわし',     '平川市・大鰐町',     40.5877, 140.5664, 20),
  ('owani',     '023621', '大鰐町',   'おおわにまち',   '平川市・大鰐町',     40.5208, 140.5692, 30),
  ('kuroishi',  '022047', '黒石市',   'くろいしし',     '黒石市',             40.6443, 140.5966, 40),
  ('fujisaki',  '023612', '藤崎町',   'ふじさきまち',   '藤崎・板柳・鶴田',   40.6548, 140.4959, 50),
  ('itayanagi', '023817', '板柳町',   'いたやなぎまち', '藤崎・板柳・鶴田',   40.7037, 140.4567, 60),
  ('tsuruta',   '023841', '鶴田町',   'つるたまち',     '藤崎・板柳・鶴田',   40.7547, 140.4368, 70),
  ('tsugaru',   '022098', 'つがる市', 'つがるし',       'つがる市',           40.8087, 140.3761, 80),
  ('nishimeya', '023434', '西目屋村', 'にしめやむら',   '西目屋村',           40.5754, 140.2925, 90)
ON CONFLICT (code) DO NOTHING;

-- 2. 会場マスター辞書
CREATE TABLE IF NOT EXISTS venues (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text NOT NULL,
  normalized_name   text NOT NULL,
  aliases           text[] NOT NULL DEFAULT '{}',
  municipality_code text NOT NULL REFERENCES municipalities(code),
  address           text,
  latitude          double precision,
  longitude         double precision,
  google_place_id   text,
  is_verified       boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (municipality_code, normalized_name)
);

CREATE INDEX IF NOT EXISTS idx_venues_municipality ON venues (municipality_code);
CREATE INDEX IF NOT EXISTS idx_venues_normalized_trgm ON venues USING gin (normalized_name extensions.gin_trgm_ops);

-- 3. 公的情報源マスター（自治体・観光協会・公共施設・オープンデータ）
CREATE TABLE IF NOT EXISTS official_sources (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name               text NOT NULL,
  org_type           text NOT NULL CHECK (org_type IN ('municipality', 'tourism_assoc', 'public_facility', 'prefecture_opendata')),
  municipality_code  text REFERENCES municipalities(code),
  fetch_type         text NOT NULL CHECK (fetch_type IN ('rss', 'ics', 'html_list', 'json_ld', 'csv_opendata')),
  source_url         text UNIQUE NOT NULL,
  parser_key         text NOT NULL,
  attribution_text   text NOT NULL,
  license_note       text,
  terms_checked_at   timestamptz,
  fetch_interval_h   integer NOT NULL DEFAULT 24,
  etag               text,
  last_modified      text,
  is_active          boolean NOT NULL DEFAULT true,
  last_fetched_at    timestamptz,
  consecutive_errors integer NOT NULL DEFAULT 0,
  last_error_message text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

-- 4. 登録主催者（Instagram オプトイン＋収集モード制御）
CREATE TABLE IF NOT EXISTS organizers (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ig_username            text UNIQUE,
  ig_user_id             text UNIQUE,
  ig_account_type        text NOT NULL DEFAULT 'UNKNOWN'
                         CHECK (ig_account_type IN ('BUSINESS', 'CREATOR', 'PERSONAL', 'UNKNOWN')),
  ig_collection_mode     text NOT NULL DEFAULT 'hashtag_optin_only'
                         CHECK (ig_collection_mode IN ('hashtag_optin_only', 'all_public_with_optout', 'manual_only')),
  optin_hashtags         text[] NOT NULL DEFAULT ARRAY['弘前イベントマップ', '弘前周辺イベントマップ'],
  optout_hashtags        text[] NOT NULL DEFAULT ARRAY['フォロワー限定', '掲載不要', '身内向け', 'クローズド'],
  display_name           text NOT NULL,
  genres                 text[] NOT NULL DEFAULT '{}',
  primary_municipalities text[] NOT NULL DEFAULT '{}',
  default_venue_id       uuid REFERENCES venues(id) ON DELETE SET NULL,
  consent_version        text NOT NULL,
  consent_image_cache    boolean NOT NULL DEFAULT false,
  consent_agreed_at      timestamptz NOT NULL,
  status                 text NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'active', 'paused', 'rejected')),
  last_fetched_at        timestamptz,
  consecutive_errors     integer NOT NULL DEFAULT 0,
  last_error_message     text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_organizers_fetch_queue
  ON organizers (last_fetched_at ASC NULLS FIRST)
  WHERE status = 'active' AND ig_username IS NOT NULL AND ig_collection_mode <> 'manual_only';

-- 5. 取り込み済み生データ（IG・公的サイト・手動投稿統一）
CREATE TABLE IF NOT EXISTS ingested_items (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type        text NOT NULL CHECK (source_type IN ('instagram_api', 'official_web', 'official_rss', 'official_ics', 'open_data', 'manual_form')),
  organizer_id       uuid REFERENCES organizers(id) ON DELETE SET NULL,
  official_source_id uuid REFERENCES official_sources(id) ON DELETE SET NULL,
  external_id        text UNIQUE,
  source_url         text,
  content_hash       text,
  media_type         text,
  raw_title          text,
  raw_text           text,
  media_items        jsonb NOT NULL DEFAULT '[]',
  published_at       timestamptz NOT NULL,
  processing_status  text NOT NULL DEFAULT 'pending'
                     CHECK (processing_status IN ('pending', 'extracted', 'skipped_policy', 'not_event', 'community_limited', 'out_of_area', 'error')),
  skip_reason        text,
  llm_raw_response   jsonb,
  error_message      text,
  fetched_at         timestamptz NOT NULL DEFAULT now(),
  processed_at       timestamptz
);

CREATE INDEX IF NOT EXISTS idx_ingested_items_pending
  ON ingested_items (published_at DESC)
  WHERE processing_status = 'pending';

-- 6. 正規化イベント
CREATE TABLE IF NOT EXISTS events (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id          uuid REFERENCES organizers(id) ON DELETE SET NULL,
  source_trust_tier     text NOT NULL DEFAULT 'verified_organizer'
                        CHECK (source_trust_tier IN ('official', 'verified_organizer', 'community_manual')),
  visibility_scope      text NOT NULL DEFAULT 'open_public'
                        CHECK (visibility_scope IN ('open_public', 'community_limited', 'unclear')),
  title                 text NOT NULL,
  summary               text NOT NULL,
  category              text NOT NULL
                        CHECK (category IN ('marche', 'workshop', 'exhibition', 'music_stage', 'kids_family', 'food_drink', 'sports_outdoor', 'community', 'festival', 'other')),
  tags                  text[] NOT NULL DEFAULT '{}',
  is_free               boolean,
  price_text            text,
  municipality_code     text REFERENCES municipalities(code),
  venue_id              uuid REFERENCES venues(id) ON DELETE SET NULL,
  raw_location_text     text,
  resolved_address      text,
  resolved_lat          double precision,
  resolved_lng          double precision,
  location_source       text NOT NULL DEFAULT 'unresolved'
                        CHECK (location_source IN ('master_dict', 'geocoding', 'organizer_default', 'official_coords', 'manual', 'unresolved')),
  schedule_note         text,
  first_start_at        timestamptz NOT NULL,
  last_end_at           timestamptz,
  primary_source_url    text,
  attribution_text      text,
  cached_thumbnail_path text,
  thumbnail_expires_at  timestamptz,
  event_status          text NOT NULL DEFAULT 'scheduled'
                        CHECK (event_status IN ('scheduled', 'postponed', 'cancelled')),
  extraction_confidence numeric(3,2),
  review_reasons        text[] NOT NULL DEFAULT '{}',
  possible_duplicate_of uuid REFERENCES events(id) ON DELETE SET NULL,
  publish_status        text NOT NULL DEFAULT 'needs_review'
                        CHECK (publish_status IN ('draft', 'needs_review', 'published', 'archived', 'out_of_area', 'excluded_private')),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_events_timeline_map
  ON events (first_start_at, last_end_at, municipality_code)
  WHERE publish_status = 'published';
CREATE INDEX IF NOT EXISTS idx_events_review_queue
  ON events (created_at DESC)
  WHERE publish_status = 'needs_review';

-- 7. イベント開催日程
CREATE TABLE IF NOT EXISTS event_occurrences (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id        uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  start_at        timestamptz NOT NULL,
  end_at          timestamptz,
  is_all_day      boolean NOT NULL DEFAULT false,
  date_precision  text NOT NULL DEFAULT 'exact_time'
                  CHECK (date_precision IN ('exact_time', 'date_only', 'multi_day_range'))
);

CREATE INDEX IF NOT EXISTS idx_occurrences_window ON event_occurrences (start_at, end_at);

-- 8. ソース⇔イベント多対多リンク
CREATE TABLE IF NOT EXISTS event_sources (
  event_id         uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  ingested_item_id uuid NOT NULL REFERENCES ingested_items(id) ON DELETE CASCADE,
  source_role      text NOT NULL DEFAULT 'primary'
                   CHECK (source_role IN ('official_primary', 'primary', 'related_ig', 'reminder', 'update', 'cancellation', 'manual')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, ingested_item_id)
);

-- 9. バッチ実行ログ
CREATE TABLE IF NOT EXISTS cron_runs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name        text NOT NULL,
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  status          text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'succeeded', 'partial_error', 'failed')),
  items_processed integer NOT NULL DEFAULT 0,
  items_failed    integer NOT NULL DEFAULT 0,
  meta            jsonb NOT NULL DEFAULT '{}'
);
