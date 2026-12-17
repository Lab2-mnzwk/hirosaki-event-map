import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { SEED_OFFICIAL_SOURCES, SCHEDULE_SOURCES } from "@/data/official-sources";
import { SEED_VENUES } from "@/data/venues";
import { eventScheduleForDay, isEventOnDateKey } from "@/lib/date-utils";
import { parseJapaneseDateAndTime, parseOfficialDates } from "@/lib/pipeline/extractor";
import { crawlMunicipalityOfficial, crawlSingleOfficialPage, crawlWideAreaOfficial, MUNICIPAL_CRAWL_CONFIGS } from "@/lib/pipeline/official-crawler";
import { scheduleLinks } from "@/lib/pipeline/official-schedules";
import type { RuntimeStoreData } from "@/types/domain";

const ref = "2026-12-17T12:00:00+09:00";
const fresh = (): RuntimeStoreData => ({
  venues: SEED_VENUES, events: [], organizers: [], cronRuns: [],
  officialSources: structuredClone(SEED_OFFICIAL_SOURCES),
});
const chunan = SCHEDULE_SOURCES.find(s => s.parserKey === "chunan")!.sourceUrl;
const kaikan = SCHEDULE_SOURCES.find(s => s.parserKey === "kaikan")!.sourceUrl;
const tenjikan = "https://www.city.hirosaki.aomori.jp/tenjikan/schedule/schedule_2026_12.html";
const detail = "https://www.city.hirosaki.aomori.jp/oshirase/event.html";

test.beforeEach(() => mock.timers.enable({ apis: ["Date"], now: Date.parse(ref) }));
test.afterEach(() => mock.timers.reset());

test("平川の年越し会期を点灯式と区別する", () => {
  const body = "最終更新日：2026年12月13日\n【期　間】\n２０２６年１１月２０日(金）～２０２７年２月１４日(日)\n【点灯時間】１６：３０～２１：００\n点灯式\n日時：１１月２０日(金) 16：15～17：00";
  const d = parseJapaneseDateAndTime(body, ref);
  assert.equal(d.startAt, "2026-11-20T16:30:00+09:00");
  assert.equal(d.endAt, "2027-02-14T21:00:00+09:00");
  assert.equal(d.datePrecision, "multi_day_range");
});

test("期間、列挙日、開演、更新日、単独時刻を判別する", () => {
  const parse = (s: string) => parseJapaneseDateAndTime(s, ref);
  assert.equal(parse("会期：令和8年12月19日から令和9年1月30日まで").endAt?.slice(0, 10), "2027-01-30");
  assert.equal(parse("12.12(SAT)～12.27(SUN)").endAt?.slice(0, 10), "2026-12-27");
  assert.equal(parse("R8年 11/20～R9年2/14").endAt?.slice(0, 10), "2027-02-14");
  assert.equal(parse("日時 2026/12/19 13:30開演").startAt?.slice(11,16), "13:30");
  const d = parse("2026年12月11日 17時8分\n○日　時：令和８年１２月１９日（土）午前１０時から午後２時まで");
  assert.equal(d.endAt, "2026-12-19T14:00:00+09:00");
  assert.equal(parse("更新日：2026年12月11日\n申込締切 12月20日").startAt, null);
  assert.deepEqual(parseOfficialDates("開催日：12月19日・20日、1月4日 14:00", ref).map(d => d.startAt?.slice(0,16)),
    ["2026-12-19T14:00", "2026-12-20T14:00", "2027-01-04T14:00"]);
});

test("同じURL・同日の別企画は独立、再取得と並べ替えで手動判断を維持", async () => {
  const store = fresh();
  const a = "<h3>昼公演</h3><p>12月20日 開演13時30分</p><p>入場無料</p>";
  const b = "<h3>夜公演</h3><p>12月20日 開演18時</p>";
  const run = (html: string) => crawlSingleOfficialPage({ url: tenjikan, html, store });
  assert.equal((await run(a + b)).extractedCount, 2);
  const old = store.events.find(e => e.title === "昼公演")!;
  old.publishStatus = "archived";
  old.eventStatus = "cancelled";
  await run(b + a);
  assert.equal(store.events.length, 2);
  const saved = store.events.find(e => e.id === old.id)!;
  assert.equal(saved.publishStatus, "archived");
  assert.equal(saved.eventStatus, "cancelled");
  assert.equal(saved.venueId, "v-hyakukoku");
});

test("同日同会場の別の回次は一覧で別IDになる", async () => {
  const store = fresh();
  const html = "<h3>第1回 講座</h3><p>12月20日 10時</p><h3>第2回 講座</h3><p>12月20日 14時</p>";
  await crawlSingleOfficialPage({ url: tenjikan, html, store });
  assert.equal(new Set(store.events.map(e => e.id)).size, 2);
});

test("弘前市民会館の昼夜公演は同じ企画の2回、開場時刻は使わない", async () => {
  const store = fresh();
  const html = '<h2>2026年12月の催し物</h2><table class="event_list_table"><tr><th>28日(月)</th><td><div class="detail"><h3>演奏会</h3><dl><dt>時間：</dt><dd><p>①開場 11:00 開演 12:00 終演 14:00</p><p>②開場 16:00 開演 17:00 終演 19:00</p></dd><dt>入場料等：</dt><dd>入場無料</dd></dl></div></td></tr></table>';
  await crawlSingleOfficialPage({ url: kaikan, html, store });
  assert.equal(store.events.length, 1);
  assert.equal(store.events[0].occurrences.length, 2);
  assert.equal(eventScheduleForDay(store.events[0], "2026-12-28").time, "12:00〜14:00 / 17:00〜19:00");
});

test("月間表はURLの発行月と見出しから翌年を計算し、結合セルの日別時刻を使う", async () => {
  const store = fresh();
  const url = "https://www.city.hirosaki.aomori.jp/hirosakibunka/2026-1210-0920-252.html";
  const html = '<title>1月催し物案内</title><h1>1月催し物案内</h1><div id="detail"><table><tr><td>8</td><td>金</td><td rowspan="3"><p>美術展</p><p>展示</p><p>9日 9:00～17:00</p><p>10日 9:00～15:00</p></td></tr><tr><td>9</td><td>土</td></tr><tr><td>10</td><td>日</td></tr></table></div>';
  await crawlSingleOfficialPage({ url, html, store });
  assert.equal(store.events[0].firstStartAt, "2027-01-09T09:00:00+09:00");
  assert.equal(store.events[0].lastEndAt, "2027-01-10T15:00:00+09:00");
  assert.equal(eventScheduleForDay(store.events[0], "2027-01-10").time, "09:00〜15:00");
});

test("美術館は開催予定だけを対象にし駐車場や終了済みを除く", async () => {
  const store = fresh();
  const url = "https://www.hirosaki-moca.jp/events/";
  const card = (t: string) => '<li><a href="/events/23/"><h4>' + t + '</h4><div class="date">2027年1月2日(土) - 1月3日(日)</div></a></li>';
  const html = '<ul class="new-events-list">' + card("美術館のお正月") + card("駐車場のご案内") + '</ul><ul class="new-events-list">' + card("終了した講座") + "</ul>";
  await crawlSingleOfficialPage({ url, html, store });
  assert.equal(store.events.length, 1);
  assert.equal(eventScheduleForDay(store.events[0], "2027-01-03").time, "会期中・時間要確認");
  assert.equal(store.events[0].sources[1].url, url + "23/");
});

test("県の一覧は対象外を除き、開催地単位で絞り込む。土日は平日を含まない", async () => {
  const store = fresh();
  const item = (name: string, date: string) => '<div class="section2"><h3>' + name + "</h3><p>開催日 " + date + "<br>場　所　会場A</p></div>";
  const html = item("雪まつり（田舎館村）", "2027年1月24日") + item("冬の灯り（平川市）", "2027年1月30日") +
    item("観光列車（弘前市～大鰐町）", "2026年12月19日～12月27日の土曜・日曜");
  await crawlSingleOfficialPage({ url: chunan, html, store, municipalities: ["hirakawa"] });
  assert.deepEqual(store.events.map(e => e.municipalityCode), ["hirakawa"]);
  await crawlSingleOfficialPage({ url: chunan, html, store });
  assert.equal(store.events.length, 2);
  const train = store.events.find(e => e.title === "観光列車")!;
  assert.equal(train.occurrences.length, 4);
  assert.equal(train.publishStatus, "needs_review");
  assert.equal(isEventOnDateKey(train, "2026-12-21"), false);
});

test("既存のシリーズIDを継承し、当日別回を失わず空HTMLでも非公開化しない", async () => {
  const store = fresh();
  const run = (body: string) => crawlSingleOfficialPage({ store, url: detail, html: "<title>講座</title><main>" + body + "</main>" });
  await run("日時：12月20日 13:00");
  const legacy = store.events[0];
  assert.equal(legacy.id, "evt-off-" + createHash("sha256").update(detail + "#2026-12-20").digest("hex").slice(0,12));
  legacy.title = "講座【第2回】";
  legacy.publishStatus = "excluded_private";
  const result = await run("【第1回】日時 12月20日 10:00〜11:00\n【第2回】日時 12月20日 13:00〜14:00");
  assert.equal(new Set(result.upsertedIds).size, 2);
  await run("読み込み中");
  await run("読み込み中");
  assert.equal(store.events.length, 2);
  assert.equal(store.events.find(e => e.id === legacy.id)?.publishStatus, "excluded_private");
  assert.equal(store.events.find(e => e.id !== legacy.id)?.publishStatus, "published");
});

test("弘前4入口に新規枠を分配する", async t => {
  const config = MUNICIPAL_CRAWL_CONFIGS.find(c => c.sourceId === "os-hirosaki-city")!;
  const pages = [
    '<a href="event_details.html?id=1">開催予定A</a><a href="event_details.html?id=2">開催予定B</a>',
    '<a href="/first.html">開催予定C</a><a href="/second.html">開催予定D</a>',
    '<a href="details.html?id=CNT1">期間：2026.12.18～12.25</a>',
    '<a href="/museum.html">美術館の行事</a>',
  ];
  t.mock.method(globalThis, "fetch", async (url: string) => new Response(pages[config.indexUrls.indexOf(url)] ?? ""));
  const out = await crawlMunicipalityOfficial({ store: fresh(), config, maxPagesOverride: 4 });
  assert.deepEqual(out.results.map(p => new URL(p.url).pathname),
    ["/event_details.html", "/first.html", "/details.html", "/museum.html"]);
});

test("月別リンクは同一サイト・対象月だけ。非アクティブな入口を巡回しない", async t => {
  const html = '<a href="schedule_2027_01.html">1月</a><a href="schedule_2027_06.html">6月</a><a href="https://example.org/schedule_2027_01.html">1月</a>';
  assert.deepEqual(scheduleLinks("tenjikan", tenjikan, html, "2026-12-17"), [tenjikan.replace("2026_12", "2027_01")]);
  const store = fresh();
  store.officialSources.forEach(s => {s.isActive = false;});
  const mock = t.mock.method(globalThis, "fetch", async () => new Response(""));
  await crawlWideAreaOfficial({ store });
  assert.equal(mock.mock.callCount(), 0);
});

test("開催日・時間の列だけを読み申込日を除外する", async () => {
  const store = fresh();
  const html = "<title>ヨガ教室</title><main>対象：65歳以上の市民<table>" +
    "<tr><th>開催日</th><th>開催時間</th><th>申込受付開始日</th></tr>" +
    "<tr><td><p>令和9年</p>1月13日（水）</td><td>午後 2時15分～3時15分</td><td>令和8年12/21</td></tr>" +
    "<tr><td>1月30日（土）</td><td>午前10時15分～11時15分</td></tr></table></main>";
  await crawlSingleOfficialPage({ store, url: detail, html });
  assert.deepEqual(store.events[0].occurrences.map(o => o.startAt.slice(0,16)), ["2027-01-13T14:15", "2027-01-30T10:15"]);
  assert.equal(store.events[0].publishStatus, "needs_review");
});

test("期間欄のある連続セミナーは各回の開催日だけを登録する", async () => {
  const store = fresh();
  const html = "<title>冬のセミナー</title><main>期間\n2026.12.16～02.17\n開催日時\n・第1回　2026年12月16日（水）13:30～16:00\n・第2回　2027年2月17日（水）13:30～16:00\n開催場所\n・第1回 会場A\n・第2回 会場B</main>";
  await crawlSingleOfficialPage({ store, url: detail, html });
  assert.equal(store.events[0].occurrences.length, 2);
  assert.equal(isEventOnDateKey(store.events[0], "2027-01-01"), false);
  assert.equal(store.events[0].publishStatus, "needs_review");
  mock.timers.tick(7 * 86400000);
  await crawlSingleOfficialPage({ store, url: detail, html });
  assert.equal(store.events.length, 1);
  assert.equal(store.events[0].occurrences.length, 1);
});

test("行政連絡・一覧タイトル・過年度の再掲を公開しない", async () => {
  const store = fresh();
  for (const title of ["雪置き場について", "トイレ全面使用可能のお知らせ", "イベント・祭り", "『商品券』参加店", "冬祭り"]) {
    const html = "<title>" + title + "</title><main>" + (title === "冬祭り" ? "平成２３年度 ※終了しました" : "") + "12月23日～1月9日</main>";
    await crawlSingleOfficialPage({ store, url: detail, html });
  }
  assert.equal(store.events.length, 0);
});

test("藤崎のコメント内リンクを巡回せず、更新日より開催日時を優先する", async t => {
  const store = fresh();
  const config = MUNICIPAL_CRAWL_CONFIGS.find(c => c.sourceId === "os-fujisaki")!;
  const index = '<!--<a href="/5430.html">12月15日開催</a>--><a href="/event.html">イベント</a>' +
    '<a href="/9022.html">【12/20(日)開催】成果発表会</a>';
  const page = "<title>成果発表会 ふじさんぽ</title><main>【12/20(日)開催】成果発表会\n2026.12.08 更新\n日時\n令和8年12月20日(日)\n午後2時から午後3時\n会場\nふじさき食彩テラス2階</main>";
  t.mock.method(globalThis, "fetch", async (url: string) => new Response(url === config.indexUrls[0] ? index : page));
  const out = await crawlMunicipalityOfficial({ store, config, maxPagesOverride: 1 });
  assert.equal(out.results[0].url, config.indexUrls[0] + "9022.html");
  assert.equal(store.events[0].firstStartAt, "2026-12-20T14:00:00+09:00");
  assert.equal(store.events[0].venueId, "v-shokusai-terrace");
});

test("市民会館の翌月URLが当月URLに変わっても同じ企画として保持する", async () => {
  const store = fresh();
  const html = '<h2>2027年1月の催し物</h2><table class="event_list_table"><tr><th>28日(木)</th><td><div class="detail"><h3>公開演奏会</h3></div></td></tr></table>';
  await crawlSingleOfficialPage({ store, url: kaikan + "?year_select=2027&month_select=1", html });
  const oldId = store.events[0].id;
  store.events[0].publishStatus = "archived";
  await crawlSingleOfficialPage({ store, url: kaikan, html });
  assert.equal(store.events.length, 1);
  assert.equal(store.events[0].id, oldId);
  assert.equal(store.events[0].publishStatus, "archived");
});

test("新規の中止告知は確認待ちにする", async () => {
  const store = fresh();
  await crawlSingleOfficialPage({ store, url: detail, html: "<title>開催中止のお知らせ</title><main>日時：12月26日 10:00</main>" });
  assert.equal(store.events[0].eventStatus, "cancelled");
  assert.equal(store.events[0].publishStatus, "needs_review");
});

test("イオンモールつがる柏・西北地域・さくら野百貨店のスケジュール一覧を抽出し対象外や販促を除外する", async () => {
  const store = fresh();
  const aeonUrl = SCHEDULE_SOURCES.find(s => s.parserKey === "aeon_tsugaru")!.sourceUrl;
  const aeonHtml =
    '<a class="result-box-link" href="/event/11111111-1111-1111-1111-111111111111">予告【ハンドメイドイベント】 FunFunマルシェ ～X\'mas Market～2026/12/20 (日)</a>' +
    '<a class="result-box-link" href="/event/22222222-2222-2222-2222-222222222222">開催中イオンペイ決済限定 お買物チャレンジ抽選会2026/12/01 (火) - 2027/01/31 (日)</a>' +
    '<a class="result-box-link" href="/event/33333333-3333-3333-3333-333333333333">予告それいけ！アンパンマン ショー2027/01/03 (日) -</a>';
  await crawlSingleOfficialPage({ store, url: aeonUrl, html: aeonHtml });
  assert.equal(store.events.length, 2);
  assert.ok(store.events.every(e => e.municipalityCode === "tsugaru"));

  const seihokuUrl = SCHEDULE_SOURCES.find(s => s.parserKey === "seihoku")!.sourceUrl;
  const seihokuHtml =
    '<div class="section2"><h3>斜陽館特別展</h3></div><div class="section4"><h5>日時</h5><p>令和8年12月20日（日）</p></div><div class="section4"><h5>会場</h5><p>太宰治記念館「斜陽館」</p></div>' +
    '<div class="section2"><h3>FunFunマルシェ ~X\'mas Market~</h3></div><div class="section4"><h5>日時</h5><p>令和8年12月20日（日）10時～16時</p></div><div class="section4"><h5>会場</h5><p>イオンモールつがる柏１階</p></div>';
  await crawlSingleOfficialPage({ store, url: seihokuUrl, html: seihokuHtml });
  assert.equal(store.events.length, 2); // 斜陽館は除外、FunFunマルシェは統合

  const sakuranoUrl = SCHEDULE_SOURCES.find(s => s.parserKey === "sakurano_hirosaki")!.sourceUrl;
  const sakuranoHtml =
    '<a href="news_detail.html?post=6677">【12/20(日)開催！】クリスマスJAZZ LIVE開催♪ 期間:12/20(日)場所:4F特設会場</a>' +
    '<a href="news_detail.html?post=6699">2027年予約福袋 期間:12/10(木)～12/20(日)</a>';
  await crawlSingleOfficialPage({ store, url: sakuranoUrl, html: sakuranoHtml });
  assert.equal(store.events.filter(e => e.municipalityCode === "hirosaki").length, 1);
});

test("令和N年度の1〜3月誤記を曜日整合で補正し、除外対象ページの既存イベントはアーカイブする", async () => {
  const store = fresh();
  const url = "https://www.town.tsuruta.lg.jp/info/8keicho.html";
  const html = "<title>青森県鶴田町 ｜ 令和8年度傾聴講座のお知らせ</title><main>令和8年度傾聴講座のお知らせ\n令和8年1月22日(金)、1月29日(金)、2月19日(金)の全3回にわたり傾聴講座を開催します。</main>";
  await crawlSingleOfficialPage({ store, url, html, defaultMunicipalityCode: "tsuruta" });
  assert.equal(store.events.length, 1);
  assert.equal(store.events[0].title, "令和8年度傾聴講座のお知らせ");
  assert.deepEqual(store.events[0].occurrences.map(o => o.startAt.slice(0, 10)), ["2027-01-22", "2027-01-29", "2027-02-19"]);

  // 既存公開イベントが後からノイズ除外（結氷状況など）になった場合は自動アーカイブ
  const noiseUrl = "https://www.nishimeya.jp/event/820.html";
  store.events.push({
    ...store.events[0],
    id: "evt-off-noise0000001",
    municipalityCode: "nishimeya",
    title: "令和8年乳穂ヶ滝結氷状況",
    primarySourceUrl: noiseUrl,
    publishStatus: "published",
  });
  await crawlSingleOfficialPage({ store, url: noiseUrl, html: "<title>令和8年乳穂ヶ滝結氷状況／西目屋村</title><main>結氷状況</main>", defaultMunicipalityCode: "nishimeya" });
  assert.equal(store.events.find(e => e.id === "evt-off-noise0000001")?.publishStatus, "archived");
});

test("監査指摘の修正：純販促・本文ノイズ除外、会場優先の自治体補正、複数回講座・大鰐セレモニー・西目屋こぎんWSを抽出する", async () => {
  const store = fresh();
  // 1) 販促（初売り・大歳の市・ひな人形・GAMELAND）を除外し、コーヒー試飲は10:30を取る
  const sakuranoUrl = SCHEDULE_SOURCES.find(s => s.parserKey === "sakurano_hirosaki")!.sourceUrl;
  const sakuranoHtml =
    '<a href="news_detail.html?post=6685">2027さくら野の初売り 期間:1月1日(金・祝)〜4日(月)</a>' +
    '<a href="news_detail.html?post=6706">大歳の市 期間:12/26(土)～12/31(木)</a>' +
    '<a href="news_detail.html?post=6172">【人形の久月】特選ひな人形展示販売会 期間:2026年12月10日(木)～2027年3月3日(水)</a>' +
    '<a href="news_detail.html?post=6670">【ミーアコーヒーロースターズ】コーヒー豆試飲販売会 期間:12/19(土)場所:1F時間:10時30分～</a>';
  await crawlSingleOfficialPage({ store, url: sakuranoUrl, html: sakuranoHtml });
  assert.equal(store.events.length, 1);
  assert.equal(store.events[0].firstStartAt, "2026-12-19T10:30:00+09:00");

  // 2) 弘前工芸舎タイトルでも会場が藤田記念庭園 匠館なら匠館に解決
  const kogeishaUrl = "https://www.city.hirosaki.aomori.jp/oshirase/sangyo/20261211.html";
  await crawlSingleOfficialPage({
    store, url: kogeishaUrl,
    html: "<title>弘前工芸舎「冬の贈り物」展</title><main>日時：令和8年12月18日〜12月25日\n会場：藤田記念庭園 匠館 2F</main>",
  });
  assert.equal(store.events.find(e => e.primarySourceUrl === kogeishaUrl)?.venueId, "v-fujita-takumikan");

  // 3) 藤崎町告知でも会場がHLS弘前なら弘前市に解決し、県内在住者対象外は除外
  const fujisakiIju = "https://www.town.fujisaki.lg.jp/news/index.cfm/detail.1.23826.html";
  await crawlSingleOfficialPage({
    store, url: fujisakiIju, defaultMunicipalityCode: "fujisaki",
    html: "<title>移住者交流会</title><main>日時：令和9年1月16日(土) 16:00〜18:00\n会場：コラーニングスペースHLS弘前\n対象：移住者</main>",
  });
  const ijuEv = store.events.find(e => e.primarySourceUrl === fujisakiIju)!;
  assert.equal(ijuEv.municipalityCode, "hirosaki");
  assert.equal(ijuEv.venueId, "v-hls-hirosaki");
  assert.equal(ijuEv.publishStatus, "needs_review");

  const fujisakiTour = "https://www.town.fujisaki.lg.jp/news/index.cfm/detail.1.23827.html";
  await crawlSingleOfficialPage({
    store, url: fujisakiTour, defaultMunicipalityCode: "fujisaki",
    html: "<title>お試し移住ツアー</title><main>日程：令和9年2月12日〜14日\n青森県内在住者は対象外です。</main>",
  });
  assert.equal(store.events.find(e => e.primarySourceUrl === fujisakiTour), undefined);

  // 4) 高血糖改善塾の第1回・第2回を両方抽出
  const kettoUrl = "https://www.city.hirakawa.lg.jp/fukushi/kenkou/2026-1201-1607-113.html";
  await crawlSingleOfficialPage({
    store, url: kettoUrl, defaultMunicipalityCode: "hirakawa",
    html: "<title>高血糖改善塾</title><main>第1回\n日時 令和9年2月4日(木) 13時30分～15時\n第2回\n日時 令和9年2月25日(木) 13時30分～15時\n対象：血糖値が気になる方</main>",
  });
  const kettoEv = store.events.find(e => e.primarySourceUrl === kettoUrl)!;
  assert.deepEqual(kettoEv.occurrences.map(o => o.startAt.slice(0, 16)), ["2027-02-04T13:30", "2027-02-25T13:30"]);
  assert.equal(kettoEv.publishStatus, "needs_review");

  // 5) 大鰐スキー場オープニングセレモニー＆西目屋こぎんWS＋ツアー
  const owaniUrl = "https://owanionsen-kanko.net/news/20261201";
  await crawlSingleOfficialPage({
    store, url: owaniUrl, defaultMunicipalityCode: "owani",
    html: "<title>12月開催予定イベントのお知らせ</title><main>2026.12.01\n大鰐温泉スキー場OPEN 2026年12月19日(土)オープン予定でしたが延期。\nなお、オープニングセレモニーは予定どおり開催されます。</main>",
  });
  const owaniEv = store.events.find(e => e.primarySourceUrl === owaniUrl)!;
  assert.equal(owaniEv.eventStatus, "scheduled");
  assert.equal(owaniEv.firstStartAt, "2026-12-19T08:30:00+09:00");

  const nishimeyaUrl = "https://www.tsugaru-shirakami.com/news/2026/11/kogin.html";
  await crawlSingleOfficialPage({
    store, url: nishimeyaUrl, defaultMunicipalityCode: "nishimeya",
    html: "<title>【道の駅津軽白神・こぎん展】</title><main>●会期 2027年1月9日(土)-3月22日(月) 開館時間 9時-16時\n・こぎん刺しワークショップ《開催日》2027年1月…10日(日)、11日(月) 2月…1日(月)\n・なるほど！西こぎんツアー 2027年3月13日(土)〜14日(日)</main>",
  });
  const nishimeyaEvs = store.events.filter(e => e.primarySourceUrl === nishimeyaUrl);
  assert.equal(nishimeyaEvs.length, 3);
  assert.equal(nishimeyaEvs.find(e => e.title.includes("ワークショップ"))?.occurrences.length, 3);
});
