"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  ExternalLink,
  Calendar,
  MapPin,
  ShieldCheck,
  Sparkles,
  AlertTriangle,
  X,
  Building2,
  Instagram,
  Navigation,
} from "lucide-react";
import type { EventCategory, EventRecord, MunicipalityCode, SourceTrustTier } from "@/types/domain";
import {
  CATEGORY_LABELS,
  MUNICIPALITY_MAP,
  MUNICIPALITY_UI_GROUPS,
} from "@/data/municipalities";
import {
  addDaysToKey,
  formatJstDateLabel,
  formatJstTime,
  generateDateRangeKeys,
  getJstKeyFromIso,
  getTodayJstKey,
  isEventOnDateKey,
} from "@/lib/date-utils";
import { TimelineScrubber, type TimelineRangePreset } from "@/components/TimelineScrubber";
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

export function EventExplorer() {
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedMunis, setSelectedMunis] = useState<MunicipalityCode[]>([]);
  const [sourceFilter, setSourceFilter] = useState<"all" | "official" | "private">("all");
  const [categoryFilter, setCategoryFilter] = useState<EventCategory | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [rangePreset, setRangePreset] = useState<TimelineRangePreset>("recent14");
  const [selectedDateIndex, setSelectedDateIndex] = useState(1); // index 0 = 昨日, index 1 = 今日
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewEnabled, setPreviewEnabled] = useState(true);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const todayKey = useMemo(() => getTodayJstKey(), []);
  const dateKeys = useMemo(() => {
    const startKey = addDaysToKey(todayKey, -1); // 昨日から表示（直前参加イベントも確認可能）
    const totalDays = rangePreset === "recent14" ? 15 : rangePreset === "30d" ? 31 : 61;
    return generateDateRangeKeys(startKey, totalDays);
  }, [todayKey, rangePreset]);
  const selectedDateKey = dateKeys[Math.min(selectedDateIndex, dateKeys.length - 1)] ?? todayKey;

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    try {
      const from = dateKeys[0];
      const to = dateKeys[dateKeys.length - 1];
      const res = await fetch(`/api/events/timeline?from=${from}&to=${to}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as { events: EventRecord[] };
      setEvents(json.events ?? []);
    } finally {
      setLoading(false);
    }
  }, [dateKeys]);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  // タイムラプス再生ループ
  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      setSelectedDateIndex((prev) => (prev + 1 >= dateKeys.length ? 0 : prev + 1));
    }, 1050);
    return () => clearInterval(timer);
  }, [isPlaying, dateKeys.length]);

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

  const activeDayEvents = useMemo(
    () => filteredEvents.filter((ev) => isEventOnDateKey(ev, selectedDateKey)),
    [filteredEvents, selectedDateKey]
  );

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );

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

  return (
    <div className="flex-1 flex flex-col max-w-[1600px] w-full mx-auto overflow-x-hidden">
      {/* 上部フィルターバー */}
      <section className="bg-white border-b border-slate-200 px-4 py-2.5 flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 justify-between">
          {/* 9市町村エリアフィルター */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedMunis([])}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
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
                  onClick={() => toggleMuniGroup(codes)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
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
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setSourceFilter("all")}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  sourceFilter === "all" ? "bg-white text-[#162a42] shadow-xs" : "text-slate-600"
                }`}
              >
                すべて
              </button>
              <button
                type="button"
                onClick={() => setSourceFilter("official")}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  sourceFilter === "official" ? "bg-[#1a7f4b] text-white shadow-xs" : "text-slate-600"
                }`}
              >
                自治体・公的
              </button>
              <button
                type="button"
                onClick={() => setSourceFilter("private")}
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
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700"
              aria-label="カテゴリ絞り込み"
            >
              <option value="all">全カテゴリ</option>
              {Object.entries(CATEGORY_LABELS).map(([key, val]) => (
                <option key={key} value={key}>
                  {val.label}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="会場・イベント名検索..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#162a42]/20 w-44 sm:w-52"
              />
            </div>
          </div>
        </div>
      </section>

      {/* メイン領域：地図＋タイムライン（左）とイベント一覧／詳細（右） */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-[calc(100vh-116px)]">
        {/* 左：広域マップ＆タイムラインスクラバー */}
        <div className="lg:col-span-8 min-w-0 flex flex-col border-r border-slate-200 bg-slate-100">
          <div className="relative flex-1 min-h-[420px] lg:min-h-[540px]">
            <TsugaruTimelineMap
              events={filteredEvents}
              selectedDateKey={selectedDateKey}
              previewDays={previewEnabled ? 2 : 0}
              selectedEventId={selectedEventId}
              focusMunicipality={focusMunicipality}
              onSelectEvent={(id) => setSelectedEventId(id)}
            />
          </div>

          <TimelineScrubber
            dateKeys={dateKeys}
            selectedIndex={Math.min(selectedDateIndex, dateKeys.length - 1)}
            rangePreset={rangePreset}
            isPlaying={isPlaying}
            previewEnabled={previewEnabled}
            events={filteredEvents}
            onSelectIndex={(idx) => {
              setIsPlaying(false);
              setSelectedEventId(null);
              setSelectedDateIndex(idx);
            }}
            onChangeRangePreset={(preset) => {
              setRangePreset(preset);
              setSelectedEventId(null);
              setSelectedDateIndex(1);
            }}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onTogglePreview={() => setPreviewEnabled((p) => !p)}
          />
        </div>

        {/* 右：選択日のイベント一覧 / 詳細パネル */}
        <aside className="lg:col-span-4 min-w-0 bg-white flex flex-col max-h-[calc(100vh-116px)] overflow-hidden">
          {selectedEvent ? (
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div className="flex items-start justify-between gap-2">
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
                  className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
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
                <p className="text-xs text-slate-500 mt-1">{selectedEvent.organizerName}</p>
              </div>

              <p className="text-sm text-slate-700 leading-relaxed bg-[#faf9f6] p-3 rounded-xl border border-slate-200/70">
                {selectedEvent.summary}
              </p>

              <div className="space-y-2 text-xs text-slate-700">
                <div className="flex items-start gap-2">
                  <Calendar className="w-4 h-4 text-[#162a42] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">
                      {formatJstDateLabel(getJstKeyFromIso(selectedEvent.firstStartAt)).full}
                      {selectedEvent.occurrences.length > 1 && `（全${selectedEvent.occurrences.length}日間）`}
                    </div>
                    {selectedEvent.scheduleNote && (
                      <div className="text-slate-500 mt-0.5">{selectedEvent.scheduleNote}</div>
                    )}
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
                          ※会場の正確な位置を特定できていないため、地図上は市町村の中心付近に表示しています。会場は公式ページでご確認ください。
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
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1a73e8] hover:bg-[#1557b0] text-white text-[11px] font-bold shadow-xs transition-colors"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        <span>Googleマップで開く・経路を見る</span>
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

              {selectedEvent.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedEvent.tags.map((tag) => (
                    <span
                      key={tag}
                      className="text-[11px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-600"
                    >
                      #{tag.replace(/^#/, "")}
                    </span>
                  ))}
                </div>
              )}

              {/* 出典・送客リンク */}
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  情報ソース・詳細リンク（元ページへ送客）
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
                        <Building2 className="w-4 h-4 text-[#2d6a4f]" />
                      ) : (
                        <Instagram className="w-4 h-4 text-[#c84b31]" />
                      )}
                      <span>{src.label}</span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </a>
                ))}
                {selectedEvent.attributionText && (
                  <p className="text-[11px] text-slate-400">{selectedEvent.attributionText}</p>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-slate-200 bg-[#faf9f6] flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-[#162a42]">
                    {formatJstDateLabel(selectedDateKey).full} の開催イベント
                  </div>
                  <div className="text-[11px] text-slate-500">
                    表示中 {activeDayEvents.length}件（期間合計 {filteredEvents.length}件）
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] px-2 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium">
                  <ShieldCheck className="w-3 h-3" />
                  限定投稿除外済
                </span>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                {loading ? (
                  <div className="p-8 text-center text-xs text-slate-500">イベントを読み込み中...</div>
                ) : activeDayEvents.length === 0 ? (
                  <div className="p-8 text-center space-y-2">
                    <Sparkles className="w-6 h-6 text-slate-300 mx-auto" />
                    <div className="text-sm font-semibold text-slate-600">
                      この日の該当イベントはありません
                    </div>
                    <p className="text-xs text-slate-400">
                      下のタイムラインバーを動かすか「時系列を再生」で前後日程の開催状況を確認できます。
                    </p>
                  </div>
                ) : (
                  activeDayEvents.map((ev) => {
                    const muniName = ev.municipalityCode
                      ? MUNICIPALITY_MAP[ev.municipalityCode]?.name
                      : "エリア未確定";
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setSelectedEventId(ev.id)}
                        className="w-full text-left p-3.5 hover:bg-slate-50 transition-colors flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <SourceTierBadge tier={ev.sourceTrustTier} />
                            <span className="text-[11px] font-semibold text-slate-600">{muniName}</span>
                            <span className="text-[11px] text-slate-400">
                              {CATEGORY_LABELS[ev.category]?.label}
                            </span>
                          </div>
                          {ev.eventStatus !== "scheduled" && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                              {ev.eventStatus === "postponed" ? "延期" : "中止"}
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-bold text-[#162a42] leading-snug line-clamp-2">
                          {ev.title}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-2">
                          <span className="truncate">{ev.venueName}</span>
                          <span>・</span>
                          <span className="shrink-0 tabular-nums">
                            {formatJstTime(ev.firstStartAt)}
                            {ev.lastEndAt ? `〜${formatJstTime(ev.lastEndAt)}` : "〜"}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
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
