import type { EventRecord, MunicipalityCode } from "@/types/domain";
import { getJstKeyFromIso } from "@/lib/date-utils";

function sourceKey(raw: string) {
  try {
    const url = new URL(raw);
    if (/(^|\.)instagram\.com$/i.test(url.hostname)) {
      const media = url.pathname.match(/^\/(?:[^/]+\/)?(?:p|reel|tv)\/([\w-]+)\/?$/);
      if (media) return "ig:" + media[1];
    }
    for (const key of Array.from(url.searchParams.keys())) {
      if (/^(utm_.*|fbclid|gclid|igsh|igshid)$/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url.href;
  } catch {
    return null;
  }
}

const titleKey = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();

// 個別投稿はメディアID、一覧ページは掲載元と開催情報の組で照合する。
export function sameSourceEvent(ev: EventRecord, url: string, title: string, start: string, venue: string | null, venueName: string | null) {
  const key = sourceKey(url);
  if (!key) return false;
  if (!key.startsWith("ig:") && (
    Date.parse(ev.firstStartAt) !== Date.parse(start) ||
    titleKey(ev.title) !== titleKey(title.slice(0, 80)) ||
    ev.venueId !== venue || (!venue && venueName && ev.venueName !== venueName)
  )) return false;
  return [ev.primarySourceUrl, ...ev.sources.map(s => s.url)].some(link => link && sourceKey(link) === key);
}

function bigrams(str: string): Set<string> {
  const clean = str.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  const set = new Set<string>();
  for (let i = 0; i < clean.length - 1; i++) {
    set.add(clean.slice(i, i + 2));
  }
  return set;
}

export function titleSimilarity(a: string, b: string): number {
  const sa = bigrams(a);
  const sb = bigrams(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let intersection = 0;
  for (const token of sa) {
    if (sb.has(token)) intersection++;
  }
  return intersection / (sa.size + sb.size - intersection);
}

/** 同一開催日±1日・同一会場/自治体・タイトル類似度から重複・公式統合候補を検出 */
export function findDuplicateCandidate(params: {
  title: string;
  startAt: string;
  municipalityCode: MunicipalityCode | null;
  venueId: string | null;
  organizerId: string | null;
  existingEvents: EventRecord[];
}): { eventId: string; title: string; score: number } | null {
  const targetMs = new Date(params.startAt).getTime();
  if (Number.isNaN(targetMs)) return null;

  let best: { eventId: string; title: string; score: number } | null = null;

  for (const ev of params.existingEvents) {
    if (ev.publishStatus !== "published" && ev.publishStatus !== "needs_review") continue;
    const evMs = new Date(ev.firstStartAt).getTime();
    if (Math.abs(evMs - targetMs) > 36 * 60 * 60 * 1000) continue;

    const sim = titleSimilarity(params.title, ev.title);
    const sameVenue = Boolean(params.venueId && ev.venueId && params.venueId === ev.venueId);
    const sameOrganizer = Boolean(params.organizerId && ev.organizerId && params.organizerId === ev.organizerId);
    const sameMuni = Boolean(params.municipalityCode && ev.municipalityCode === params.municipalityCode);

    const sameDay = getJstKeyFromIso(params.startAt) === getJstKeyFromIso(ev.firstStartAt);
    const reminder = sameOrganizer && sameVenue && sameDay;
    const score = Math.max(reminder ? 0.7 : 0, sim + (sameVenue ? 0.35 : 0) + (sameOrganizer ? 0.2 : 0) + (sameMuni ? 0.1 : 0));
    if (score >= 0.7 && (!best || score > best.score)) {
      best = { eventId: ev.id, title: ev.title, score: Number(score.toFixed(2)) };
    }
  }

  return best;
}
