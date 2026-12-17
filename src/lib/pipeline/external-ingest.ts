import type { EventRecord, RuntimeStoreData } from "@/types/domain";
import { evaluateLayer1Policy } from "@/lib/pipeline/guardrail";
import { extractEventsFromText } from "@/lib/pipeline/extractor";
import { resolveEventLocation } from "@/lib/pipeline/location";
import { findDuplicateCandidate } from "@/lib/pipeline/dedup";
import { MUNICIPALITY_MAP } from "@/data/municipalities";
import { toSafeHttpUrl } from "@/lib/html-safety";

export interface ExternalIngestItem {
  postUrl?: string;
  authorUsername?: string;
  postedAt?: string;
  title?: string;
  caption?: string;
  summary?: string;
  mediaSummary?: string;
  venueHint?: string;
  addressHint?: string;
  hashtags?: string[];
  minimizedMode?: boolean;
  /**
   * 外部AIが元投稿（全文・画像）を見て判定した公開範囲。
   * minimizedMode では本サーバーの Layer 2 が要約しか見られないため、外部AI側の判定を必須の手掛かりとする。
   */
  visibility?: "open_public" | "community_limited" | "unclear";
}

export interface ExternalIngestItemResult {
  index: number;
  postUrl: string | null;
  status: "queued_for_review" | "auto_published" | "skipped_policy" | "excluded_private" | "out_of_area" | "not_event" | "duplicate_skipped";
  reason: string;
  eventId?: string;
  title?: string;
}

const DEFAULT_OPTIN_HASHTAGS = ["弘前イベントマップ", "弘前周辺イベントマップ", "津軽イベントマップ", "弘前イベント掲載"];
const DEFAULT_OPTOUT_HASHTAGS = ["フォロワー限定", "掲載不要", "身内向け", "クローズド", "常連限定"];

/** CSV (1行目ヘッダー) を ExternalIngestItem[] へパース */
export function parseCsvToExternalItems(csvText: string): ExternalIngestItem[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitCsvLine = (line: string): string[] => {
    const out: string[] = [];
    let current = "";
    let inQuote = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuote && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuote = !inQuote;
        }
      } else if (ch === "," && !inQuote) {
        out.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    out.push(current.trim());
    return out;
  };

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const idx = (names: string[]) => headers.findIndex((h) => names.some((n) => h.includes(n)));

  const iUrl = idx(["url", "permalink", "リンク"]);
  const iAuthor = idx(["author", "user", "投稿者", "アカウント"]);
  const iPosted = idx(["posted", "date", "日時", "投稿日"]);
  const iTitle = idx(["title", "タイトル", "イベント名"]);
  const iCaption = idx(["caption", "本文", "text"]);
  const iSummary = idx(["summary", "要約", "概要"]);
  const iMedia = idx(["media", "画像", "動画", "チラシ"]);
  const iVenue = idx(["venue", "場所", "会場"]);
  const iTags = idx(["tag", "ハッシュタグ"]);

  return lines.slice(1).map((line) => {
    const cols = splitCsvLine(line);
    const rawTags = iTags >= 0 ? cols[iTags] : "";
    return {
      postUrl: iUrl >= 0 ? cols[iUrl] || undefined : undefined,
      authorUsername: iAuthor >= 0 ? cols[iAuthor]?.replace(/^@/, "") || undefined : undefined,
      postedAt: iPosted >= 0 ? cols[iPosted] || undefined : undefined,
      title: iTitle >= 0 ? cols[iTitle] || undefined : undefined,
      caption: iCaption >= 0 ? cols[iCaption] || undefined : undefined,
      summary: iSummary >= 0 ? cols[iSummary] || undefined : undefined,
      mediaSummary: iMedia >= 0 ? cols[iMedia] || undefined : undefined,
      venueHint: iVenue >= 0 ? cols[iVenue] || undefined : undefined,
      hashtags: rawTags ? rawTags.split(/[\s,、;]+/).map((t) => t.replace(/^#/, "")).filter(Boolean) : undefined,
    };
  });
}

/** Markdown 箇条書き / 見出しブロックを ExternalIngestItem[] へパース */
export function parseMarkdownToExternalItems(mdText: string): ExternalIngestItem[] {
  const blocks = mdText
    .split(/\n(?=#{1,3}\s+|---+\s*\n)/)
    .map((b) => b.trim())
    .filter((b) => b.length >= 10);

  return blocks.map((block) => {
    const titleMatch = block.match(/^#{1,3}\s+(.+)/);
    const urlMatch = block.match(/https?:\/\/[^\s)）>]+/);
    const authorMatch = block.match(/(?:投稿者|アカウント|Author)[：:\s]*@?([a-zA-Z0-9._]+)/i);
    const dateMatch = block.match(/(?:投稿日時|日時|Posted)[：:\s]*([^\n]+)/i);
    const venueMatch = block.match(/(?:会場|場所|Venue)[：:\s]*([^\n]+)/i);
    const tags = (block.match(/[#＃][^\s#＃、。,.]+/g) ?? []).map((t) => t.replace(/^[#＃]/, ""));

    return {
      title: titleMatch?.[1]?.trim(),
      postUrl: urlMatch?.[0],
      authorUsername: authorMatch?.[1],
      postedAt: dateMatch?.[1]?.trim(),
      venueHint: venueMatch?.[1]?.trim(),
      summary: block,
      hashtags: tags.length > 0 ? tags : undefined,
      minimizedMode: true,
    };
  });
}

/** 外部AI（Muse AI 等）からのバッチ入力を安全に検証・抽出・登録する */
export async function processExternalIngestBatch(params: {
  store: RuntimeStoreData;
  sourceAgent: string;
  items: ExternalIngestItem[];
  /** 管理者による一括取込のみ指定可（Webhook ではサーバー側で true 固定） */
  requireOptinHashtag?: boolean;
  /** 管理者による一括取込のみ指定可（Webhook では既定タグ固定） */
  allowedOptinHashtags?: string[];
  enableExternalGeocoding?: boolean;
  /**
   * 登録済みアクティブ主催者の投稿を自動公開するか（既定 false）。
   * 外部連携の authorUsername は自己申告で本人確認ができないため、既定では全件レビューキューへ送る。
   */
  autoPublishVerifiedOrganizers?: boolean;
}): Promise<{
  results: ExternalIngestItemResult[];
  addedEvents: EventRecord[];
}> {
  const { store, sourceAgent, items } = params;
  const requireOptin = params.requireOptinHashtag ?? true;
  const optinTags =
    params.allowedOptinHashtags && params.allowedOptinHashtags.length > 0
      ? params.allowedOptinHashtags
      : DEFAULT_OPTIN_HASHTAGS;

  const results: ExternalIngestItemResult[] = [];
  const addedEvents: EventRecord[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    // CSV/Markdown/JSON 一括取込はスキーマ検証を通らないため、ここで http/https 以外を破棄する
    const cleanUrl = toSafeHttpUrl(item.postUrl);

    // 同一URLの重複取込チェック
    if (cleanUrl && store.events.some((e) => e.primarySourceUrl === cleanUrl || e.sources.some((s) => s.url === cleanUrl))) {
      results.push({
        index: i,
        postUrl: cleanUrl,
        status: "duplicate_skipped",
        reason: "同一投稿URLが既に登録済みのためスキップ",
      });
      continue;
    }

    const combinedText = [
      item.title ? `【${item.title}】` : "",
      item.caption ?? "",
      item.summary ?? "",
      item.mediaSummary ? `画像・動画要約: ${item.mediaSummary}` : "",
      item.venueHint ? `会場: ${item.venueHint}` : "",
      item.addressHint ? `住所: ${item.addressHint}` : "",
      item.hashtags && item.hashtags.length > 0
        ? item.hashtags.map((t) => `#${t.replace(/^#/, "")}`).join(" ")
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    // 登録済み主催者と照合（未登録でもタグ付きならレビューキューへ安全に受け入れ）
    const matchedOrg = item.authorUsername
      ? store.organizers.find(
          (o) => o.igUsername?.toLowerCase() === item.authorUsername!.replace(/^@/, "").toLowerCase()
        ) ?? null
      : null;

    // 登録停止・却下済み主催者の投稿は収集しない（オプトアウトの尊重）
    if (matchedOrg && (matchedOrg.status === "paused" || matchedOrg.status === "rejected")) {
      results.push({
        index: i,
        postUrl: cleanUrl,
        status: "skipped_policy",
        reason: `主催者 @${matchedOrg.igUsername} は掲載停止中（${matchedOrg.status}）のため収集対象外`,
      });
      continue;
    }

    // 外部AIが元投稿を見て「限定公開」と判定したものは本文に関わらず除外
    if (item.visibility === "community_limited") {
      results.push({
        index: i,
        postUrl: cleanUrl,
        status: "excluded_private",
        reason: "外部AIが元投稿をコミュニティ限定と判定したため自動除外",
      });
      continue;
    }

    // Layer 1: タグ・収集モード判定
    const policy = evaluateLayer1Policy({
      caption: combinedText,
      collectionMode: matchedOrg
        ? matchedOrg.igCollectionMode
        : requireOptin
          ? "hashtag_optin_only"
          : "all_public_with_optout",
      optinHashtags: matchedOrg?.optinHashtags.length ? matchedOrg.optinHashtags : optinTags,
      optoutHashtags: matchedOrg?.optoutHashtags.length ? matchedOrg.optoutHashtags : DEFAULT_OPTOUT_HASHTAGS,
    });

    if (!policy.allowed) {
      results.push({
        index: i,
        postUrl: cleanUrl,
        status: "skipped_policy",
        reason: policy.reason,
      });
      continue;
    }

    const postedAtIso =
      item.postedAt && !Number.isNaN(new Date(item.postedAt).getTime())
        ? new Date(item.postedAt).toISOString()
        : new Date().toISOString();

    // Layer 2 & 構造化抽出
    const extraction = await extractEventsFromText({
      text: combinedText,
      postedAtIso,
      organizerName: matchedOrg?.displayName ?? (item.authorUsername ? `@${item.authorUsername}` : `${sourceAgent} 経由投稿`),
    });

    if (extraction.events.length === 0) {
      results.push({
        index: i,
        postUrl: cleanUrl,
        status: "not_event",
        reason: `イベント告知外と判定（分類: ${extraction.postClassification}）`,
      });
      continue;
    }

    const cand = extraction.events[0];

    if (cand.visibilityScope === "community_limited") {
      results.push({
        index: i,
        postUrl: cleanUrl,
        status: "excluded_private",
        reason: `Layer 2 コミュニティ限定表現を検知して自動除外（${cand.visibilityReason ?? "限定公開"}）`,
      });
      continue;
    }

    // 位置情報・自治体解決
    const loc = await resolveEventLocation({
      rawText: combinedText,
      rawVenueName: item.venueHint ?? cand.rawVenueName,
      rawAddress: item.addressHint ?? cand.rawAddress,
      hintedMunicipality: cand.municipalityHint,
      venues: store.venues,
      defaultVenueId: matchedOrg?.defaultVenueId ?? null,
      enableExternalGeocoding: params.enableExternalGeocoding ?? false,
    });

    if (loc.status === "out_of_area") {
      results.push({
        index: i,
        postUrl: cleanUrl,
        status: "out_of_area",
        reason: `対象9市町村外（${loc.outsideAreaName ?? "エリア外"}）のため除外`,
      });
      continue;
    }

    const fallbackStartAt =
      cand.startAt ??
      new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10) + "T10:00:00+09:00";

    const dup = findDuplicateCandidate({
      title: item.title ?? cand.title,
      startAt: fallbackStartAt,
      municipalityCode: loc.municipalityCode,
      venueId: loc.venueId,
      organizerId: matchedOrg?.id ?? null,
      existingEvents: store.events,
    });

    // 外部AI経由の投稿は、登録済みアクティブ主催者かつ全条件クリア時のみ自動公開。それ以外は必ず needs_review。
    const canAutoPublish =
      (params.autoPublishVerifiedOrganizers ?? false) &&
      Boolean(matchedOrg && matchedOrg.status === "active") &&
      item.visibility === "open_public" &&
      cand.visibilityScope === "open_public" &&
      cand.eventStatus === "scheduled" &&
      Boolean(loc.municipalityCode) &&
      (loc.locationSource === "master_dict" || loc.locationSource === "geocoding") &&
      Boolean(cand.startAt) &&
      cand.confidence.overall >= 0.85 &&
      !dup;

    const muni = loc.municipalityCode ? MUNICIPALITY_MAP[loc.municipalityCode] : null;
    const reviewReasons = [...cand.needsReviewReasons];
    if (!matchedOrg) reviewReasons.push(`外部AI（${sourceAgent}）経由の未登録アカウント投稿のため公開前確認`);
    if (matchedOrg) {
      reviewReasons.push(
        `投稿者 @${matchedOrg.igUsername} は外部AIの自己申告です。元投稿URLが登録主催者本人のものか確認してください`
      );
    }
    if (item.visibility === "unclear") {
      reviewReasons.push("外部AIが公開範囲を「不明確」と判定（フォロワー限定等でないか確認）");
    }
    if (item.minimizedMode && !item.visibility) {
      reviewReasons.push(
        "最小データ連携で外部AIの公開範囲判定（visibility）が無いため、限定表現チェックは要約文のみ。元投稿で限定公開でないか確認"
      );
    }
    if (dup) reviewReasons.push(`重複候補イベントあり：「${dup.title}」（類似度 ${dup.score}）`);
    if (loc.locationSource === "organizer_default" || loc.locationSource === "unresolved") {
      reviewReasons.push(...loc.notes);
    }

    const newEvent: EventRecord = {
      id: `evt-ext-${crypto.randomUUID()}`,
      organizerId: matchedOrg?.id ?? null,
      organizerName:
        matchedOrg?.displayName ??
        (item.authorUsername ? `@${item.authorUsername}` : `外部AI連携（${sourceAgent}・投稿者名省略）`),
      sourceTrustTier: matchedOrg?.status === "active" ? "verified_organizer" : "community_manual",
      visibilityScope: cand.visibilityScope,
      title: (item.title ?? cand.title).slice(0, 80),
      summary: (item.summary ?? cand.summary).slice(0, 180),
      category: cand.category,
      tags: Array.from(new Set([...cand.tags, ...(item.minimizedMode ? ["最小データ連携"] : []), `via:${sourceAgent}`])),
      isFree: cand.isFree,
      priceText: cand.priceText,
      municipalityCode: loc.municipalityCode,
      venueId: loc.venueId,
      venueName: loc.venueName ?? (muni ? `${muni.name}内（要確認）` : "会場未確定"),
      rawLocationText: item.venueHint ?? cand.rawVenueName,
      resolvedAddress: loc.address ?? (muni ? `青森県${muni.name}` : null),
      resolvedLat: loc.latitude ?? muni?.centerLat ?? null,
      resolvedLng: loc.longitude ?? muni?.centerLng ?? null,
      locationSource: loc.locationSource,
      scheduleNote: cand.startAt ? null : "日時要確認（外部AI連携より仮設定）",
      firstStartAt: fallbackStartAt,
      lastEndAt: cand.endAt,
      occurrences: [
        {
          id: `occ-ext-${crypto.randomUUID()}`,
          startAt: fallbackStartAt,
          endAt: cand.endAt,
          isAllDay: false,
          datePrecision: cand.startAt ? "exact_time" : "date_only",
        },
      ],
      primarySourceUrl: cleanUrl,
      attributionText: `外部AI連携（${sourceAgent}）経由・元投稿へ送客`,
      sources: [
        {
          sourceType: "external_ai_webhook",
          sourceRole: "primary",
          label: `${sourceAgent} 連携${item.authorUsername ? ` (@${item.authorUsername})` : "（要約連携）"}`,
          url: cleanUrl ?? "https://www.instagram.com/",
          publishedAt: postedAtIso,
        },
      ],
      eventStatus: cand.eventStatus,
      extractionConfidence: cand.confidence.overall,
      reviewReasons,
      possibleDuplicateOf: dup?.eventId ?? null,
      publishStatus: canAutoPublish ? "published" : "needs_review",
      createdAt: new Date().toISOString(),
    };

    store.events.unshift(newEvent);
    addedEvents.push(newEvent);

    results.push({
      index: i,
      postUrl: cleanUrl,
      status: canAutoPublish ? "auto_published" : "queued_for_review",
      reason: canAutoPublish
        ? "登録済み主催者かつ自動公開条件をすべて満たしたため公開"
        : `レビューキューへ登録（${reviewReasons[0] ?? "人間確認待ち"}）`,
      eventId: newEvent.id,
      title: newEvent.title,
    });
  }

  return { results, addedEvents };
}
