import type { EventRecord, MunicipalityCode } from "@/types/domain";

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

    const score = sim + (sameVenue ? 0.35 : 0) + (sameOrganizer ? 0.2 : 0) + (sameMuni ? 0.1 : 0);
    if (score >= 0.7 && (!best || score > best.score)) {
      best = { eventId: ev.id, title: ev.title, score: Number(score.toFixed(2)) };
    }
  }

  return best;
}
