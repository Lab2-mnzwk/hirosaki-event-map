import { z } from "zod";
import { MUNICIPALITIES, LOCAL_AREA_KEYWORDS } from "@/data/municipalities";
import type { EventStatus, MunicipalityCode, VisibilityScope } from "@/types/domain";
import type { ExtractedEventCandidate, ParsedDatePrecision } from "@/lib/pipeline/extractor";
import { detectEventStatus, detectIsFree } from "@/lib/pipeline/extractor";
import { evaluateLayer2Visibility } from "@/lib/pipeline/guardrail";
import type { IgMediaNode } from "@/lib/pipeline/instagram";
import type { LocationResolutionResult } from "@/lib/pipeline/location";

const DEFAULT_GEMINI_IMAGE_MODEL = "gemini-2.5-flash";
const MAX_IMAGES_PER_POST = 2;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const IMAGE_FETCH_TIMEOUT_MS = 8_000;
const GEMINI_API_TIMEOUT_MS = 15_000;

/** Instagram Graph API のメディアURLとして許可するホスト（SSRF 対策） */
const ALLOWED_IG_IMAGE_HOST_RE = /(?:^|\.)(?:cdninstagram\.com|fbcdn\.net|instagram\.com)$/i;

const PLACEHOLDER_KEY_RE = /^(?:change-me|your[-_]|example|dummy|test|placeholder)/i;

const geminiFlyerResponseSchema = z.object({
  isEventAnnouncement: z.boolean().default(false),
  visibilityScope: z.enum(["open_public", "community_limited", "unclear"]).default("unclear"),
  visibilityReason: z.string().nullable().optional(),
  eventStatus: z.enum(["scheduled", "postponed", "cancelled"]).default("scheduled"),
  title: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  startTime: z.string().nullable().optional(),
  endTime: z.string().nullable().optional(),
  municipalityName: z.string().nullable().optional(),
  venueName: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  priceText: z.string().nullable().optional(),
  isFree: z.boolean().nullable().optional(),
  extractedTextSnippet: z.string().nullable().optional(),
});

export interface ImageFallbackExtraction {
  isEventAnnouncement: boolean;
  visibilityScope: VisibilityScope;
  visibilityReason: string | null;
  eventStatus: EventStatus;
  title: string | null;
  summary: string | null;
  startAt: string | null;
  endAt: string | null;
  hasTime: boolean;
  datePrecision: ParsedDatePrecision;
  municipalityHint: MunicipalityCode | null;
  rawMunicipalityText: string | null;
  rawVenueName: string | null;
  rawAddress: string | null;
  priceText: string | null;
  isFree: boolean | null;
  extractedTextSnippet: string | null;
  imagesAnalyzed: number;
  model: string;
}

export function isGeminiImageFallbackEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  const key = env.GEMINI_API_KEY?.trim() ?? "";
  return key.length >= 20 && !PLACEHOLDER_KEY_RE.test(key);
}

export function getGeminiImageMaxPerRun(
  env: Record<string, string | undefined> = process.env
): number {
  const raw = Number(env.GEMINI_IMAGE_MAX_PER_RUN ?? "3");
  if (!Number.isFinite(raw)) return 3;
  return Math.max(1, Math.min(5, Math.floor(raw)));
}

/** テキスト解析で日時または会場が不足している場合のみ画像解析フォールバック対象とする */
export function shouldRunImageFallback(params: {
  candidate: ExtractedEventCandidate | undefined;
  location: LocationResolutionResult | null;
}): boolean {
  const { candidate, location } = params;
  if (!candidate) return true;
  if (candidate.visibilityScope === "community_limited") return false;
  if (!candidate.startAt) return true;
  if (!location) return true;
  if (location.status === "out_of_area") return false;
  if (location.locationSource === "unresolved" || location.locationSource === "organizer_default") {
    return true;
  }
  return false;
}

export function isAllowedInstagramImageUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:") return null;
    if (!ALLOWED_IG_IMAGE_HOST_RE.test(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Instagramメディアノードから解析対象の画像URLを最大2枚まで抽出する */
export function collectIgImageUrls(item: IgMediaNode, maxImages = MAX_IMAGES_PER_POST): string[] {
  const urls: string[] = [];
  const pushIfAllowed = (raw?: string) => {
    const safe = isAllowedInstagramImageUrl(raw);
    if (safe && !urls.includes(safe) && urls.length < maxImages) {
      urls.push(safe);
    }
  };

  if (item.media_type === "CAROUSEL_ALBUM" && item.children?.data?.length) {
    for (const child of item.children.data) {
      if (child.media_type === "IMAGE") {
        pushIfAllowed(child.media_url);
      } else if (child.media_type === "VIDEO") {
        pushIfAllowed(child.thumbnail_url);
      }
      if (urls.length >= maxImages) break;
    }
  }

  if (urls.length === 0) {
    if (item.media_type === "VIDEO") {
      pushIfAllowed(item.thumbnail_url);
    } else {
      pushIfAllowed(item.media_url);
    }
  }

  return urls;
}

function isValidYmd(ymd: string): boolean {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2024 || y > 2035 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function normalizeHm(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function resolveMunicipalityHint(raw: string | null | undefined): MunicipalityCode | null {
  if (!raw) return null;
  const normalized = raw.normalize("NFKC").trim();
  for (const m of MUNICIPALITIES) {
    if (normalized.includes(m.name) || normalized === m.code) {
      return m.code;
    }
  }
  for (const [code, words] of Object.entries(LOCAL_AREA_KEYWORDS)) {
    if (words.some((w) => normalized.includes(w))) {
      return code as MunicipalityCode;
    }
  }
  return null;
}

function buildFlyerPrompt(params: {
  caption: string;
  postedAtIso: string;
  organizerName: string;
}): string {
  const postedDateJst = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(
    new Date(params.postedAtIso || Date.now())
  );

  return [
    "あなたは青森県弘前市および隣接8市町村（黒石市・平川市・つがる市・大鰐町・藤崎町・板柳町・鶴田町・西目屋村）のイベントチラシ画像解析アシスタントです。",
    "添付されたInstagram投稿のチラシ画像とキャプション本文から、イベントの開催情報を正確にJSON抽出してください。",
    "",
    `投稿日（日本時間）: ${postedDateJst}`,
    `主催アカウント名: ${params.organizerName}`,
    `キャプション本文: ${params.caption.slice(0, 800) || "(本文なし)"}`,
    "",
    "厳守ルール:",
    "1. 画像・本文に明記されていない日時や会場を推測で捏造しないこと。不明な項目は必ず null にする。",
    "2. 開催年が省略されている場合は、投稿日を基準に最も自然な開催年（通常は投稿日以降の直近）を YYYY-MM-DD で返す。",
    "3. 複数日開催（例: 12月20日〜22日）は startDate と endDate の両方を入れる。単日なら endDate は null。",
    "4. 時刻が明記されている場合のみ startTime / endTime を HH:MM（24時間表記）で入れる。不明なら null。",
    "5. フォロワー限定・常連限定・会員限定・紹介制・DMでのみ場所案内など、一般公開でない記載が画像内にある場合は必ず visibilityScope='community_limited' にする。",
    "6. 過去の終了報告（「ありがとうございました」「開催しました」等）や通常営業案内のみの場合は isEventAnnouncement=false にする。",
    "7. 開催地の市町村名が画像にあれば（青森市・五所川原市など対象9市町村外も含め）そのまま municipalityName に入れる。",
    "8. extractedTextSnippet には画像内の日時・会場・参加条件に関する重要語句を200文字以内でそのまま書き起こす。",
  ].join("\n");
}

const GEMINI_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    isEventAnnouncement: { type: "BOOLEAN" },
    visibilityScope: { type: "STRING", enum: ["open_public", "community_limited", "unclear"] },
    visibilityReason: { type: "STRING", nullable: true },
    eventStatus: { type: "STRING", enum: ["scheduled", "postponed", "cancelled"] },
    title: { type: "STRING", nullable: true },
    summary: { type: "STRING", nullable: true },
    startDate: { type: "STRING", nullable: true },
    endDate: { type: "STRING", nullable: true },
    startTime: { type: "STRING", nullable: true },
    endTime: { type: "STRING", nullable: true },
    municipalityName: { type: "STRING", nullable: true },
    venueName: { type: "STRING", nullable: true },
    address: { type: "STRING", nullable: true },
    priceText: { type: "STRING", nullable: true },
    isFree: { type: "BOOLEAN", nullable: true },
    extractedTextSnippet: { type: "STRING", nullable: true },
  },
  required: ["isEventAnnouncement", "visibilityScope", "eventStatus"],
};

async function fetchImageAsInlinePart(
  url: string,
  fetchImpl: typeof fetch
): Promise<{ mimeType: string; data: string } | null> {
  const safeUrl = isAllowedInstagramImageUrl(url);
  if (!safeUrl) return null;

  try {
    const res = await fetchImpl(safeUrl, {
      redirect: "follow",
      signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    if (res.url && !isAllowedInstagramImageUrl(res.url)) return null;

    const contentType = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!contentType.startsWith("image/")) return null;

    const declaredLength = Number(res.headers.get("content-length") ?? "0");
    if (declaredLength > MAX_IMAGE_BYTES) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_BYTES) return null;

    return {
      mimeType: contentType,
      data: buf.toString("base64"),
    };
  } catch {
    return null;
  }
}

export async function extractEventFromInstagramImages(params: {
  item: IgMediaNode;
  caption: string;
  postedAtIso: string;
  organizerName: string;
  apiKey?: string;
  model?: string;
  fetchImpl?: typeof fetch;
}): Promise<ImageFallbackExtraction | null> {
  const apiKey = (params.apiKey ?? process.env.GEMINI_API_KEY ?? "").trim();
  if (apiKey.length < 20 || PLACEHOLDER_KEY_RE.test(apiKey)) return null;

  const model = (params.model ?? process.env.GEMINI_IMAGE_MODEL ?? DEFAULT_GEMINI_IMAGE_MODEL).trim();
  const fetchImpl = params.fetchImpl ?? fetch;

  const imageUrls = collectIgImageUrls(params.item, MAX_IMAGES_PER_POST);
  if (imageUrls.length === 0) return null;

  const downloaded = await Promise.all(imageUrls.map((u) => fetchImageAsInlinePart(u, fetchImpl)));
  const inlineParts = downloaded.filter((p): p is { mimeType: string; data: string } => p !== null);
  if (inlineParts.length === 0) return null;

  const prompt = buildFlyerPrompt({
    caption: params.caption,
    postedAtIso: params.postedAtIso,
    organizerName: params.organizerName,
  });

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            ...inlineParts.map((part) => ({
              inline_data: {
                mime_type: part.mimeType,
                data: part.data,
              },
            })),
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 1024,
        responseMimeType: "application/json",
        responseSchema: GEMINI_RESPONSE_SCHEMA,
      },
    }),
    signal: AbortSignal.timeout(GEMINI_API_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini Vision API エラー (${res.status}): ${errText.slice(0, 180)}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const rawJsonText = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim();
  if (!rawJsonText) return null;

  const parsedRaw = JSON.parse(rawJsonText);
  const parsed = geminiFlyerResponseSchema.parse(parsedRaw);

  // LLM結果に対しても必ず Layer 2 正規表現ガードレールを再適用（二重防御）
  const combinedFlyerText = [
    params.caption,
    parsed.title ?? "",
    parsed.summary ?? "",
    parsed.visibilityReason ?? "",
    parsed.extractedTextSnippet ?? "",
  ].join("\n");
  const regexVis = evaluateLayer2Visibility(combinedFlyerText);

  let visibilityScope: VisibilityScope = parsed.visibilityScope;
  const visReasons: string[] = [];
  if (parsed.visibilityReason) visReasons.push(parsed.visibilityReason);
  if (regexVis.scope === "community_limited") {
    visibilityScope = "community_limited";
    visReasons.push(...regexVis.reasons);
  } else if (visibilityScope === "open_public" && regexVis.scope === "unclear") {
    visibilityScope = "unclear";
    visReasons.push(...regexVis.reasons);
  }

  // 開催日時の厳密パース（YYYY-MM-DD + HH:MM → JST ISO）
  const validStartDate = parsed.startDate && isValidYmd(parsed.startDate.trim()) ? parsed.startDate.trim() : null;
  const rawEndDate = parsed.endDate && isValidYmd(parsed.endDate.trim()) ? parsed.endDate.trim() : null;
  const validEndDate =
    validStartDate && rawEndDate && rawEndDate >= validStartDate ? rawEndDate : null;

  const startHm = normalizeHm(parsed.startTime);
  const endHm = normalizeHm(parsed.endTime);
  const hasTime = Boolean(startHm);

  let startAt: string | null = null;
  let endAt: string | null = null;
  let datePrecision: ParsedDatePrecision = "date_only";

  if (validStartDate) {
    startAt = `${validStartDate}T${startHm ?? "10:00"}:00+09:00`;
    if (validEndDate && validEndDate !== validStartDate) {
      datePrecision = "multi_day_range";
      endAt = `${validEndDate}T${endHm ?? "17:00"}:00+09:00`;
    } else if (startHm) {
      datePrecision = "exact_time";
      if (endHm && endHm > startHm) {
        endAt = `${validStartDate}T${endHm}:00+09:00`;
      }
    } else {
      datePrecision = "date_only";
    }
  }

  // ステータスもチラシ本文の決定論的判定と照合
  const regexStatus = detectEventStatus(combinedFlyerText);
  const eventStatus: EventStatus =
    parsed.eventStatus !== "scheduled" ? parsed.eventStatus : regexStatus;

  const isFree =
    parsed.isFree !== undefined && parsed.isFree !== null
      ? parsed.isFree
      : detectIsFree(combinedFlyerText)
        ? true
        : null;

  return {
    isEventAnnouncement: parsed.isEventAnnouncement,
    visibilityScope,
    visibilityReason: visReasons.join(" / ") || null,
    eventStatus,
    title: parsed.title?.trim() || null,
    summary: parsed.summary?.trim() || null,
    startAt,
    endAt,
    hasTime,
    datePrecision,
    municipalityHint: resolveMunicipalityHint(parsed.municipalityName ?? parsed.address),
    rawMunicipalityText: parsed.municipalityName?.trim() || null,
    rawVenueName: parsed.venueName?.trim() || null,
    rawAddress: parsed.address?.trim() || null,
    priceText: parsed.priceText?.trim() || null,
    isFree,
    extractedTextSnippet: parsed.extractedTextSnippet?.trim() || null,
    imagesAnalyzed: inlineParts.length,
    model,
  };
}

/** テキスト抽出結果を優先しつつ、不足項目をチラシ画像解析結果で補完する */
export function mergeTextAndImageCandidate(params: {
  textCandidate: ExtractedEventCandidate;
  imageResult: ImageFallbackExtraction;
  organizerName: string;
}): ExtractedEventCandidate {
  const { textCandidate: base, imageResult: img, organizerName } = params;

  const useImageDate = !base.startAt && Boolean(img.startAt);
  const startAt = useImageDate ? img.startAt : base.startAt;
  const endAt = useImageDate ? img.endAt : base.endAt;
  const hasTime = useImageDate ? img.hasTime : base.hasTime;
  const datePrecision = useImageDate ? img.datePrecision : base.datePrecision;

  const isGenericTitle =
    base.title.trim().length < 4 || base.title === `${organizerName} 開催イベント`;
  const title = isGenericTitle && img.title ? img.title : base.title;
  const summary =
    base.summary.trim().length < 15 && img.summary ? img.summary : base.summary;

  const rawVenueName = base.rawVenueName ?? img.rawVenueName;
  const rawAddress = base.rawAddress ?? img.rawAddress;
  const municipalityHint = base.municipalityHint ?? img.municipalityHint;

  const visibilityScope: VisibilityScope =
    base.visibilityScope === "community_limited" || img.visibilityScope === "community_limited"
      ? "community_limited"
      : base.visibilityScope === "unclear" || img.visibilityScope === "unclear"
        ? "unclear"
        : "open_public";

  const eventStatus: EventStatus =
    base.eventStatus !== "scheduled" ? base.eventStatus : img.eventStatus;

  const reviewReasons = base.needsReviewReasons.filter(
    (r) => !(useImageDate && r === "開催日時を明確に特定できず")
  );
  reviewReasons.push(`チラシ画像解析（${img.model}・${img.imagesAnalyzed}枚）で不足情報を補完したため要確認`);
  if (img.visibilityReason && visibilityScope !== "open_public") {
    reviewReasons.push(img.visibilityReason);
  }

  return {
    ...base,
    title: title.slice(0, 80),
    summary: summary.slice(0, 180),
    eventStatus,
    visibilityScope,
    visibilityReason: base.visibilityReason ?? img.visibilityReason,
    startAt,
    endAt,
    hasTime,
    datePrecision,
    municipalityHint,
    rawVenueName,
    rawAddress,
    isFree: base.isFree ?? img.isFree,
    priceText: base.priceText ?? img.priceText,
    confidence: {
      overall: Math.min(base.confidence.overall, 0.8),
      date: useImageDate ? 0.78 : base.confidence.date,
      location: !base.rawVenueName && img.rawVenueName ? 0.78 : base.confidence.location,
    },
    needsReviewReasons: Array.from(new Set(reviewReasons)),
  };
}
