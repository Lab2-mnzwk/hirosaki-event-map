import type {
  EventCategory,
  EventStatus,
  MunicipalityCode,
  VisibilityScope,
} from "@/types/domain";
import { LOCAL_AREA_KEYWORDS } from "@/data/municipalities";
import { evaluateLayer2Visibility } from "@/lib/pipeline/guardrail";

export interface ExtractedEventCandidate extends ParsedJapaneseDate {
  title: string;
  summary: string;
  eventStatus: EventStatus;
  visibilityScope: VisibilityScope;
  visibilityReason: string | null;
  category: EventCategory;
  tags: string[];
  isFree: boolean | null;
  priceText: string | null;
  municipalityHint: MunicipalityCode | null;
  rawVenueName: string | null;
  rawAddress: string | null;
  confidence: {
    overall: number;
    date: number;
    location: number;
  };
  needsReviewReasons: string[];
}

export interface ExtractionResult {
  postClassification:
    | "event_announcement"
    | "event_update_or_cancel"
    | "past_event_recap"
    | "regular_business_or_daily"
    | "unclear";
  engine: "gemini_api" | "rule_based_fallback";
  events: ExtractedEventCandidate[];
}

export function buildExtractionSystemPrompt(): string {
  const localHints = Object.entries(LOCAL_AREA_KEYWORDS)
    .map(([code, words]) => `- ${code}: ${words.join("、")}`)
    .join("\n");

  return [
    "あなたは青森県弘前市および隣接8市町村（黒石市・平川市・つがる市・大鰐町・藤崎町・板柳町・鶴田町・西目屋村）の広域イベント抽出エンジンです。",
    "1. 事後報告（「開催しました」「ありがとうございました」）は past_event_recap としイベント抽出しない。",
    "2. 通常営業案内（「本日のランチ」等）は regular_business_or_daily とする。",
    "3. コミュニティ限定表現（フォロワー限定・常連限定・会員限定・紹介制・DMでのみ場所案内等）がある場合は必ず visibility_scope='community_limited' を返す。",
    "4. 悪天候等による中止・延期告知は event_status='cancelled' または 'postponed' とする。",
    "5. 1投稿に複数イベントが含まれる場合はすべて配列で返す。",
    "6. 津軽地域の旧町村名・通称マッピング:",
    localHints,
  ].join("\n");
}

function inferCategory(text: string): EventCategory {
  if (/マルシェ|朝市|フリーマーケット|手作り市|収穫市/.test(text)) return "marche";
  if (/ワークショップ|体験|教室|づくり|作り/.test(text)) return "workshop";
  if (/展示|企画展|ギャラリー|美術館|写真展/.test(text)) return "exhibition";
  if (/ライブ|演奏|コンサート|音楽|ステージ/.test(text)) return "music_stage";
  if (/親子|子ども|キッズ|絵本|読み聞かせ/.test(text)) return "kids_family";
  if (/まつり|祭り|ライトアップ|花火|ねぷた|灯籠/.test(text)) return "festival";
  if (/グルメ|試食|食べ比べ|シードル|ラーメン|カフェ|フェア/.test(text)) return "food_drink";
  if (/スノーシュー|ウォーク|ハイキング|アウトドア|スキー/.test(text)) return "sports_outdoor";
  return "community";
}

/** 「雨天中止」「荒天の場合は延期」のような条件付き記載（＝まだ中止ではない）の直前文脈 */
// 「〜の場合は中止します」「雨天時は延期」等の条件文、または「雨天中止です」のように天候語が直結する注記。
// 「大雪のため中止となりました」のような理由付きの確定告知は条件扱いしない。
const CONDITIONAL_STATUS_CONTEXT = /場合|時は|際は|ときは|なら(ば)?|であれば|(雨天|荒天|悪天候|天候不良)(の際|時)?$/;

function hasDefiniteStatus(text: string, keyword: "中止" | "延期"): boolean {
  // 見出しの【中止】【開催延期】（中止）など
  if (new RegExp(`[【\\[(（]\\s*(?:開催)?${keyword}\\s*[】\\])）]`).test(text)) return true;
  const regex = new RegExp(
    `${keyword}(?:となりました|となります|になりました|になります|とさせていただきます|します|しました|いたします|いたしました|が決定|決定|のお知らせ|について|です)`,
    "g"
  );
  for (const m of text.matchAll(regex)) {
    const before = text.slice(Math.max(0, (m.index ?? 0) - 12), m.index);
    if (!CONDITIONAL_STATUS_CONTEXT.test(before)) return true;
  }
  return false;
}

/**
 * 中止・延期の判定。「雨天中止」「荒天時は延期」等の条件付き注記では変更しない。
 */
export function detectEventStatus(text: string): EventStatus {
  const normalized = text.normalize("NFKC");
  if (hasDefiniteStatus(normalized, "中止")) return "cancelled";
  if (hasDefiniteStatus(normalized, "延期")) return "postponed";
  return "scheduled";
}

/** 参加・入場が無料かどうか（「駐車場無料」「送料無料」等では true にしない） */
export function detectIsFree(text: string): boolean {
  const normalized = text.normalize("NFKC");
  return /(参加|入場|観覧|入館|見学|聴講|受講)(料|費)?(は)?無料|(料金|費用|参加費|入場料|観覧料)\s*[:：]?\s*無料|無料\s*(で|にて)?\s*(ご)?(参加|入場|観覧|見学|体験)/.test(
    normalized
  );
}

export type ParsedDatePrecision = "exact_time" | "date_only" | "multi_day_range";

export interface ParsedJapaneseDate {
  startAt: string | null;
  endAt: string | null;
  datePrecision: ParsedDatePrecision;
  /** 開催時刻が本文から読み取れたか（複数日期間の表示文言に使用） */
  hasTime: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** 参照日時（JST）の暦日を返す */
function toJstCalendar(ref: Date): { y: number; m: number; d: number } {
  const jst = new Date(ref.getTime() + 9 * 60 * 60 * 1000);
  return { y: jst.getUTCFullYear(), m: jst.getUTCMonth() + 1, d: jst.getUTCDate() };
}

/**
 * 年が省略された「M月D日」の年を推定する。
 * - 参照日より60日以上過去になるなら翌年（例：12月に掲載された「1月12日」→ 翌年1月）
 * - 参照日より300日以上未来になるなら前年（例：1月に掲載された「12月20日」→ 前年12月の直近開催）
 */
export function inferYearForMonthDay(month: number, day: number, ref: Date): number {
  const r = toJstCalendar(ref);
  const refMs = Date.UTC(r.y, r.m - 1, r.d);
  const diffDays = (Date.UTC(r.y, month - 1, day) - refMs) / DAY_MS;
  if (diffDays < -60) return r.y + 1;
  if (diffDays > 300) return r.y - 1;
  return r.y;
}

function reiwaToYear(raw: string): number {
  return raw === "元" ? 2019 : 2018 + Number(raw);
}

function isValidCalendarDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * 開始日の直後に続く範囲表記（〜終了日）を読む。
 *   12月12日(土)〜1月12日(火) / 12月12日〜14日 / 12/12〜1/12 / 令和8年12月12日～令和9年1月12日
 * 「12月12日 10時〜」のような時刻表記は終了日として扱わない。
 */
const RANGE_END_REGEX =
  /^\s*(?:[(（][^)）]{1,6}[)）])?\s*(?:から|[〜~～\-－ー–―−])\s*(?:(?:令和\s*(元|\d{1,2})\s*年|(20\d{2})\s*[年./-])\s*)?(?:(\d{1,2})\s*月\s*(\d{1,2})\s*日|(\d{1,2})\s*[./-]\s*(\d{1,2})(?![\d:時])|(\d{1,2})\s*日)/;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** 和暦（令和〇年M月D日）、西暦／年省略（YYYY年M月D日・YYYY.M.D・M月D日・M/D）、または曜日付きドット日付（12.12(SAT)） */
const DATE_CANDIDATE_REGEX =
  /令和\s*(元|\d{1,2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日|(20\d{2})\s*[年/.-]\s*(\d{1,2})\s*[月/.-]\s*(\d{1,2})\s*日?|(\d{1,2})\s*[月/]\s*(\d{1,2})\s*日?|(\d{1,2})\.(\d{1,2})(?=\s*[（(](?:月|火|水|木|金|土|日|MON|TUE|WED|THU|FRI|SAT|SUN)[)）])/gi;

/** 開催日ではない日付の直前に付くラベル（更新日・締切・申込期間 等） */
const NON_EVENT_DATE_LABEL =
  /(更新|掲載|公開|作成|投稿|発行|登録)日|最終更新|締切|締め切り|〆切|申込(み)?(期間|期限|締|開始)|申し込み(期間|期限|締|開始)|応募(期間|期限|締)|受付(期間|期限|締|開始)|募集(期間|期限)|支払(い)?期限|提出期限/;

/** 開催日を示すラベル */
const EVENT_DATE_LABEL = /日時|開催日|開催期間|日程|期日|とき|期間|会期|日にち|開催|運行日|オープン|セレモニー/;

interface DateCandidate {
  year: number;
  month: number;
  day: number;
  index: number;
  end: number;
}

/** 日付直前の文脈（同じ行。行頭なら直前の行＝表形式の「日時 / 12月20日」に対応） */
function labelContextBefore(text: string, index: number): string {
  const lineStart = text.lastIndexOf("\n", index - 1) + 1;
  const sameLine = text.slice(Math.max(lineStart, index - 20), index);
  if (sameLine.trim() !== "" || lineStart === 0) return sameLine;
  const prevLineStart = text.lastIndexOf("\n", lineStart - 2) + 1;
  return text.slice(Math.max(prevLineStart, lineStart - 21), lineStart - 1);
}

/**
 * 本文中の日付候補から開催日を選ぶ。
 * 1. 「更新日」「申込締切」等のラベル直後の日付は除外
 * 2. 「日時」「開催日」「会期」等のラベル直後の日付を優先
 * 3. それ以外は最初の有効な日付
 */
function selectEventDate(normalized: string, ref: Date): DateCandidate | null {
  let best: DateCandidate | null = null;
  let score = 0;
  let count = 0;
  for (const m of normalized.matchAll(DATE_CANDIDATE_REGEX)) {
    if (++count > 40 || m.index === undefined) break;
    let year: number;
    let month: number;
    let day: number;
    if (m[1] !== undefined) {
      year = reiwaToYear(m[1]);
      month = Number(m[2]);
      day = Number(m[3]);
      // 自治体ページで「令和N年度」の1〜3月を誤って「令和N年1月〜3月(曜)」と書く事例を曜日整合で補正
      if (month <= 3 && isValidCalendarDate(year, month, day)) {
        const wd = normalized.slice(m.index + m[0].length).match(/^\s*[(（]([日月火水木金土])(?:曜日?)?[)）]/)?.[1];
        const expectedDow = wd ? "日月火水木金土".indexOf(wd) : -1;
        if (
          expectedDow >= 0 &&
          new Date(Date.UTC(year, month - 1, day)).getUTCDay() !== expectedDow &&
          isValidCalendarDate(year + 1, month, day) &&
          new Date(Date.UTC(year + 1, month - 1, day)).getUTCDay() === expectedDow &&
          new RegExp(`令和\\s*${m[1]}\\s*年度`).test(normalized)
        ) {
          year += 1;
        }
      }
    } else if (m[4] !== undefined) {
      year = Number(m[4]);
      month = Number(m[5]);
      day = Number(m[6]);
    } else if (m[7] !== undefined) {
      month = Number(m[7]);
      day = Number(m[8]);
      year = inferYearForMonthDay(month, day, ref);
    } else {
      month = Number(m[9]);
      day = Number(m[10]);
      year = inferYearForMonthDay(month, day, ref);
    }
    if (!isValidCalendarDate(year, month, day)) continue;

    // 先頭の空白はマッチに含めない
    const leading = m[0].length - m[0].trimStart().length;
    const index = m.index + leading;
    const candidate: DateCandidate = { year, month, day, index, end: m.index + m[0].length };

    const before = labelContextBefore(normalized, index);
    if (NON_EVENT_DATE_LABEL.test(before) || /^[ \t]*(?:更新|掲載|投稿日|公開日)/.test(normalized.slice(candidate.end))) continue;
    const afterImmediate = normalized.slice(candidate.end, candidate.end + 12);
    const hasWeekday = /^\s*[(（][日月火水木金土]/.test(afterImmediate);
    const isBareDotDate = /^20\d{2}\.\d{1,2}\.\d{1,2}$/.test(m[0].trim()) && !hasWeekday;
    const priority = /会期|開催期間|点灯期間|^【?期間/.test(before) ? 4 :
      /日時|開催日|日程|期日|運行日/.test(before) ? 3 :
      EVENT_DATE_LABEL.test(before) ? 2 :
      hasWeekday ? 1.5 :
      isBareDotDate ? 0.5 : 1;
    if (priority > score) {
      best = candidate;
      score = priority;
    }
  }
  return best;
}

function extractTimes(normalized: string): { start: string; end: string | null } | null {
  // 開場・受付・整理券配布を開演／開会時刻にしない。次の公演の時刻も混ぜない。
  const curtain = normalized.match(/(?:開演|開会式?|スタート)\s*[:：]?\s*(\d{1,2}:\d{2}|(?:午前|午後)?\s*\d{1,2}時(?:\d{1,2}分)?)(?:\s*(?:終演|終了)\s*[:：]?\s*(\d{1,2}:\d{2}|\d{1,2}時(?:\d{1,2}分)?))?/);
  if (curtain) normalized = curtain[1] + (curtain[2] ? "〜" + curtain[2] : "");
  // 受付時間だけの注記を除外（他に開始時刻がある場合）
  const withoutReception = normalized.replace(/受付(?:時間|開始)?\s*[:：]?\s*(?:午前|午後)?\s*\d{1,2}[:時]\d{0,2}分?(?:\s*[〜~\-ー～から]\s*(?:午前|午後)?\s*\d{1,2}[:時]\d{0,2}分?)?/g, "");
  if (withoutReception.match(/\d{1,2}[:時]/)) normalized = withoutReception;
  normalized = normalized.replace(/から/g, "〜");
  // コロン時刻（18:30〜20:30）
  const colonRange = normalized.match(/(\d{1,2}):(\d{2})\s*[〜~\-ー～]\s*(\d{1,2}):(\d{2})/);
  if (colonRange) {
    return {
      start: `${pad2(Number(colonRange[1]))}:${colonRange[2]}`,
      end: `${pad2(Number(colonRange[3]))}:${colonRange[4]}`,
    };
  }

  // 和式時刻（18時30分～20時30分 / 午後1時～3時）
  const jpRange = normalized.match(
    /(午前|午後)?\s*(\d{1,2})\s*時(?!間)(?:\s*(\d{1,2})\s*分)?\s*[〜~\-ー～]\s*(午前|午後)?\s*(\d{1,2})\s*時(?!間)(?:\s*(\d{1,2})\s*分)?/
  );
  if (jpRange) {
    let sh = Number(jpRange[2]);
    if (jpRange[1] === "午後" && sh < 12) sh += 12;
    const sm = jpRange[3] ? pad2(Number(jpRange[3])) : "00";
    let eh = Number(jpRange[5]);
    if ((jpRange[4] === "午後" || (!jpRange[4] && jpRange[1] === "午後" && eh < 12)) && eh < 12) eh += 12;
    const em = jpRange[6] ? pad2(Number(jpRange[6])) : "00";
    return { start: `${pad2(sh)}:${sm}`, end: `${pad2(eh)}:${em}` };
  }

  const colonStart = normalized.match(/(?:^|[^\d:])([01]?\d|2[0-3]):([0-5]\d)(?!\d)/);
  if (colonStart) return { start: pad2(Number(colonStart[1])) + ":" + colonStart[2], end: null };

  // 開始時刻のみ（18時30分〜）
  const jpStart = normalized.match(/(午前|午後)?\s*(\d{1,2})\s*時(?!間)(?:\s*(\d{1,2})\s*分)?/);
  if (jpStart) {
    let sh = Number(jpStart[2]);
    if (jpStart[1] === "午後" && sh < 12) sh += 12;
    const sm = jpStart[3] ? pad2(Number(jpStart[3])) : "00";
    return { start: `${pad2(sh)}:${sm}`, end: null };
  }

  return null;
}

function normalizeSchedule(text: string): string {
  return text.normalize("NFKC")
    .replace(/(?:日[ \t]+時|期[ \t]+間|会[ \t]+期|日[ \t]+程|開[ \t]+催[ \t]*日)/g, s => s.replace(/\s/g, ""))
    .replace(/(?:^|(?<=[^\w]))R(\d{1,2})年/gi, (_, year) => "令和" + year + "年");
}

export function parseJapaneseDateAndTime(text: string, referenceIso: string): ParsedJapaneseDate {
  const ref = new Date(referenceIso);
  const normalized = normalizeSchedule(text);
  const empty: ParsedJapaneseDate = { startAt: null, endAt: null, datePrecision: "date_only", hasTime: false };

  const chosen = selectEventDate(normalized, ref);
  if (!chosen) return empty;
  const { year, month, day, end: matchEnd } = chosen;

  // 複数日期間（12月12日〜1月12日 等）
  let endDate: { y: number; m: number; d: number } | null = null;
  const rangeMatch = normalized.slice(matchEnd, matchEnd + 48).match(RANGE_END_REGEX);
  if (rangeMatch) {
    const endMonth = Number(rangeMatch[3] ?? rangeMatch[5] ?? month);
    const endDay = Number(rangeMatch[4] ?? rangeMatch[6] ?? rangeMatch[7]);
    const explicitEndYear = rangeMatch[1] ? reiwaToYear(rangeMatch[1]) : rangeMatch[2] ? Number(rangeMatch[2]) : null;
    const endYear = explicitEndYear ?? (endMonth < month ? year + 1 : year);
    if (isValidCalendarDate(endYear, endMonth, endDay)) {
      const spanDays = (Date.UTC(endYear, endMonth - 1, endDay) - Date.UTC(year, month - 1, day)) / DAY_MS;
      if (spanDays >= 1 && spanDays <= 366) {
        endDate = { y: endYear, m: endMonth, d: endDay };
      }
    }
  }

  const startKey = `${year}-${pad2(month)}-${pad2(day)}`;
  // 別の日付・申込・連絡先・注記・施設営業時間の時刻を借りない。
  const after = normalized.slice(matchEnd + (rangeMatch?.[0].length ?? 0));
  const near = after.slice(0, 240).split(/※|申込|締切|問い合わせ|配布日時|営業時間|開館時間|休館日|利用時間|イベント一覧へ|(?:\d{1,2}月\d{1,2}日)/)[0];
  const explicitPattern = endDate
    ? /(?:開催時間|点灯時間|運行時間|開館時間|^時間)[】:\s]*([^\n※]+)/m
    : /(?:開催時間|点灯時間|運行時間|^時間)[】:\s]*([^\n※]+)/m;
  const explicitTime = normalized.match(explicitPattern)?.[1];
  const parsedTimes = extractTimes(near) ?? (explicitTime ? extractTimes(explicitTime) : null);
  // 異常な時刻や同日の逆転を自動公開に使わず、日付のみの扱いに戻す。
  const validClock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const times = parsedTimes && validClock.test(parsedTimes.start) &&
    (!parsedTimes.end || (validClock.test(parsedTimes.end) && (endDate || parsedTimes.end > parsedTimes.start)))
    ? parsedTimes : null;

  if (endDate) {
    const endKey = `${endDate.y}-${pad2(endDate.m)}-${pad2(endDate.d)}`;
    return {
      startAt: `${startKey}T${times?.start ?? "10:00"}:00+09:00`,
      endAt: `${endKey}T${times?.end ?? "23:59"}:00+09:00`,
      datePrecision: "multi_day_range",
      hasTime: Boolean(times),
    };
  }

  if (times) {
    return {
      startAt: `${startKey}T${times.start}:00+09:00`,
      endAt: times.end ? `${startKey}T${times.end}:00+09:00` : null,
      datePrecision: "exact_time",
      hasTime: true,
    };
  }

  return {
    startAt: `${startKey}T10:00:00+09:00`,
    endAt: null,
    datePrecision: "date_only",
    hasTime: false,
  };
}

/** 公的な日程欄。連続した会期と「19日・20日」のような個別開催を区別する。 */
export function parseOfficialDates(text: string, referenceIso: string): ParsedJapaneseDate[] {
  const normalized = normalizeSchedule(text);
  const first = parseJapaneseDateAndTime(normalized, referenceIso);
  if (!first.startAt) return [];
  if (first.datePrecision === "multi_day_range") return [first];
  const chosen = selectEventDate(normalized, new Date(referenceIso))!;
  let tail = normalized.slice(chosen.end);
  const days = [first.startAt.slice(0, 10)];
  let { year, month } = chosen;
  while (days.length < 60) {
    const next = tail.match(/^\s*(?:\([^)]{1,6}\))?\s*[・、,]\s*(?:(20\d\d)年)?(?:(\d{1,2})[月/])?(\d{1,2})(?:日|(?=\())/);
    if (!next) break;
    const m = Number(next[2] ?? month);
    year = next[1] ? Number(next[1]) : year + Number(m < month);
    month = m;
    const d = Number(next[3]);
    if (!isValidCalendarDate(year, month, d)) break;
    days.push([year, pad2(month), pad2(d)].join("-"));
    tail = tail.slice(next[0].length);
  }
  // 日付の直後に複数の開演時刻が続く公演。別日程の段落までは読まない。
  const slotText = tail.split(/※|申込|問い合わせ|\d{1,2}月\d{1,2}日/)[0].slice(0, 200);
  const shows = slotText.match(/開演\s*:?\s*\d{1,2}:\d{2}(?:\s*終演\s*:?\s*\d{1,2}:\d{2})?/g);
  const clocks = slotText.match(/[①②③④⑤➀➁➂➃➄]\s*\d{1,2}:\d{2}(?:\s*[〜~\-ー～]\s*\d{1,2}:\d{2})?/g);
  const slots = shows?.length ? shows : clocks;
  if (days.length === 1 && !slots?.length) return [first];
  return days.flatMap(day => (slots ?? [slotText]).map(slot =>
    parseJapaneseDateAndTime(day + " " + slot, referenceIso)
  ));
}

/**
 * ルールベースの決定論的抽出（外部APIは呼ばない）。
 * ※ LLM（Gemini 等）による抽出は未実装。導入する場合はここを差し替え、コストとタイムアウトの上限を設けること。
 */
export async function extractEventsFromText(params: {
  text: string;
  postedAtIso: string;
  organizerName: string;
}): Promise<ExtractionResult> {
  const { text, postedAtIso } = params;
  const normalized = text.normalize("NFKC");

  // 事後報告チェック
  if (/開催しました|終了しました|お越しいただきありがとう|ご来場ありがとう/.test(normalized) && !/次回|今週末|開催します|開催予定/.test(normalized)) {
    return {
      postClassification: "past_event_recap",
      engine: "rule_based_fallback",
      events: [],
    };
  }

  // 通常営業チェック
  if (/本日のランチ|今週の定休日|本日も営業|通常営業/.test(normalized) && !/イベント|マルシェ|ワークショップ|開催|フェア|まつり/.test(normalized)) {
    return {
      postClassification: "regular_business_or_daily",
      engine: "rule_based_fallback",
      events: [],
    };
  }

  // Layer 2: コミュニティ限定表現判定
  const visibility = evaluateLayer2Visibility(normalized);

  // 中止・延期判定
  const eventStatus: EventStatus = detectEventStatus(normalized);

  const { startAt, endAt, hasTime, datePrecision } = parseJapaneseDateAndTime(normalized, postedAtIso);
  const firstLine = normalized
    .split(/\r?\n/)
    .map((l) => l.replace(/^[【「『■◆★●]/, "").replace(/[】」』]$/, "").trim())
    .find((l) => l.length >= 4 && !l.startsWith("#")) ?? `${params.organizerName} 開催イベント`;

  const venueLine = normalized.match(/(?:会場|場所|ところ)[：:\s]*([^\n#]+)/)?.[1]?.trim() ?? null;
  const addressLine = normalized.match(/青森県[^\n#]+/)?.[0]?.trim() ?? null;
  const isFree = /入場無料|参加無料|観覧無料/.test(normalized)
    ? true
    : /\d{1,3}(?:,\d{3})*円/.test(normalized)
      ? false
      : null;

  const reviewReasons: string[] = [...visibility.reasons];
  if (!startAt) reviewReasons.push("開催日時を明確に特定できず");
  else if (!hasTime) reviewReasons.push("開始時刻未記載・時間要確認として表示");
  if (eventStatus !== "scheduled") reviewReasons.push(`開催ステータス変更（${eventStatus}）のため要確認`);

  const dateConf = startAt ? 0.9 : 0.45;
  const locConf = venueLine || addressLine ? 0.88 : 0.55;
  const overall = Number(((dateConf + locConf) / 2).toFixed(2));

  return {
    postClassification: eventStatus === "scheduled" ? "event_announcement" : "event_update_or_cancel",
    engine: "rule_based_fallback",
    events: [
      {
        title: firstLine.slice(0, 60),
        summary: normalized.replace(/#[^\s]+/g, "").replace(/\s+/g, " ").trim().slice(0, 140),
        eventStatus,
        visibilityScope: visibility.scope,
        visibilityReason: visibility.reasons.join(" / ") || null,
        category: inferCategory(normalized),
        tags: [
          ...(isFree ? ["無料"] : []),
          ...(/親子|子ども/.test(normalized) ? ["親子向け"] : []),
          ...(/予約不要/.test(normalized) ? ["予約不要"] : []),
        ],
        isFree,
        priceText: isFree ? "入場・参加無料" : normalized.match(/\d{1,3}(?:,\d{3})*円[^\s、。]*/)?.[0] ?? null,
        startAt,
        endAt,
        hasTime,
        datePrecision,
        municipalityHint: null,
        rawVenueName: venueLine,
        rawAddress: addressLine,
        confidence: {
          overall,
          date: dateConf,
          location: locConf,
        },
        needsReviewReasons: reviewReasons,
      },
    ],
  };
}
