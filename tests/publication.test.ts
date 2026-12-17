import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { SEED_ORGANIZERS } from "@/data/official-sources";
import { SEED_VENUES } from "@/data/venues";
import { getDataStore, CRAWL_JOB_LOCK } from "@/lib/data";
import { ADMIN_COOKIE_NAME, createAdminSessionToken } from "@/lib/auth/admin-session";
import { occurrenceTime } from "@/lib/date-utils";
import { evaluateLayer1Policy, evaluateLayer2Visibility } from "@/lib/pipeline/guardrail";
import { processExternalIngestBatch } from "@/lib/pipeline/external-ingest";
import { GET as sync } from "@/app/api/cron/pipeline/route";
import { GET as timeline } from "@/app/api/events/timeline/route";
import { POST as review } from "@/app/api/admin/review/route";
import { POST as submit } from "@/app/api/submissions/route";
import { PATCH as change } from "@/app/api/organizers/route";
import type { RuntimeStoreData, EventRecord } from "@/types/domain";

const ref = "2026-12-17T12:00:00+09:00";
const sessionSecret = "local-session".repeat(4);
const caption = "冬の音楽まつり\n12月24日 12:00\n会場：ヒロロ\n#弘前イベントマップ";
let store: RuntimeStoreData;
let cookie: string;

test.beforeEach(async () => {
  Object.assign(process.env, {
    DATA_BACKEND: "json", ADMIN_PASSWORD: "local-test-password", ADMIN_SESSION_SECRET: sessionSecret,
    GEMINI_API_KEY: "", IG_CALLER_USER_ID: "test", IG_SYSTEM_USER_ACCESS_TOKEN: "test", CRON_SECRET: sessionSecret,
  });
  mock.timers.enable({ apis: ["Date"], now: Date.parse(ref) });
  cookie = ADMIN_COOKIE_NAME + "=" + await createAdminSessionToken(sessionSecret);
  store = { organizers: [structuredClone(SEED_ORGANIZERS[0])], events: [], venues: SEED_VENUES, officialSources: [], cronRuns: [] };
  const db = getDataStore();
  mock.method(db, "transact", async (fn: (s: RuntimeStoreData) => unknown) => fn(store));
  mock.method(db, "insertEvent", async (ev: EventRecord) => store.events.push(ev));
  mock.method(db, "listVenues", async () => store.venues);
  mock.method(db, "listPublishedEvents", async () => store.events);
});
test.afterEach(() => { mock.restoreAll(); mock.timers.reset(); });

const request = (data: object) => new NextRequest("http://localhost/", {
  method: "POST", headers: { cookie }, body: JSON.stringify(data),
});
const run = (scope = "instagram") => sync(new NextRequest("http://localhost/?scope=" + scope, {
  headers: { authorization: "Bearer " + sessionSecret },
}));

test("旧設定・独自タグ・除外タグと限定表現を判定", () => {
  const policy = (caption: string, legacy = false) => evaluateLayer1Policy({
    caption, collectionMode: legacy ? "all_public_with_optout" : "hashtag_optin_only",
    optinHashtags: ["弘前", "弘前イベントマップ"], optoutHashtags: [],
  }).allowed;
  assert.equal(policy("#弘前"), false);
  assert.equal(policy("#弘前", true), false);
  assert.equal(policy(caption + " #掲載不要"), false);
  assert.equal(policy(caption), true);
  for (const text of ["参加できるのはフォロワーのみです", "会員の方 のみご参加いただけます", "ＤＭで会場をご案内"]) {
    assert.equal(evaluateLayer2Visibility(text).scope, "community_limited");
  }
  assert.equal(evaluateLayer2Visibility("参加資格は要問合せ").scope, "unclear");
  assert.equal(evaluateLayer2Visibility("会員以外も歓迎").scope, "open_public");
});

test("旧設定でもWebhookは標準タグ必須、日付不明は仮登録しない", async () => {
  const result = await processExternalIngestBatch({ store, sourceAgent: "test", items: [
    { authorUsername: store.organizers[0].igUsername!, caption: caption.split("#")[0] },
    { caption: "冬の音楽まつり\n会場：ヒロロ\n#弘前イベントマップ" },
  ] });
  assert.deepEqual(result.results.map(x => x.status), ["skipped_policy", "missing_date"]);
  assert.equal(store.events.length, 0);
});

test("同一一覧の別企画を残し、追跡URLの再送とInstagramの同一投稿を除外", async () => {
  const row = { title: "冬の音楽まつり", summary: "12月24日 12:00", venueHint: "ヒロロ", postUrl: "https://example.org/list?a=1" };
  const result = await processExternalIngestBatch({ store, sourceAgent: "test", requireOptinHashtag: false, items: [
    row, { ...row, postUrl: row.postUrl + "&utm_source=ig" },
    { ...row, title: "冬の工作教室" }, { ...row, summary: "12月25日 12:00" },
    { caption, postUrl: "https://instagram.com/p/xyz/?igsh=one" },
    { caption, postUrl: "https://www.instagram.com/p/xyz" },
  ] });
  assert.deepEqual(result.results.map(x => x.status), [
    "queued_for_review", "duplicate_skipped", "queued_for_review", "queued_for_review",
    "queued_for_review", "duplicate_skipped",
  ]);
});

test("Instagramの再告知・時刻なしは要確認、限定投稿は保存しない", async () => {
  const data = [caption, caption.replace("冬の音楽まつり", "いよいよ明日！"),
    caption.replace("24日 12:00", "25日"), caption + "\n会員の方のみご参加いただけます",
  ].map((caption, i) => ({ caption, id: String(i), timestamp: ref, permalink: "https://instagram.com/p/" + i }));
  mock.method(globalThis, "fetch", async () => Response.json({ business_discovery: { id: "test", media: { data } } }));
  assert.equal((await run()).status, 200);
  assert.equal(store.events.length, 3);
  const [dateOnly, reminder, original] = store.events;
  assert.equal(original.publishStatus, "published");
  assert.equal(reminder.publishStatus, "needs_review");
  assert.equal(reminder.possibleDuplicateOf, original.id);
  assert.equal(dateOnly.publishStatus, "needs_review");
  assert.equal(occurrenceTime(dateOnly.occurrences[0]), "時間要確認");
});

test("巡回中の競合は409、停止で終了未定も非公開、古いタブから再公開できない", async () => {
  const org = store.organizers[0];
  await processExternalIngestBatch({ store, sourceAgent: "test", items: [
    { authorUsername: org.igUsername!, caption: caption.replace("24日 12:00", "17日 00:01") },
  ] });
  const target = store.events[0];
  target.publishStatus = "published";
  const pause = () => change(request({ id: org.id, status: "paused" }));
  await getDataStore().withJobLock(CRAWL_JOB_LOCK, 10000, async () => {
    assert.equal((await pause()).status, 409);
    assert.equal(org.status, "active");
  });
  assert.equal((await pause()).status, 200);
  assert.equal(target.publishStatus, "archived");
  for (const action of ["publish", "mark_postponed", "mark_cancelled"]) {
    assert.equal((await review(request({ eventId: target.id, action }))).status, 409);
  }
  target.publishStatus = "needs_review";
  assert.equal((await review(request({ eventId: target.id, action: "publish" }))).status, 409);
});

test("延期も同じ承認条件で公開し、公開APIに審査情報を含めない", async () => {
  await processExternalIngestBatch({ store, sourceAgent: "test", items: [{ caption }] });
  const target = store.events[0];
  const publish = () => review(request({ eventId: target.id, action: "mark_postponed" }));
  target.scheduleNote = "日時要確認（仮設定）";
  assert.equal((await publish()).status, 409);
  target.scheduleNote = null;
  target.possibleDuplicateOf = "internal";
  assert.equal((await publish()).status, 200);
  assert.deepEqual(target.reviewReasons, []);
  assert.equal(target.possibleDuplicateOf, null);
  target.reviewReasons = ["private"];
  const response = await timeline(new NextRequest("http://localhost/"));
  const [event] = (await response.json()).events;
  assert.equal(event.eventStatus, "postponed");
  for (const key of ["reviewReasons", "organizerId", "extractionConfidence", "possibleDuplicateOf", "visibilityScope", "rawLocationText", "publishStatus"]) {
    assert.ok(!(key in event));
  }
});

test("不正日付・不正時刻・逆転を拒否し、会期末の仮時刻や空の出典を表示しない", async () => {
  const data = { organizerName: "主催者", title: "冬の展示", summary: "冬の企画展示を開催します。", category: "exhibition",
    date: "2026-12-19", startTime: "19:00", municipalityCode: "hirosaki", isPublicEventConfirmed: true };
  for (const patch of [{ date: "2026-02-29" }, { startTime: "24:00" }, { endTime: "15:00" }, { endTime: "19:00" }]) {
    assert.equal((await submit(request({ ...data, ...patch }))).status, 400);
  }
  assert.equal((await submit(request({ ...data, endDate: "2026-12-21" }))).status, 201);
  assert.deepEqual(store.events[0].sources, []);
  assert.equal(occurrenceTime(store.events[0].occurrences[0]), "19:00〜");
});

test("公的巡回が全滅した場合はジョブとHTTPともに失敗", async () => {
  process.env.IG_CALLER_USER_ID = "";
  mock.method(globalThis, "fetch", async () => { throw Error("offline"); });
  const res = await run("all");
  assert.equal(res.status, 502);
  assert.equal(store.cronRuns[0].status, "failed");
  assert.ok(store.cronRuns[0].itemsFailed > 0);
});

test("テキスト取込でも不正・逆転した時刻は日付のみとして扱う", async () => {
  for (const time of ["25:00〜26:00", "19:00〜15:00", "17時75分"]) {
    const result = await processExternalIngestBatch({ store, sourceAgent: "test", items: [
      { caption: caption.replace("12:00", time) },
    ] });
    assert.equal(occurrenceTime(result.addedEvents[0].occurrences[0]), "時間要確認");
  }
});
