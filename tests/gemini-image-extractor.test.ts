import assert from "node:assert/strict";
import test from "node:test";
import { occurrenceTime } from "@/lib/date-utils";
import { SEED_VENUES } from "@/data/venues";
import { extractEventsFromText } from "@/lib/pipeline/extractor";
import { resolveEventLocation } from "@/lib/pipeline/location";
import {
  collectIgImageUrls,
  extractEventFromInstagramImages,
  isGeminiImageFallbackEnabled,
  mergeTextAndImageCandidate,
  shouldRunImageFallback,
} from "@/lib/pipeline/gemini-image-extractor";
import type { IgMediaNode } from "@/lib/pipeline/instagram";

const SAMPLE_IMAGE_URL = "https://scontent-nrt1-1.cdninstagram.com/v/t51.29350-15/sample.jpg";
const SAMPLE_IMAGE_URL_2 = "https://scontent-nrt1-1.fbcdn.net/v/t51.29350-15/sample2.png";
const SAMPLE_IMAGE_URL_3 = "https://scontent-nrt1-1.cdninstagram.com/v/t51.29350-15/sample3.jpg";

function createMockFetch(geminiPayload: Record<string, unknown>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes("cdninstagram.com") || url.includes("fbcdn.net")) {
      return new Response(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    }
    if (url.includes("generativelanguage.googleapis.com")) {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify(geminiPayload) }],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
}

test("shouldRunImageFallback：本文で日時と会場が確定していれば画像解析を呼ばない", async () => {
  const textRes = await extractEventsFromText({
    text: "冬のマルシェ\n12月20日 10:00〜15:00\n会場：ヒロロ\n#弘前周辺イベントマップ",
    postedAtIso: "2026-12-17T10:00:00+09:00",
    organizerName: "テスト主催",
  });
  const cand = textRes.events[0];
  const loc = await resolveEventLocation({
    rawText: "会場：ヒロロ",
    rawVenueName: cand.rawVenueName,
    rawAddress: cand.rawAddress,
    hintedMunicipality: cand.municipalityHint,
    venues: SEED_VENUES,
    defaultVenueId: null,
    enableExternalGeocoding: false,
  });

  assert.equal(shouldRunImageFallback({ candidate: cand, location: loc }), false);
});

test("shouldRunImageFallback：本文に日付または会場がない場合のみフォールバック対象になる", async () => {
  const noDateRes = await extractEventsFromText({
    text: "今週末イベントやります！詳細はチラシ画像を見てね #弘前周辺イベントマップ",
    postedAtIso: "2026-12-17T10:00:00+09:00",
    organizerName: "テスト主催",
  });
  const noDateCand = noDateRes.events[0];
  const noDateLoc = await resolveEventLocation({
    rawText: "今週末イベントやります！詳細はチラシ画像を見てね",
    rawVenueName: noDateCand.rawVenueName,
    rawAddress: noDateCand.rawAddress,
    hintedMunicipality: noDateCand.municipalityHint,
    venues: SEED_VENUES,
    defaultVenueId: null,
    enableExternalGeocoding: false,
  });
  assert.equal(shouldRunImageFallback({ candidate: noDateCand, location: noDateLoc }), true);

  // 限定表現がある投稿は画像解析しない
  const privateRes = await extractEventsFromText({
    text: "フォロワー限定イベントやります！詳細は画像で #弘前周辺イベントマップ",
    postedAtIso: "2026-12-17T10:00:00+09:00",
    organizerName: "テスト主催",
  });
  assert.equal(
    shouldRunImageFallback({ candidate: privateRes.events[0], location: noDateLoc }),
    false
  );
});

test("collectIgImageUrls：最大2枚まで抽出し、Instagram CDN以外の不審URLはSSRF対策で除外する", () => {
  const carousel: IgMediaNode = {
    id: "m1",
    media_type: "CAROUSEL_ALBUM",
    permalink: "https://www.instagram.com/p/test1/",
    timestamp: "2026-12-17T09:00:00+09:00",
    children: {
      data: [
        { id: "c0", media_type: "IMAGE", media_url: "http://169.254.169.254/latest/meta-data" },
        { id: "c1", media_type: "IMAGE", media_url: SAMPLE_IMAGE_URL },
        { id: "c2", media_type: "IMAGE", media_url: SAMPLE_IMAGE_URL_2 },
        { id: "c3", media_type: "IMAGE", media_url: SAMPLE_IMAGE_URL_3 },
      ],
    },
  };
  assert.deepEqual(collectIgImageUrls(carousel), [SAMPLE_IMAGE_URL, SAMPLE_IMAGE_URL_2]);

  const video: IgMediaNode = {
    id: "m2",
    media_type: "VIDEO",
    thumbnail_url: SAMPLE_IMAGE_URL,
    permalink: "https://www.instagram.com/reel/test2/",
    timestamp: "2026-12-17T09:00:00+09:00",
  };
  assert.deepEqual(collectIgImageUrls(video), [SAMPLE_IMAGE_URL]);
});

test("extractEventFromInstagramImages：チラシ画像から日時・会場を補完し、要確認理由を付与する", async () => {
  const caption = "ぜひ遊びに来てください！詳細はチラシをご覧ください #弘前周辺イベントマップ";
  const textRes = await extractEventsFromText({
    text: caption,
    postedAtIso: "2026-12-17T09:00:00+09:00",
    organizerName: "黒石こみせマルシェ実行委員会",
  });
  const base = textRes.events[0];
  assert.equal(base.startAt, null);

  const item: IgMediaNode = {
    id: "m3",
    media_type: "IMAGE",
    media_url: SAMPLE_IMAGE_URL,
    permalink: "https://www.instagram.com/p/test3/",
    timestamp: "2026-12-17T09:00:00+09:00",
    caption,
  };

  const mockFetch = createMockFetch({
    isEventAnnouncement: true,
    visibilityScope: "open_public",
    visibilityReason: null,
    eventStatus: "scheduled",
    title: "黒石冬のクラフト市",
    summary: "黒石市の松の湯交流館で冬の手作りクラフト市を開催します。入場無料。",
    startDate: "2026-12-27",
    endDate: null,
    startTime: "10:00",
    endTime: "15:00",
    municipalityName: "黒石市",
    venueName: "松の湯交流館",
    address: "青森県黒石市中町33",
    priceText: "入場無料",
    isFree: true,
    extractedTextSnippet: "12月27日(日) 10:00〜15:00 会場：松の湯交流館 入場無料",
  });

  const img = await extractEventFromInstagramImages({
    item,
    caption,
    postedAtIso: item.timestamp,
    organizerName: "黒石こみせマルシェ実行委員会",
    apiKey: "AIzaSyMockKeyForTestingOnly1234567890",
    fetchImpl: mockFetch,
  });
  assert.ok(img);
  assert.equal(img.startAt, "2026-12-27T10:00:00+09:00");
  assert.equal(img.endAt, "2026-12-27T15:00:00+09:00");
  assert.equal(img.hasTime, true);
  assert.equal(img.municipalityHint, "kuroishi");
  assert.equal(img.imagesAnalyzed, 1);

  const merged = mergeTextAndImageCandidate({
    textCandidate: base,
    imageResult: img,
    organizerName: "黒石こみせマルシェ実行委員会",
  });
  assert.equal(merged.startAt, "2026-12-27T10:00:00+09:00");
  assert.equal(merged.rawVenueName, "松の湯交流館");
  assert.ok(merged.needsReviewReasons.some((r) => r.includes("チラシ画像解析")));

  const loc = await resolveEventLocation({
    rawText: `${caption}\n${img.rawMunicipalityText}\n${img.rawVenueName}`,
    rawVenueName: merged.rawVenueName,
    rawAddress: merged.rawAddress,
    hintedMunicipality: merged.municipalityHint,
    venues: SEED_VENUES,
    defaultVenueId: null,
    enableExternalGeocoding: false,
  });
  assert.equal(loc.status, "resolved");
  assert.equal(loc.municipalityCode, "kuroishi");
});

test("extractEventFromInstagramImages：画像内テキストに限定表現があればLLM結果に関係なくLayer2で除外する", async () => {
  const item: IgMediaNode = {
    id: "m4",
    media_type: "IMAGE",
    media_url: SAMPLE_IMAGE_URL,
    permalink: "https://www.instagram.com/p/test4/",
    timestamp: "2026-12-17T09:00:00+09:00",
  };
  const mockFetch = createMockFetch({
    isEventAnnouncement: true,
    visibilityScope: "open_public",
    eventStatus: "scheduled",
    title: "シークレットお茶会",
    startDate: "2026-12-28",
    startTime: "14:00",
    extractedTextSnippet: "フォロワー限定開催・場所はDMでお伝えします",
  });

  const img = await extractEventFromInstagramImages({
    item,
    caption: "#弘前周辺イベントマップ",
    postedAtIso: item.timestamp,
    organizerName: "テストカフェ",
    apiKey: "AIzaSyMockKeyForTestingOnly1234567890",
    fetchImpl: mockFetch,
  });
  assert.ok(img);
  assert.equal(img.visibilityScope, "community_limited");
});

test("isGeminiImageFallbackEnabled：キー未設定や初期値では無効、有効キーで有効", () => {
  assert.equal(isGeminiImageFallbackEnabled({}), false);
  assert.equal(isGeminiImageFallbackEnabled({ GEMINI_API_KEY: "change-me-please-1234567890" }), false);
  assert.equal(isGeminiImageFallbackEnabled({ GEMINI_API_KEY: "AIzaSyRealLookingKey1234567890" }), true);
});

test("画像内の会期に終了時刻がないときは仮時刻を表示しない", async () => {
  const postedAtIso = "2026-12-17T09:00:00+09:00";
  const img = await extractEventFromInstagramImages({
    item: { id: "range", media_type: "IMAGE", media_url: SAMPLE_IMAGE_URL,
      permalink: "https://www.instagram.com/p/range/", timestamp: postedAtIso },
    caption: "冬の展示会", organizerName: "展示会実行委員会", postedAtIso,
    apiKey: "local-image-extractor-test-only",
    fetchImpl: createMockFetch({
      isEventAnnouncement: true, visibilityScope: "open_public", eventStatus: "scheduled",
      startDate: "2026-12-23", endDate: "2026-12-27", startTime: "09:00",
    }),
  });
  assert.ok(img?.startAt);
  assert.equal(occurrenceTime({ id: "range", startAt: img.startAt, endAt: img.endAt,
    isAllDay: !img.hasTime, datePrecision: img.datePrecision }), "09:00〜");
});
