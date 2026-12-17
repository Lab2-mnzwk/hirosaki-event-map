import type { EventRecord, Organizer, RuntimeStoreData, Venue } from "@/types/domain";

export type DataBackend = "json" | "supabase";

export type JobLockResult<T> = { acquired: true; value: T } | { acquired: false };

export interface PublishedEventQuery {
  /** この日時以降に終了する（＝期間が重なる）イベント。null なら下限なし */
  fromIso: string | null;
  /** この日時以前に開始するイベント。null なら上限なし */
  toIso: string | null;
}

/**
 * 永続化層の切り替えインターフェース（DATA_BACKEND=json | supabase）。
 *
 * - 公開画面・一般投稿など「誰でも叩ける」経路は、全件読み込みを避けた専用メソッドを使う
 *   （listPublishedEvents / listVenues / insertEvent / insertOrganizer）。
 * - 巡回・外部取込・管理操作は、既存パイプラインがそのまま動くよう transact() で
 *   作業用データ（RuntimeStoreData）を受け取り、変更分だけが保存される。
 */
export interface DataStore {
  readonly backend: DataBackend;

  /** 公開中イベント（期間で絞り込み）。開催日程（occurrences）付き */
  listPublishedEvents(query: PublishedEventQuery): Promise<EventRecord[]>;

  /** 会場マスター */
  listVenues(): Promise<Venue[]>;

  /** 単発投稿など1件の新規イベント登録 */
  insertEvent(event: EventRecord): Promise<void>;

  /** 主催者の新規登録。IGユーザー名が登録済み（大文字小文字無視）なら登録しない */
  insertOrganizer(organizer: Organizer): Promise<"inserted" | "duplicate_ig_username">;

  /**
   * 管理画面・シミュレーション用の読み取り専用スナップショット。
   * Supabase 版のイベントは「終了から30日以内」のものに限る（古い開催済みイベントは対象外）。
   */
  snapshot(): Promise<RuntimeStoreData>;

  /**
   * 作業用データを渡して処理し、変更分を保存する。fn が例外を投げた場合は何も保存しない。
   * Supabase 版は変更された「列」だけを1トランザクションで反映するため、
   * 長時間の巡回中に管理者が行った公開状態の変更を巡回結果で上書きしない。
   */
  transact<T>(fn: (store: RuntimeStoreData) => Promise<T> | T, onlyOrganizerId?: string): Promise<T>;

  /**
   * 名前付きロックを取れた場合だけ fn を実行する（巡回の同時実行防止）。
   * 他で実行中なら fn を呼ばず { acquired: false }。ttlMs を過ぎたロックは
   * 解放漏れ（関数のタイムアウト等）とみなして取り直せる。
   * Supabase 版は 0006_job_locks の RPC を使い、複数サーバー間でも1本に絞る。
   */
  withJobLock<T>(name: string, ttlMs: number, fn: () => Promise<T>): Promise<JobLockResult<T>>;
}
