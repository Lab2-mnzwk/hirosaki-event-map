import assert from "node:assert/strict";
import test from "node:test";
import { SEED_VENUES } from "@/data/venues";
import { resolveEventLocation } from "@/lib/pipeline/location";
import {
  enrichAomoriTourismDetailHtml,
  parseSchedule,
} from "@/lib/pipeline/official-schedules";

const REF = "2026-12-17T12:00:00+09:00";

test("trip_tsugaru：長期開催・月別rowspan・複数リンクを抽出し対象9市町村外と終了月を除外する", () => {
  const html = `
    <div id="content">
      <p>長期開催イベント</p>
      <table>
        <tr><th>日</th><th>開催地</th><th>イベント名 ※開始順</th></tr>
        <tr><td>10月9日(金)～ 12月25日(金)</td><td>田舎館村</td><td><a href="https://example.jp/inakadate">🎄ヒカリノアゼミチ</a></td></tr>
        <tr><td>11月7日(土)～ 2月28日(日)</td><td>黒石市</td><td><a href="https://example.jp/box1">🎨黒石アートBOX「センスオブワンダー」</a><br><a href="https://example.jp/box2">🎨黒石アートBOX「PATINA」</a></td></tr>
        <tr><td>1月13日(水)～ 3月14日(日)</td><td>弘前市</td><td><a href="https://www.city.hirosaki.aomori.jp/takaoka-rekishikan/R8-tenrankai.html">🏛️高岡の森弘前藩歴史館「収蔵品紹介展」</a></td></tr>
      </table>
      <p>12月</p>
      <table>
        <tr><th>日</th><th>開催地</th><th>イベント名</th></tr>
        <tr><td rowspan="2">20(日)</td><td>弘前市</td><td><a href="https://www.hirorosquare.jp/event_detail.html?eid=1">🎅ヒロロスクエア クリスマス☆フェスティバル</a></td></tr>
        <tr><td>五所川原市</td><td><a href="https://example.jp/gosho">五所川原イベント</a></td></tr>
        <tr><td>24(木)</td><td>弘前市</td><td><a href="https://example.jp/xmas">🎅ひろさきXmasフード＆マーケット④</a></td></tr>
        <tr><td>25(金)</td><td>弘前市</td><td><a href="https://example.jp/xmas">🎅ひろさきXmasフード＆マーケット⑤</a></td></tr>
      </table>
      <p>令和8年4月 ※終了</p>
      <table>
        <tr><th>日</th><th>開催地</th><th>イベント名</th></tr>
        <tr><td>10(金)</td><td>弘前市</td><td><a href="https://example.jp/sakura">🌸弘前さくらまつり①</a></td></tr>
      </table>
    </div>
  `;

  const items = parseSchedule("trip_tsugaru", "https://www.trip-tsugaru.com/10346/", html, REF);
  const titles = items.map((i) => i.title);

  // 対象外（田舎館村・五所川原市）と終了月（令和8年4月）は除外される
  assert.ok(!titles.some((t) => t.includes("ヒカリノアゼミチ")));
  assert.ok(!titles.some((t) => t.includes("五所川原")));
  assert.ok(!titles.some((t) => t.includes("さくらまつり")));

  // 同一セルの複数リンク（黒石アートBOX 2件）が独立抽出され、絵文字が除去される
  assert.ok(titles.includes("黒石アートBOX「センスオブワンダー」"));
  assert.ok(titles.includes("黒石アートBOX「PATINA」"));
  const artbox = items.find((i) => i.title.includes("センスオブワンダー"))!;
  assert.equal(artbox.municipality, "kuroishi");
  assert.equal(artbox.venue, "黒石アートBOX");

  // 複数日にまたがる同タイトル（④・⑤）が1件にまとまる（NFKC正規化で＆→&）
  const xmas = items.filter((i) => i.title === "ひろさきXmasフード&マーケット");
  assert.equal(xmas.length, 1);
  assert.equal(xmas[0].dates.length, 2);

  // URLから高岡の森弘前藩歴史館・ヒロロが推定される
  const takaoka = items.find((i) => i.title.includes("収蔵品紹介展"))!;
  assert.equal(takaoka.venue, "高岡の森弘前藩歴史館");
  const hiroro = items.find((i) => i.title.includes("ヒロロスクエア"))!;
  assert.equal(hiroro.venue, "ヒロロ（弘前市民文化交流館）");
});

test("aomori_tourism：津軽カードから9市町村候補を抽出し、詳細ページで時刻・会場補完とエリア外厳密除外を行う", () => {
  const listHtml = `
    <div class="spotList">
      <dl>
        <dt>津軽伝承工芸館 餅つき大会</dt>
        <dd><img src="/img.jpg"></dd>
        <dd><ul><li>津軽</li></ul><time>2027年1月4日</time></dd>
        <dd>黒石市の津軽伝承工芸館で、毎年恒例の新春イベントが行われます。</dd>
        <dd><a href="detail_9383.html">more</a></dd>
      </dl>
      <dl>
        <dt>クリスマスマーケット2026 in アスパム</dt>
        <dd><img src="/img2.jpg"></dd>
        <dd><ul><li>津軽</li></ul><time>2026年12月11日～25日</time></dd>
        <dd>青森市のアスパムで開催。</dd>
        <dd><a href="detail_8699.html">more</a></dd>
      </dl>
    </div>
  `;
  const items = parseSchedule("aomori_tourism", "https://aomori-tourism.com/event/index.html", listHtml, REF);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "津軽伝承工芸館 餅つき大会");
  assert.equal(items[0].municipality, "kuroishi");
  assert.equal(items[0].detailUrl, "https://aomori-tourism.com/event/detail_9383.html");

  // 詳細ページで正確な時刻と住所を補完
  const detailHtml = `
    <main>
      <dl><dt>エリア</dt><dd>黒石市</dd><dd>津軽</dd></dl>
      <dl>
        <dt>開催期間</dt><dd>2027年1月4日（月）</dd>
        <dt>開催時間</dt><dd>11:00～14:00</dd>
        <dt>開催場所</dt><dd>津軽伝承工芸館</dd>
        <dt>住所</dt><dd>青森県黒石市袋字富山65-1</dd>
      </dl>
    </main>
  `;
  const enriched = enrichAomoriTourismDetailHtml(detailHtml, items[0], REF);
  assert.ok(enriched);
  assert.equal(enriched.municipality, "kuroishi");
  assert.equal(enriched.dates[0].hasTime, true);
  assert.equal(enriched.dates[0].startAt, "2027-01-04T11:00:00+09:00");

  // エリアが対象外（青森市）なら null で厳密除外
  const outsideHtml = `<main><dl><dt>エリア</dt><dd>青森市</dd><dd>津軽</dd></dl></main>`;
  assert.equal(enrichAomoriTourismDetailHtml(outsideHtml, items[0], REF), null);
});

test("拡充した会場マスター辞書：平川市・板柳町・黒石市・弘前市の未確定だった実会場を正確に解決する", async () => {
  const cases: Array<[string, string, string]> = [
    ["平川市役所本庁舎4階 大会議室1", "hirakawa", "v-hirakawa-cityhall"],
    ["平川市図書交流施設 よみまる 多目的ホール", "hirakawa", "v-hirakawa-yomimaru"],
    ["平川市金屋地区 国登録有形文化財蔵並み通り", "hirakawa", "v-hirakawa-kanaya"],
    ["平賀駅前 シティホールこうめい", "hirakawa", "v-cityhall-komei"],
    ["板柳町老人憩いの家「いきいきセンター」", "itayanagi", "v-itayanagi-ikiiki"],
    ["黒石アートBOX", "kuroishi", "v-kuroishi-artbox"],
    ["弘前市立博物館", "hirosaki", "v-hirosaki-hakubutsukan"],
    ["高岡の森弘前藩歴史館", "hirosaki", "v-takaoka-rekishikan"],
  ];

  for (const [venueText, expectedMuni, expectedVenueId] of cases) {
    const loc = await resolveEventLocation({
      rawText: venueText,
      rawVenueName: venueText,
      venues: SEED_VENUES,
      enableExternalGeocoding: false,
    });
    assert.equal(loc.status, "resolved", venueText);
    assert.equal(loc.municipalityCode, expectedMuni, venueText);
    assert.equal(loc.venueId, expectedVenueId, venueText);
    assert.equal(loc.locationSource, "master_dict", venueText);
  }
});
