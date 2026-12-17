import type { EventRecord } from "@/types/domain";

/**
 * 会場を特定できず市町村中心座標などを仮置きしているイベントか。
 * 地図ピン・詳細パネルで「おおよその位置」と明示するために使う。
 */
export function isApproximateLocation(ev: Pick<EventRecord, "locationSource" | "venueId">): boolean {
  return ev.locationSource === "unresolved" || (ev.locationSource === "manual" && !ev.venueId);
}
