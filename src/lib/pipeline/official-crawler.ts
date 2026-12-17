import crypto from "node:crypto";
import type {
  EventCategory,
  EventRecord,
  MunicipalityCode,
  RuntimeStoreData,
} from "@/types/domain";
import { MUNICIPALITY_MAP } from "@/data/municipalities";
import { detectEventStatus, detectIsFree, parseJapaneseDateAndTime } from "@/lib/pipeline/extractor";
import { resolveEventLocation } from "@/lib/pipeline/location";

const USER_AGENT =
  "HirosakiEventMapBot/0.2 (+https://github.com/hirosaki-event-map; polite wide-area municipal crawler)";

/** 市民イベント候補キーワード */
const EVENT_TITLE_INCLUDE =
  /参加者募集|募集|開催|イベント|講座|体験|まつり|祭り|フェア|ぷらっと|トーク|展示|マルシェ|教室|ツアー|コンサート|ワークショップ|出初式|企画展|ライトアップ|ウォーク|フェスタ|フェスティバル|収穫|感謝祭|イルミネーション|ライブ|演奏|観覧|特別展|映画|こども食堂|子ども食堂|抽選会|マーケット|クリスマス|新春|講習会|トークショー|オープニング|灯ろう|マッコ市/;

/** 行政事務・注意喚起ノイズ除外キーワード */
const ADMIN_NOISE_EXCLUDE =
  /審議会|委員会会議|パブリックコメント|会計年度任用職員|職員(の)?募集|入札|プロポーザル|意見募集|指定管理者|公売|指名競争|競争入札|受診者募集|検診|健診|詐欺|フィッシング|トイレ閉鎖|冬季営業時間|休館のお知らせ|年末年始の業務|除雪|水道管|凍結|計画（案）|結果発表/;

export interface MunicipalCrawlConfig {
  municipalityCode: MunicipalityCode;
  sourceId: string;
  organizerLabel: string;
  attributionText: string;
  indexUrls: string[];
  allowedHosts: string[];
  defaultVenueId?: string;
  maxPages: number;
  /** 詳細ページURLとして巡回するパスの条件（未指定ならHTML/記事系を自動判定） */
  allowDirectIndexExtraction?: boolean;
}

export const MUNICIPAL_CRAWL_CONFIGS: MunicipalCrawlConfig[] = [
  {
    municipalityCode: "hirosaki",
    sourceId: "os-hirosaki-city",
    organizerLabel: "弘前市・主要拠点公式（実巡回取得）",
    attributionText: "出典：弘前市・ヒロロ・弘前観光コンベンション協会",
    indexUrls: [
      "https://www.hiroro.co.jp/",
      "https://www.city.hirosaki.aomori.jp/oshirase/",
      "https://www.hirosaki-kanko.or.jp/new_list.html",
      "https://www.city.hirosaki.aomori.jp/kurashi/event/index.html",
    ],
    allowedHosts: [
      "www.city.hirosaki.aomori.jp",
      "www.hiroro.co.jp",
      "www.hirosaki-kanko.or.jp",
    ],
    maxPages: 18,
  },
  {
    municipalityCode: "kuroishi",
    sourceId: "os-kuroishi",
    organizerLabel: "黒石観光協会（実巡回取得）",
    attributionText: "出典：黒石観光協会",
    indexUrls: [
      "https://kuroishi.or.jp/",
      "https://kuroishi.or.jp/event/winter",
      "https://kuroishi.or.jp/archives/category/news",
      "https://kuroishi.or.jp/event",
    ],
    allowedHosts: ["kuroishi.or.jp"],
    defaultVenueId: "v-komise",
    maxPages: 8,
  },
  {
    municipalityCode: "hirakawa",
    sourceId: "os-hirakawa",
    organizerLabel: "平川市観光協会（実巡回取得）",
    attributionText: "出典：平川市観光協会",
    indexUrls: ["https://hirakawa-kankou.com/event/", "https://hirakawa-kankou.com/"],
    allowedHosts: ["hirakawa-kankou.com"],
    defaultVenueId: "v-saruka-park",
    maxPages: 6,
  },
  {
    municipalityCode: "owani",
    sourceId: "os-owani",
    organizerLabel: "大鰐町・鰐come（実巡回取得）",
    attributionText: "出典：大鰐町地域交流センター 鰐come",
    indexUrls: ["https://www.wanicome.com/"],
    allowedHosts: ["www.wanicome.com", "wanicome.com"],
    defaultVenueId: "v-wanicome",
    maxPages: 5,
    allowDirectIndexExtraction: true,
  },
  {
    municipalityCode: "fujisaki",
    sourceId: "os-fujisaki",
    organizerLabel: "ふじさき観光・藤崎町（実巡回取得）",
    attributionText: "出典：ふじさき観光（藤崎町）",
    indexUrls: ["https://www.fujisaki-kanko.jp/", "https://www.town.fujisaki.lg.jp/"],
    allowedHosts: ["www.fujisaki-kanko.jp", "www.town.fujisaki.lg.jp"],
    defaultVenueId: "v-shokusai-terrace",
    maxPages: 5,
  },
  {
    municipalityCode: "itayanagi",
    sourceId: "os-itayanagi",
    organizerLabel: "板柳町公式（実巡回取得）",
    attributionText: "出典：板柳町公式サイト",
    indexUrls: ["https://www.town.itayanagi.aomori.jp/info/index.php"],
    allowedHosts: ["www.town.itayanagi.aomori.jp"],
    defaultVenueId: "v-itayanagi-furusato",
    maxPages: 5,
  },
  {
    municipalityCode: "tsuruta",
    sourceId: "os-tsuruta",
    organizerLabel: "メデタイ・ツルタ（鶴田町・実巡回）",
    attributionText: "出典：メデタイ・ツルタ（鶴田町）",
    indexUrls: ["https://www.medetai-tsuruta.jp/category/news/", "https://www.medetai-tsuruta.jp/"],
    allowedHosts: ["www.medetai-tsuruta.jp"],
    defaultVenueId: "v-michi-tsuruta",
    maxPages: 5,
  },
  {
    municipalityCode: "tsugaru",
    sourceId: "os-tsugaru",
    organizerLabel: "つがる市公式（実巡回取得）",
    attributionText: "出典：つがる市公式サイト",
    indexUrls: ["https://www.city.tsugaru.aomori.jp/calendar.html", "https://www.city.tsugaru.aomori.jp/"],
    allowedHosts: ["www.city.tsugaru.aomori.jp"],
    defaultVenueId: "v-matsunoyakata",
    maxPages: 6,
  },
  {
    municipalityCode: "nishimeya",
    sourceId: "os-nishimeya-vc",
    organizerLabel: "西目屋村・白神山地ビジターセンター（実巡回）",
    attributionText: "出典：西目屋村・白神山地ビジターセンター",
    indexUrls: ["https://www.shirakami-visitor.jp/event.html", "https://www.nishimeya.jp/"],
    allowedHosts: ["www.shirakami-visitor.jp", "www.nishimeya.jp", "www.tsugaru-shirakami.com"],
    defaultVenueId: "v-shirakami-vc",
    maxPages: 5,
    allowDirectIndexExtraction: true,
  },
];

/**
 * 管理画面からの単一URL巡回用：巡回設定に登録済みの公式ホスト（http/https）のみ許可する。
 * 任意URLをサーバーから取得させない（SSRF 防止）。該当する自治体設定を返す。
 */
export function findCrawlConfigForUrl(rawUrl: string): MunicipalCrawlConfig | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  return MUNICIPAL_CRAWL_CONFIGS.find((c) => c.allowedHosts.includes(parsed.hostname)) ?? null;
}

export interface OfficialCrawlPageResult {
  municipalityCode: MunicipalityCode;
  url: string;
  pageTitle: string;
  contentHash: string;
  extractedCount: number;
  upsertedIds: string[];
  skippedReason?: string;
}

export interface OfficialCrawlSummary {
  municipalitiesCrawled: MunicipalityCode[];
  /** 制限時間内に巡回できず次回へ回した自治体 */
  municipalitiesSkipped: MunicipalityCode[];
  /** 制限時間に達して打ち切ったか */
  timedOut: boolean;
  pagesVisited: number;
  eventsUpserted: number;
  perMunicipality: Record<string, { pagesVisited: number; eventsUpserted: number; errors: number }>;
  results: OfficialCrawlPageResult[];
}

/** 404/410 等の HTTP ステータスを呼び出し側で判別するためのエラー */
export class HttpStatusError extends Error {
  readonly status: number;

  constructor(status: number, url: string) {
    super(`HTTP ${status} (${url})`);
    this.name = "HttpStatusError";
    this.status = status;
  }
}

/** 巡回全体の締め切りを超えたことを示すエラー */
export class CrawlDeadlineError extends Error {
  constructor() {
    super("巡回の制限時間に達したため打ち切り");
    this.name = "CrawlDeadlineError";
  }
}

const PER_REQUEST_TIMEOUT_MS = 9000;
/** 1リクエストに最低限必要な残り時間（これ未満なら新規リクエストを開始しない） */
const MIN_REQUEST_BUDGET_MS = 2500;

export function hasCrawlBudget(deadlineAt: number | undefined): boolean {
  return deadlineAt === undefined || deadlineAt - Date.now() >= MIN_REQUEST_BUDGET_MS;
}

const CHARSET_ALIASES: Record<string, string> = {
  shift_jis: "shift_jis",
  "shift-jis": "shift_jis",
  sjis: "shift_jis",
  "x-sjis": "shift_jis",
  "windows-31j": "shift_jis",
  cp932: "shift_jis",
  ms932: "shift_jis",
  "euc-jp": "euc-jp",
  "x-euc-jp": "euc-jp",
  "iso-2022-jp": "iso-2022-jp",
  utf8: "utf-8",
  "utf-8": "utf-8",
};

/** Content-Type ヘッダー → <meta charset> / <meta http-equiv> の順で文字コード宣言を探す */
export function detectDeclaredCharset(contentType: string | null, bytes: Uint8Array): string | null {
  const fromHeader = contentType?.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1];
  if (fromHeader) return fromHeader.toLowerCase();
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  return head.match(/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i)?.[1]?.toLowerCase() ?? null;
}

/**
 * HTML バイト列を文字コード判定してデコードする。
 * 宣言なし・不明な場合は UTF-8 として厳密デコードを試し、失敗したら Shift_JIS とみなす
 * （古い自治体サイトに多い）。
 */
export function decodeHtmlBytes(bytes: Uint8Array, contentType: string | null): string {
  const declared = detectDeclaredCharset(contentType, bytes);
  const label = declared ? (CHARSET_ALIASES[declared] ?? declared) : null;
  if (label) {
    try {
      return new TextDecoder(label).decode(bytes);
    } catch {
      // 未知のラベルは下のフォールバックへ
    }
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("shift_jis").decode(bytes);
  }
}

async function fetchHtml(
  url: string,
  options: { deadlineAt?: number; allowedHosts?: string[] }
): Promise<{ html: string; finalUrl: string }> {
  if (!hasCrawlBudget(options.deadlineAt)) throw new CrawlDeadlineError();
  const timeoutMs =
    options.deadlineAt === undefined
      ? PER_REQUEST_TIMEOUT_MS
      : Math.min(PER_REQUEST_TIMEOUT_MS, options.deadlineAt - Date.now());
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(Math.max(1000, timeoutMs)),
  });
  if (!res.ok) throw new HttpStatusError(res.status, url);
  const finalUrl = res.url || url;
  if (options.allowedHosts && !options.allowedHosts.includes(new URL(finalUrl).hostname)) {
    throw new Error(`許可されていないホストへリダイレクトされました (${finalUrl})`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { html: decodeHtmlBytes(bytes, res.headers.get("content-type")), finalUrl };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&times;/gi, "×");
}

function htmlToStructuredText(html: string): { title: string; bodyText: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = decodeHtmlEntities(titleMatch?.[1] ?? "")
    .replace(/\s*[-｜|]\s*(弘前市|黒石観光協会|平川市観光協会|つがる市|板柳町|メデタイ・ツルタ|西目屋村|白神山地ビジターセンター).*$/, "")
    .replace(/\s+/g, " ")
    .trim();

  const bodyStartIdx = html.search(/ここから本文です|<main\b|<article\b/i);
  const footerIdx = html.search(/このページに関するお問い合わせ|問い合わせ先|ページの先頭へ戻る|<\/main>|<footer\b/i);
  const sliced =
    bodyStartIdx >= 0
      ? html.slice(bodyStartIdx, footerIdx > bodyStartIdx ? footerIdx : undefined)
      : html;

  const cleaned = decodeHtmlEntities(
    sliced
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<(?:br|\/p|\/div|\/h[1-6]|\/li|\/tr|\/dd|\/dt)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

  return { title: rawTitle, bodyText: cleaned };
}

function inferCategory(text: string): EventCategory {
  if (/マルシェ|朝市|収穫市|産直/.test(text)) return "marche";
  if (/ワークショップ|体験|教室|講座|ツアー/.test(text)) return "workshop";
  if (/展示|企画展|作品展|贈り物」展|美術館|特別展/.test(text)) return "exhibition";
  if (/ライブ|演奏|コンサート|音楽|演劇/.test(text)) return "music_stage";
  if (/親子|子ども|キッズ|絵本|赤ちゃん/.test(text)) return "kids_family";
  if (/まつり|祭り|ライトアップ|出初式|花火|イルミネーション/.test(text)) return "festival";
  if (/グルメ|ワイン|おつまみ|試食|食|鍋|もやし|りんご/.test(text)) return "food_drink";
  if (/スポーツ|ヨガ|ウォーク|野球|スノーシュー|スキー/.test(text)) return "sports_outdoor";
  return "community";
}

function cleanEventTitle(raw: string): string {
  return raw
    .replace(/^【(?:参加者募集中?|開催決定！？?|コラボ開催決定！？?|対象：[^】]+|お知らせ)】\s*/g, "")
    .replace(/^★参加者募集中★\s*/g, "")
    .trim();
}

export const SOURCE_MISSING_REASON = "公式ページから当該日程が見つからなくなりました（取り下げ・日程変更の可能性）";

/** 巡回で作成したイベント（シード・手動投稿・外部連携は対象外） */
function isCrawlerManagedEvent(ev: EventRecord): boolean {
  return ev.id.startsWith("evt-off-") && ev.sourceTrustTier === "official";
}

/**
 * 公式ページから見つからなくなった今後の日程を処理する。
 * - "missing"：ページは取得できたが日程が無い → 1回目は要確認（非公開）、2回連続でアーカイブ
 * - "gone"：ページ自体が 404/410 → 即アーカイブ
 * 管理者が限定除外・アーカイブ済みのものには触れない。開催済みのものも残す。
 */
export function markMissingFromSource(
  store: RuntimeStoreData,
  url: string,
  seenIds: Set<string>,
  kind: "missing" | "gone"
): number {
  const nowMs = Date.now();
  let affected = 0;
  for (const ev of store.events) {
    if (!isCrawlerManagedEvent(ev) || ev.primarySourceUrl !== url || seenIds.has(ev.id)) continue;
    if (ev.publishStatus === "archived" || ev.publishStatus === "excluded_private") continue;
    if (new Date(ev.lastEndAt ?? ev.firstStartAt).getTime() < nowMs) continue;

    affected++;
    ev.missedCrawlCount = (ev.missedCrawlCount ?? 0) + 1;
    if (kind === "gone" || ev.missedCrawlCount >= 2) {
      if (ev.publishStatus === "published") ev.autoHiddenReason = "source_missing";
      ev.publishStatus = "archived";
    } else if (ev.publishStatus === "published") {
      ev.publishStatus = "needs_review";
      ev.autoHiddenReason = "source_missing";
      if (!ev.reviewReasons.includes(SOURCE_MISSING_REASON)) {
        ev.reviewReasons = [...ev.reviewReasons, SOURCE_MISSING_REASON];
      }
    }
  }
  return affected;
}

/**
 * 1つの公的イベントページ（HTML）から単発または複数回（シリーズ型）イベントを抽出してストアへ UPSERT する。
 */
export async function crawlSingleOfficialPage(params: {
  url: string;
  store: RuntimeStoreData;
  defaultMunicipalityCode?: MunicipalityCode;
  organizerLabel?: string;
  attributionText?: string;
  defaultVenueId?: string;
  lookbackDays?: number;
  lookaheadDays?: number;
  /** 指定時はリダイレクト後の最終URLもこのホスト群に含まれることを要求する */
  allowedHosts?: string[];
  /** 巡回全体の締め切り（epoch ms） */
  deadlineAt?: number;
}): Promise<OfficialCrawlPageResult> {
  const {
    url,
    store,
    defaultMunicipalityCode = "hirosaki",
    organizerLabel,
    attributionText,
    defaultVenueId,
    lookbackDays = 2,
    lookaheadDays = 90,
  } = params;

  const muniDefault = MUNICIPALITY_MAP[defaultMunicipalityCode];
  const effectiveOrgLabel = organizerLabel ?? `${muniDefault.name}公式（実巡回取得）`;
  const effectiveAttribution = attributionText ?? `出典：${muniDefault.name}公式サイト`;

  const { html } = await fetchHtml(url, { deadlineAt: params.deadlineAt, allowedHosts: params.allowedHosts });
  const contentHash = crypto.createHash("sha256").update(html).digest("hex").slice(0, 16);
  const { title, bodyText } = htmlToStructuredText(html);

  if (ADMIN_NOISE_EXCLUDE.test(title)) {
    return {
      municipalityCode: defaultMunicipalityCode,
      url,
      pageTitle: title,
      contentHash,
      extractedCount: 0,
      upsertedIds: [],
      skippedReason: "行政事務・審議会・注意喚起ページのため自動除外",
    };
  }

  const pastSectionIdx = bodyText.search(/過去の開催回|これまでの開催|終了した回|終了したイベント/);
  const activeBody = pastSectionIdx > 40 ? bodyText.slice(0, pastSectionIdx) : bodyText;

  // シリーズ型ページ（【第9回】...【第10回】...）をセッションごとに分割
  const sessionSplitRegex = /(?=【第[0-9０-９]+回】)/g;
  const rawBlocks = activeBody
    .split(sessionSplitRegex)
    .map((b) => b.trim())
    .filter(Boolean);

  const sessionBlocks = rawBlocks.filter((b) => /^【第[0-9０-９]+回】/.test(b));
  const candidateBlocks =
    sessionBlocks.length > 0
      ? sessionBlocks.map((block) => ({
          sessionLabel: block.match(/^【(第[0-9０-９]+回)】/)?.[1]?.normalize("NFKC") ?? null,
          text: block,
          contextText: activeBody,
        }))
      : [{ sessionLabel: null, text: activeBody, contextText: activeBody }];

  const nowMs = Date.now();
  const minMs = nowMs - lookbackDays * 24 * 60 * 60 * 1000;
  const maxMs = nowMs + lookaheadDays * 24 * 60 * 60 * 1000;
  const referenceIso = new Date().toISOString();

  const baseTitle = cleanEventTitle(title || `${muniDefault.name}公式イベント`);
  const isFree = detectIsFree(activeBody);
  const priceText = isFree
    ? "参加無料"
    : activeBody.match(/\d{1,3}(?:,\d{3})*円[^\n。]*/)?.[0] ?? null;

  const upsertedIds: string[] = [];

  for (const block of candidateBlocks) {
    const parsedDate = parseJapaneseDateAndTime(block.text, referenceIso);
    if (!parsedDate.startAt) continue;

    // 期間判定は「終了日」基準：開始が過去でも会期中の複数日イベント（企画展・ライトアップ等）は残す
    const startMs = new Date(parsedDate.startAt).getTime();
    const endMs = parsedDate.endAt ? new Date(parsedDate.endAt).getTime() : startMs;
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < minMs || startMs > maxMs) {
      continue;
    }

    const themeLine = block.text.match(/(?:^|\n)(?:[●■◆・]\s*)?テーマ[：:\s]+([^\n]+)/)?.[1]?.trim() ?? null;
    const speakerLine = block.text.match(/(?:^|\n)(?:[●■◆・]\s*)?講\s*師[：:\s]+([^\n]+)/)?.[1]?.trim() ?? null;
    const venueLine =
      block.text.match(/(?:^|\n)(?:[●■◆・]\s*)?(?:会\s*場|場\s*所|ところ|集合場所)[：:\s]+([^\n]+)/)?.[1]?.trim() ??
      block.contextText.match(/(?:^|\n)(?:[●■◆・]\s*)?(?:会\s*場|場\s*所|ところ|集合場所)[：:\s]+([^\n]+)/)?.[1]?.trim() ??
      null;
    const addressLine =
      block.text.match(/(?:青森県)?(?:弘前市|黒石市|平川市|つがる市|大鰐町|藤崎町|板柳町|鶴田町|西目屋村)[^\n）)]+/)?.[0]?.trim() ??
      null;

    const loc = await resolveEventLocation({
      rawText: `${venueLine ?? ""} ${addressLine ?? ""} ${block.text.slice(0, 600)}`,
      rawVenueName: venueLine,
      rawAddress: addressLine,
      hintedMunicipality: defaultMunicipalityCode,
      venues: store.venues,
      defaultVenueId: defaultVenueId ?? null,
      enableExternalGeocoding: false,
    });

    if (loc.status === "out_of_area") continue;

    const muniCode = loc.municipalityCode ?? defaultMunicipalityCode;
    const muni = MUNICIPALITY_MAP[muniCode];
    const eventTitle = block.sessionLabel
      ? `${baseTitle}【${block.sessionLabel}】${themeLine ? ` ${themeLine.slice(0, 32)}` : ""}`
      : baseTitle;

    const summaryParts = [
      themeLine ? `テーマ：${themeLine}` : null,
      speakerLine ? `講師：${speakerLine}` : null,
      !themeLine
        ? block.text
            .replace(/\s+/g, " ")
            .replace(/^ここから本文です。\s*/, "")
            .slice(0, 140)
        : null,
    ].filter(Boolean);

    const summary = summaryParts.join(" ／ ").slice(0, 180) || baseTitle;
    const dateKey = parsedDate.startAt.slice(0, 10);
    const stableId = `evt-off-${crypto
      .createHash("sha256")
      .update(`${url}#${dateKey}`)
      .digest("hex")
      .slice(0, 12)}`;

    const startHm = parsedDate.startAt.slice(11, 16);
    const endHm = parsedDate.endAt ? parsedDate.endAt.slice(11, 16) : null;
    const toMonthDay = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
    const scheduleNote =
      parsedDate.datePrecision === "multi_day_range" && parsedDate.endAt
        ? `${toMonthDay(parsedDate.startAt)}〜${toMonthDay(parsedDate.endAt)}（会期中）${
            parsedDate.hasTime ? ` ${startHm}〜${endHm ?? ""}` : "・開催時間は公式ページをご確認ください"
          }`
        : parsedDate.datePrecision === "exact_time"
          ? endHm
            ? `${startHm}〜${endHm}`
            : `${startHm}〜`
          : "開催時間は公式ページをご確認ください";

    const record: EventRecord = {
      id: stableId,
      organizerId: null,
      organizerName: effectiveOrgLabel,
      sourceTrustTier: "official",
      visibilityScope: "open_public",
      title: eventTitle.slice(0, 90),
      summary,
      category: inferCategory(`${title} ${block.text}`),
      tags: [
        ...(isFree ? ["無料"] : []),
        ...(block.sessionLabel ? [block.sessionLabel] : []),
        "自治体実巡回",
      ],
      isFree,
      priceText,
      municipalityCode: muniCode,
      venueId: loc.venueId,
      venueName: loc.venueName ?? venueLine ?? `${muni.name}内会場`,
      rawLocationText: venueLine,
      resolvedAddress: loc.address ?? addressLine ?? `青森県${muni.name}`,
      resolvedLat: loc.latitude ?? muni.centerLat,
      resolvedLng: loc.longitude ?? muni.centerLng,
      // 会場不明時は市町村中心座標を仮置きするため "unresolved" のまま保持（UIで「おおよその位置」と表示）
      locationSource: loc.locationSource,
      scheduleNote,
      firstStartAt: parsedDate.startAt,
      lastEndAt: parsedDate.endAt,
      occurrences: [
        {
          id: `occ-${stableId}`,
          startAt: parsedDate.startAt,
          endAt: parsedDate.endAt,
          isAllDay: parsedDate.datePrecision === "date_only",
          datePrecision: parsedDate.datePrecision,
        },
      ],
      primarySourceUrl: url,
      attributionText: effectiveAttribution,
      sources: [
        {
          sourceType: "official_web",
          sourceRole: "official_primary",
          label: `${title.slice(0, 40) || muni.name}（${muni.name}公式）`,
          url,
          publishedAt: new Date().toISOString(),
        },
      ],
      eventStatus: detectEventStatus(`${title}\n${block.text}`),
      extractionConfidence: loc.venueId ? 0.94 : 0.84,
      reviewReasons: [],
      possibleDuplicateOf: null,
      publishStatus: "published",
      createdAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
      missedCrawlCount: 0,
      autoHiddenReason: null,
    };

    const existingIdx = store.events.findIndex((e) => e.id === stableId);
    if (existingIdx >= 0) {
      // 再巡回では公式ページ由来の「内容」だけを更新し、管理者のモデレーション判断
      // （アーカイブ・限定除外・要確認・重複判定）と初回登録日時は保持する。
      // 以前はレコードを丸ごと置換して publishStatus を published に戻していたため、
      // 管理者が非公開にしたイベントが次回巡回（6時間後）で復活していた。
      // ただし「公式ページから消えた」ことでシステムが自動非公開にしたものは、再掲載を確認したら公開へ戻す。
      const existing = store.events[existingIdx];
      const restoreFromAutoHide = existing.autoHiddenReason === "source_missing";
      store.events[existingIdx] = {
        ...record,
        publishStatus: restoreFromAutoHide ? "published" : existing.publishStatus,
        visibilityScope: existing.visibilityScope,
        reviewReasons: restoreFromAutoHide
          ? existing.reviewReasons.filter((r) => r !== SOURCE_MISSING_REASON)
          : existing.reviewReasons,
        possibleDuplicateOf: existing.possibleDuplicateOf,
        createdAt: existing.createdAt,
      };
    } else {
      store.events.unshift(record);
    }
    upsertedIds.push(stableId);
  }

  // ページは取得できたのに、以前このURLから登録した今後の日程が見つからない
  // （掲載取り下げ・日付変更・延期で別日程に変わった等）→ 1回目は要確認、2回連続でアーカイブ
  markMissingFromSource(store, url, new Set(upsertedIds), "missing");

  return {
    municipalityCode: defaultMunicipalityCode,
    url,
    pageTitle: title,
    contentHash,
    extractedCount: upsertedIds.length,
    upsertedIds,
    skippedReason:
      upsertedIds.length === 0
        ? `対象期間（過去${lookbackDays}日〜先${lookaheadDays}日）内の開催日なし`
        : undefined,
  };
}

/** 前回までに巡回で登録した今後の日程のうち、今回インデックスから辿れなかったページを再訪する上限 */
const REVISIT_KNOWN_PAGES_PER_MUNICIPALITY = 2;

/**
 * インデックスから消えたページ（＝取り下げの可能性）を再訪対象として選ぶ。
 * 最後に確認した日時が古いものから。
 */
function pickKnownPagesToRevisit(
  store: RuntimeStoreData,
  config: MunicipalCrawlConfig,
  alreadyQueued: Set<string>
): string[] {
  const nowMs = Date.now();
  const lastSeenByUrl = new Map<string, number>();
  for (const ev of store.events) {
    if (!isCrawlerManagedEvent(ev) || !ev.primarySourceUrl) continue;
    if (ev.publishStatus !== "published" && ev.publishStatus !== "needs_review") continue;
    if (new Date(ev.lastEndAt ?? ev.firstStartAt).getTime() < nowMs) continue;
    let host: string;
    try {
      host = new URL(ev.primarySourceUrl).hostname;
    } catch {
      continue;
    }
    if (!config.allowedHosts.includes(host) || alreadyQueued.has(ev.primarySourceUrl)) continue;
    const seenMs = ev.lastSeenAt ? new Date(ev.lastSeenAt).getTime() : 0;
    const prev = lastSeenByUrl.get(ev.primarySourceUrl);
    lastSeenByUrl.set(ev.primarySourceUrl, prev === undefined ? seenMs : Math.min(prev, seenMs));
  }
  return Array.from(lastSeenByUrl.entries())
    .sort((a, b) => a[1] - b[1])
    .slice(0, REVISIT_KNOWN_PAGES_PER_MUNICIPALITY)
    .map(([url]) => url);
}

/** 1自治体の公式インデックスURL群からイベント詳細ページを発見し実巡回する */
export async function crawlMunicipalityOfficial(params: {
  config: MunicipalCrawlConfig;
  store: RuntimeStoreData;
  maxPagesOverride?: number;
  /** 巡回全体の締め切り（epoch ms）。超えたら新規リクエストを開始せず打ち切る */
  deadlineAt?: number;
}): Promise<{
  pagesVisited: number;
  eventsUpserted: number;
  errors: number;
  timedOut: boolean;
  results: OfficialCrawlPageResult[];
}> {
  const { config, store, deadlineAt } = params;
  const maxPages = params.maxPagesOverride ?? config.maxPages;

  const discovered = new Map<string, string>();
  let errors = 0;
  let timedOut = false;

  for (const indexUrl of config.indexUrls) {
    if (!hasCrawlBudget(deadlineAt)) {
      timedOut = true;
      break;
    }
    try {
      const { html } = await fetchHtml(indexUrl, { deadlineAt });
      // href はダブル／シングルクォート・クォートなしのいずれにも対応
      const linkRegex = /<a\s+[^>]*?href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
      let match: RegExpExecArray | null;
      while ((match = linkRegex.exec(html)) !== null) {
        let href = decodeHtmlEntities((match[1] ?? match[2] ?? match[3] ?? "").trim());
        if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) {
          continue;
        }
        // 板柳町など CMS の javascript:JumpToDetails('4587') 形式を実URLへ変換
        const itayanagiJump = href.match(/^javascript:JumpToDetails\(['"]?(\d+)['"]?\)/i);
        if (itayanagiJump && indexUrl.includes("town.itayanagi.aomori.jp")) {
          href = `/info/info-details.php?id=${itayanagiJump[1]}`;
        } else if (href.toLowerCase().startsWith("javascript:")) {
          continue;
        }
        if (/\.(pdf|jpg|jpeg|png|gif|webp|zip|xlsx?|docx?)$/i.test(href)) continue;

        // ヒロロはショップ販促記事（snews/hnews）を除外しイベント詳細のみ巡回
        if (indexUrl.includes("hiroro.co.jp") && !/event_details\.html\?id=/i.test(href)) {
          continue;
        }

        const linkText = decodeHtmlEntities(match[4].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
        if (!linkText || linkText.length < 4) continue;
        if (ADMIN_NOISE_EXCLUDE.test(linkText)) continue;

        const looksLikeEventLink =
          EVENT_TITLE_INCLUDE.test(linkText) ||
          /\/event\/[^/]+|event_details\.html\?id=|event[_-]|info-details\.php\?id=|\/archives\/\d+|\d{4,}\.html/i.test(href);
        if (!looksLikeEventLink) continue;

        try {
          const absUrl = new URL(href, indexUrl).toString();
          const parsedUrl = new URL(absUrl);
          if (!config.allowedHosts.includes(parsedUrl.hostname)) continue;
          if (config.indexUrls.includes(absUrl)) continue;
          if (!discovered.has(absUrl)) {
            discovered.set(absUrl, linkText);
          }
        } catch {
          // skip invalid URL
        }
      }
    } catch (err) {
      if (err instanceof CrawlDeadlineError) {
        timedOut = true;
        break;
      }
      errors++;
    }
  }

  const urls = Array.from(discovered.keys()).slice(0, maxPages);
  if (urls.length === 0 && config.allowDirectIndexExtraction && config.indexUrls[0]) {
    urls.push(config.indexUrls[0]);
  }
  // インデックスから辿れなくなった既知ページも再訪し、取り下げ（404・日程消失）を検知する
  const revisitUrls = pickKnownPagesToRevisit(store, config, new Set(urls));
  const queue = [...urls, ...revisitUrls];

  const results: OfficialCrawlPageResult[] = [];
  let eventsUpserted = 0;

  for (const pageUrl of queue) {
    if (timedOut || !hasCrawlBudget(deadlineAt)) {
      timedOut = true;
      break;
    }
    try {
      const pageRes = await crawlSingleOfficialPage({
        url: pageUrl,
        store,
        defaultMunicipalityCode: config.municipalityCode,
        organizerLabel: config.organizerLabel,
        attributionText: config.attributionText,
        defaultVenueId: config.defaultVenueId,
        allowedHosts: config.allowedHosts,
        deadlineAt,
        lookbackDays: 2,
        lookaheadDays: 90,
      });
      results.push(pageRes);
      eventsUpserted += pageRes.extractedCount;
    } catch (err) {
      if (err instanceof CrawlDeadlineError) {
        timedOut = true;
        break;
      }
      let skippedReason = `取得エラー: ${(err as Error).message}`;
      if (err instanceof HttpStatusError && (err.status === 404 || err.status === 410)) {
        // ページ削除＝掲載取り下げ。今後の日程を即アーカイブ（エラー扱いにはしない）
        const archived = markMissingFromSource(store, pageUrl, new Set(), "gone");
        skippedReason = `ページ削除（HTTP ${err.status}）→ 今後の日程 ${archived}件をアーカイブ`;
      } else {
        errors++;
      }
      results.push({
        municipalityCode: config.municipalityCode,
        url: pageUrl,
        pageTitle: discovered.get(pageUrl) ?? pageUrl,
        contentHash: "",
        extractedCount: 0,
        upsertedIds: [],
        skippedReason,
      });
    }
  }

  const srcRecord = store.officialSources.find((s) => s.id === config.sourceId);
  if (srcRecord && results.length > 0) {
    srcRecord.lastFetchedAt = new Date().toISOString();
    srcRecord.consecutiveErrors = errors > 0 && eventsUpserted === 0 ? srcRecord.consecutiveErrors + 1 : 0;
  }

  return {
    pagesVisited: results.length,
    eventsUpserted,
    errors,
    timedOut,
    results,
  };
}

/** 弘前市単独（後方互換） */
export async function crawlHirosakiCityOfficial(params: {
  store: RuntimeStoreData;
  maxPages?: number;
  deadlineAt?: number;
}): Promise<OfficialCrawlSummary> {
  return crawlWideAreaOfficial({
    store: params.store,
    municipalities: ["hirosaki"],
    maxPagesPerMunicipality: params.maxPages,
    deadlineAt: params.deadlineAt,
  });
}

/**
 * 全9市町村（または指定自治体群）の公的サイトを並列数制御付きで実巡回する。
 *
 * サーバーレス関数の実行上限（Vercel maxDuration）内で必ず戻るよう、deadlineAt を過ぎたら
 * 新規リクエストを開始せず、それまでの結果を返す。前回巡回が古い自治体から順に処理するため、
 * 1回で回り切れなくても次回以降に残りが巡回される（自然なローテーション）。
 */
export async function crawlWideAreaOfficial(params: {
  store: RuntimeStoreData;
  municipalities?: MunicipalityCode[];
  maxPagesPerMunicipality?: number;
  deadlineAt?: number;
}): Promise<OfficialCrawlSummary> {
  const { store, municipalities, maxPagesPerMunicipality, deadlineAt } = params;
  const lastFetchedMs = (config: MunicipalCrawlConfig) => {
    const src = store.officialSources.find((s) => s.id === config.sourceId);
    return src?.lastFetchedAt ? new Date(src.lastFetchedAt).getTime() : 0;
  };
  const targets = (
    municipalities && municipalities.length > 0
      ? MUNICIPAL_CRAWL_CONFIGS.filter((c) => municipalities.includes(c.municipalityCode))
      : MUNICIPAL_CRAWL_CONFIGS
  )
    .slice()
    .sort((a, b) => lastFetchedMs(a) - lastFetchedMs(b));

  const perMunicipality: OfficialCrawlSummary["perMunicipality"] = {};
  const allResults: OfficialCrawlPageResult[] = [];
  const crawled: MunicipalityCode[] = [];
  const skipped: MunicipalityCode[] = [];
  let totalPages = 0;
  let totalUpserted = 0;
  let timedOut = false;

  // 3自治体ずつ並列実行（各サイトドメインが異なるため相手サーバーへの負荷は1並列のまま）
  const chunkSize = 3;
  for (let i = 0; i < targets.length; i += chunkSize) {
    const chunk = targets.slice(i, i + chunkSize);
    if (!hasCrawlBudget(deadlineAt)) {
      timedOut = true;
      skipped.push(...targets.slice(i).map((t) => t.municipalityCode));
      break;
    }
    const chunkOutputs = await Promise.all(
      chunk.map((config) =>
        crawlMunicipalityOfficial({
          config,
          store,
          maxPagesOverride: maxPagesPerMunicipality,
          deadlineAt,
        }).then((out) => ({ config, out }))
      )
    );
    for (const { config, out } of chunkOutputs) {
      perMunicipality[config.municipalityCode] = {
        pagesVisited: out.pagesVisited,
        eventsUpserted: out.eventsUpserted,
        errors: out.errors,
      };
      if (out.pagesVisited > 0) crawled.push(config.municipalityCode);
      else skipped.push(config.municipalityCode);
      if (out.timedOut) timedOut = true;
      totalPages += out.pagesVisited;
      totalUpserted += out.eventsUpserted;
      allResults.push(...out.results);
    }
  }

  return {
    municipalitiesCrawled: crawled,
    municipalitiesSkipped: skipped,
    timedOut,
    pagesVisited: totalPages,
    eventsUpserted: totalUpserted,
    perMunicipality,
    results: allResults,
  };
}
