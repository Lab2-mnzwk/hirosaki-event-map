"use client";

import { Play, Pause, SkipBack, SkipForward, Sparkles } from "lucide-react";
import type { EventRecord } from "@/types/domain";
import { formatJstDateLabel, isEventOnDateKey } from "@/lib/date-utils";

export type TimelineRangePreset = "recent14" | "30d" | "60d";

interface TimelineScrubberProps {
  dateKeys: string[];
  selectedIndex: number;
  rangePreset: TimelineRangePreset;
  isPlaying: boolean;
  previewEnabled: boolean;
  events: EventRecord[];
  onSelectIndex: (idx: number) => void;
  onChangeRangePreset: (preset: TimelineRangePreset) => void;
  onTogglePlay: () => void;
  onTogglePreview: () => void;
}

export function TimelineScrubber({
  dateKeys,
  selectedIndex,
  rangePreset,
  isPlaying,
  previewEnabled,
  events,
  onSelectIndex,
  onChangeRangePreset,
  onTogglePlay,
  onTogglePreview,
}: TimelineScrubberProps) {
  const selectedKey = dateKeys[selectedIndex] ?? dateKeys[0];
  const selectedLabel = formatJstDateLabel(selectedKey);

  const dailyStats = dateKeys.map((dk) => {
    let official = 0;
    let organizer = 0;
    for (const ev of events) {
      if (isEventOnDateKey(ev, dk)) {
        if (ev.sourceTrustTier === "official") official++;
        else organizer++;
      }
    }
    return { dateKey: dk, official, organizer, total: official + organizer };
  });

  const maxCount = Math.max(1, ...dailyStats.map((s) => s.total));
  const currentStat = dailyStats[selectedIndex] ?? { official: 0, organizer: 0, total: 0 };

  return (
    <div className="bg-white/95 backdrop-blur-md border-t border-slate-200/90 px-4 py-3 shadow-[0_-8px_24px_-12px_rgba(22,42,66,0.16)]">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        {/* 再生コントロール＋選択日表示 */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-xs ${
              isPlaying
                ? "bg-[#c84b31] text-white"
                : "bg-[#162a42] text-white hover:bg-[#1e3a5f]"
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? "停止" : "時系列を再生"}</span>
          </button>

          <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
            <button
              type="button"
              onClick={() => onSelectIndex(Math.max(0, selectedIndex - 1))}
              className="p-1.5 hover:bg-slate-200/70 text-slate-600"
              aria-label="前日"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <span className="px-2.5 text-xs font-bold text-[#162a42] tabular-nums">
              {selectedLabel.full}
            </span>
            <button
              type="button"
              onClick={() => onSelectIndex(Math.min(dateKeys.length - 1, selectedIndex + 1))}
              className="p-1.5 hover:bg-slate-200/70 text-slate-600"
              aria-label="翌日"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>

          <span className="text-xs text-slate-600 hidden sm:inline">
            開催 <strong className="text-[#162a42]">{currentStat.total}</strong>件
            <span className="text-slate-400 mx-1">/</span>
            <span className="text-[#1a7f4b] font-medium">公的 {currentStat.official}</span>
            <span className="text-slate-400 mx-1">・</span>
            <span className="text-[#d93829] font-medium">民間 {currentStat.organizer}</span>
          </span>
        </div>

        {/* 予告トグル＆レンジ切替 */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePreview}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
              previewEnabled
                ? "bg-amber-50 border-amber-300 text-amber-900"
                : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>+2日予告ピン</span>
          </button>

          <div className="inline-flex bg-slate-100 rounded-lg p-0.5 text-[11px]">
            {(
              [
                { id: "recent14", label: "昨日〜14日" },
                { id: "30d", label: "30日" },
                { id: "60d", label: "60日" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeRangePreset(opt.id)}
                className={`px-2 py-1 rounded-md font-medium transition-colors ${
                  rangePreset === opt.id ? "bg-white text-[#162a42] shadow-xs" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 日別ヒストグラムバー（クリックで即ジャンプ） */}
      <div className="grid gap-1 items-end h-12 mb-1.5" style={{ gridTemplateColumns: `repeat(${dateKeys.length}, minmax(0, 1fr))` }}>
        {dailyStats.map((stat, idx) => {
          const isSelected = idx === selectedIndex;
          const label = formatJstDateLabel(stat.dateKey);
          const offPct = (stat.official / maxCount) * 100;
          const orgPct = (stat.organizer / maxCount) * 100;
          return (
            <button
              key={stat.dateKey}
              type="button"
              onClick={() => onSelectIndex(idx)}
              title={`${label.full}: 合計${stat.total}件（自治体・公的${stat.official} / 地域・民間${stat.organizer}）`}
              className={`group flex flex-col justify-end items-center h-full rounded-t-md px-0.5 pt-1 transition-all ${
                isSelected
                  ? "bg-[#162a42]/10 ring-1 ring-[#162a42]/40"
                  : "hover:bg-slate-100"
              }`}
            >
              <div className="w-full max-w-[18px] flex flex-col justify-end h-8 gap-[1px]">
                {stat.organizer > 0 && (
                  <div
                    className="w-full rounded-t-[2px] bg-[#c84b31]"
                    style={{ height: `${Math.max(18, orgPct)}%` }}
                  />
                )}
                {stat.official > 0 && (
                  <div
                    className="w-full rounded-t-[2px] bg-[#2d6a4f]"
                    style={{ height: `${Math.max(18, offPct)}%` }}
                  />
                )}
                {stat.total === 0 && (
                  <div className="w-full h-[2px] bg-slate-200 rounded-full" />
                )}
              </div>
              <span
                className={`text-[9px] leading-none mt-1 tabular-nums ${
                  isSelected
                    ? "font-bold text-[#162a42]"
                    : label.isWeekend
                      ? "text-[#c84b31] font-medium"
                      : "text-slate-400"
                }`}
              >
                {dateKeys.length <= 16
                  ? label.short
                  : dateKeys.length <= 32
                    ? idx % 3 === 0
                      ? label.short
                      : ""
                    : idx % 6 === 0
                      ? label.short
                      : ""}
              </span>
            </button>
          );
        })}
      </div>

      {/* スライダー本体 */}
      <input
        type="range"
        min={0}
        max={dateKeys.length - 1}
        value={selectedIndex}
        onChange={(e) => onSelectIndex(Number(e.target.value))}
        className="w-full accent-[#162a42] h-1.5 bg-slate-200 rounded-lg cursor-pointer"
        aria-label="時系列日付スライダー"
      />
    </div>
  );
}
