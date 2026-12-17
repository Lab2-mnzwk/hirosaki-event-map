"use client";

import { useEffect, useRef } from "react";
import { Pause, Play, Sparkles } from "lucide-react";
import { formatJstDateLabel } from "@/lib/date-utils";
import { RANGES, type CalendarDay, type TimelineRange } from "@/lib/explorer-dates";

interface TimelineScrubberProps {
  days: CalendarDay[];
  first: number;
  last: number;
  range: TimelineRange;
  isPlaying: boolean;
  previewEnabled: boolean;
  onSelectIndex: (idx: number) => void;
  onChangeRange: (range: TimelineRange) => void;
  onTogglePlay: () => void;
  onTogglePreview: () => void;
}

export function TimelineScrubber({
  days, first, last, range, isPlaying, previewEnabled,
  onSelectIndex, onChangeRange, onTogglePlay, onTogglePreview,
}: TimelineScrubberProps) {
  const track = useRef<HTMLDivElement>(null);
  const maxCount = Math.max(1, ...days.map(d => d.events.length));
  const weekend = first !== last;

  // 画面全体をスクロールせず、選択日だけを横スクロールの範囲内に収める。
  useEffect(() => {
    const row = track.current;
    if (!row) return;
    const reveal = () => {
      const start = row.children[first] as HTMLElement;
      const end = row.children[last] as HTMLElement;
      if (start.offsetLeft < row.scrollLeft || end.offsetLeft + end.offsetWidth > row.scrollLeft + row.clientWidth) {
        row.scrollLeft = (start.offsetLeft + end.offsetLeft + end.offsetWidth - row.clientWidth) / 2;
      }
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(row);
    return () => observer.disconnect();
  }, [first, last, range]);

  return (
    <section aria-label="開催日タイムライン" className="bg-white border-t border-slate-200 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:px-4">
      <div ref={track} className="relative flex gap-1 overflow-x-auto overscroll-x-contain pb-2 mb-1 [scrollbar-width:thin]">
        {days.map(({ key, official, local, events }, index) => {
          const label = formatJstDateLabel(key);
          const selected = index >= first && index <= last;
          return (
            <button type="button" key={key}
              onClick={() => onSelectIndex(index)}
              aria-pressed={selected}
              aria-label={label.full + " " + events.length + "件"}
              title={label.full + "　自治体・公的 " + official + "件　地域・民間 " + local + "件"}
              className={`flex flex-col items-center justify-between min-w-12 flex-1 rounded-lg py-1 text-[11px] whitespace-nowrap tabular-nums focus-visible:outline-offset-[-2px] ${selected
                ? "bg-[#162a42] text-white" : "bg-slate-50 hover:bg-slate-100 text-slate-600"}`}>
              <span className="text-xs font-bold">{events.length}<span className="text-[10px] font-normal">件</span></span>
              <span className="flex h-5 w-4 flex-col justify-end my-0.5 overflow-hidden rounded-sm" aria-hidden="true">
                {local > 0 && <span className="bg-[#df6646] min-h-0.5" style={{ height: local / maxCount * 100 + "%" }} />}
                {official > 0 && <span className="bg-emerald-600 min-h-0.5" style={{ height: official / maxCount * 100 + "%" }} />}
                {!events.length && <span className="h-0.5 bg-slate-300" />}
              </span>
              <span className={label.isWeekend && !selected ? "text-[#b54027] font-bold" : "font-medium"}>
                {index === 1 ? "今日" : Number(key.slice(8)) === 1 || index === 0 ? label.short : Number(key.slice(8))}
                <span className="ml-0.5">({label.weekday})</span>
              </span>
            </button>
          );
        })}
      </div>
      <input type="range" min={0} max={days.length - 1} value={first}
        onChange={e => onSelectIndex(Number(e.target.value))}
        aria-label="時系列日付スライダー"
        aria-valuetext={formatJstDateLabel(days[first].key).full + (weekend ? "から日曜まで" : "")}
        className="block w-full accent-[#162a42] h-6 cursor-pointer" />
      <div className="flex items-center justify-between gap-1 text-xs font-semibold">
        <button type="button" onClick={onTogglePlay} aria-label={isPlaying ? "再生を停止" : "時系列を再生"}
          className="flex h-11 items-center justify-center gap-1 rounded-lg bg-[#162a42] text-white px-2 sm:px-3">
          {isPlaying ? <Pause size={15} /> : <Play size={15} />}
          {isPlaying ? "停止" : "再生"}
        </button>
        <button type="button" onClick={onTogglePreview} aria-pressed={!weekend && previewEnabled}
          disabled={weekend} aria-label={weekend ? "週末は予告ピンなし" : "2日先までの予告ピン"}
          className={`h-11 flex items-center justify-center gap-1 rounded-lg px-1.5 border disabled:opacity-60 ${!weekend && previewEnabled
            ? "bg-amber-50 border-amber-300 text-amber-900" : "border-slate-200 text-slate-600"}`}>
          <Sparkles size={14} className="hidden min-[360px]:inline" />
          {weekend ? "土日のみ" : "+2日予告"}
        </button>
        <div className="flex bg-slate-100 rounded-lg p-0.5" role="group" aria-label="表示期間">
          {RANGES.map(n => (
            <button type="button" key={n} onClick={() => onChangeRange(n)} aria-pressed={range === n}
              className={`h-10 min-w-11 sm:px-3 rounded-md ${range === n ? "bg-white text-[#162a42] shadow-sm" : "text-slate-600"}`}>
              {n}日
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
