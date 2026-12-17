-- 0003: 公式巡回の「最終確認」追跡（掲載取り下げ・日程変更の検知用）
--
-- アプリ側の対応（src/lib/pipeline/official-crawler.ts）：
--   * 巡回で日程を確認するたび last_seen_at を更新し missed_crawl_count を 0 に戻す
--   * ページは取得できたのに日程が無い → 1回目は needs_review、2回連続で archived
--   * ページが 404/410 → 今後の日程を即 archived
--   * auto_hidden_reason = 'source_missing' のものは再掲載を確認したら published に自動復帰
--     （管理者が手動で非公開にしたものは復帰させない）

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS last_seen_at       timestamptz,
  ADD COLUMN IF NOT EXISTS missed_crawl_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS auto_hidden_reason text
    CHECK (auto_hidden_reason IS NULL OR auto_hidden_reason IN ('source_missing'));

-- 再訪対象（最後に確認した日時が古い今後のイベントのページ）の抽出用
CREATE INDEX IF NOT EXISTS idx_events_revisit_queue
  ON events (last_seen_at ASC NULLS FIRST)
  WHERE publish_status IN ('published', 'needs_review') AND source_trust_tier = 'official';
