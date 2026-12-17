import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDataStore } from "@/lib/data";
import { processExternalIngestBatch } from "@/lib/pipeline/external-ingest";
import { isSafeHttpUrl } from "@/lib/html-safety";
import { isUsableSecret, verifyBearer } from "@/lib/auth/secrets";

const itemSchema = z.object({
  postUrl: z.string().url().refine(isSafeHttpUrl, "http/https のURLのみ指定できます").optional(),
  authorUsername: z.string().max(60).optional(),
  postedAt: z.string().optional(),
  title: z.string().max(120).optional(),
  caption: z.string().max(3000).optional(),
  summary: z.string().max(2000).optional(),
  mediaSummary: z.string().max(1500).optional(),
  venueHint: z.string().max(160).optional(),
  addressHint: z.string().max(200).optional(),
  hashtags: z.array(z.string().max(60)).max(30).optional(),
  minimizedMode: z.boolean().optional(),
  visibility: z.enum(["open_public", "community_limited", "unclear"]).optional(),
});

const webhookPayloadSchema = z.object({
  sourceAgent: z.string().min(1).max(60).default("muse_ai"),
  // requireOptinHashtag / allowedOptinHashtags は送信側から変更できない（送られても無視＝スキーマで除去）
  items: z.array(itemSchema).min(1).max(50),
});

/** 外部AIエージェントが受け口スキーマを確認できるメタ情報エンドポイント */
export async function GET() {
  return NextResponse.json({
    endpoint: "/api/ingest/webhook",
    method: "POST",
    auth: "Authorization: Bearer <INGEST_WEBHOOK_SECRET>",
    privacyDesign: {
      minimizedModeSupported: true,
      guardrailPolicy:
        "標準タグ（#弘前周辺イベントマップ / #弘前イベントマップ 等）必須・送信側からの変更不可。Webhook経由の投稿は全件管理者レビュー後に公開。",
      visibilityField:
        "items[].visibility に open_public / community_limited / unclear を送ってください（元投稿の全文・画像を見た外部AIの判定）。minimizedMode では必須推奨。",
      note: "投稿者名や全文を省き、要約・開催日時・会場・元投稿URL・オプトインハッシュタグのみの最小送信に対応しています。",
      defaultOptinHashtags: ["弘前周辺イベントマップ", "弘前イベントマップ"],
      autoExcludedExpressions: ["フォロワー限定", "常連限定", "会員限定", "身内向け", "DMで場所案内"],
    },
    samplePayload: {
      sourceAgent: "muse_ai",
      items: [
        {
          postUrl: "https://www.instagram.com/p/SAMPLE123/",
          postedAt: "2026-12-17T10:00:00+09:00",
          title: "こみせ冬のクラフト市",
          summary: "12月20日 10:00〜15:00 黒石市中町こみせ通り松の湯交流館で開催。入場無料。",
          venueHint: "中町こみせ通り 松の湯交流館",
          hashtags: ["弘前周辺イベントマップ"],
          minimizedMode: true,
          visibility: "open_public",
        },
      ],
    },
  });
}

export async function POST(req: NextRequest) {
  // fail-closed：シークレット未設定・初期値のままなら受け付けない
  const expectedSecret = process.env.INGEST_WEBHOOK_SECRET;
  if (!isUsableSecret(expectedSecret)) {
    return NextResponse.json(
      { error: "Webhook は無効です（INGEST_WEBHOOK_SECRET が未設定、または初期値・24文字未満です）。" },
      { status: 503 }
    );
  }
  if (!(await verifyBearer(req.headers.get("authorization"), expectedSecret))) {
    return NextResponse.json(
      { error: "Unauthorized: Authorization: Bearer <INGEST_WEBHOOK_SECRET> が必要です。" },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    // 単件オブジェクトが直接送られた場合も items 配列へ自動正規化
    const normalizedBody = Array.isArray(body?.items) ? body : { sourceAgent: body?.sourceAgent ?? "muse_ai", items: [body] };
    const parsed = webhookPayloadSchema.parse(normalizedBody);

    const { results, addedEvents } = await getDataStore().transact(async (store) => {
      const batch = await processExternalIngestBatch({
        store,
        sourceAgent: parsed.sourceAgent,
        items: parsed.items,
        // ガードレールはサーバー側で固定：標準タグ必須・既定タグのみ・自動公開なし（全件レビュー）
        requireOptinHashtag: true,
        enableExternalGeocoding: false,
        autoPublishVerifiedOrganizers: false,
      });

      if (batch.addedEvents.length > 0) {
        store.cronRuns.unshift({
          id: `run-webhook-${crypto.randomUUID()}`,
          jobName: `webhook:${parsed.sourceAgent}`,
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          status: "succeeded",
          itemsProcessed: parsed.items.length,
          itemsFailed: 0,
          summary: `外部AI(${parsed.sourceAgent})より ${parsed.items.length} 件受信 → 登録 ${batch.addedEvents.length} 件（要確認含む）`,
        });
      }
      return batch;
    });

    return NextResponse.json({
      ok: true,
      sourceAgent: parsed.sourceAgent,
      received: parsed.items.length,
      registered: addedEvents.length,
      results,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "ペイロード形式が不正です。", details: err.flatten() }, { status: 400 });
    }
    console.error("[ingest/webhook] Webhook 受信処理に失敗しました。", err);
    return NextResponse.json({ error: "Webhook 受信処理に失敗しました。" }, { status: 500 });
  }
}
