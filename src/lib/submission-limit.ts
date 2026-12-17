import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const WINDOW_MS = 10 * 60 * 1000;

interface MemoryBucket {
  hits: number;
  expiresAt: number;
}

const memoryBuckets = new Map<string, MemoryBucket>();

function extractClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

function hashBucketKey(scope: string, ip: string): string {
  const salt =
    process.env.ADMIN_SESSION_SECRET ||
    process.env.CRON_SECRET ||
    "hirosaki-event-map-local-rate-salt";
  return crypto.createHmac("sha256", salt).update(`${scope}:${ip}`).digest("hex");
}

function consumeMemoryLimit(bucket: string, limit: number): number {
  const now = Date.now();
  // 期限切れを間引く
  if (memoryBuckets.size > 500) {
    for (const [k, v] of memoryBuckets.entries()) {
      if (v.expiresAt <= now) memoryBuckets.delete(k);
    }
  }
  const existing = memoryBuckets.get(bucket);
  if (!existing || existing.expiresAt <= now) {
    memoryBuckets.set(bucket, { hits: 1, expiresAt: now + WINDOW_MS });
    return 0;
  }
  if (existing.hits < limit) {
    existing.hits += 1;
    return 0;
  }
  return Math.max(1, Math.ceil((existing.expiresAt - now) / 1000));
}

/**
 * 10分間の送信回数制限を消費する。
 * 許可されれば null、超過時は HTTP 429 レスポンスを返す。
 * DATA_BACKEND=supabase 時は consume_submission_limit RPC を使用し、
 * 0005 マイグレーション未適用時でもサービス停止しないようメモリへフォールバックする。
 */
export async function enforceSubmissionLimit(
  req: NextRequest,
  scope: "submit" | "parse" | "register",
  limit: number
): Promise<NextResponse | null> {
  const ip = extractClientIp(req);
  const bucket = hashBucketKey(scope, ip);
  let retryAfterSec = 0;

  const useSupabase =
    process.env.DATA_BACKEND?.trim().toLowerCase() === "supabase" &&
    Boolean(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

  if (useSupabase) {
    try {
      const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)!;
      const client = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await client.rpc("consume_submission_limit", {
        p_bucket: bucket,
        p_limit: limit,
      });
      if (!error && typeof data === "number") {
        retryAfterSec = data;
      } else {
        retryAfterSec = consumeMemoryLimit(bucket, limit);
      }
    } catch {
      retryAfterSec = consumeMemoryLimit(bucket, limit);
    }
  } else {
    retryAfterSec = consumeMemoryLimit(bucket, limit);
  }

  if (retryAfterSec > 0) {
    return NextResponse.json(
      {
        error: `短時間に送信が集中しています。約 ${Math.ceil(retryAfterSec / 60)} 分後に再度お試しください。`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfterSec) },
      }
    );
  }
  return null;
}
