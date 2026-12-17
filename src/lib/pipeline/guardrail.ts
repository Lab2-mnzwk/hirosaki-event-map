import type { IgCollectionMode, VisibilityScope } from "@/types/domain";

export interface Layer1PolicyResult {
  allowed: boolean;
  reason: string;
  matchedHashtags: string[];
}

export interface Layer2VisibilityResult {
  scope: VisibilityScope;
  reasons: string[];
  matchedPhrases: string[];
}

const COMMUNITY_LIMITED_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "フォロワー限定表現", regex: /フォロワー(さん|様)?限定|フォロー(して|中)の方限定/ },
  { label: "常連・会員限定表現", regex: /常連(さん|様)?限定|会員(さん|様)?限定|メンバー限定|生徒(さん|様)?限定|サロン会員/ },
  { label: "身内・関係者限定表現", regex: /身内(向け|のみ)|関係者(のみ|限定)|クローズド(開催|イベント|会)|内輪/ },
  { label: "紹介制・招待制表現", regex: /招待制|紹介制|完全紹介|シークレット(イベント|開催|セール|ライブ)/ },
  { label: "開催場所のDM限定非公開", regex: /(場所|住所|会場).{0,12}(DM|ダイレクトメッセージ).{0,10}(お伝え|お知らせ|案内|お送り)/i },
];

const UNCLEAR_SCOPE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "小規模・常連向けニュアンス", regex: /いつものメンバー|常連さん向け|ひっそり開催|こっそり開催|小さな会/ },
];

export function extractHashtags(text: string): string[] {
  const matches = text.match(/[#＃][^\s#＃、。,.!！?？()（）「」『』【】]+/g) ?? [];
  return matches.map((tag) => tag.replace(/^[#＃]/, "").normalize("NFKC").toLowerCase());
}

/**
 * Layer 1: アカウント単位の収集モード＆ハッシュタグ制御
 * コミュニティ限定投稿を LLM に送る前の入口で確実に弾く。
 */
export function evaluateLayer1Policy(params: {
  caption: string;
  collectionMode: IgCollectionMode;
  optinHashtags: string[];
  optoutHashtags: string[];
}): Layer1PolicyResult {
  const { caption, collectionMode, optinHashtags, optoutHashtags } = params;

  if (collectionMode === "manual_only") {
    return {
      allowed: false,
      reason: "主催者設定が manual_only（手動フォーム専用）のため自動収集対象外",
      matchedHashtags: [],
    };
  }

  const tags = extractHashtags(caption);
  const normalizedOptOut = optoutHashtags.map((t) => t.replace(/^[#＃]/, "").normalize("NFKC").toLowerCase());
  const hitOptOut = tags.filter((t) => normalizedOptOut.includes(t));

  if (hitOptOut.length > 0) {
    return {
      allowed: false,
      reason: `除外ハッシュタグ（#${hitOptOut.join(", #")}）が指定されているため自動除外`,
      matchedHashtags: hitOptOut,
    };
  }

  if (collectionMode === "hashtag_optin_only") {
    const normalizedOptIn = optinHashtags.map((t) => t.replace(/^[#＃]/, "").normalize("NFKC").toLowerCase());
    const hitOptIn = tags.filter((t) => normalizedOptIn.includes(t));
    if (hitOptIn.length === 0) {
      return {
        allowed: false,
        reason: `明示タグ限定モード（hashtag_optin_only）：指定ハッシュタグ（${optinHashtags.map((h) => `#${h}`).join(" / ")}）がないため収集スキップ`,
        matchedHashtags: [],
      };
    }
    return {
      allowed: true,
      reason: `明示オプトインハッシュタグ（#${hitOptIn.join(", #")}）を確認`,
      matchedHashtags: hitOptIn,
    };
  }

  return {
    allowed: true,
    reason: "通常公開モード（除外タグなし）を通過",
    matchedHashtags: [],
  };
}

/**
 * Layer 2: キャプション／チラシテキストからの「コミュニティ限定意図」検知
 */
export function evaluateLayer2Visibility(text: string): Layer2VisibilityResult {
  const normalized = text.normalize("NFKC");
  const matchedLimited: string[] = [];
  const reasons: string[] = [];

  for (const rule of COMMUNITY_LIMITED_PATTERNS) {
    const m = normalized.match(rule.regex);
    if (m) {
      matchedLimited.push(m[0]);
      reasons.push(`${rule.label}（「${m[0]}」）を検知`);
    }
  }

  if (matchedLimited.length > 0) {
    return {
      scope: "community_limited",
      reasons,
      matchedPhrases: matchedLimited,
    };
  }

  const matchedUnclear: string[] = [];
  for (const rule of UNCLEAR_SCOPE_PATTERNS) {
    const m = normalized.match(rule.regex);
    if (m) {
      matchedUnclear.push(m[0]);
      reasons.push(`${rule.label}（「${m[0]}」）のため人間確認が必要`);
    }
  }

  if (matchedUnclear.length > 0) {
    return {
      scope: "unclear",
      reasons,
      matchedPhrases: matchedUnclear,
    };
  }

  return {
    scope: "open_public",
    reasons: [],
    matchedPhrases: [],
  };
}
