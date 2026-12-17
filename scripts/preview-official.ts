// 公開ページの読み取りだけで定期巡回の公的枠を検証する。DB・ローカルストアには接続しない。
import { SEED_OFFICIAL_SOURCES } from "@/data/official-sources";
import { SEED_VENUES } from "@/data/venues";
import { crawlWideAreaOfficial } from "@/lib/pipeline/official-crawler";
import type { RuntimeStoreData } from "@/types/domain";

async function main() {
  const store: RuntimeStoreData = {
    events: [], organizers: [], cronRuns: [], venues: SEED_VENUES,
    officialSources: structuredClone(SEED_OFFICIAL_SOURCES),
  };
  const start = Date.now();
  const result = await crawlWideAreaOfficial({ store, deadlineAt: start + 40_000 });
  const published = store.events.filter(e => e.publishStatus === "published");
  console.log({
    elapsedMs: Date.now() - start, timedOut: result.timedOut,
    total: store.events.length, published: published.length, review: store.events.length - published.length,
    perMunicipality: result.perMunicipality,
  });
  for (const ev of store.events) {
    console.log(ev.municipalityCode, ev.publishStatus, ev.firstStartAt.slice(0, 16),
      ev.lastEndAt?.slice(0, 16) ?? "-", ev.occurrences.length, ev.title, ev.primarySourceUrl);
  }
  for (const page of result.results) {
    if (!page.contentHash || (process.argv.includes("--verbose") && !page.extractedCount)) {
      console.warn(page.url, page.skippedReason);
    }
  }
  if (!result.pagesVisited) process.exitCode = 1;
}

void main();
