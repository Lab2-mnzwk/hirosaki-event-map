import crypto from "node:crypto";
import type {
  EventCategory,
  EventRecord,
  MunicipalityCode,
  RuntimeStoreData,
} from "@/types/domain";
import { SCHEDULE_SOURCES, type ScheduleKey } from "@/data/official-sources";
import { detailTableDates, enrichAomoriTourismDetailHtml, enrichScheduleListingFromDetailHtml, parseSchedule, scheduleLinks, scheduleForUrl, type OfficialListing } from "./official-schedules";
import { addDaysToKey, getJstKeyFromIso } from "@/lib/date-utils";
import { MUNICIPALITY_MAP } from "@/data/municipalities";
import { detectEventStatus, detectIsFree, parseOfficialDates, type ParsedJapaneseDate } from "@/lib/pipeline/extractor";
import { resolveEventLocation } from "@/lib/pipeline/location";

const USER_AGENT =
  "HirosakiEventMapBot/0.2 (+https://github.com/Lab2-mnzwk/hirosaki-event-map; polite wide-area municipal crawler)";

/** 市民イベント候補キーワード */
const EVENT_TITLE_INCLUDE =
  /参加者募集|募集|開催|イベント|講座|体験|まつり|祭り|フェア|ぷらっと|トーク|展示|マルシェ|教室|ツアー|コンサート|ワークショップ|出初式|企画展|ライトアップ|ウォーク|フェスタ|フェスティバル|収穫|感謝祭|イルミネーション|ライブ|演奏|観覧|特別展|映画|こども食堂|子ども食堂|抽選会|マーケット|クリスマス|新春|講習会|トークショー|オープニング|灯ろう|灯篭|マッコ市|おはなし会|カルタ|寺子屋|雪と子ども|こぎん展|目屋豆腐|サンタ列車|アメリカンフラワー|糸掛け|パステルアート|傾聴講座|新年互礼会|移住者交流会|移住ツアー|科学教室|餅つき|講演会|アートBOX|収蔵品|クラフト|冬至|雪まつり|スキー|スケート/;

/** 行政事務・注意喚起ノイズ除外キーワード */
const ADMIN_NOISE_EXCLUDE =
  /審議会|委員会会議|パブリックコメント|会計年度任用職員|職員(の)?募集|職員採用|採用試験|入札|プロポーザル|意見募集|指定管理者|公売|指名競争|競争入札|受診者募集|検診|健診|詐欺|フィッシング|雪置き場|トイレ.{0,10}(?:閉鎖|使用可能|改修)|商品券.{0,8}参加店|行政相談日|冬季営業時間|休館のお知らせ|年末年始の業務|除雪|水道管|凍結|計画（案）|結果発表|行旅死亡人|給付金|支援金|保育所.*入所|入居者.*募集|テナント募集|絵師を募集|出店者募集|協力店を募集|排雪列車|計画運休|有料広告|広告掲載募集|議会の日程|協賛のお願い|二十歳の成人式|二十歳の集い|オードブル|男女共同参画\s*イベント情報|販売日のお知らせ|農業者向け|県内在住者は対象外|青森県外在住者|地域計画.*座談会|無事終了|開催されていた/;

export interface MunicipalCrawlConfig {
  municipalityCode: MunicipalityCode;
  sourceId: string;
  organizerLabel: string;
  attributionText: string;
  indexUrls: string[];
  allowedHosts: string[];
  defaultVenueId?: string;
  maxPages: number;
  scheduleKey?: ScheduleKey;
  allowDirectIndexExtraction?: boolean;
}

export const MUNICIPAL_CRAWL_CONFIGS: MunicipalCrawlConfig[] = [
  ...SCHEDULE_SOURCES.map((s): MunicipalCrawlConfig => ({
    sourceId: s.id, scheduleKey: s.parserKey, municipalityCode: s.municipalityCode ?? "hirosaki",
    organizerLabel: s.name, attributionText: "出典：" + s.name,
    indexUrls: [s.sourceUrl], allowedHosts: [new URL(s.sourceUrl).hostname], maxPages: 5,
  })),
  {
    municipalityCode: "hirosaki",
    sourceId: "os-hirosaki-city",
    organizerLabel: "弘前市・主要拠点公式",
    attributionText: "出典：弘前市・ヒロロ・弘前観光コンベンション協会",
    indexUrls: [
      "https://www.hiroro.co.jp/",
      "https://www.city.hirosaki.aomori.jp/oshirase/",
      "https://www.hirosaki-kanko.or.jp/cat_index.html?sbt=CAT002",
      "https://www.city.hirosaki.aomori.jp/kurashi/event/index.html",
      "https://www.city.hirosaki.aomori.jp/hakubutsukan/",
      "https://www.city.hirosaki.aomori.jp/hakubutsukan/hakubutsukan_ivent.html",
    ],
    allowedHosts: [
      "www.city.hirosaki.aomori.jp",
      "www.hiroro.co.jp",
      "www.hirosaki-kanko.or.jp",
    ],
    maxPages: 22,
  },
  {
    municipalityCode: "kuroishi",
    sourceId: "os-kuroishi",
    organizerLabel: "黒石市・黒石観光協会・松の湯交流館",
    attributionText: "出典：黒石市・黒石観光協会・松の湯交流館",
    indexUrls: [
      "https://www.kuroishi-matsunoyu.jp/category/info/",
      "https://www.kuroishi-matsunoyu.jp/sightseeing/event.html",
      "https://www.city.kuroishi.aomori.jp/",
      "https://kuroishi.or.jp/archives/category/news",
      "https://kuroishi.or.jp/event/winter",
      "https://kuroishi.or.jp/",
    ],
    allowedHosts: ["kuroishi.or.jp", "www.kuroishi-matsunoyu.jp", "www.city.kuroishi.aomori.jp"],
    maxPages: 12,
  },
  {
    municipalityCode: "hirakawa",
    sourceId: "os-hirakawa",
    organizerLabel: "平川市・平川市観光協会",
    attributionText: "出典：平川市・平川市観光協会",
    indexUrls: [
      "https://www.city.hirakawa.lg.jp/",
      "https://hirakawa-kankou.com/event/",
      "https://hirakawa-kankou.com/",
    ],
    allowedHosts: ["www.city.hirakawa.lg.jp", "hirakawa-kankou.com"],
    maxPages: 14,
  },
  {
    municipalityCode: "owani",
    sourceId: "os-owani",
    organizerLabel: "大鰐温泉観光協会・弘南鉄道・鰐come",
    attributionText: "出典：大鰐温泉観光協会・弘南鉄道・鰐come",
    indexUrls: [
      "https://konantetsudo.jp/",
      "https://konantetsudo.jp/category/event-train/",
      "https://owanionsen-kanko.net/news",
      "https://www.wanicome.com/",
    ],
    allowedHosts: ["konantetsudo.jp", "owanionsen-kanko.net", "www.wanicome.com", "wanicome.com"],
    defaultVenueId: "v-wanicome",
    maxPages: 12,
    allowDirectIndexExtraction: true,
  },
  {
    municipalityCode: "fujisaki",
    sourceId: "os-fujisaki",
    organizerLabel: "ふじさき観光・藤崎町",
    attributionText: "出典：ふじさき観光（藤崎町）・藤崎町公式サイト",
    indexUrls: [
      "https://www.fujisaki-kanko.jp/",
      "https://www.town.fujisaki.lg.jp/news/index.cfm/list.1.html",
      "https://www.town.fujisaki.lg.jp/index.cfm/1,html",
    ],
    allowedHosts: ["www.fujisaki-kanko.jp", "www.town.fujisaki.lg.jp"],
    maxPages: 8,
  },
  {
    municipalityCode: "itayanagi",
    sourceId: "os-itayanagi",
    organizerLabel: "板柳町公式",
    attributionText: "出典：板柳町公式サイト",
    indexUrls: ["https://www.town.itayanagi.aomori.jp/info/index.php"],
    allowedHosts: ["www.town.itayanagi.aomori.jp"],
    maxPages: 8,
  },
  {
    municipalityCode: "tsuruta",
    sourceId: "os-tsuruta",
    organizerLabel: "鶴田町公式・メデタイ・ツルタ・道の駅つるた",
    attributionText: "出典：鶴田町公式サイト・メデタイ・ツルタ・道の駅つるた",
    indexUrls: [
      "https://www.town.tsuruta.lg.jp/",
      "https://www.town.tsuruta.lg.jp/archive_event.html",
      "https://www.medetai-tsuruta.jp/category/news/event",
      "https://www.medetai-tsuruta.jp/category/news/",
      "https://www.tsurunosato-aruja.com/",
    ],
    allowedHosts: ["www.town.tsuruta.lg.jp", "www.medetai-tsuruta.jp", "www.tsurunosato-aruja.com"],
    maxPages: 8,
  },
  {
    municipalityCode: "tsugaru",
    sourceId: "os-tsugaru",
    organizerLabel: "つがる市公式・つがる市立図書館",
    attributionText: "出典：つがる市公式サイト・つがる市立図書館",
    indexUrls: [
      "https://tsugaru-city-lib.sakura.ne.jp/",
      "https://www.city.tsugaru.aomori.jp/calendar.html",
      "https://www.city.tsugaru.aomori.jp/",
    ],
    allowedHosts: ["tsugaru-city-lib.sakura.ne.jp", "www.city.tsugaru.aomori.jp"],
    maxPages: 6,
  },
  {
    municipalityCode: "nishimeya",
    sourceId: "os-nishimeya-vc",
    organizerLabel: "西目屋村・道の駅津軽白神・白神山地ビジターセンター",
    attributionText: "出典：西目屋村・道の駅津軽白神・白神山地ビジターセンター",
    indexUrls: [
      "https://www.tsugaru-shirakami.com/",
      "https://www.shirakami-visitor.jp/event.html",
      "https://www.nishimeya.jp/",
    ],
    allowedHosts: ["www.tsugaru-shirakami.com", "www.shirakami-visitor.jp", "www.nishimeya.jp"],
    maxPages: 10,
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
  const schedule = scheduleForUrl(rawUrl);
  return MUNICIPAL_CRAWL_CONFIGS.find(c => schedule ? c.sourceId === schedule.id :
    !c.scheduleKey && c.allowedHosts.includes(parsed.hostname)) ?? null;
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
    .replace(/&times;/gi, "×")
    .replace(/&#8211;|&ndash;/gi, "–");
}

function htmlToStructuredText(html: string): { title: string; bodyText: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const heading = /新着情報.*板柳町|お知らせタイトル.*ヒロロスクエア/.test(titleMatch?.[1] ?? "")
    ? (html.match(/<h[12][^>]*>([^<]{3,120})<\/h[12]>/i)?.[1] ?? html.match(/<h3[^>]*>([^<]{3,120})<\/h3>/i)?.[1])
    : undefined;
  const rawTitle = decodeHtmlEntities(heading ?? titleMatch?.[1] ?? "")
    .replace(/^青森県鶴田町\s*[｜|]\s*/, "")
    .replace(/\s*[-–｜|\/／]\s*(イベント｜ヒロロ|弘前市|(?:一般社団法人)?黒石観光協会|黒石市|松の湯交流館|平川市観光協会|平川市|大鰐温泉観光協会|弘南鉄道(?:株式会社)?|つがる市立図書館|つがる市|板柳町|青森県鶴田町|鶴田町|メデタイ・ツルタ|西目屋村|道の駅「津軽白神」.*|白神山地ビジターセンター|青森県藤崎町.*|おしらせ).*$/, "")
    .replace(/\s*[｜|]\s*おしらせ$/, "")
    .replace(/\s+/g, " ")
    .trim();

  const withoutChrome = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<(header|nav|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, "");

  const bodyStartIdx = withoutChrome.search(/ここから本文です|class=["'][^"']*entry-content|<main\b|<article\b/i);
  const footerIdx = withoutChrome.search(/このページに関するお問い合わせ|問い合わせ先|ページの先頭へ戻る|<\/main>/i);
  const sliced =
    bodyStartIdx >= 0
      ? withoutChrome.slice(bodyStartIdx, footerIdx > bodyStartIdx ? footerIdx : undefined)
      : withoutChrome;

  const cleaned = decodeHtmlEntities(
    sliced
      .replace(/<(?:br|\/p|\/div|\/h[1-6]|\/li|\/tr|\/dd|\/dt)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

  const exhibit = /美術館\s*展覧会$/.test(rawTitle) && html.match(/<b>([^<\n]{3,60}展)<\/b>/)?.[1];
  return { title: exhibit || rawTitle.replace(/\s+ふじさんぽ$/, ""), bodyText: cleaned.split(/イベント情報\s*\/\s*ヒロロ/)[0] };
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
    .replace(/^【(?:参加者募集中?|開催決定！？?|コラボ開催決定！？?|対象：[^】]+|お知らせ|ハンドメイドイベント)】\s*/g, "")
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
  const cutoffMs = kind === "gone" ? Date.now() - 7 * 86_400_000 : Date.now();
  let affected = 0;
  for (const ev of store.events) {
    if (!isCrawlerManagedEvent(ev) || ev.primarySourceUrl !== url || seenIds.has(ev.id)) continue;
    if (ev.publishStatus === "archived" || ev.publishStatus === "excluded_private") continue;
    if (new Date(ev.lastEndAt ?? ev.firstStartAt).getTime() < cutoffMs) continue;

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

function detailListings(title: string, body: string, html: string, municipality: MunicipalityCode, ref: string): OfficialListing[] {
  const active = body.split(/過去の開催回|これまでの開催|終了した回|終了したイベント|昨年度の内容/)[0];
  const normalizedActive = active.normalize("NFKC");

  // 大鰐温泉観光協会の月間案内：スキー営業延期でもオープニングセレモニーは予定通り開催
  if (municipality === "owani" && /大鰐温泉スキー場OPEN/.test(normalizedActive) && /オープニングセレモニーは予定どおり開催/.test(normalizedActive)) {
    const skiBlock = normalizedActive.slice(normalizedActive.indexOf("大鰐温泉スキー場OPEN"));
    const dayMatch = skiBlock.match(/(20\d{2}年\d{1,2}月\d{1,2}日)/);
    if (dayMatch) {
      const dates = parseOfficialDates(`${dayMatch[1]} 8:30〜11:30`, ref);
      return [{
        title: "大鰐温泉スキー場 オープニングセレモニー",
        text: "ゲレンデ滑走開始は積雪不足のため順延ですが、オープニングセレモニーは予定どおり開催されます（8:30〜お子様先着100名お菓子プレゼント、10:00〜開会式、10:30〜鼓隊演奏・よさこい演舞 ※リフト無料開放は取りやめ）。",
        municipality: "owani",
        venue: "大鰐温泉スキー場",
        dates,
      }];
    }
  }

  const sessions = active.split(/(?=【第[0-9０-９]+回】)/g).filter(s => /^【第[0-9０-９]+回】/.test(s));
  const numbered = normalizedActive.split("\n").filter(line => /^[・●\s]*第\d+回\s+(?:20\d\d|令和\d+)年\d+月\d+日/.test(line));
  // 段落ごとに「第1回 ... 日時 ...」「第2回 ... 日時 ...」が並ぶ複数回講座（例：平川市 高血糖改善塾）
  const multiRoundBlocks =
    !sessions.length && numbered.length <= 1
      ? normalizedActive.split(/(?=(?:^|\n)第[1-9]\d*回(?:\s|「|：|:|$))/g).filter(b => /^第[1-9]\d*回/.test(b.trim()) && /日時|開催日/.test(b))
      : [];
  const dates = sessions.length
    ? undefined
    : numbered.length > 1
      ? numbered.flatMap(line => parseOfficialDates(line, ref))
      : multiRoundBlocks.length > 1
        ? multiRoundBlocks.flatMap(block => parseOfficialDates(block, ref))
        : detailTableDates(html, ref);
  const restrictedAudience =
    /対\s*象[：:\s]+[^\n]*(?:歳以上|歳以下|移住者|限定|市内|町内|小学生|幼児|中高生|血糖|糖尿病)|市内の(?:幼児|小学生|小中学生|中学生|住民)|町内の(?:幼児|小学生|住民)|会費\s*[：:\s]*[5-9],\d{3}円|新年互礼会/.test(normalizedActive);
  const review = numbered.length > 1 && /開催場所\s*・第/.test(active)
    ? "回ごとに会場を確認"
    : restrictedAudience
      ? "参加対象・申込条件を確認"
      : undefined;
  const venue = (s: string) => s.match(/(?:^|\n)[●○■◆・【\s]*(?:会\s*場|場\s*所|ところ|集合場所)[】：:\s]+([^\n]+)/)?.[1]?.trim();
  const baseListings: OfficialListing[] = (sessions.length ? sessions : [active]).map(text => {
    const session = text.match(/^【(第[0-9０-９]+回)】/)?.[1]?.normalize("NFKC");
    const theme = text.match(/(?:^|\n)[●■◆・\s]*テーマ[：:\s]+([^\n]+)/)?.[1]?.trim();
    return {
      title: cleanEventTitle(title) + (session ? "【" + session + "】" + (theme ? " " + theme.slice(0, 32) : "") : ""),
      text, session, municipality, venue: venue(text) ?? venue(active), review, dates: dates ?? parseOfficialDates(text, ref),
    };
  });

  // 道の駅津軽白神「こぎん展」ページ内の関連ワークショップ・ツアーも併せて抽出
  if (municipality === "nishimeya" && /こぎん刺しワークショップ/.test(normalizedActive)) {
    const wsBlock = normalizedActive.slice(normalizedActive.indexOf("こぎん刺しワークショップ"));
    const yearMatch = wsBlock.match(/(20\d{2})年/);
    const wsYear = yearMatch ? Number(yearMatch[1]) : 2027;
    const wsDates: ParsedJapaneseDate[] = [];
    for (const m of wsBlock.matchAll(/(\d{1,2})月\s*[…\.・:：]+([\s\S]*?)(?=\d{1,2}月\s*[…\.・:：]|・|\n|$)/g)) {
      const month = Number(m[1]);
      for (const dm of m[2].matchAll(/(\d{1,2})日/g)) {
        const day = Number(dm[1]);
        wsDates.push(...parseOfficialDates(`${wsYear}年${month}月${day}日 10:00〜15:00`, ref));
      }
    }
    if (wsDates.length > 0) {
      baseListings.push({
        title: "佐藤陽子こぎん展示館 こぎん刺しワークショップ",
        text: "道の駅津軽白神2Fスペースにて予約不要で参加できるこぎん刺しワークショップ（10:00〜15:00）。",
        municipality: "nishimeya",
        venue: "道の駅津軽白神（ビーチにしめや）",
        session: "ws",
        dates: wsDates,
      });
    }
    const tourMatch = normalizedActive.match(/なるほど[！!]西こぎんツアー[^\n]*(20\d{2}年\d{1,2}月\d{1,2}日[^お\n]{0,30})/);
    if (tourMatch) {
      const tourDates = parseOfficialDates(tourMatch[1], ref);
      if (tourDates.length > 0) {
        baseListings.push({
          title: "なるほど！西こぎんツアー",
          text: "kogin.net 山端家昌とめぐる西目屋村のこぎんツアー（申込先：津軽白神ツアー）。",
          municipality: "nishimeya",
          venue: "道の駅津軽白神（ビーチにしめや）",
          session: "tour",
          dates: tourDates,
        });
      }
    }
  }

  return baseListings;
}

function eventId(key: string) {
  return "evt-off-" + crypto.createHash("sha256").update(key).digest("hex").slice(0, 12);
}

function listingTitleKey(s: string) {
  return s.normalize("NFKC").toLowerCase().replace(/[\s「」『』’'・]/g, "");
}

// 県と各施設の表記ゆれは転載判定にのみ使い、同じ一覧の回次はIDに残す。
function titleKey(s: string) {
  return listingTitleKey(s)
    .replace(/^【(?:ハンドメイドイベント|要予約|要申込|\d+\/\d+\([^)]+\)開催)】/g, "")
    .replace(/^20\d{2}(?:[-〜~]20\d{2})?/, "")
    .replace(/^弘南鉄道大鰐線/, "")
    .replace(/^つがる市立図書館(?:学習講座)?/, "")
    .replace(/【(?:R\d+年|20\d\d年|\d+月)[^】]*】$/i, "")
    .replace(/\d{1,2}\/\d{1,2}[〜~]\d{1,2}\/\d{1,2}$/, "")
    .replace(/^(?:第\d+回|令和\d+年度)/, "")
    .replace(/(?:を開催します|開催のお知らせ|参加者募集のお知らせ|開催について|プロムナード|×平川夜市|運行)$/, "");
}

function displayTime(date: ParsedJapaneseDate) {
  const start = date.startAt!;
  const md = (iso: string) => Number(iso.slice(5, 7)) + "/" + Number(iso.slice(8, 10));
  const range = date.datePrecision === "multi_day_range" && date.endAt;
  const time = date.hasTime ? start.slice(11, 16) + "〜" + (date.endAt?.slice(11, 16) ?? "") : "時間は公式ページをご確認ください";
  return range ? md(start) + "〜" + md(range) + "（会期） " + time : time;
}

function buildOccurrences(id: string, dates: ParsedJapaneseDate[]): EventRecord["occurrences"] {
  return dates.map(d => ({
    id: "occ-" + id + "-" + d.startAt!.slice(0, 16).replace(/\D/g, ""),
    startAt: d.startAt!, endAt: d.endAt, isAllDay: !d.hasTime, datePrecision: d.datePrecision,
  }));
}

function scheduleLabel(dates: ParsedJapaneseDate[]) {
  if (dates.length === 1) return displayTime(dates[0]);
  return dates.slice(0, 5).map(d =>
    d.startAt!.slice(5, 10).replace("-", "/") + " " + displayTime(d)).join("、") + (dates.length > 5 ? " ほか" : "");
}

export async function crawlSingleOfficialPage(params: {
  url: string;
  store: RuntimeStoreData;
  defaultMunicipalityCode?: MunicipalityCode;
  organizerLabel?: string;
  attributionText?: string;
  defaultVenueId?: string;
  lookbackDays?: number;
  lookaheadDays?: number;
  allowedHosts?: string[];
  deadlineAt?: number;
  html?: string;
  municipalities?: MunicipalityCode[];
}): Promise<OfficialCrawlPageResult> {
  const { url, store, defaultMunicipalityCode = "hirosaki", lookbackDays = 2, lookaheadDays = 90 } = params;
  const schedule = scheduleForUrl(url);
  const html = params.html ?? (await fetchHtml(url, params)).html;
  const contentHash = crypto.createHash("sha256").update(html).digest("hex").slice(0, 16);
  const { title, bodyText } = htmlToStructuredText(html);
  const result: OfficialCrawlPageResult = {
    municipalityCode: defaultMunicipalityCode, url, pageTitle: title, contentHash, extractedCount: 0, upsertedIds: [],
  };
  if (!schedule && /(?:平成|昭和)\d+年度?/.test(bodyText.normalize("NFKC")) && /※終了しました/.test(bodyText)) {
    markMissingFromSource(store, url, new Set(), "gone");
    return { ...result, skippedReason: "過年度の終了済み案内" };
  }
  if (
    ADMIN_NOISE_EXCLUDE.test(title) ||
    (!schedule && /雪置き場|トイレ.{0,10}(?:閉鎖|使用可能|改修)|販売日のお知らせ|県内在住者は対象外|青森県外在住者|農業者向け/.test(bodyText.slice(0, 2200))) ||
    (/^(?:イベント|イベント情報|イベント・祭り|イベント・行事|お知らせ|新着情報|イベントカレンダー|弘前市立中央公民館)$/.test(title) && !schedule) ||
    /今季の更新は終了しました|結氷状況/.test(title + bodyText.slice(0, 160))
  ) {
    markMissingFromSource(store, url, new Set(), "gone");
    return { ...result, skippedReason: "行政事務・状況報告等のため除外" };
  }

  const ref = new Date().toISOString();
  const today = getJstKeyFromIso(ref);
  const from = addDaysToKey(today, -lookbackDays);
  const to = addDaysToKey(today, lookaheadDays);
  const useSchedule = schedule && (schedule.parserKey !== "bunka" || /催し物案内/.test(title));
  let items = useSchedule ? parseSchedule(schedule.parserKey, url, html, ref)
    : detailListings(title, bodyText, html, defaultMunicipalityCode, ref);

  // イオンモールつがる柏・れんが倉庫美術館・Amazing AOMORI は詳細ページから実時刻・正確エリア・会場を補完（ライブ取得時のみ）
  if (
    Boolean(params.allowedHosts?.length) &&
    useSchedule &&
    (schedule.parserKey === "aeon_tsugaru" ||
      schedule.parserKey === "moca" ||
      schedule.parserKey === "aomori_tourism")
  ) {
    const enriched: OfficialListing[] = [];
    const maxDetailFetches = schedule.parserKey === "aomori_tourism" ? 8 : 14;
    let detailFetches = 0;
    for (const item of items) {
      const inRange = item.dates.some(d => d.startAt && d.startAt.slice(0, 10) <= to && (d.endAt ?? d.startAt).slice(0, 10) >= from);
      const needsDetail =
        schedule.parserKey === "aomori_tourism" || item.dates.every(d => !d.hasTime);
      if (
        inRange &&
        item.detailUrl &&
        needsDetail &&
        detailFetches < maxDetailFetches &&
        hasCrawlBudget(params.deadlineAt)
      ) {
        try {
          detailFetches++;
          const detailPage = await fetchHtml(item.detailUrl, {
            deadlineAt: params.deadlineAt,
            allowedHosts: params.allowedHosts,
          });
          if (schedule.parserKey === "aomori_tourism") {
            const detailed = enrichAomoriTourismDetailHtml(detailPage.html, item, ref);
            if (detailed) enriched.push(detailed);
          } else {
            enriched.push(enrichScheduleListingFromDetailHtml(detailPage.html, item, ref));
          }
          continue;
        } catch (err) {
          if (err instanceof CrawlDeadlineError) {
            enriched.push(item);
            continue;
          }
        }
      }
      enriched.push(item);
    }
    items = enriched;
  }
  const seen = new Set<string>();
  let parsedCount = 0;
  for (const item of items) {
    if (!item.title || ADMIN_NOISE_EXCLUDE.test(item.title) || /関係者のみ|一般非公開|関係者限定/.test(item.text)) continue;
    if (params.municipalities && !params.municipalities.includes(item.municipality)) continue;
    const allDates = item.dates.filter(d => d.startAt && Number.isFinite(Date.parse(d.startAt)) &&
      (!d.endAt || Date.parse(d.endAt) >= Date.parse(d.startAt)));
    if (!allDates.length) continue;
    parsedCount++;
    const dates = [...new Map(allDates.map(d => [d.startAt!, d])).values()]
      .filter(d => d.startAt!.slice(0, 10) <= to && (d.endAt ?? d.startAt!).slice(0, 10) >= from)
      .sort((a, b) => a.startAt!.localeCompare(b.startAt!));
    if (!dates.length) continue;

    // 明示された会場がある場合は当該自治体を優先しつつ9市町村全体から照合（例：藤崎町告知で会場が弘前市HLS弘前）
    const orderedVenues = item.venue
      ? [
          ...store.venues.filter(v => v.municipalityCode === item.municipality),
          ...store.venues.filter(v => v.municipalityCode !== item.municipality),
        ]
      : store.venues.filter(v => v.municipalityCode === item.municipality);
    const loc = await resolveEventLocation({
      rawText: item.venue || item.text.slice(0, 600), rawVenueName: item.venue,
      hintedMunicipality: item.municipality, venues: orderedVenues,
      defaultVenueId: item.venue ? undefined : params.defaultVenueId,
      enableExternalGeocoding: false,
    });
    if (loc.status === "out_of_area") continue;
    const muniCode = schedule ? item.municipality : loc.municipalityCode ?? item.municipality;
    const muni = MUNICIPALITY_MAP[muniCode];
    const start = dates[0].startAt!;
    const last = dates.at(-1)!;
    const day = start.slice(0, 10);
    const name = item.title.slice(0, 90);
    const label = schedule?.name ?? params.organizerLabel ?? muni.name + "公式";
    const legacyId = eventId(url + "#" + allDates[0].startAt!.slice(0, 10));
    // 一覧は項目単位、シリーズは回次単位。既存の同じ回のIDは移行せず維持する。
    const legacy = store.events.find(ev => ev.id === legacyId);
    const legacyMatches = legacy && (item.session ? legacy.title.includes("【" + item.session + "】") : !schedule);
    // 市民会館の当月はクエリなし、翌月以降は年月クエリ付きで同じ催しを掲載する。
    const identityUrl = schedule?.parserKey === "kaikan" ? schedule.sourceUrl : url;
    const identity = schedule
      ? [identityUrl, listingTitleKey(item.title), item.venue, allDates[0].startAt!.slice(0, 10)].join("#")
      : item.session ? url + "#" + item.session : null;
    const id = identity && !legacyMatches ? eventId(identity) : legacyId;
    const existingIdx = store.events.findIndex(ev => ev.id === id);
    const old = store.events[existingIdx];
    const source = { sourceType: "official_web" as const, sourceRole: "official_primary" as const,
      label, url, publishedAt: old?.sources.find(s => s.url === url)?.publishedAt ?? ref };
    const sources = [source, ...(old?.sources ?? []).filter(s => s.url !== url)];
    if (item.detailUrl && !sources.some(s => s.url === item.detailUrl)) {
      sources.push({ ...source, label: name + "（詳細）", url: item.detailUrl });
    }
    if (!old) {
      // 同じ日・自治体で詳細リンクまたは企画名が一致する転載だけを統合。
      const duplicate = store.events.find(ev => isCrawlerManagedEvent(ev) && ev.primarySourceUrl !== url &&
        ev.municipalityCode === muniCode && ev.firstStartAt.slice(0, 10) === day &&
        (ev.primarySourceUrl === item.detailUrl || ev.sources.some(s => s.url === url && s.label.endsWith("（詳細）")) ||
          (titleKey(ev.title) === titleKey(name) && (!ev.venueId || !loc.venueId || ev.venueId === loc.venueId))));
      if (duplicate) {
        for (const s of sources) if (!duplicate.sources.some(saved => saved.url === s.url)) duplicate.sources.push(s);
        if (dates[0].hasTime && duplicate.occurrences.every(o => o.isAllDay)) {
          duplicate.occurrences = buildOccurrences(duplicate.id, dates);
          duplicate.firstStartAt = start;
          duplicate.lastEndAt = last.endAt ?? (dates.length > 1 ? last.startAt : null);
          duplicate.scheduleNote = scheduleLabel(dates);
        }
        // 既存が位置未確定で、新ソース側で会場辞書一致できた場合は座標・会場も高精度化
        if (!duplicate.venueId && loc.venueId && loc.latitude !== null && loc.longitude !== null) {
          duplicate.venueId = loc.venueId;
          duplicate.venueName = loc.venueName ?? duplicate.venueName;
          duplicate.resolvedAddress = loc.address ?? duplicate.resolvedAddress;
          duplicate.resolvedLat = loc.latitude;
          duplicate.resolvedLng = loc.longitude;
          duplicate.locationSource = loc.locationSource;
        }
        seen.add(duplicate.id);
        continue;
      }
    }

    const free = detectIsFree(item.text);
    const price = item.text.normalize("NFKC").match(/(?:入場料|料金|一般|参加費|前売)[ :]*[\d,]+円/)?.[0];
    const restore = old?.autoHiddenReason === "source_missing";
    const note = scheduleLabel(dates);
    const detected = detectEventStatus(name + "\n" + item.text);
    const review = item.review ?? (detected !== "scheduled" ? "中止・延期告知の対象を確認" : undefined);
    const record: EventRecord = {
      id, organizerId: null, organizerName: item.organizer || label, sourceTrustTier: "official",
      visibilityScope: old?.visibilityScope ?? "open_public", title: name,
      summary: item.text.replace(/\s+/g, " ").replace(/^ここから本文です。\s*/, "").trim().slice(0, 180) || name,
      category: inferCategory(name + " " + item.text),
      tags: [...(free ? ["無料"] : []), ...(item.session ? [item.session] : []), "自治体実巡回"],
      isFree: free ? true : price ? false : null, priceText: free ? "参加無料" : price ?? null,
      municipalityCode: muniCode, venueId: loc.venueId, venueName: loc.venueName ?? item.venue ?? muni.name + "内会場",
      rawLocationText: item.venue ?? null, resolvedAddress: loc.address ?? "青森県" + muni.name,
      resolvedLat: loc.latitude ?? muni.centerLat, resolvedLng: loc.longitude ?? muni.centerLng,
      locationSource: loc.locationSource, scheduleNote: note, firstStartAt: start,
      lastEndAt: last.endAt ?? (dates.length > 1 ? last.startAt : null),
      occurrences: buildOccurrences(id, dates),
      primarySourceUrl: url, attributionText: schedule ? "出典：" + label : params.attributionText ?? "出典：" + muni.name + "公式サイト",
      sources, eventStatus: detected === "scheduled" ? old?.eventStatus ?? detected : detected,
      extractionConfidence: loc.venueId ? 0.94 : 0.84,
      reviewReasons: old && !restore ? old.reviewReasons : [...(old?.reviewReasons ?? []).filter(r => r !== SOURCE_MISSING_REASON), ...(review ? [review] : [])],
      possibleDuplicateOf: old?.possibleDuplicateOf ?? null,
      publishStatus: old && !restore ? old.publishStatus : review ? "needs_review" : "published",
      createdAt: old?.createdAt ?? ref, lastSeenAt: ref, missedCrawlCount: 0, autoHiddenReason: null,
    };
    if (old && schedule?.parserKey === "chunan" && old.sources.length > 1 &&
      old.occurrences.some(o => !o.isAllDay) && dates.every(d => !d.hasTime) &&
      old.firstStartAt.slice(0, 10) === day && old.lastEndAt?.slice(0, 10) === record.lastEndAt?.slice(0, 10)) {
      record.occurrences = old.occurrences;
      record.firstStartAt = old.firstStartAt;
      record.lastEndAt = old.lastEndAt;
      record.scheduleNote = old.scheduleNote;
    }
    if (old) store.events[existingIdx] = record;
    else store.events.unshift(record);
    seen.add(id);
  }
  // 未読・部分取得を取り下げ扱いにしない。月替わりする一覧には詳細ページの消失判定を適用しない。
  if (!schedule && parsedCount > 0 && parsedCount === items.length && !bodyText.includes("�")) {
    markMissingFromSource(store, url, seen, "missing");
  } else if (
    (schedule?.parserKey === "aeon_tsugaru" || schedule?.parserKey === "sakurano_hirosaki") &&
    parsedCount > 0 &&
    !bodyText.includes("\uFFFD")
  ) {
    markMissingFromSource(store, url, seen, "gone");
  }
  result.upsertedIds = [...seen];
  result.extractedCount = seen.size;
  if (!seen.size) result.skippedReason = parsedCount ? "対象期間外" : "開催日を特定できませんでした";
  return result;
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
    if (!config.allowedHosts.includes(host) || alreadyQueued.has(ev.primarySourceUrl) || scheduleForUrl(ev.primarySourceUrl)) continue;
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
  municipalities?: MunicipalityCode[];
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

  // 自治体の上限を入口ごとにラウンドロビンで配分する。
  const queues: string[][] = [];
  const discovered = new Map<string, string>();
  const cached = new Map<string, string>();
  let errors = 0;
  let timedOut = false;
  for (const indexUrl of config.indexUrls) {
    if (!hasCrawlBudget(deadlineAt)) {
      timedOut = true;
      break;
    }
    try {
      const { html, finalUrl } = await fetchHtml(indexUrl, { deadlineAt, allowedHosts: config.allowedHosts });
      const links: string[] = [];
      queues.push(links);
      cached.set(indexUrl, html);
      if (config.scheduleKey) {
        const key = config.scheduleKey;
        if (key !== "tenjikan" && key !== "bunka") links.push(indexUrl);
        links.push(...scheduleLinks(key, finalUrl, html, getJstKeyFromIso(new Date().toISOString())));
        if (!links.length) errors++;
        continue;
      }
      const tourism = indexUrl.includes("cat_index.html?sbt=CAT002");
      const linkRegex = /<a\s+[^>]*?href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
      const visibleHtml = html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
      for (const match of visibleHtml.matchAll(linkRegex)) {
        let href = decodeHtmlEntities((match[1] ?? match[2] ?? match[3] ?? "").trim());
        if (!href || /^(?:#|mailto:|tel:)/i.test(href)) continue;
        const jump = href.match(/^javascript:JumpToDetails\(['"]?(\d+)['"]?\)/i);
        if (jump && indexUrl.includes("town.itayanagi.aomori.jp")) href = "/info/info-details.php?id=" + jump[1];
        if (!URL.canParse(href, finalUrl)) continue;
        const parsed = new URL(href, finalUrl);
        if (!/^https?:$/.test(parsed.protocol) || parsed.port || parsed.username || parsed.password ||
          !config.allowedHosts.includes(parsed.hostname)) continue;
        if (/\.(pdf|jpg|jpeg|png|gif|webp|zip|xlsx?|docx?)$/i.test(parsed.pathname) ||
          /\/category\/(?:spots|experience)\//.test(parsed.pathname)) continue;
        if (indexUrl.includes("hiroro.co.jp") && !/event_details\.html\?id=/i.test(href)) continue;
        const fallback = match[0].match(/(?:title|alt)\s*=\s*["']([^"']+)/i)?.[1];
        const linkText = decodeHtmlEntities(match[4].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || fallback || "");
        if (linkText.length < 4 || /^(続きを見る|詳細はこちら|イベント情報一覧)$/.test(linkText) || ADMIN_NOISE_EXCLUDE.test(linkText)) continue;
        if (tourism && (!/details\.html\?id=/.test(href) || !linkText.includes("期間"))) continue;
        if (!tourism && !EVENT_TITLE_INCLUDE.test(linkText) && !/の行事$/.test(linkText) &&
          !/\/event\/[^/]+|event_details\.html\?id=|event[_-]|info-details\.php\?id=|\/archives\/\d+|\d{4,}\.html/i.test(href)) continue;
        if (parsed.hostname === "www.fujisaki-kanko.jp") parsed.pathname = parsed.pathname.replace(/\/{2,}/g, "/");
        parsed.hash = "";
        const absolute = parsed.href;
        if (parsed.pathname === "/calendar.html" && parsed.hostname === "www.city.hirosaki.aomori.jp" ||
          /\/cat_index\.html$/.test(parsed.pathname) || /\/kurashi\/event\/$/.test(parsed.pathname)) continue;
        if (config.indexUrls.includes(absolute) || discovered.has(absolute) || scheduleForUrl(absolute)) continue;
        discovered.set(absolute, linkText);
        links.push(absolute);
      }
      // 掲載順は同じ優先度の中で保持。観光協会の期間順リストは並べ替えない。
      if (!tourism) {
        const priority = (url: string) => {
          const title = discovered.get(url)!;
          if (/参加者募集|\d{1,2}[月/]\d{1,2}.{0,9}開催/.test(title)) return 2;
          return EVENT_TITLE_INCLUDE.test(title) && !/^イベント(?:情報)?$/.test(title) ? 1 : 0;
        };
        links.sort((a, b) => priority(b) - priority(a));
      }
    } catch (err) {
      if (err instanceof CrawlDeadlineError) {
        timedOut = true;
        break;
      }
      errors++;
    }
  }

  // 入口を1件ずつ交互に選び、残った枠は候補が多い入口に戻す。
  const urls: string[] = [];
  for (let i = 0; urls.length < maxPages && queues.some(q => i < q.length); i++) {
    for (const q of queues) {
      if (q[i] && urls.length < maxPages) urls.push(q[i]);
    }
  }
  if (!urls.length && config.allowDirectIndexExtraction && cached.has(config.indexUrls[0])) {
    urls.push(config.indexUrls[0]);
  }
  const revisitUrls = config.scheduleKey ? [] : pickKnownPagesToRevisit(store, config, new Set(urls));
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
        html: cached.get(pageUrl),
        municipalities: params.municipalities,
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
  if (srcRecord && (results.length > 0 || errors > 0 || (!timedOut && cached.size))) {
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
  const WIDE_AREA_AREAS: Partial<Record<ScheduleKey, MunicipalityCode[]>> = {
    chunan: ["hirosaki", "hirakawa", "kuroishi", "owani", "fujisaki", "nishimeya"],
    seihoku: ["tsugaru", "itayanagi", "tsuruta"],
    tsugarukoiki: ["hirosaki", "hirakawa", "kuroishi", "owani", "fujisaki", "itayanagi", "nishimeya"],
  };
  const targets = (
    municipalities && municipalities.length > 0
      ? MUNICIPAL_CRAWL_CONFIGS.filter(c => {
          const wideAreas = c.scheduleKey ? WIDE_AREA_AREAS[c.scheduleKey] : undefined;
          return wideAreas
            ? municipalities.some(m => wideAreas.includes(m))
            : municipalities.includes(c.municipalityCode);
        })
      : MUNICIPAL_CRAWL_CONFIGS
  )
    .filter(c => store.officialSources.find(s => s.id === c.sourceId)?.isActive !== false)
    .sort((a, b) => lastFetchedMs(a) - lastFetchedMs(b));

  const perMunicipality: OfficialCrawlSummary["perMunicipality"] = {};
  const allResults: OfficialCrawlPageResult[] = [];
  let totalPages = 0;
  let timedOut = false;

  // 施設と自治体が同じホストを使うときも1ホスト1並列。空き次第次の情報源を取得する。
  const busy = new Set<string>();
  const uniqueIds = new Set<string>();
  const crawled = new Set<MunicipalityCode>();
  const skipped = new Set<MunicipalityCode>();
  async function worker() {
    while (targets.length && hasCrawlBudget(deadlineAt)) {
      const i = targets.findIndex(c => c.allowedHosts.every(host => !busy.has(host)));
      if (i < 0) return;
      const config = targets.splice(i, 1)[0];
      config.allowedHosts.forEach(host => busy.add(host));
      const out = await crawlMunicipalityOfficial({
        config, store, maxPagesOverride: maxPagesPerMunicipality, deadlineAt, municipalities,
      });
      config.allowedHosts.forEach(host => busy.delete(host));
      const code = (config.scheduleKey && WIDE_AREA_AREAS[config.scheduleKey]) ? municipalities?.[0] ?? "hirosaki" : config.municipalityCode;
      const stats = perMunicipality[code] ??= { pagesVisited: 0, eventsUpserted: 0, errors: 0 };
      stats.pagesVisited += out.pagesVisited;
      stats.errors += out.errors;
      // 県の掲載分は開催地ごとに数える。複数の出典に現れた企画は1回だけ計上。
      for (const page of out.results) {
        for (const id of page.upsertedIds) {
          if (uniqueIds.has(id)) continue;
          uniqueIds.add(id);
          const area = store.events.find(ev => ev.id === id)?.municipalityCode ?? code;
          (perMunicipality[area] ??= { pagesVisited: 0, eventsUpserted: 0, errors: 0 }).eventsUpserted++;
        }
      }
      if (out.pagesVisited > 0) crawled.add(code);
      else skipped.add(code);
      if (out.timedOut) timedOut = true;
      totalPages += out.pagesVisited;
      allResults.push(...out.results);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (targets.length) timedOut = true;
  targets.forEach(c => skipped.add(c.municipalityCode));

  return {
    municipalitiesCrawled: [...crawled],
    municipalitiesSkipped: [...skipped].filter(c => !crawled.has(c)),
    timedOut,
    pagesVisited: totalPages,
    eventsUpserted: uniqueIds.size,
    perMunicipality,
    results: allResults,
  };
}
