"use client";

import { EventSchedule } from "./EventSchedule";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Search,
  ExternalLink,
  Calendar,
  MapPin,
  CalendarSearch, ChevronLeft, ChevronRight, List, Map as MapIcon, SlidersHorizontal,
  AlertTriangle,
  X,
  Building2,
  Instagram,
  Navigation,
} from "lucide-react";
import type { PublicEvent } from "@/lib/public-event";
import type { EventCategory, MunicipalityCode, SourceTrustTier } from "@/types/domain";
import {
  CATEGORY_LABELS,
  MUNICIPALITY_MAP,
  MUNICIPALITY_UI_GROUPS,
} from "@/data/municipalities";
import {
  addDaysToKey,
  generateDateRangeKeys,
  getTodayJstKey,
} from "@/lib/date-utils";
import { buildCalendar, compactDay, nearbyDay, rangeForDay, scheduleBadge, scheduleText, selectionEvents, weekendStart, type TimelineRange } from "@/lib/explorer-dates";
import { TimelineScrubber } from "@/components/TimelineScrubber";
import { LAB2_CONTACT_URL, LAB2_URL } from "@/components/SiteFooter";
import { toSafeHttpUrl } from "@/lib/html-safety";
import { isApproximateLocation } from "@/lib/location-display";

const TsugaruTimelineMap = dynamic(() => import("@/components/TsugaruTimelineMap"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-500 text-sm">
      広域マップを読み込み中...
    </div>
  ),
});

// ブラウザで日本時間を確定してから日付を表示し、開いたまま日付が変わった場合も更新する。
export function EventExplorer() {
  const [today, setToday] = useState("");
  useEffect(() => {
    const sync = () => setToday(getTodayJstKey());
    sync();
    const timer = window.setInterval(sync, 30_000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  return today ? <Explorer today={today} /> : <p className="p-6 text-sm" role="status">イベントを読み込み中…</p>;
}

function Explorer({ today }: { today: string }) {
  const [events, setEvents] = useState<PublicEvent[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedMunis, setSelectedMunis] = useState<MunicipalityCode[]>([]);
  const [sourceFilter, setSourceFilter] = useState<"all" | "official" | "private">("all");
  const [categoryFilter, setCategoryFilter] = useState<EventCategory | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [range, setRange] = useState<TimelineRange>(14);
  const [selection, setSelection] = useState<number | "weekend">(1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewEnabled, setPreviewEnabled] = useState(true);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [view, setView] = useState<"map" | "list">("map");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const narrow = window.matchMedia("(width < 64rem)");
    const sync = () => {
      setMobile(narrow.matches);
      if (!narrow.matches) setFiltersOpen(false);
    };
    sync();
    narrow.addEventListener("change", sync);
    return () => narrow.removeEventListener("change", sync);
  }, []);

  // 期間を変えるたびに再取得せず、60日目の予告2日分までまとめて取得。
  const keys = useMemo(() => generateDateRangeKeys(addDaysToKey(today, -1), 61), [today]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    setEvents([]);
    setSelectedEventId(null);
    const load = async () => {
      const to = addDaysToKey(keys[60], 2);
      const res = await fetch(`/api/events/timeline?from=${keys[0]}&to=${to}`, {
        cache: "no-store", signal: controller.signal,
      });
      if (!res.ok) throw new Error("イベントの取得に失敗");
      const data = await res.json() as { events: PublicEvent[] };
      if (!Array.isArray(data.events)) throw new Error("イベントの応答が不正");
      if (!controller.signal.aborted) setEvents(data.events);
    };
    load().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [keys, attempt]);

  const weekend = selection === "weekend";
  const first = weekend ? keys.indexOf(weekendStart(today)) : selection;
  const last = weekend ? first + 1 : first;
  const selectedDateKey = keys[first];
  const dateLabel = weekend ? compactDay(selectedDateKey) + "〜" + compactDay(keys[last]) : compactDay(selectedDateKey);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setSelection(prev => typeof prev === "number" && prev < range ? prev + 1 : 1);
    }, 1400);
    return () => window.clearInterval(timer);
  }, [isPlaying, range]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (selectedMunis.length > 0 && (!ev.municipalityCode || !selectedMunis.includes(ev.municipalityCode))) {
        return false;
      }
      if (sourceFilter === "official" && ev.sourceTrustTier !== "official") {
        return false;
      }
      if (sourceFilter === "private" && ev.sourceTrustTier === "official") {
        return false;
      }
      if (categoryFilter !== "all" && ev.category !== categoryFilter) {
        return false;
      }
      if (q) {
        const hay = `${ev.title} ${ev.summary} ${ev.venueName} ${ev.organizerName} ${ev.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, selectedMunis, sourceFilter, categoryFilter, searchQuery]);

  const calendar = useMemo(() => buildCalendar(keys, filteredEvents), [keys, filteredEvents]);
  // タイムラインは「今日」（keys[1]）から表示する（keys[0]は日曜日の「今週末」集計用のみ内部保持）
  const days = useMemo(() => calendar.slice(1, range + 1), [calendar, range]);
  const activeEvents = useMemo(() => selectionEvents(calendar.slice(first, last + 1)), [calendar, first, last]);
  const selectedEvent = filteredEvents.find(e => e.id === selectedEventId);
  const rawNearby = nearbyDay(calendar, first, last);
  const nearby = rawNearby !== null && rawNearby >= 1 ? rawNearby : null;
  const filterCount = Number(selectedMunis.length > 0) + Number(sourceFilter !== "all") +
    Number(categoryFilter !== "all") + Number(Boolean(searchQuery.trim()));

  const selectDate = (index: number | "weekend") => {
    setIsPlaying(false);
    setSelectedEventId(null);
    if (typeof index === "number") setRange(rangeForDay(range, index));
    setSelection(index);
  };
  const openEvent = useCallback((id: string) => {
    setIsPlaying(false);
    setSelectedEventId(id);
  }, []);
  const resetFilters = () => {
    setSelectedMunis([]);
    setCategoryFilter("all");
    setSourceFilter("all");
    setSearchQuery("");
    setSelectedEventId(null);
    setIsPlaying(false);
  };
  const focusMunicipality: MunicipalityCode | null =
    selectedMunis.length === 1 ? selectedMunis[0] : null;

  const toggleMuniGroup = (codes: MunicipalityCode[]) => {
    const allSelected = codes.every((c) => selectedMunis.includes(c));
    if (allSelected) {
      setSelectedMunis((prev) => prev.filter((c) => !codes.includes(c)));
    } else {
      setSelectedMunis((prev) => Array.from(new Set([...prev, ...codes])));
    }
  };

  const filters = (
    <div onChangeCapture={() => { setIsPlaying(false); setSelectedEventId(null); }}
      onClickCapture={e => { if ((e.target as HTMLElement).closest("button")) { setIsPlaying(false); setSelectedEventId(null); } }}
      className="flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-2">
      {/* 9市町村エリアフィルター */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-pressed={!selectedMunis.length}
          onClick={() => setSelectedMunis([])}
          className={`min-h-11 lg:min-h-8 px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
            selectedMunis.length === 0
              ? "bg-[#162a42] text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          全9市町村
        </button>
        {MUNICIPALITY_UI_GROUPS.map(({ group, codes }) => {
          const active = codes.every((c) => selectedMunis.includes(c));
          return (
            <button
              key={group}
              type="button"
              aria-pressed={active}
              onClick={() => toggleMuniGroup(codes)}
              className={`min-h-11 lg:min-h-8 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                active
                  ? "bg-[#162a42]/10 border-[#162a42] text-[#162a42] font-bold"
                  : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              {group}
            </button>
          );
        })}
      </div>

      {/* 情報源切替 + 検索 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex max-lg:w-full max-lg:[&>button]:flex-1 max-lg:[&>button]:min-h-11 max-lg:[&>button]:px-1 rounded-lg bg-slate-100 p-0.5 text-xs">
          <button
            type="button"
            aria-pressed={sourceFilter === "all"} onClick={() => setSourceFilter("all")}
            className={`px-2.5 py-1 rounded-md font-medium ${
              sourceFilter === "all" ? "bg-white text-[#162a42] shadow-xs" : "text-slate-600"
            }`}
          >
            すべて
          </button>
          <button
            type="button"
            aria-pressed={sourceFilter === "official"} onClick={() => setSourceFilter("official")}
            className={`px-2.5 py-1 rounded-md font-medium ${
              sourceFilter === "official" ? "bg-[#1a7f4b] text-white shadow-xs" : "text-slate-600"
            }`}
          >
            自治体・公的
          </button>
          <button
            type="button"
            aria-pressed={sourceFilter === "private"} onClick={() => setSourceFilter("private")}
            className={`px-2.5 py-1 rounded-md font-medium ${
              sourceFilter === "private" ? "bg-[#d93829] text-white shadow-xs" : "text-slate-600"
            }`}
          >
            地域・民間
          </button>
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as EventCategory | "all")}
          className="max-lg:w-full max-lg:min-h-11 text-base lg:text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700"
          aria-label="カテゴリ絞り込み"
        >
          <option value="all">全カテゴリ</option>
          {Object.entries(CATEGORY_LABELS).map(([key, val]) => (
            <option key={key} value={key}>
              {val.label}
            </option>
          ))}
        </select>

        <div className="relative max-lg:w-full">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="search" aria-label="会場・イベント名検索"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="会場・イベント名で検索"
            className="pl-8 pr-3 py-1.5 text-base lg:text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#162a42]/20 w-full max-lg:min-h-11 lg:w-48"
          />
        </div>
      </div>
    </div>
  );

  const details = selectedEvent && (
    <div key={selectedEvent.id} className="flex-auto min-h-0 overflow-y-auto overscroll-contain px-4 pb-5 space-y-4 [overflow-wrap:anywhere]">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-white py-2 border-b border-slate-100">
        <div className="flex flex-wrap items-center gap-1.5">
          <SourceTierBadge tier={selectedEvent.sourceTrustTier} />
          {selectedEvent.municipalityCode && (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
              {MUNICIPALITY_MAP[selectedEvent.municipalityCode]?.name}
            </span>
          )}
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
            {CATEGORY_LABELS[selectedEvent.category]?.label}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setSelectedEventId(null)}
          className="grid place-items-center size-11 shrink-0 rounded-lg hover:bg-slate-100 text-slate-500"
          aria-label="詳細を閉じる"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {selectedEvent.eventStatus !== "scheduled" && (
        <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
          <span>
            このイベントは現在「{selectedEvent.eventStatus === "postponed" ? "延期" : "中止"}」ステータスです。最新の公式発表をご確認ください。
          </span>
        </div>
      )}

      <div>
        <h2 className="text-base font-bold text-[#162a42] leading-snug">
          {selectedEvent.title}
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          {selectedEvent.organizerName.replace(/（実巡回(?:取得)?）/g, "").trim()}
        </p>
      </div>

      {/* 日程と会場だけの機械的な重複要約は省略し、中身のある概要のみ表示 */}
      {selectedEvent.summary &&
        !/^(?:開催日|日時|期間|20\d{2}[年\/]).*会場[：:]/.test(selectedEvent.summary.trim()) && (
          <p className="text-sm text-slate-700 leading-relaxed bg-[#faf9f6] p-3 rounded-xl border border-slate-200/70">
            {selectedEvent.summary}
          </p>
        )}

      <div className="space-y-2.5 text-xs text-slate-700">
        <div className="flex items-start gap-2">
          <Calendar className="w-4 h-4 text-[#162a42] shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            {selectedEvent.occurrences.length > 1 && (
              <p className="font-bold text-emerald-800">{!weekend && activeEvents.includes(selectedEvent) && dateLabel + "　"}{scheduleText(selectedEvent, selectedDateKey, weekend)}</p>
            )}
            <EventSchedule event={selectedEvent} selected={keys.slice(first, last + 1)} available={keys}
              onSelect={day => selectDate(keys.indexOf(day))} />
          </div>
        </div>

        <div className="flex items-start gap-2">
          <MapPin className="w-4 h-4 text-[#c84b31] shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1.5">
            <div>
              <div className="font-semibold">{selectedEvent.venueName}</div>
              {selectedEvent.resolvedAddress && (
                <div className="text-slate-500">{selectedEvent.resolvedAddress}</div>
              )}
              {isApproximateLocation(selectedEvent) && (
                <div className="mt-1 text-[11px] text-amber-700">
                  ※おおよその位置（市町村中心付近）に表示しています。正確な場所は公式案内でご確認ください。
                </div>
              )}
            </div>
            {selectedEvent.resolvedLat != null && selectedEvent.resolvedLng != null && (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  `${selectedEvent.venueName} ${selectedEvent.resolvedAddress ?? ""}`.trim()
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 min-h-10 rounded-lg bg-[#1a73e8] hover:bg-[#1557b0] text-white text-[11px] font-bold shadow-xs transition-colors"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>Googleマップで開く</span>
                <ExternalLink className="w-3 h-3 opacity-80" />
              </a>
            )}
          </div>
        </div>

        {selectedEvent.priceText && (
          <div className="inline-block px-2.5 py-1 rounded-lg bg-slate-100 font-medium text-slate-700">
            料金：{selectedEvent.priceText}
          </div>
        )}
      </div>

      {/* 一次情報リンク（スクロール前に届きやすい位置へ配置） */}
      <div className="pt-3 border-t border-slate-200 space-y-2">
        {selectedEvent.sources.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-slate-500">
              公式案内・掲載元（一次情報）
            </div>
            {selectedEvent.sources.map((src, idx) => (
              <a
                key={idx}
                href={toSafeHttpUrl(src.url) ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 hover:border-[#162a42] hover:bg-slate-50 transition-colors text-xs"
              >
                <span className="flex items-center gap-2 font-medium text-[#162a42]">
                  {src.sourceType.startsWith("official") ? (
                    <Building2 className="w-4 h-4 text-[#2d6a4f] shrink-0" />
                  ) : (
                    <Instagram className="w-4 h-4 text-[#c84b31] shrink-0" />
                  )}
                  <span>{src.label.replace(/（実巡回(?:取得)?）/g, "").trim()}</span>
                </span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </a>
            ))}
          </div>
        )}
        <p className="rounded-lg bg-amber-50/70 border border-amber-200/70 px-2.5 py-2 text-[11px] text-amber-950 leading-relaxed">
          天候や主催者都合で変更・中止になる場合があります。お出かけ前に上の公式案内（一次情報）で最新情報をご確認ください。
        </p>
      </div>

      {/* システム内部タグ（自治体実巡回・最小データ連携・via:*）は閲覧者へ非表示 */}
      {(() => {
        const publicTags = selectedEvent.tags.filter(
          (t) => !/^(?:#)?(?:自治体実巡回|最小データ連携|via:.+)$/.test(t)
        );
        return publicTags.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {publicTags.map((tag) => (
              <span
                key={tag}
                className="text-[11px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-600"
              >
                #{tag.replace(/^#/, "")}
              </span>
            ))}
          </div>
        ) : null;
      })()}
    </div>
  );

  const notice = loading ? (
    <p role="status" className="p-3 text-sm text-center">イベントを読み込み中…</p>
  ) : failed ? (
    <div role="alert" className="p-3 text-center text-sm">
      <p>イベントを読み込めませんでした</p>
      <button type="button" className="min-h-11 font-bold underline" onClick={() => setAttempt(n => n + 1)}>もう一度読み込む</button>
    </div>
  ) : !activeEvents.length ? (
    <div className="p-3 text-center text-sm space-y-2">
      <p className="flex items-center justify-center gap-1.5 font-bold">
        <CalendarSearch size={17} className="shrink-0" />
        {filterCount ? "条件に合うイベントはありません" : (weekend ? "今週末" : "この日") + "の掲載はありません"}
      </p>
      {(nearby === null || nearby < first) && (
        <p className="text-xs text-slate-600">{last === 60 ? "検索期間の最終日です" : compactDay(keys[60]) + "までに次の開催予定はありません"}</p>
      )}
      <div className="flex flex-wrap justify-center items-center gap-x-3">
        {nearby !== null && (
          <button type="button" onClick={() => selectDate(nearby)}
            className="min-h-11 inline-flex items-center justify-center gap-1.5 bg-[#162a42] hover:bg-[#254769] text-white px-3 rounded-xl text-xs font-bold">
            {nearby > last ? "次の開催日" : "前の開催日"}　{compactDay(keys[nearby])}　{calendar[nearby].scheduled}件
            <ChevronRight size={16} />
          </button>
        )}
        {!!filterCount && (
          <button type="button" className="text-xs min-h-11 font-bold underline underline-offset-4" onClick={resetFilters}>絞り込みを解除</button>
        )}
      </div>
    </div>
  ) : null;

  return (
    <div className="mx-auto flex h-[calc(100dvh-57px)] min-h-[510px] lg:min-h-[630px] w-full max-w-[1600px] flex-col bg-white">
      <section aria-label="検索条件" className="border-b border-slate-200 bg-white px-3 py-2 lg:px-4">
        {!mobile && <div className="hidden lg:block lg:mb-2">{filters}</div>}
        <div className="flex flex-col gap-1.5 lg:flex-row lg:items-center lg:gap-5">
          <div className="flex items-center gap-2">
            <div role="group" aria-label="日付を選択" className="flex flex-1 gap-1 lg:flex-none">
              {([{ id: 1, label: "今日" }, { id: 2, label: "明日" }, { id: "weekend", label: "今週末" }] as const).map(opt => (
                <button key={opt.id} type="button" aria-pressed={selection === opt.id} onClick={() => selectDate(opt.id)}
                  className={`flex-1 lg:flex-none min-h-11 whitespace-nowrap rounded-xl text-sm font-bold lg:px-6 transition-colors ${selection === opt.id
                    ? "bg-[#162a42] text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>
                  {opt.label}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => { setIsPlaying(false); setFiltersOpen(true); }}
              aria-haspopup="dialog" aria-expanded={filtersOpen}
              className={`lg:hidden h-11 px-2.5 inline-flex items-center gap-1 text-xs font-bold rounded-xl border ${filterCount
                ? "bg-orange-50 text-[#a7331c] border-orange-200" : "border-slate-200"}`}>
              <SlidersHorizontal size={15} />絞り込み{filterCount > 0 && <span className="rounded-full bg-[#b54027] text-white min-w-4 text-[10px]">{filterCount}</span>}
            </button>
          </div>
          <div className="flex justify-between items-center min-w-0 gap-1 lg:flex-1">
            <div className="flex min-w-0 items-center justify-between lg:gap-3 [&>button]:shrink-0">
              <button type="button" aria-label="前日" disabled={first <= 1} onClick={() => selectDate(Math.max(1, first - 1))}
                className="size-11 grid place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-30">
                <ChevronLeft size={19} />
              </button>
              <span className="text-center max-[380px]:text-xs text-[13px] sm:text-sm font-bold tabular-nums" aria-live={isPlaying ? "off" : "polite"}>
                {weekend ? <>{compactDay(selectedDateKey)}<wbr />〜{compactDay(keys[last])}</> : dateLabel}
                <span className="sr-only"> {activeEvents.length}件</span>
              </span>
              <button type="button" aria-label="翌日" disabled={last === range} onClick={() => selectDate(last + 1)}
                className="size-11 grid place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-30">
                <ChevronRight size={19} />
              </button>
            </div>
            <div className="hidden lg:flex gap-3 items-center text-xs">
              {!!filterCount && <button type="button" onClick={resetFilters} className="underline underline-offset-4 py-2">絞り込みを解除</button>}
              <strong className="text-[#1a7f4b]">公的 {activeEvents.filter(ev => ev.sourceTrustTier === "official").length}件</strong>
              <strong className="text-[#b54027]">民間 {activeEvents.filter(ev => ev.sourceTrustTier !== "official").length}件</strong>
            </div>
            <div className="flex shrink-0 rounded-xl bg-slate-100 p-0.5 lg:hidden" role="group" aria-label="表示方法">
              {(["map", "list"] as const).map(mode => (
                <button type="button" key={mode} aria-pressed={view === mode} onClick={() => setView(mode)}
                  className={`inline-flex items-center justify-center h-10 px-2 gap-1 font-bold rounded-[10px] text-xs ${view === mode ? "bg-white shadow-sm" : "text-slate-600"}`}>
                  {mode === "map"
                    ? <><MapIcon size={15} className="max-[359px]:hidden" />地図</>
                    : <><List size={15} className="max-[359px]:hidden" />一覧{!loading && !failed && " " + activeEvents.length}</>}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="min-h-0 flex-1 grid grid-cols-1 grid-rows-[minmax(0,1fr)_auto] lg:grid-cols-12">
        <section aria-label="イベント地図" className={`relative isolate min-w-0 bg-slate-100 lg:block lg:col-span-8 ${view === "map" ? "" : "hidden"}`}>
          <TsugaruTimelineMap events={filteredEvents} selectedDateKey={selectedDateKey} weekend={weekend}
            activeEvents={activeEvents} visible={!mobile || view === "map"} playing={isPlaying}
            previewDays={!weekend && previewEnabled ? 2 : 0} selectedEventId={selectedEventId}
            focusMunicipality={focusMunicipality} onSelectEvent={openEvent} />
          {notice && (
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-[600] w-[94%] max-w-[390px] rounded-2xl bg-white/95 shadow-lg border border-slate-200 lg:hidden [@media(max-height:620px)]:[&>div]:p-1.5 [@media(max-height:620px)]:[&>div]:space-y-0">
              {notice}
            </div>
          )}
        </section>

        <aside aria-label="イベント一覧" className={`min-w-0 min-h-0 bg-white flex-col lg:flex lg:col-span-4 lg:row-span-2 lg:border-l border-slate-200 ${view === "list" ? "flex" : "hidden"}`}>
          {!mobile && details ? details : (
            <>
              <div className="px-4 py-3 border-b border-slate-200 bg-[#faf9f6] flex justify-between items-center gap-1 text-sm font-bold">
                <h2>{dateLabel} のイベント</h2>
                {!loading && !failed && <span>{activeEvents.length}件</span>}
              </div>
              <div key={dateLabel} className="flex-1 overflow-y-auto overscroll-contain divide-y divide-slate-100">
                {notice ?? activeEvents.map(ev => {
                  const badge = scheduleBadge(ev, selectedDateKey, keys[last], today);
                  return (
                  <button key={ev.id} type="button" onClick={() => openEvent(ev.id)}
                    className="w-full text-left p-4 hover:bg-slate-50 transition-colors flex flex-col gap-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap text-xs">
                      <SourceTierBadge tier={ev.sourceTrustTier} />
                      <span className="font-semibold text-slate-700">{ev.municipalityCode ? MUNICIPALITY_MAP[ev.municipalityCode]?.name : "エリア未確定"}</span>
                      <span className="text-slate-500">{CATEGORY_LABELS[ev.category]?.label}</span>
                      {badge && ev.eventStatus === "scheduled" && (
                        <span className="text-[11px] font-bold rounded-md px-2 py-1 bg-indigo-50 text-indigo-900">{badge}</span>
                      )}
                      {ev.eventStatus !== "scheduled" && (
                        <span className="font-bold px-1.5 rounded bg-amber-100 text-amber-900">{ev.eventStatus === "postponed" ? "延期" : "中止"}</span>
                      )}
                    </div>
                    <span className="text-sm font-bold leading-snug line-clamp-2 [overflow-wrap:anywhere]">{ev.title}</span>
                    <span className="text-xs text-slate-600 flex items-center gap-1.5">
                      <MapPin size={14} className="shrink-0" />{ev.venueName}
                    </span>
                    <span className="text-xs tabular-nums text-slate-700 flex gap-1.5 items-start">
                      <Calendar size={14} className="shrink-0" />{scheduleText(ev, selectedDateKey, weekend)}
                    </span>
                  </button>
                  );
                })}
              </div>
              <div className="shrink-0 px-4 py-2 border-t border-slate-200 bg-[#faf9f6] flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-slate-500">
                <span>
                  運営：
                  <a
                    href={LAB2_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-slate-700 underline underline-offset-2 hover:text-[#162a42]"
                  >
                    Lab_2 ↗
                  </a>
                </span>
                <div className="flex items-center gap-3">
                  <Link href="/guide" className="hover:text-[#162a42] hover:underline underline-offset-2">
                    使い方・ご注意
                  </Link>
                  <a
                    href={LAB2_CONTACT_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-slate-600 underline underline-offset-2 hover:text-[#162a42]"
                  >
                    お問い合わせ ↗
                  </a>
                </div>
              </div>
            </>
          )}
        </aside>
        <div className={`min-w-0 lg:col-span-8 ${view === "list" ? "hidden lg:block" : ""}`}>
          <TimelineScrubber weekend={weekend} days={days} first={Math.max(0, first - 1)} last={Math.max(0, last - 1)} range={range}
            isPlaying={isPlaying} previewEnabled={previewEnabled}
            onSelectIndex={idx => selectDate(idx + 1)}
            onChangeRange={n => {
              setIsPlaying(false);
              setSelectedEventId(null);
              setRange(n);
              if (last > n) setSelection(1);
            }}
            onTogglePlay={() => {
              if (weekend) setSelection(Math.max(1, first));
              setSelectedEventId(null);
              setIsPlaying(!isPlaying);
            }}
            onTogglePreview={() => { setSelectedEventId(null); setPreviewEnabled(!previewEnabled); }}
          />
        </div>
      </div>

      {mobile && filtersOpen && (
        <MobileSheet label="絞り込み" onDismiss={() => setFiltersOpen(false)}>
          <div className="flex items-center justify-between px-4 py-2 border-b border-slate-100">
            <h2 className="text-base font-bold">絞り込み</h2>
            <button type="button" className="grid size-11 place-items-center" onClick={() => setFiltersOpen(false)} aria-label="絞り込みを閉じる"><X size={20} /></button>
          </div>
          <div className="p-4 overflow-y-auto overscroll-contain">{filters}</div>
          <div className="flex p-3 gap-3 border-t border-slate-200 text-sm font-bold">
            <button type="button" onClick={resetFilters} className="min-h-11 px-2">すべて解除</button>
            <button type="button" onClick={() => setFiltersOpen(false)} className="min-h-11 flex-1 rounded-xl bg-[#162a42] text-white">
              {failed || loading ? "閉じる" : activeEvents.length + "件を表示"}
            </button>
          </div>
        </MobileSheet>
      )}
      {mobile && details && (
        <MobileSheet label="イベント詳細" onDismiss={() => setSelectedEventId(null)}>
          {details}
        </MobileSheet>
      )}
    </div>
  );
}

function MobileSheet({ label, onDismiss, children }: {
  label: string; onDismiss: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={ref} aria-label={label} onCancel={onDismiss}
      onClick={e => { if (e.target === e.currentTarget) onDismiss(); }}
      className="fixed inset-x-0 bottom-0 top-auto mx-auto w-full max-w-xl max-h-[90dvh] rounded-t-3xl bg-white text-[#162a42] backdrop:bg-slate-950/40">
      <div className="flex max-h-[90dvh] flex-col pb-[env(safe-area-inset-bottom)]">{children}</div>
    </dialog>
  );
}

function SourceTierBadge({ tier }: { tier: SourceTrustTier }) {
  if (tier === "official") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900">
        自治体・公的
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-900">
      地域・民間
    </span>
  );
}
