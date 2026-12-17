import type { EventRecord } from "@/types/domain";

// 公開APIの許可リスト。審査用のフィールドを追加しても自動では公開されない。
export function toPublicEvent(event: EventRecord) {
  const {
    id, organizerName, sourceTrustTier, title, summary, category, tags, isFree, priceText,
    municipalityCode, venueId, venueName, resolvedAddress, resolvedLat, resolvedLng,
    locationSource, scheduleNote, firstStartAt, lastEndAt, primarySourceUrl, eventStatus,
  } = event;
  return {
    id, organizerName, sourceTrustTier, title, summary, category, tags, isFree, priceText,
    municipalityCode, venueId, venueName, resolvedAddress, resolvedLat, resolvedLng,
    locationSource, scheduleNote, firstStartAt, lastEndAt, primarySourceUrl, eventStatus,
    occurrences: event.occurrences.map(({ id, startAt, endAt, isAllDay, datePrecision }) =>
      ({ id, startAt, endAt, isAllDay, datePrecision })),
    sources: event.sources.map(({ sourceType, sourceRole, label, url, publishedAt }) =>
      ({ sourceType, sourceRole, label, url, publishedAt })),
  };
}

export type PublicEvent = ReturnType<typeof toPublicEvent>;
