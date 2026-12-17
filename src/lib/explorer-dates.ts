import type { PublicEvent } from "@/lib/public-event";
import { addDaysToKey, eventScheduleForDay, formatJstDateLabel, getJstKeyFromIso, isEventOnDateKey } from "./date-utils";

export const RANGES = [14, 30, 60] as const;
export type TimelineRange = (typeof RANGES)[number];

export function weekendStart(today: string) {
  // 月曜始まりの日曜は昨日の土曜日とペアにする。
  const weekday = new Date(today + "T00:00:00Z").getUTCDay();
  return addDaysToKey(today, weekday === 0 ? -1 : 6 - weekday);
}

export function compactDay(key: string) {
  const { short, weekday } = formatJstDateLabel(key);
  return short + "(" + weekday + ")";
}

export function buildCalendar(keys: string[], events: PublicEvent[]) {
  return keys.map(key => {
    const matches = events.filter(ev => isEventOnDateKey(ev, key));
    const official = matches.filter(ev => ev.sourceTrustTier === "official").length;
    const scheduled = matches.filter(ev => ev.eventStatus === "scheduled").length;
    return { key, events: matches, official, local: matches.length - official, scheduled };
  });
}

export type CalendarDay = ReturnType<typeof buildCalendar>[number];

export function selectionEvents(days: CalendarDay[]): PublicEvent[] {
  return [...new Set(days.flatMap(day => day.events))];
}

export function nearbyDay(calendar: CalendarDay[], first: number, last: number) {
  const next = calendar.findIndex((day, index) => index > last && day.scheduled > 0);
  if (next !== -1) return next;
  for (let i = first - 1; i >= 0; i--) if (calendar[i].scheduled > 0) return i;
  return null;
}

export function rangeForDay(range: TimelineRange, index: number): TimelineRange {
  // 0 は昨日、1 は今日。表示中の期間が十分なら短くしない。
  return RANGES.find(days => days >= range && days >= index) ?? 60;
}

export function scheduleText(event: PublicEvent, day: string, weekend: boolean) {
  if (weekend) {
    return [day, addDaysToKey(day, 1)]
      .filter(key => isEventOnDateKey(event, key))
      .map(key => compactDay(key) + " " + eventScheduleForDay(event, key).time)
      .join("　");
  }
  const slot = eventScheduleForDay(event, day);
  return (slot.day === day ? "" : compactDay(slot.day) + " ") + slot.time;
}

/** 会期は連続した日程だけに付ける。複数公演の間を開催扱いにしない。 */
export function scheduleBadge(ev: PublicEvent, first: string, last: string, today: string) {
  for (const slot of ev.occurrences) {
    if (slot.datePrecision !== "multi_day_range" || !slot.endAt) continue;
    const start = getJstKeyFromIso(slot.startAt);
    const end = getJstKeyFromIso(slot.endAt);
    if (end < first || start > last || start === end) continue;
    const phase = end === today ? "本日最終日" : start <= today && today < end ? "会期中" : "会期";
    return phase + " " + formatJstDateLabel(start).short + "〜" + formatJstDateLabel(end).short;
  }
  if (ev.occurrences.length < 2) return null;
  const count = new Set(ev.occurrences.map(o => getJstKeyFromIso(o.startAt))).size;
  return count > 1 ? count + "日開催" : ev.occurrences.length + "回公演";
}
