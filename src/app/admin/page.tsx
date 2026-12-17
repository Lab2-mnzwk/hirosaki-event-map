"use client";

import { EventSchedule } from "@/components/EventSchedule";
import { effectiveTags } from "@/lib/pipeline/guardrail";

import { useCallback, useEffect, useState } from "react";
import {
  ShieldCheck,
  Check,
  EyeOff,
  AlertTriangle,
  Archive,
  Webhook,
  FlaskConical,
  Database,
  Copy,
  Upload,
  PlayCircle,
  Building2,
  Instagram,
  ExternalLink,
} from "lucide-react";
import type {
  CronRunRecord,
  EventRecord,
  IgCollectionMode,
  OfficialSource,
  Organizer,
  Venue,
} from "@/types/domain";
import { MUNICIPALITY_MAP } from "@/data/municipalities";
import { formatJstDateLabel, getJstKeyFromIso } from "@/lib/date-utils";
import { toSafeHttpUrl } from "@/lib/html-safety";

function getSafeSourceLinks(ev: EventRecord): Array<{ label: string; url: string }> {
  const seen = new Set<string>();
  const links: Array<{ label: string; url: string }> = [];
  const primarySafe = toSafeHttpUrl(ev.primarySourceUrl);
  for (const s of ev.sources ?? []) {
    const safe = toSafeHttpUrl(s.url);
    if (!safe || seen.has(safe)) continue;
    seen.add(safe);
    links.push({ label: s.label || "参考元ページ", url: safe });
  }
  if (primarySafe && !seen.has(primarySafe)) {
    links.unshift({ label: ev.attributionText || "参考元ページ", url: primarySafe });
  }
  return links;
}

/** 管理API呼び出し：セッション切れ（401）ならログイン画面へ戻す */
async function adminFetch(input: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  if (res.status === 401) {
    window.location.href = `/admin/login?next=${encodeURIComponent("/admin")}`;
  }
  return res;
}

async function handleLogout() {
  await fetch("/api/admin/login", { method: "DELETE" });
  window.location.href = "/admin/login";
}

interface AdminOverview {
  reviewQueue: EventRecord[];
  publishedEvents?: EventRecord[];
  publishedCount: number;
  excludedPrivateCount: number;
  organizers: Organizer[];
  officialSources: OfficialSource[];
  venues: Venue[];
  cronRuns: CronRunRecord[];
}

interface SimulationResult {
  decision: string;
  decisionLabel: string;
  layer1: { allowed: boolean; reason: string; matchedHashtags: string[] };
  extraction: {
    postClassification: string;
    events: Array<{
      title: string;
      visibilityScope: string;
      visibilityReason: string | null;
      eventStatus: string;
      confidence: { overall: number; date: number; location: number };
      needsReviewReasons: string[];
    }>;
  } | null;
  location: {
    status: string;
    municipalityCode: string | null;
    venueName: string | null;
    address: string | null;
    locationSource: string;
    notes: string[];
  } | null;
  duplicate: { eventId: string; title: string; score: number } | null;
}

const SAMPLE_WEBHOOK_JSON = JSON.stringify(
  {
    sourceAgent: "muse_ai",
    items: [
      {
        postUrl: "https://www.instagram.com/p/MUSE_DEMO_001/",
        postedAt: "2026-12-17T09:00:00+09:00",
        title: "ふじさき冬あそび＆りんご甘酒ふるまい",
        summary: "12月22日 10:00〜14:00 ふじさき食彩テラスで開催。入場無料、親子向け雪あそびコーナーあり。",
        venueHint: "ふじさき食彩テラス",
        hashtags: ["弘前イベントマップ"],
        minimizedMode: true,
        visibility: "open_public",
      },
      {
        postUrl: "https://www.instagram.com/p/MUSE_DEMO_PRIVATE/",
        postedAt: "2026-12-17T09:30:00+09:00",
        title: "フォロワー様限定 冬のシークレット試食会",
        summary: "12月23日開催。フォロワー限定、場所の詳細は参加確定後にDMでお伝えします。\n#弘前周辺イベントマップ",
        hashtags: ["弘前イベントマップ"],
        minimizedMode: true,
      },
    ],
  },
  null,
  2
);

const MUSE_PROMPT_TEMPLATE = `Instagramでハッシュタグ「#弘前周辺イベントマップ」（または「#弘前イベントマップ」）が付いた直近7日間の公開投稿を集めてください。
プライバシー配慮のため、投稿者名や本文全文は送らず、以下の最小項目のみJSON形式でまとめてください：
- postUrl（元投稿URL）
- postedAt（投稿日時 ISO8601）
- title（イベント名）
- summary（開催日時・会場・料金・対象など120字以内の要約）
- venueHint（会場名または住所）
- hashtags（付いていたタグ配列）
- minimizedMode: true
※「フォロワー限定」「常連限定」「DMで場所案内」などクローズドな告知は除外してください。`;

const GUARDRAIL_PRESETS = [
  {
    label: "1. 一般公開マルシェ（#弘前周辺イベントマップあり）",
    mode: "hashtag_optin_only" as IgCollectionMode,
    caption:
      "【冬のこみせクラフト市】\n12月24日 10:00〜15:30\n会場：中町こみせ通り 松の湯交流館\n入場無料・親子向けワークショップあり！\n#弘前周辺イベントマップ #黒石市",
  },
  {
    label: "2. フォロワー限定＋DM場所案内（Layer 2 除外）",
    mode: "all_public_with_optout" as IgCollectionMode,
    caption:
      "常連さん＆フォロワー限定で年末のお茶会をやります！\n12月26日 18:00〜\n場所の詳細は参加確定後にDMでお伝えします。",
  },
  {
    label: "3. 五所川原市開催（9市町村外で自動除外）",
    mode: "all_public_with_optout" as IgCollectionMode,
    caption:
      "【五所川原 冬のパンマルシェ】\n12月25日 10:00〜16:00\n会場：五所川原市 ELMホール\n入場無料\n#弘前周辺イベントマップ",
  },
  {
    label: "4. 明示タグなし（Layer 1 スキップ保護）",
    mode: "hashtag_optin_only" as IgCollectionMode,
    caption:
      "岩木あそべーるで12月27日 11:00〜14:00 地域の小さな読書会を開きます。",
  },
];

export default function AdminDashboardPage() {
  const [tab, setTab] = useState<"review" | "external_ai" | "simulator" | "masters">("review");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  // External AI import state（本番誤登録防止のため初期値は空）
  const [importFormat, setImportFormat] = useState<"json" | "csv" | "markdown">("json");
  const [importText, setImportText] = useState("");
  const [reviewSubTab, setReviewSubTab] = useState<"pending" | "published">("pending");
  const [importRequireTag, setImportRequireTag] = useState(true);
  const [importResult, setImportResult] = useState<{
    received: number;
    registered: number;
    results: Array<{ index: number; status: string; reason: string; title?: string }>;
  } | null>(null);
  const [importing, setImporting] = useState(false);

  // Simulator state
  const [simMode, setSimMode] = useState<IgCollectionMode>("hashtag_optin_only");
  const [simCaption, setSimCaption] = useState(GUARDRAIL_PRESETS[0].caption);
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [simulating, setSimulating] = useState(false);

  // Official live crawl state
  const [officialUrl, setOfficialUrl] = useState(
    "https://www.city.hirosaki.aomori.jp/oshirase/jouhou/plat-machidukuri.html"
  );
  const [crawlingOfficial, setCrawlingOfficial] = useState(false);
  const [crawlReport, setCrawlReport] = useState<{
    pagesVisited: number;
    eventsUpserted: number;
    perMunicipality?: Record<string, { pagesVisited: number; eventsUpserted: number; errors: number }>;
    results: Array<{ municipalityCode?: string; url: string; pageTitle: string; extractedCount: number; skippedReason?: string }>;
  } | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch("/api/admin/overview");
      if (!res.ok) return;
      const json = (await res.json()) as AdminOverview;
      setOverview(json);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const handleReviewAction = async (
    eventId: string,
    action: "publish" | "exclude_private" | "archive" | "mark_cancelled" | "mark_postponed"
  ) => {
    const res = await adminFetch("/api/admin/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventId, action }),
    });
    if (res.ok) {
      showToast("イベントのステータスを更新しました。");
      loadOverview();
    } else {
      showToast((await res.json().catch(() => null))?.error ?? "更新できませんでした。");
      if (res.status === 409) loadOverview();
    }
  };

  const handleOrganizerUpdate = async (
    id: string,
    payload: { status?: Organizer["status"]; igCollectionMode?: IgCollectionMode }
  ) => {
    const res = await adminFetch("/api/organizers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...payload }),
    });
    if (res.ok) {
      showToast("主催者設定を更新しました。");
      loadOverview();
    } else {
      showToast((await res.json().catch(() => null))?.error ?? "更新できませんでした。");
      if (res.status === 409) loadOverview();
    }
  };

  const handleImportSubmit = async () => {
    setImporting(true);
    setImportResult(null);
    try {
      const res = await adminFetch("/api/ingest/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: importFormat,
          sourceAgent: "muse_ai",
          requireOptinHashtag: importRequireTag,
          rawContent: importText,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error ?? "取り込みエラー");
      } else {
        setImportResult(json);
        showToast(`${json.received}件を解析し、${json.registered}件を登録しました。`);
        loadOverview();
      }
    } finally {
      setImporting(false);
    }
  };

  const handleSimulate = async () => {
    setSimulating(true);
    try {
      const res = await adminFetch("/api/admin/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caption: simCaption,
          collectionMode: simMode,
        }),
      });
      const json = (await res.json()) as SimulationResult;
      setSimResult(json);
    } finally {
      setSimulating(false);
    }
  };

  const [runningCron, setRunningCron] = useState(false);

  const handleDryRunCron = async (scope: "all" | "instagram" = "all") => {
    setRunningCron(true);
    try {
      const url = scope === "instagram" ? "/api/cron/pipeline?scope=instagram" : "/api/cron/pipeline";
      const res = await adminFetch(url);
      const json = (await res.json().catch(() => ({}))) as { mode?: string; logs?: string[]; error?: string };
      if (res.ok) {
        showToast(`実行完了 (${json.mode ?? "ok"}): ${(json.logs ?? []).join(" / ")}`);
        loadOverview();
      } else {
        showToast(json.error ?? `バッチ実行に失敗しました（HTTP ${res.status}）`);
      }
    } catch {
      showToast("バッチ実行中に通信エラーまたはタイムアウトが発生しました。");
    } finally {
      setRunningCron(false);
    }
  };

  const handleCrawlOfficial = async (mode: "all_9_municipalities" | "hirosaki_index" | "single_url") => {
    setCrawlingOfficial(true);
    setCrawlReport(null);
    try {
      const payload =
        mode === "single_url"
          ? { mode: "single_url", url: officialUrl }
          : mode === "hirosaki_index"
            ? { mode: "hirosaki_index" }
            : { mode: "all_9_municipalities" };
      const res = await adminFetch("/api/admin/crawl-official", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error ?? "実巡回に失敗しました。");
      } else {
        setCrawlReport(json);
        showToast(`公的サイト実巡回完了：${json.pagesVisited}ページ解析 → ${json.eventsUpserted}件を抽出（確認待ちを含む）`);
        loadOverview();
      }
    } finally {
      setCrawlingOfficial(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto w-full px-4 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#162a42] flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-[#2d6a4f]" />
            管理コンソール・外部AI連携ハブ
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            要確認レビュー・外部AI（Muse AI等）Webhook/一括取込・3層プライバシーガードレール検証・9市町村マスター管理
          </p>
        </div>

        {overview && (
          <div className="flex items-center gap-2 text-xs">
            <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold">
              公開中 {overview.publishedCount}件
            </span>
            <span className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold">
              要確認 {overview.reviewQueue.length}件
            </span>
            <span className="px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 font-bold">
              限定除外 {overview.excludedPrivateCount}件
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="px-3 py-1.5 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 font-semibold"
            >
              ログアウト
            </button>
          </div>
        )}
      </div>

      {toast && (
        <div className="bg-[#162a42] text-white text-xs font-medium px-4 py-2.5 rounded-xl shadow-md">
          {toast}
        </div>
      )}

      {/* タブナビ */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {[
          { id: "review", label: `レビューキュー (${overview?.reviewQueue.length ?? 0})`, icon: ShieldCheck },
          { id: "external_ai", label: "外部AI連携 (Webhook / ファイル取込)", icon: Webhook },
          { id: "simulator", label: "3層ガードレール検証", icon: FlaskConical },
          { id: "masters", label: "公的ソース・主催者・会場マスター", icon: Database },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                active
                  ? "bg-[#162a42] text-white"
                  : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: レビューキュー＆公開中イベント管理 */}
      {tab === "review" && (
        <div className="space-y-4">
          <div className="inline-flex bg-slate-100 rounded-xl p-1 text-xs">
            <button
              type="button"
              onClick={() => setReviewSubTab("pending")}
              className={`px-3 py-1.5 rounded-lg font-bold transition-colors ${
                reviewSubTab === "pending" ? "bg-white text-[#162a42] shadow-xs" : "text-slate-600"
              }`}
            >
              承認待ち（{overview?.reviewQueue.length ?? 0}件）
            </button>
            <button
              type="button"
              onClick={() => setReviewSubTab("published")}
              className={`px-3 py-1.5 rounded-lg font-bold transition-colors ${
                reviewSubTab === "published" ? "bg-white text-[#162a42] shadow-xs" : "text-slate-600"
              }`}
            >
              公開中イベント（{overview?.publishedCount ?? 0}件）
            </button>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">読み込み中...</div>
          ) : reviewSubTab === "published" ? (
            <div className="space-y-2.5">
              {(overview?.publishedEvents ?? []).length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                  公開中のイベントはありません。
                </div>
              ) : (
                (overview?.publishedEvents ?? []).map((ev) => {
                  const sourceLinks = getSafeSourceLinks(ev);
                  return (
                  <div
                    key={ev.id}
                    className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900">
                          {ev.sourceTrustTier === "official" ? "自治体・公的" : "地域・民間"}
                        </span>
                        <span className="text-slate-500">
                          {ev.municipalityCode ? MUNICIPALITY_MAP[ev.municipalityCode]?.name : "未確定"}
                        </span>
                        <span className="text-slate-400">
                          {formatJstDateLabel(getJstKeyFromIso(ev.firstStartAt)).full}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-[#162a42] break-words">{ev.title}</div>
                      <div className="text-xs text-slate-500 break-words">
                        {ev.venueName} ／ {ev.organizerName}
                      </div>
                      {sourceLinks.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
                          {sourceLinks.map((src) => (
                            <a
                              key={src.url}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 hover:text-sky-900 underline underline-offset-2 break-all"
                            >
                              <ExternalLink className="w-3 h-3 shrink-0" />
                              <span>{src.label}</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleReviewAction(ev.id, "archive")}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-rose-50 hover:text-rose-800 hover:border-rose-300 text-xs font-semibold shrink-0"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      非公開（アーカイブ）
                    </button>
                  </div>
                  );
                })
              )}
            </div>
          ) : !overview || overview.reviewQueue.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
              現在レビュー待ちのイベントはありません。
            </div>
          ) : (
            overview.reviewQueue.map((ev) => {
              const sourceLinks = getSafeSourceLinks(ev);
              return (
              <div
                key={ev.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                        要確認 (確度 {Math.round(ev.extractionConfidence * 100)}%)
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                          ev.visibilityScope === "open_public"
                            ? "bg-emerald-100 text-emerald-900"
                            : "bg-rose-100 text-rose-900"
                        }`}
                      >
                        公開範囲判定: {ev.visibilityScope}
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {ev.municipalityCode ? MUNICIPALITY_MAP[ev.municipalityCode]?.name : "自治体未確定"}
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        位置根拠: {ev.locationSource}
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-[#162a42] break-words">{ev.title}</h2>
                    <div className="text-xs text-slate-500">
                      {ev.organizerName} ／ {ev.venueName}
                    </div>
                    {ev.scheduleNote?.includes("仮設定") ? "開催日未確定・再登録が必要です" : <EventSchedule event={ev} />}
                  </div>
                  {sourceLinks[0] && (
                    <a
                      href={sourceLinks[0].url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-bold shrink-0 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>参考元を確認</span>
                    </a>
                  )}
                </div>

                {sourceLinks.length > 0 ? (
                  <div className="flex flex-col gap-1 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs">
                    <span className="text-[11px] font-bold text-slate-500">参考元情報</span>
                    {sourceLinks.map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-start gap-1.5 text-sky-800 hover:text-sky-950 underline underline-offset-2 break-all"
                      >
                        <ExternalLink className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <span>
                          <strong className="font-semibold">{src.label}</strong>
                          <span className="ml-1.5 text-[11px] text-slate-500 no-underline">{src.url}</span>
                        </span>
                      </a>
                    ))}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400">※ 参考元URLは登録されていません</div>
                )}

                <p className="text-xs text-slate-700 bg-[#faf9f6] p-3 rounded-xl border border-slate-200/70">
                  {ev.summary}
                </p>

                {ev.reviewReasons.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-950 space-y-1">
                    <div className="font-bold">自動レビュー振分理由：</div>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {ev.reviewReasons.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleReviewAction(ev.id, "publish")}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2d6a4f] hover:bg-emerald-800 text-white text-xs font-bold"
                  >
                    <Check className="w-3.5 h-3.5" />
                    承認して地図へ公開
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReviewAction(ev.id, "exclude_private")}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    コミュニティ限定として非公開除外
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReviewAction(ev.id, "mark_postponed")}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    延期ステータスで公開
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReviewAction(ev.id, "archive")}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 text-xs font-semibold"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    却下・アーカイブ
                  </button>
                </div>
              </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: 外部AI連携（Muse AI 等 Webhook & JSON/CSV/Markdown 一括取込） */}
      {tab === "external_ai" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="text-sm font-bold text-[#162a42] flex items-center gap-2">
                <Webhook className="w-4 h-4 text-[#c84b31]" />
                直接送信 Webhook API 受け口
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Muse AI や n8n / Zapier 等の外部AIから直接 JSON を送信できる受け口です。
                投稿者名や本文全文を省いた<strong>「要約＋URL＋日時＋会場＋オプトインタグ」の最小項目送信（minimizedMode）</strong>にも対応しています。
              </p>
              <div className="bg-slate-900 text-slate-100 rounded-xl p-3 text-[11px] font-mono overflow-x-auto space-y-1">
                <div className="text-emerald-400">POST /api/ingest/webhook</div>
                <div>Authorization: Bearer &lt;INGEST_WEBHOOK_SECRET&gt;</div>
                <div>Content-Type: application/json</div>
                <div className="text-slate-400 pt-1"># スキーマ確認: GET /api/ingest/webhook</div>
              </div>
              <div className="text-[11px] text-slate-500">
                ※ 受信した全データは自動で <strong>Layer 1（タグ確認）→ Layer 2（フォロワー限定・DM場所案内の自動除外）→ 9市町村判定</strong> を通過し、未登録アカウント分は必ずレビューキューへ安全に保留されます。
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-[#162a42]">外部AI（Muse AI等）向け依頼テンプレート</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(MUSE_PROMPT_TEMPLATE);
                    showToast("依頼プロンプトをコピーしました。");
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                >
                  <Copy className="w-3.5 h-3.5" />
                  コピー
                </button>
              </div>
              <pre className="text-[11px] bg-[#faf9f6] border border-slate-200 rounded-xl p-3 whitespace-pre-wrap text-slate-700 leading-relaxed">
                {MUSE_PROMPT_TEMPLATE}
              </pre>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-[#162a42] flex items-center gap-2">
                <Upload className="w-4 h-4 text-[#2d6a4f]" />
                ファイル／ペースト一括取り込み（JSON / CSV / Markdown）
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setImportFormat("json");
                    setImportText(SAMPLE_WEBHOOK_JSON);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-600"
                >
                  サンプルを挿入
                </button>
                <div className="inline-flex bg-slate-100 rounded-lg p-0.5 text-xs">
                  {(["json", "csv", "markdown"] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setImportFormat(fmt)}
                      className={`px-2.5 py-1 rounded-md font-semibold uppercase ${
                        importFormat === fmt ? "bg-white text-[#162a42] shadow-xs" : "text-slate-500"
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <textarea
              rows={12}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              className="w-full font-mono text-xs p-3 border border-slate-300 rounded-xl bg-slate-50 focus:bg-white"
              placeholder={'外部AIが出力した JSON / CSV / Markdown を貼り付けてください。\n例: { "sourceAgent": "muse_ai", "items": [ { "postUrl": "https://www.instagram.com/p/...", "title": "...", "summary": "...", "hashtags": ["#弘前周辺イベントマップ"], "visibility": "open_public" } ] }'}
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={importRequireTag}
                  onChange={(e) => setImportRequireTag(e.target.checked)}
                  className="accent-[#162a42]"
                />
                <span>オプトインタグ（#弘前周辺イベントマップ / #弘前イベントマップ）を必須にする（解除はInstagram以外の公的情報用）</span>
              </label>

              <button
                type="button"
                disabled={importing}
                onClick={handleImportSubmit}
                className="px-4 py-2 rounded-xl bg-[#162a42] hover:bg-[#1e3a5f] text-white text-xs font-bold disabled:opacity-50"
              >
                {importing ? "解析・取り込み中..." : "ガードレールを通して取り込む"}
              </button>
            </div>

            {importResult && (
              <div className="border-t border-slate-200 pt-3 space-y-2">
                <div className="text-xs font-bold text-[#162a42]">
                  取込結果：受信 {importResult.received}件 ／ 登録 {importResult.registered}件
                </div>
                <div className="space-y-1.5">
                  {importResult.results.map((r) => (
                    <div
                      key={r.index}
                      className="text-xs p-2.5 rounded-xl border border-slate-200 bg-[#faf9f6] flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-bold mr-2">#{r.index + 1}</span>
                        {r.title && <span className="font-semibold text-[#162a42] mr-2">{r.title}</span>}
                        <span className="text-slate-600">{r.reason}</span>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          r.status === "queued_for_review" || r.status === "auto_published"
                            ? "bg-emerald-100 text-emerald-900"
                            : "bg-rose-100 text-rose-900"
                        }`}
                      >
                        {r.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: 3層ガードレール検証シミュレーター */}
      {tab === "simulator" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="text-sm font-bold text-[#162a42]">テスト投稿プリセット</div>
            <div className="flex flex-wrap gap-1.5">
              {GUARDRAIL_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setSimMode(p.mode);
                    setSimCaption(p.caption);
                  }}
                  className="text-[11px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 font-medium text-slate-700"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700">主催者の収集モード</label>
              <select
                value={simMode}
                onChange={(e) => setSimMode(e.target.value as IgCollectionMode)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
              >
                <option value="hashtag_optin_only">hashtag_optin_only（指定タグ付きのみ収集）</option>
                <option value="all_public_with_optout">all_public_with_optout（旧設定・標準タグ必須）</option>
                <option value="manual_only">manual_only（手動フォーム専用）</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700">Instagram キャプション／チラシ抜粋</label>
              <textarea
                rows={6}
                value={simCaption}
                onChange={(e) => setSimCaption(e.target.value)}
                className="w-full p-3 text-xs border border-slate-300 rounded-xl"
              />
            </div>

            <button
              type="button"
              disabled={simulating}
              onClick={handleSimulate}
              className="w-full py-2.5 rounded-xl bg-[#162a42] hover:bg-[#1e3a5f] text-white text-xs font-bold"
            >
              {simulating ? "判定中..." : "3層ガードレール＆9市町村解決を実行"}
            </button>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="text-sm font-bold text-[#162a42]">判定結果レポート</div>
            {!simResult ? (
              <p className="text-xs text-slate-500">
                左のプリセットを選ぶか任意の告知文を入力して実行すると、Layer 1（タグ保護）→ Layer 2（限定表現検知）→ 会場辞書＆9市町村判定の結果が表示されます。
              </p>
            ) : (
              <div className="space-y-3 text-xs">
                <div
                  className={`p-3 rounded-xl font-bold border ${
                    simResult.decision === "published"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                      : simResult.decision === "needs_review"
                        ? "bg-amber-50 border-amber-200 text-amber-900"
                        : "bg-rose-50 border-rose-200 text-rose-900"
                  }`}
                >
                  最終判定：{simResult.decisionLabel}
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="font-bold text-slate-700">Layer 1（タグ・収集モード判定）</div>
                  <div>通過：{simResult.layer1.allowed ? "YES" : "NO（ここで遮断）"}</div>
                  <div className="text-slate-600">{simResult.layer1.reason}</div>
                </div>

                {simResult.extraction?.events?.[0] && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="font-bold text-slate-700">Layer 2（公開範囲＆構造化抽出）</div>
                    <div>タイトル：{simResult.extraction.events[0].title}</div>
                    <div>
                      公開範囲：<strong>{simResult.extraction.events[0].visibilityScope}</strong>
                      {simResult.extraction.events[0].visibilityReason && `（${simResult.extraction.events[0].visibilityReason}）`}
                    </div>
                    <div>
                      確度：総合 {simResult.extraction.events[0].confidence.overall}（日時 {simResult.extraction.events[0].confidence.date} / 場所 {simResult.extraction.events[0].confidence.location}）
                    </div>
                  </div>
                )}

                {simResult.location && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="font-bold text-slate-700">位置情報・9市町村解決</div>
                    <div>
                      結果：{simResult.location.status} ／ 自治体：{simResult.location.municipalityCode ?? "対象外/未確定"} ／ 根拠：{simResult.location.locationSource}
                    </div>
                    {simResult.location.venueName && <div>会場：{simResult.location.venueName}</div>}
                    <div className="text-slate-600">{simResult.location.notes.join(" / ")}</div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: 公的ソース・主催者・会場マスター */}
      {tab === "masters" && overview && (
        <div className="space-y-6">
          {/* バッチ実行＆公的サイト実巡回 */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-[#162a42]">全9市町村 公的サイト実巡回＆日次統合バッチ</div>
                <div className="text-[11px] text-slate-500">
                  弘前市＋隣接8市町村（黒石・平川・大鰐・藤崎・板柳・鶴田・つがる・西目屋）の公式・観光協会サイトをHTTP実取得し、和暦・複数回シリーズを解析して地図へ反映します。
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={crawlingOfficial}
                  onClick={() => handleCrawlOfficial("all_9_municipalities")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2d6a4f] hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  {crawlingOfficial ? "実巡回中..." : "全9市町村を一括実巡回"}
                </button>
                <button
                  type="button"
                  disabled={crawlingOfficial}
                  onClick={() => handleCrawlOfficial("hirosaki_index")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700/90 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50"
                >
                  弘前市のみ巡回
                </button>
                <button
                  type="button"
                  disabled={crawlingOfficial || runningCron}
                  onClick={() => handleDryRunCron("instagram")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#d62976] hover:bg-pink-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  <Instagram className="w-3.5 h-3.5" />
                  {runningCron ? "実行中..." : "Instagramのみ巡回"}
                </button>
                <button
                  type="button"
                  disabled={crawlingOfficial || runningCron}
                  onClick={() => handleDryRunCron("all")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#162a42] text-white text-xs font-bold disabled:opacity-50"
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  {runningCron ? "実行中..." : "統合Cronを実行"}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 items-center bg-[#faf9f6] p-3 rounded-xl border border-slate-200">
              <input
                type="url"
                value={officialUrl}
                onChange={(e) => setOfficialUrl(e.target.value)}
                placeholder="https://www.city.hirosaki.aomori.jp/oshirase/jouhou/plat-machidukuri.html"
                className="flex-1 min-w-[260px] px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              />
              <button
                type="button"
                disabled={crawlingOfficial}
                onClick={() => handleCrawlOfficial("single_url")}
                className="px-3 py-1.5 rounded-lg bg-[#c84b31] hover:bg-rose-800 text-white text-xs font-bold disabled:opacity-50"
              >
                このURLを単発実取得
              </button>
            </div>

            {crawlReport && (
              <div className="space-y-2 border-t border-slate-200 pt-3">
                <div className="text-xs font-bold text-[#162a42]">
                  実巡回結果：{crawlReport.pagesVisited}ページ解析 ／ {crawlReport.eventsUpserted}件を抽出（確認待ちを含む）
                </div>
                {crawlReport.perMunicipality && (
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(crawlReport.perMunicipality).map(([code, stat]) => (
                      <span
                        key={code}
                        className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700"
                      >
                        {MUNICIPALITY_MAP[code as keyof typeof MUNICIPALITY_MAP]?.name ?? code}: {stat.pagesVisited}p /{" "}
                        <strong className="text-emerald-800">{stat.eventsUpserted}件</strong>
                      </span>
                    ))}
                  </div>
                )}
                {crawlReport.results.slice(0, 20).map((r) => (
                  <div
                    key={r.url}
                    className="text-xs p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-start justify-between gap-3 overflow-hidden"
                  >
                    <span className="font-medium text-slate-700 min-w-0 flex-1 break-words leading-snug">
                      {r.municipalityCode
                        ? `[${MUNICIPALITY_MAP[r.municipalityCode as keyof typeof MUNICIPALITY_MAP]?.name ?? r.municipalityCode}] `
                        : ""}
                      {r.pageTitle || r.url}
                    </span>
                    <span className="text-[11px] font-bold text-emerald-800 shrink-0 text-right">
                      {r.extractedCount > 0 ? `抽出 ${r.extractedCount}件` : r.skippedReason ?? "0件"}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1.5">
              {overview.cronRuns.slice(0, 5).map((run) => (
                <div
                  key={run.id}
                  className="text-xs p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-3 overflow-hidden"
                >
                  <div className="min-w-0 flex-1 break-words leading-relaxed">
                    <span className="font-bold text-[#162a42] mr-2">{run.jobName}</span>
                    <span className="text-slate-600">{run.summary}</span>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0 whitespace-nowrap">
                    {new Date(run.startedAt).toLocaleString("ja-JP")}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 登録主催者 */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-[#162a42] flex items-center gap-2">
                <Instagram className="w-4 h-4 text-[#c84b31]" />
                オプトイン登録主催者（{overview.organizers.length}団体）
              </div>
              <button
                type="button"
                onClick={() => {
                  const origin = typeof window !== "undefined" ? window.location.origin : "https://hirosaki-event-map.lab-2.jp";
                  navigator.clipboard?.writeText(
                    `【イベント掲載のご案内】弘前市と隣接8市町村（黒石・平川・大鰐・藤崎・板柳・鶴田・つがる・西目屋）の一般公開イベントを地図上で紹介しています（${origin}）。\n\n■ Instagramからの自動掲載（無料・3ステップ）\n1. プロアカウント（ビジネス／クリエイター）を登録申請：${origin}/register\n2. 運営が確認・承認\n3. 告知投稿の本文に日時・会場と「#弘前周辺イベントマップ」を付けて投稿 → 1日4回（6時間ごと）の巡回で自動掲載＆元投稿へリンクします（本文に日時・会場がない場合はチラシ画像の解析も試みます・運営確認後に公開）。\n\n※タグを付けた投稿のみが対象です（普段の投稿やフォロワー限定投稿は拾われません）。\n※個人アカウントや単発開催は登録不要の投稿フォームから：${origin}/submit`
                  );
                  showToast("主催者募集・SNS周知用の案内文をコピーしました。");
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-semibold"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>主催者募集・周知文をコピー（運営用）</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">主催者名 / IG</th>
                    <th className="py-2 pr-3">収集モード</th>
                    <th className="py-2 pr-3">活動自治体</th>
                    <th className="py-2 pr-3">状態</th>
                    <th className="py-2">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.organizers.map((org) => (
                    <tr key={org.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-bold text-[#162a42]">{org.displayName}</div>
                        <div className="text-slate-500">
                          {org.igUsername ? `@${org.igUsername}` : "手動のみ"} ({org.igAccountType})
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[11px]">
                          {org.igCollectionMode}
                        </span>
                        <div className="mt-1 text-xs">
                          {effectiveTags(org.igCollectionMode, org.optinHashtags).map(t => "#" + t).join(" / ") || "自動収集なし"}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        {org.primaryMunicipalities.map((c) => MUNICIPALITY_MAP[c]?.name).join("・")}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                            org.status === "active"
                              ? "bg-emerald-100 text-emerald-900"
                              : org.status === "pending"
                                ? "bg-amber-100 text-amber-900"
                                : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {org.status}
                        </span>
                      </td>
                      <td className="py-2.5 space-x-1.5 whitespace-nowrap">
                        {org.status !== "active" && (
                          <button
                            type="button"
                            onClick={() => handleOrganizerUpdate(org.id, { status: "active" })}
                            className="px-2.5 py-1 rounded-md bg-emerald-700 text-white font-semibold"
                          >
                            承認
                          </button>
                        )}
                        {org.status === "active" && (
                          <button
                            type="button"
                            onClick={() => handleOrganizerUpdate(org.id, { status: "paused" })}
                            className="px-2.5 py-1 rounded-md border border-slate-300 text-slate-600 hover:bg-slate-100 font-semibold"
                          >
                            停止（非公開化）
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 公的情報源マスター */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="text-sm font-bold text-[#162a42] flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#2d6a4f]" />
              公的情報ソースマスター（{overview.officialSources.length}件・全9市町村カバー）
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {overview.officialSources.map((src) => (
                <div key={src.id} className="p-3 rounded-xl border border-slate-200 bg-[#faf9f6] text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#162a42]">{src.name}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900">
                      {src.fetchType}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {src.municipalityCode ? MUNICIPALITY_MAP[src.municipalityCode]?.name : "広域（9市町村抽出）"} ／ {src.attributionText}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 会場マスター辞書 */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="text-sm font-bold text-[#162a42]">
              9市町村 主要会場マスター辞書（{overview.venues.length}施設）
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {overview.venues.map((v) => (
                <div key={v.id} className="p-2.5 rounded-xl border border-slate-200 text-xs">
                  <div className="font-bold text-[#162a42]">{v.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {MUNICIPALITY_MAP[v.municipalityCode]?.name}・{v.address}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                    別名: {v.aliases.join(" / ")}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
