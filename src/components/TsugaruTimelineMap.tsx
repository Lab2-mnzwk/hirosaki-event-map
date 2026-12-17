"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import type { EventRecord, MunicipalityCode } from "@/types/domain";
import { MUNICIPALITIES, MUNICIPALITY_MAP, CATEGORY_LABELS } from "@/data/municipalities";
import { formatJstTime, getEventTimelinePhase } from "@/lib/date-utils";
import { escapeHtml } from "@/lib/html-safety";
import { isApproximateLocation } from "@/lib/location-display";

interface TsugaruTimelineMapProps {
  events: EventRecord[];
  selectedDateKey: string;
  previewDays: number;
  selectedEventId: string | null;
  focusMunicipality: MunicipalityCode | null;
  onSelectEvent: (eventId: string) => void;
}

type TileStyle = "bright" | "basic" | "gsi";

function isInstagramEvent(ev: EventRecord): boolean {
  if (ev.sourceTrustTier === "official") return false;
  return (
    ev.sourceTrustTier === "verified_organizer" ||
    ev.sources.some(
      (s) =>
        s.sourceType === "instagram_api" ||
        s.sourceType === "external_ai_webhook" ||
        /instagram\.com/i.test(s.url)
    ) ||
    Boolean(ev.primarySourceUrl && /instagram\.com/i.test(ev.primarySourceUrl))
  );
}

/** Googleマップ風のティアドロップピン（開催中）および予告ドット（+2日先） */
function buildPinIcon(ev: EventRecord, phase: "active" | "upcoming", isSelected: boolean): L.DivIcon {
  const isOfficial = ev.sourceTrustTier === "official";
  const isInstagram = isInstagramEvent(ev);
  const isDisrupted = ev.eventStatus !== "scheduled";

  const fill = isDisrupted
    ? "#64748b"
    : isOfficial
      ? "#1a7f4b"
      : isInstagram
        ? "#d62976"
        : "#d93829";

  const badgeText = isDisrupted ? "!" : isOfficial ? "公" : isInstagram ? "IG" : "民";

  if (phase === "upcoming") {
    const dotSize = 18;
    const html = `
      <div style="position:relative;width:${dotSize}px;height:${dotSize}px;opacity:0.55;transition:all 220ms ease;">
        <div style="
          width:${dotSize}px;
          height:${dotSize}px;
          border-radius:9999px;
          background:${fill};
          border:2px solid #ffffff;
          box-shadow:0 2px 6px rgba(0,0,0,0.22);
          display:flex;
          align-items:center;
          justify-content:center;
          color:#ffffff;
          font-size:${isInstagram ? "7px" : "8px"};
          font-weight:700;
        ">${badgeText}</div>
      </div>
    `;
    return L.divIcon({
      html,
      className: "tsugaru-custom-pin",
      iconSize: [dotSize, dotSize],
      iconAnchor: [dotSize / 2, dotSize / 2],
    });
  }

  const width = isSelected ? 38 : 32;
  const height = isSelected ? 48 : 40;
  const pulseHtml = !isDisrupted
    ? `<span class="tsugaru-pin-pulse" style="position:absolute;left:50%;top:42%;width:${width + 14}px;height:${width + 14}px;border-radius:9999px;background:${fill}40;pointer-events:none;"></span>`
    : "";

  const innerGlyph =
    isInstagram && !isDisrupted
      ? `<g fill="none" stroke="${fill}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
           <rect x="11.5" y="11" width="13" height="13" rx="3.4" />
           <circle cx="18" cy="17.5" r="3.1" />
           <circle cx="21.7" cy="13.8" r="0.8" fill="${fill}" stroke="none" />
         </g>`
      : `<text x="18" y="21.5" text-anchor="middle" fill="${fill}" font-size="${badgeText.length > 1 ? "9.5" : "11.5"}" font-weight="800" font-family="sans-serif">${badgeText}</text>`;

  const html = `
    <div style="position:relative;width:${width}px;height:${height}px;filter:drop-shadow(0 4px 6px rgba(15,23,42,0.34));transition:transform 200ms ease;${isSelected ? "transform:scale(1.08);" : ""}">
      ${pulseHtml}
      <svg viewBox="0 0 36 46" width="${width}" height="${height}" style="display:block;position:relative;z-index:2;">
        <path d="M18 1C8.6 1 1 8.6 1 18c0 12.2 15.2 25.4 16.2 26.3a1.2 1.2 0 0 0 1.6 0C19.8 43.4 35 30.2 35 18 35 8.6 27.4 1 18 1z" fill="${fill}" stroke="#ffffff" stroke-width="${isSelected ? "2.6" : "2"}" />
        <circle cx="18" cy="17.5" r="10.5" fill="#ffffff" />
        ${innerGlyph}
      </svg>
    </div>
  `;

  return L.divIcon({
    html,
    className: "tsugaru-custom-pin",
    iconSize: [width, height],
    iconAnchor: [width / 2, height - 2],
    tooltipAnchor: [0, -height + 6],
  });
}

export default function TsugaruTimelineMap({
  events,
  selectedDateKey,
  previewDays,
  selectedEventId,
  focusMunicipality,
  onSelectEvent,
}: TsugaruTimelineMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const muniLayerRef = useRef<L.LayerGroup | null>(null);
  const eventLayerRef = useRef<L.LayerGroup | null>(null);
  const [tileStyle, setTileStyle] = useState<TileStyle>("bright");

  // 地図初期化
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [40.63, 140.47],
      zoom: 10,
      minZoom: 9,
      maxZoom: 18,
      zoomControl: false,
    });

    L.control.zoom({ position: "topright" }).addTo(map);

    // 9市町村の広域ラベル（広域表示時のみ表示し、拡大時は道路・施設名の邪魔をしない）
    const muniLayer = L.layerGroup().addTo(map);
    for (const m of MUNICIPALITIES) {
      L.circle([m.centerLat, m.centerLng], {
        radius: m.code === "hirosaki" ? 3200 : 2200,
        color: m.color,
        weight: 1,
        opacity: 0.2,
        fillColor: m.color,
        fillOpacity: 0.03,
        interactive: false,
      }).addTo(muniLayer);

      L.marker([m.centerLat, m.centerLng], {
        interactive: false,
        icon: L.divIcon({
          className: "tsugaru-muni-label",
          html: `<div style="font-size:10px;font-weight:700;color:#334155;background:rgba(255,255,255,0.86);padding:2px 7px;border-radius:9999px;border:1px solid rgba(148,163,184,0.35);box-shadow:0 1px 3px rgba(0,0,0,0.08);white-space:nowrap;pointer-events:none;">${m.name}</div>`,
          iconSize: [64, 20],
          iconAnchor: [32, 10],
        }),
      }).addTo(muniLayer);
    }

    const syncMuniVisibility = () => {
      if (map.getZoom() >= 13) {
        if (map.hasLayer(muniLayer)) map.removeLayer(muniLayer);
      } else if (!map.hasLayer(muniLayer)) {
        muniLayer.addTo(map);
      }
    };
    map.on("zoomend", syncMuniVisibility);

    muniLayerRef.current = muniLayer;
    eventLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.off("zoomend", syncMuniVisibility);
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      muniLayerRef.current = null;
      eventLayerRef.current = null;
    };
  }, []);

  // タイルレイヤー切替（Googleマップ風の OSM Bright JA を既定に設定）
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
    }

    const layer =
      tileStyle === "bright"
        ? L.tileLayer("https://tile.openstreetmap.jp/styles/osm-bright-ja/{z}/{x}/{y}.png", {
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors | OpenStreetMap Japan',
            maxZoom: 18,
          })
        : tileStyle === "basic"
          ? L.tileLayer("https://tile.openstreetmap.jp/styles/maptiler-basic-ja/{z}/{x}/{y}.png", {
              attribution:
                '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors | OpenStreetMap Japan',
              maxZoom: 18,
            })
          : L.tileLayer("https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png", {
              attribution: '&copy; <a href="https://maps.gsi.go.jp/development/ichiran.html">国土地理院</a>',
              maxZoom: 18,
            });

    layer.addTo(map);
    tileLayerRef.current = layer;
  }, [tileStyle]);

  // 選択自治体フォーカス
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (focusMunicipality) {
      const m = MUNICIPALITY_MAP[focusMunicipality];
      if (m) {
        map.flyTo([m.centerLat, m.centerLng], 12, { duration: 0.7 });
      }
    } else {
      map.flyTo([40.63, 140.47], 10, { duration: 0.7 });
    }
  }, [focusMunicipality]);

  // 選択イベントフォーカス
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedEventId) return;
    const ev = events.find((e) => e.id === selectedEventId);
    if (ev?.resolvedLat && ev?.resolvedLng) {
      map.flyTo([ev.resolvedLat, ev.resolvedLng], Math.max(map.getZoom(), 13), { duration: 0.55 });
    }
  }, [selectedEventId, events]);

  // 時系列ピンの描画更新
  useEffect(() => {
    const layer = eventLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const ev of events) {
      if (ev.resolvedLat == null || ev.resolvedLng == null) continue;
      const phase = getEventTimelinePhase(ev, selectedDateKey, previewDays);
      if (phase === "none") continue;

      const isSelected = ev.id === selectedEventId;
      const marker = L.marker([ev.resolvedLat, ev.resolvedLng], {
        icon: buildPinIcon(ev, phase, isSelected),
        zIndexOffset: isSelected ? 1000 : phase === "active" ? 500 : 100,
      });

      const muniName = ev.municipalityCode ? MUNICIPALITY_MAP[ev.municipalityCode]?.name : "";
      const catLabel = CATEGORY_LABELS[ev.category]?.label ?? ev.category;
      const timeStr = `${formatJstTime(ev.firstStartAt)}${ev.lastEndAt ? `〜${formatJstTime(ev.lastEndAt)}` : "〜"}`;
      const tierBadge =
        ev.sourceTrustTier === "official"
          ? `<span style="background:#dcfce7;color:#166534;padding:1px 6px;border-radius:9999px;font-size:10px;font-weight:700;">自治体・公的</span>`
          : isInstagramEvent(ev)
            ? `<span style="background:#fce7f3;color:#9d174d;padding:1px 6px;border-radius:9999px;font-size:10px;font-weight:700;">Instagram経由</span>`
            : `<span style="background:#fee2e2;color:#991b1b;padding:1px 6px;border-radius:9999px;font-size:10px;font-weight:700;">地域・民間</span>`;

      const statusNote =
        phase === "upcoming"
          ? `<div style="font-size:10px;color:#64748b;margin-bottom:4px;">⏳ まもなく開催（予告表示）</div>`
          : ev.eventStatus !== "scheduled"
            ? `<div style="font-size:10px;color:#b91c1c;font-weight:700;margin-bottom:4px;">⚠ ${ev.eventStatus === "postponed" ? "延期" : "中止"}</div>`
            : "";

      marker.bindTooltip(
        `<div style="min-width:190px;max-width:260px;">
          ${statusNote}
          <div style="display:flex;gap:4px;align-items:center;margin-bottom:4px;flex-wrap:wrap;">
            ${tierBadge}
            <span style="font-size:10px;color:#475569;">${escapeHtml(muniName)}・${escapeHtml(catLabel)}</span>
          </div>
          <div style="font-size:12px;font-weight:700;color:#0f172a;line-height:1.35;">${escapeHtml(ev.title)}</div>
          <div style="font-size:11px;color:#475569;margin-top:3px;">${escapeHtml(ev.venueName)} / ${escapeHtml(timeStr)}</div>
          ${isApproximateLocation(ev) ? `<div style="font-size:10px;color:#b45309;margin-top:3px;">※位置はおおよそ（市町村中心付近）</div>` : ""}
        </div>`,
        { direction: "top", opacity: 0.98 }
      );

      marker.on("click", () => onSelectEvent(ev.id));
      marker.addTo(layer);
    }
  }, [events, selectedDateKey, previewDays, selectedEventId, onSelectEvent]);

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full" />

      {/* ベースマップ切替＆凡例 */}
      <div className="absolute top-3 left-3 z-[500] flex flex-col gap-2 pointer-events-auto">
        <div className="bg-white/94 backdrop-blur-md border border-slate-200/90 rounded-xl px-3 py-2 shadow-sm text-[11px] flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
            <span className="w-4 h-4 rounded-full bg-[#1a7f4b] text-white text-[9px] font-bold inline-flex items-center justify-center shadow-xs">
              公
            </span>
            自治体・公的
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
            <span className="w-4 h-4 rounded-full bg-[#d62976] text-white inline-flex items-center justify-center shadow-xs">
              <svg viewBox="0 0 16 16" className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth="1.6">
                <rect x="2.2" y="2.2" width="11.6" height="11.6" rx="3" />
                <circle cx="8" cy="8" r="2.6" />
              </svg>
            </span>
            Instagram経由
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
            <span className="w-4 h-4 rounded-full bg-[#d93829] text-white text-[9px] font-bold inline-flex items-center justify-center shadow-xs">
              民
            </span>
            地域・民間
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-500">
            <span className="w-3 h-3 rounded-full bg-[#d93829]/50 inline-block" />
            +2日予告
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-500">
            <span className="w-4 h-4 rounded-full bg-slate-500 text-white text-[9px] font-bold inline-flex items-center justify-center">
              !
            </span>
            中止・延期
          </span>
        </div>

        <div className="inline-flex self-start bg-white/94 backdrop-blur-md border border-slate-200 rounded-lg p-0.5 shadow-xs text-[11px]">
          <button
            type="button"
            onClick={() => setTileStyle("bright")}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              tileStyle === "bright" ? "bg-[#162a42] text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            標準マップ
          </button>
          <button
            type="button"
            onClick={() => setTileStyle("basic")}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              tileStyle === "basic" ? "bg-[#162a42] text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            シンプル
          </button>
          <button
            type="button"
            onClick={() => setTileStyle("gsi")}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              tileStyle === "gsi" ? "bg-[#162a42] text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            地理院地図
          </button>
        </div>
      </div>
    </div>
  );
}
