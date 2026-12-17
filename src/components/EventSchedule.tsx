import type { EventRecord } from "@/types/domain";
import { formatJstDateLabel, formatJstTime, getJstKeyFromIso } from "@/lib/date-utils";

export function EventSchedule({ event, selected = [], available, onSelect }: {
  event: EventRecord;
  selected?: string[];
  available?: string[];
  onSelect?: (date: string) => void;
}) {
  const slots = [...event.occurrences].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
  const items = (
    <ol className="divide-y divide-slate-100 text-xs leading-5">
      {slots.map(slot => {
        const start = getJstKeyFromIso(slot.startAt);
        const end = getJstKeyFromIso(slot.endAt ?? slot.startAt);
        const active = selected.some(key => start <= key && key <= end);
        const range = end !== start;
        const knownTime = slot.datePrecision !== "date_only" && !slot.isAllDay;
        const times = knownTime ? formatJstTime(slot.startAt) + "〜" + formatJstTime(slot.endAt) : "時間要確認";
        return (
          <li key={slot.id} className={`flex items-center justify-between gap-2 py-2 ${active ? "text-emerald-800 font-semibold" : ""}`}>
            <span>
              {formatJstDateLabel(start).full}
              {range && " 〜 " + formatJstDateLabel(end).full}
              <span className="block tabular-nums">{times}</span>
            </span>
            {!range && !active && onSelect && available?.includes(start) && (
              <button type="button" onClick={() => onSelect(start)} className="shrink-0 min-h-11 px-2 font-bold underline underline-offset-4">
                この日を見る
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
  return (
    <div className="min-w-0">
      {slots.length > 1 ? (
        <details open={slots.length <= 4}>
          <summary className="cursor-pointer py-2 font-bold text-sm">開催日程（全{slots.length}回）</summary>
          {items}
        </details>
      ) : items}
      {slots.some(o => o.datePrecision === "multi_day_range") && (
        <p className="text-xs text-slate-600">会期中の休館日や最終日の終了時刻は、掲載元でご確認ください。</p>
      )}
      {event.scheduleNote && !event.tags.includes("自治体実巡回") && (
        <p className="text-xs text-slate-600 mt-1">{event.scheduleNote}</p>
      )}
    </div>
  );
}
