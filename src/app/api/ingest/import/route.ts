import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withPublicationLock, CRAWL_BUSY_MESSAGE } from "@/lib/data";
import { requireAdmin } from "@/lib/auth/admin-session";
import {
  externalItemSchema,
  parseCsvToExternalItems,
  parseMarkdownToExternalItems,
  processExternalIngestBatch,
  type ExternalIngestItem,
} from "@/lib/pipeline/external-ingest";

const importSchema = z.object({
  format: z.enum(["json", "csv", "markdown"]),
  sourceAgent: z.string().min(1).max(60).default("muse_ai_file"),
  requireOptinHashtag: z.boolean().default(true),
  rawContent: z.string().min(5).max(100_000),
});

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = importSchema.parse(body);

    let items: ExternalIngestItem[] = [];
    if (parsed.format === "json") {
      const json = JSON.parse(parsed.rawContent) as unknown;
      if (Array.isArray(json)) {
        items = json as ExternalIngestItem[];
      } else if (json && typeof json === "object" && Array.isArray((json as { items?: unknown }).items)) {
        items = (json as { items: ExternalIngestItem[] }).items;
      } else if (json && typeof json === "object") {
        items = [json as ExternalIngestItem];
      }
    } else if (parsed.format === "csv") {
      items = parseCsvToExternalItems(parsed.rawContent);
    } else {
      items = parseMarkdownToExternalItems(parsed.rawContent);
    }

    if (items.length === 0) {
      return NextResponse.json(
        { error: "取り込み可能なデータ行が見つかりませんでした。フォーマットを確認してください。" },
        { status: 400 }
      );
    }
    if (items.length > 50) {
      return NextResponse.json(
        {
          error: `1回の一括取り込みは最大50件までです（今回 ${items.length}件）。50件以下に分割して取り込んでください。`,
        },
        { status: 400 }
      );
    }

    items = z.array(externalItemSchema).parse(items);
    const lock = await withPublicationLock(async (store) => {
      const batch = await processExternalIngestBatch({
        store,
        sourceAgent: parsed.sourceAgent,
        items,
        requireOptinHashtag: parsed.requireOptinHashtag,
        enableExternalGeocoding: false,
      });

      if (batch.addedEvents.length > 0) {
        store.cronRuns.unshift({
          id: `run-import-${crypto.randomUUID()}`,
          jobName: `import_${parsed.format}:${parsed.sourceAgent}`,
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          status: "succeeded",
          itemsProcessed: items.length,
          itemsFailed: 0,
          summary: `${parsed.format.toUpperCase()} 一括取込（${items.length}件中 ${batch.addedEvents.length}件をレビューキュー/公開へ登録）`,
        });
      }
      return batch;
    });
    if (!lock.acquired) return NextResponse.json({ error: CRAWL_BUSY_MESSAGE }, { status: 409 });
    const { results, addedEvents } = lock.value;

    return NextResponse.json({
      ok: true,
      received: items.length,
      registered: addedEvents.length,
      results,
    });
  } catch (err) {
    if (err instanceof SyntaxError) {
      return NextResponse.json({ error: "JSON の構文エラーがあります。" }, { status: 400 });
    }
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "入力パラメータが不正です。" }, { status: 400 });
    }
    console.error("[ingest/import] 一括取り込み処理に失敗しました。", err);
    return NextResponse.json({ error: "一括取り込み処理に失敗しました。" }, { status: 500 });
  }
}
