/**
 * Instagram Graph API (Instagram API with Facebook Login / graph.facebook.com)
 * Business Discovery クライアント
 *
 * 注意:
 * - 純粋な Instagram Login API では business_discovery 非対応
 * - 年齢制限アカウント（酒蔵・シードル工房・バー等）や個人アカウントは取得不可
 * - media_url は約4日（動画は約32時間）で失効するため、DBへ長期直保存せず Storage 一時キャッシュまたは非保存運用とする
 */

export interface IgMediaChild {
  id: string;
  media_type: "IMAGE" | "VIDEO";
  media_url?: string;
  thumbnail_url?: string;
}

export interface IgMediaNode {
  id: string;
  caption?: string;
  media_type: "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM";
  media_url?: string;
  thumbnail_url?: string;
  permalink: string;
  timestamp: string;
  children?: { data: IgMediaChild[] };
}

export interface BusinessDiscoveryResponse {
  igUserId: string;
  username: string;
  name?: string;
  media: IgMediaNode[];
  bucUsagePercent: number;
}

function parseBucUsageHeader(headerValue: string | null): number {
  if (!headerValue) return 0;
  try {
    const parsed = JSON.parse(headerValue) as Record<string, Array<{ call_count?: number; total_time?: number }>>;
    let maxUsage = 0;
    for (const entries of Object.values(parsed)) {
      for (const entry of entries) {
        maxUsage = Math.max(maxUsage, entry.call_count ?? 0, entry.total_time ?? 0);
      }
    }
    return maxUsage;
  } catch {
    return 0;
  }
}

export async function fetchBusinessDiscoveryMedia(params: {
  targetUsername: string;
  limit?: number;
}): Promise<BusinessDiscoveryResponse> {
  const version = process.env.IG_GRAPH_API_VERSION ?? "v21.0";
  const callerId = process.env.IG_CALLER_USER_ID;
  const accessToken = process.env.IG_SYSTEM_USER_ACCESS_TOKEN;

  if (!callerId || !accessToken) {
    throw new Error("Instagram Graph API 環境変数（IG_CALLER_USER_ID / IG_SYSTEM_USER_ACCESS_TOKEN）が未設定です");
  }

  const cleanUsername = params.targetUsername.replace(/^@/, "").trim();
  const limit = Math.min(Math.max(params.limit ?? 10, 1), 25);

  const fields = `business_discovery.username(${cleanUsername}){id,username,name,media.limit(${limit}){id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,children{id,media_type,media_url,thumbnail_url}}}`;
  const url = `https://graph.facebook.com/${version}/${callerId}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(accessToken)}`;

  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  const bucUsagePercent = parseBucUsageHeader(res.headers.get("x-business-use-case-usage"));

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Instagram Business Discovery エラー (${res.status}): ${body.slice(0, 240)}`);
  }

  const json = (await res.json()) as {
    business_discovery?: {
      id: string;
      username: string;
      name?: string;
      media?: { data?: IgMediaNode[] };
    };
  };

  if (!json.business_discovery) {
    throw new Error("business_discovery フィールドが空です（個人・非公開・年齢制限アカウントの可能性）");
  }

  return {
    igUserId: json.business_discovery.id,
    username: json.business_discovery.username,
    name: json.business_discovery.name,
    media: json.business_discovery.media?.data ?? [],
    bucUsagePercent,
  };
}

/** 動画・著作権音源欠落を考慮し、LLM解析に使える画像URL（最大3枚）を安全に抽出する */
export function extractAnalyzableImageUrls(node: IgMediaNode, maxImages = 3): string[] {
  const urls: string[] = [];
  if (node.media_type === "CAROUSEL_ALBUM" && node.children?.data) {
    for (const child of node.children.data) {
      const candidate = child.media_type === "IMAGE" ? child.media_url : child.thumbnail_url;
      if (candidate) urls.push(candidate);
      if (urls.length >= maxImages) break;
    }
  } else if (node.media_type === "IMAGE" && node.media_url) {
    urls.push(node.media_url);
  } else if (node.thumbnail_url) {
    urls.push(node.thumbnail_url);
  }
  return urls;
}
