import test from "node:test";
import assert from "node:assert/strict";
import { generateDateRangeKeys } from "@/lib/date-utils";
import { buildCalendar, nearbyDay, rangeForDay, scheduleText, selectionEvents, weekendStart } from "@/lib/explorer-dates";
import type { EventRecord, EventStatus } from "@/types/domain";

const keys = generateDateRangeKeys("2026-12-16", 61);
function event(id: string, start: number, end = start, status: EventStatus = "scheduled") {
  return {
    id, sourceTrustTier: "official", eventStatus: status,
    occurrences: [{
      startAt: keys[start] + "T12:00:00+09:00",
      endAt: keys[end] + "T16:00:00+09:00",
      datePrecision: start === end ? "exact_time" : "multi_day_range",
    }],
  } as EventRecord;
}

test("今週末は月曜から日曜まで同じ土日を指し、年をまたげる", () => {
  for (const day of generateDateRangeKeys("2026-12-14", 7)) {
    assert.equal(weekendStart(day), "2026-12-19");
  }
  assert.equal(weekendStart("2026-12-31"), "2027-01-02");
  assert.equal(weekendStart("2027-01-04"), "2027-01-09");
});

test("土日両日の催しは一覧で1件、日曜だけの催しは日曜の日時を表示", () => {
  const both = event("会期中", 1, 5);
  const sunday = event("日曜日", 4);
  const calendar = buildCalendar(keys, [both, sunday, event("月曜日", 5)]);
  assert.deepEqual(selectionEvents(calendar.slice(3, 5)), [both, sunday]);
  assert.equal(calendar[3].official, 1);
  assert.equal(calendar[4].scheduled, 2);
  assert.equal(scheduleText(sunday, keys[3], true), "12/20(日) 12:00〜16:00");
  assert.match(scheduleText(both, keys[3], true), /12\/19\(土\).*12\/20\(日\)/);
});

test("予告は実際の開催日時で案内し、0件時は中止・延期を飛ばして条件に合う開催日に移動", () => {
  const later = event("次回", 22);
  const calendar = buildCalendar(keys, [event("中止", 5, 5, "cancelled"), event("延期", 12, 12, "postponed"), later]);
  assert.equal(nearbyDay(calendar, 3, 4), 22);
  assert.equal(rangeForDay(14, 22), 30);
  assert.equal(rangeForDay(30, 60), 60);
  assert.equal(rangeForDay(60, 1), 60);
  assert.equal(scheduleText(later, keys[21], false), "1/7(木) 12:00〜16:00");
  assert.equal(nearbyDay(calendar, 60, 60), 22);
  assert.equal(nearbyDay(buildCalendar(keys, []), 1, 1), null);
});

test("別日開催は中間日を含めず、日本時間に直して直近の開催日を選ぶ", () => {
  const ev = event("講座", 0);
  ev.occurrences.push({ ...ev.occurrences[0], startAt: "2026-12-20T15:10:00Z", endAt: null });
  const calendar = buildCalendar(keys, [ev]);
  assert.equal(calendar[4].events.length, 0);
  assert.equal(nearbyDay(calendar, 1, 1), 5);
  assert.equal(scheduleText(ev, keys[5], false), "00:10〜");
});
