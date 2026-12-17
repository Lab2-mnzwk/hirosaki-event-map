import type { PublicEvent } from "@/lib/public-event";

const WEEKDAYS_JA = ["日", "月", "火", "水", "木", "金", "土"];

/** YYYY-MM-DD (JST) を取得 */
export function getTodayJstKey(): string {
  const now = new Date();
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(jst.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysToKey(dateKey: string, offset: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function generateDateRangeKeys(startKey: string, days: number): string[] {
  return Array.from({ length: days }, (_, i) => addDaysToKey(startKey, i));
}

export function getJstKeyFromIso(iso: string): string {
  const dt = new Date(iso);
  const jst = new Date(dt.getTime() + 9 * 60 * 60 * 1000);
  return `${jst.getUTCFullYear()}-${String(jst.getUTCMonth() + 1).padStart(2, "0")}-${String(jst.getUTCDate()).padStart(2, "0")}`;
}

export function formatJstDateLabel(dateKey: string): {
  short: string;
  full: string;
  weekday: string;
  isWeekend: boolean;
} {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = dt.getUTCDay();
  const weekday = WEEKDAYS_JA[wd];
  return {
    short: `${m}/${d}`,
    full: `${y}年${m}月${d}日(${weekday})`,
    weekday,
    isWeekend: wd === 0 || wd === 6,
  };
}

export function formatJstTime(iso: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  const jst = new Date(dt.getTime() + 9 * 60 * 60 * 1000);
  return `${String(jst.getUTCHours()).padStart(2, "0")}:${String(jst.getUTCMinutes()).padStart(2, "0")}`;
}

export function isEventOnDateKey(ev: PublicEvent, dateKey: string): boolean {
  const dayStart = new Date(`${dateKey}T00:00:00+09:00`).getTime();
  const dayEnd = new Date(`${dateKey}T23:59:59+09:00`).getTime();
  return ev.occurrences.some((occ) => {
    const s = new Date(occ.startAt).getTime();
    const e = occ.endAt ? new Date(occ.endAt).getTime() : s;
    return s <= dayEnd && e >= dayStart;
  });
}

/** 当日（予告ピンは次回）の回だけを表示する。日付検索用の仮時刻は表示しない。 */
export function occurrenceTime(slot: PublicEvent["occurrences"][number]) {
  const range = slot.datePrecision === "multi_day_range";
  if (slot.datePrecision === "date_only" || slot.isAllDay) {
    return range ? "会期中・時間要確認" : "時間要確認";
  }
  const end = formatJstTime(slot.endAt);
  // 終了時刻のない会期は日付検索用に最終日末まで保持している。
  return formatJstTime(slot.startAt) + "〜" + (range && end === "23:59" ? "" : end);
}

export function eventScheduleForDay(ev: PublicEvent, selected: string) {
  const day = isEventOnDateKey(ev, selected)
    ? selected
    : ev.occurrences.map(o => getJstKeyFromIso(o.startAt)).filter(d => d > selected).sort()[0]
      ?? getJstKeyFromIso(ev.firstStartAt);
  const slots = ev.occurrences.filter(o =>
    getJstKeyFromIso(o.startAt) <= day && getJstKeyFromIso(o.endAt ?? o.startAt) >= day
  );
  const times = slots.map(occurrenceTime);
  return { day, time: [...new Set(times)].join(" / ") || "時間要確認" };
}

/** 選択日に対してイベントが「当日開催」「+1〜2日後予告」「その他」かを判定 */
export function getEventTimelinePhase(
  ev: PublicEvent,
  selectedDateKey: string,
  previewDays: number
): "active" | "upcoming" | "none" {
  if (isEventOnDateKey(ev, selectedDateKey)) return "active";
  for (let offset = 1; offset <= previewDays; offset++) {
    if (isEventOnDateKey(ev, addDaysToKey(selectedDateKey, offset))) {
      return "upcoming";
    }
  }
  return "none";
}
