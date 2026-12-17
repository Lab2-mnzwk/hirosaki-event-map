import { load, type CheerioAPI } from "cheerio/slim";
import { LOCAL_AREA_KEYWORDS, MUNICIPALITIES } from "@/data/municipalities";
import { SCHEDULE_SOURCES, type ScheduleKey } from "@/data/official-sources";
import { SEED_VENUES } from "@/data/venues";
import type { MunicipalityCode } from "@/types/domain";
import { parseOfficialDates, type ParsedJapaneseDate } from "./extractor";
import { addDaysToKey } from "@/lib/date-utils";

export interface OfficialListing {
  title: string;
  text: string;
  dates: ParsedJapaneseDate[];
  municipality: MunicipalityCode;
  venue?: string;
  detailUrl?: string;
  organizer?: string;
  review?: string;
  session?: string;
}

function clean(value: string) {
  return value.normalize("NFKC").replace(/\s+/g, " ").trim();
}

// 申込日と開催日が並ぶ表は列を限定して読む。表を認識しても日付不明なら本文には戻さない。
export function detailTableDates(html: string, ref: string): ParsedJapaneseDate[] | undefined {
  if (!html.includes("開催日") || !html.includes("開催時間")) return;
  const $ = load(html);
  for (const table of $("table").toArray()) {
    const rows = $(table).find("tr").toArray();
    const cells = (row: typeof rows[number]) => $(row).children("th,td").toArray().map(c => clean($(c).text()));
    if (!rows.length) continue;
    const [day, time] = cells(rows[0]);
    if (day !== "開催日" || time !== "開催時間") continue;
    let year = "";
    return rows.slice(1).flatMap(row => {
      const [date, clock] = cells(row);
      if (!date || !clock) return [];
      const prefix = date.match(/^(令和(?:元|\d{1,2})|20\d\d)年/)?.[0];
      if (prefix) year = prefix;
      return parseOfficialDates("日時 " + (prefix ? "" : year) + date + " " + clock, ref);
    });
  }
}

export function scheduleForUrl(url: string) {
  const u = new URL(url);
  return SCHEDULE_SOURCES.find(source => {
    const root = new URL(source.sourceUrl);
    if (root.origin !== u.origin) return false;
    if (u.pathname === root.pathname) return true;
    if (source.parserKey === "bunka") return /^\/hirosakibunka\/[\d-]+\.html$/.test(u.pathname);
    if (source.parserKey === "tenjikan") return /^\/tenjikan\/schedule\/schedule_\d{4}_\d{1,2}\.html$/.test(u.pathname);
    return false;
  });
}

// 公開された月別リンクだけを使う。前月末の会期を含め、対象月外は取得しない。
export function scheduleLinks(key: ScheduleKey, url: string, html: string, today: string): string[] {
  const $ = load(html);
  const from = addDaysToKey(today, -2).slice(0, 7);
  const to = addDaysToKey(today, 90).slice(0, 7);
  const months = new Map<string, string>();
  $("a[href]").each((_, node) => {
    const href = $(node).attr("href")!;
    if (!URL.canParse(href, url)) return;
    const target = new URL(href, url);
    if (target.origin !== new URL(url).origin || target.username || target.password) return;
    const label = clean($(node).text());
    let year = 0, month = 0;
    if (key === "kaikan" && target.pathname === "/event_calendar/") {
      year = Number(target.searchParams.get("year_select"));
      month = Number(target.searchParams.get("month_select"));
      if (year === +today.slice(0, 4) && month === +today.slice(5, 7)) return;
      target.search = "?year_select=" + year + "&month_select=" + month;
    } else if (key === "tenjikan") {
      const match = target.pathname.match(/^\/tenjikan\/schedule\/schedule_(\d{4})_(\d{1,2})\.html$/);
      if (!match) return;
      year = +match[1];
      month = +match[2];
    } else if (key === "bunka") {
      const match = target.pathname.match(/^\/hirosakibunka\/(\d{4})-(\d\d)\d\d-[\d-]+\.html$/);
      const m = label.match(/(\d{1,2})月\s*催し物案内/);
      if (!match || !m) return;
      month = +m[1];
      year = +match[1] + Number(+match[2] >= 10 && month <= 3);
    } else return;
    const ym = year + "-" + String(month).padStart(2, "0");
    target.hash = "";
    if (month >= 1 && month <= 12 && ym >= from && ym <= to && !months.has(ym)) months.set(ym, target.href);
  });
  return [...months.entries()].sort().map(([, link]) => link);
}

function chunan($: CheerioAPI, ref: string): OfficialListing[] {
  const items: OfficialListing[] = [];
  $(".section2").each((_, node) => {
    const section = $(node);
    const match = clean(section.find("h3").first().text()).match(/^(.+?)\s*\(([^()]+)\)$/);
    if (!match) return;
    const area = match[2].split(/[〜~・]/).map(name => MUNICIPALITIES.find(m => m.name === name.trim()));
    const muni = area[0];
    if (!muni || area.some(m => !m)) return;
    const lines = section.find("p").text().split("\n").map(clean);
    const when = lines.find(l => /^開催日/.test(l));
    const venue = lines.find(l => /^場\s*所/.test(l))?.replace(/^場\s*所\s*[: ]?/, "").trim();
    if (!when || !venue) return;
    let dates = parseOfficialDates(when, ref);
    const range = dates[0];
    if (range?.startAt && range.endAt && /土曜[・、]日曜|土日/.test(when)) {
      dates = [];
      for (let day = range.startAt.slice(0, 10); day <= range.endAt.slice(0, 10); day = addDaysToKey(day, 1)) {
        if ([0, 6].includes(new Date(day).getUTCDay())) dates.push(...parseOfficialDates(day, ref));
      }
    }
    const link = section.find("a[href]").first().attr("href");
    const detail = link && URL.canParse(link) ? new URL(link) : null;
    if (detail) [...detail.searchParams.keys()].filter(k => k.startsWith("utm_")).forEach(k => detail.searchParams.delete(k));
    items.push({
      title: match[1], municipality: muni.code, dates, venue,
      organizer: lines.find(l => /^主\s*催/.test(l))?.replace(/^主\s*催\s*/, ""),
      text: when + "\n会場：" + venue,
      detailUrl: detail && detail.protocol === "https:" && !detail.username && !detail.password ? detail.href : undefined,
      review: area.length > 1 ? "複数自治体にまたがるため乗車場所・運行日を確認" :
        /(?:の|毎)[月火水木金土日]曜|毎週|旧正マッコ市/.test(when + match[1]) ? "開催条件・主催者の最新日程を確認" : undefined,
    });
  });
  return items;
}

function cultureCenter($: CheerioAPI, url: string, ref: string): OfficialListing[] {
  const items: OfficialListing[] = [];
  const heading = clean($("h1").first().text() || $("title").text());
  const month = Number(heading.match(/(\d{1,2})月\s*催し物案内/)?.[1]);
  const published = new URL(url).pathname.match(/\/(\d{4})-(\d{2})\d{2}-/);
  if (!month || !published) return [];
  const year = Number(published[1]) + Number(+published[2] >= 10 && month <= 3);
  const prefix = year + "年" + month + "月";
  const rows = $("#detail table tr").toArray();
  const dayAt = (i: number) => Number(clean($(rows[i]).children().first().text()));
  rows.forEach((row, i) => {
    if (!dayAt(i)) return;
    $(row).children("td").slice(2).each((_, cell) => {
      const body = $(cell).text().split("\n").map(clean).filter(Boolean);
      const text = body.join(" ");
      if (!/開演|入場|展示|開始|コンサート|作品展/.test(text) || /研修|予選会|関係者|休\s*館|遊戯会/.test(text)) return;
      const title = text.split(/開場|開演|入場|開始|(?:^| )展示 |チラシ/)[0].trim();
      const days = Math.min(31, Number($(cell).attr("rowspan")) || 1);
      const eachDay = body.filter(line => /^\d{1,2}日\s*\d{1,2}[:時]/.test(line));
      const dates = eachDay.length
        ? eachDay.flatMap(line => parseOfficialDates(prefix + line, ref))
        : rows.slice(i, i + days).flatMap((_, k) => parseOfficialDates(prefix + dayAt(i + k) + "日 " + text.slice(title.length), ref));
      items.push({ title, text, dates, municipality: "hirosaki", venue: "弘前文化センター",
        review: /発表会|公開生放送/.test(title) ? "一般入場の可否を確認" : undefined });
    });
  });
  return items;
}

function inferMunicipalityFromText(text: string): MunicipalityCode | null {
  for (const m of MUNICIPALITIES) {
    if (text.includes(m.name)) return m.code;
  }
  for (const v of SEED_VENUES) {
    if (text.includes(v.name) || v.aliases.some(a => a.length >= 3 && text.includes(a))) {
      return v.municipalityCode;
    }
  }
  for (const [code, words] of Object.entries(LOCAL_AREA_KEYWORDS) as [MunicipalityCode, string[]][]) {
    if (words.some(w => w.length >= 3 && text.includes(w))) return code;
  }
  return null;
}

function seihoku($: CheerioAPI, url: string, ref: string): OfficialListing[] {
  const items: OfficialListing[] = [];
  $(".section2").each((_, node) => {
    const title = clean($(node).find("h3").first().text());
    if (!title) return;
    const siblings = $(node).nextUntil(".section2, hr, h2");
    let when = "";
    let venue = "";
    let organizer: string | undefined;
    let detailHref: string | undefined;
    siblings.each((__, sib) => {
      const el = $(sib);
      const heading = clean(el.find("h5").first().text());
      const body = clean(el.find("p").text());
      if (/^日時/.test(heading)) when = body;
      else if (/^会場|^場所/.test(heading)) venue = body;
      else if (/^お問い合わせ|^主催/.test(heading)) organizer = body.split(/TEL[:：]/i)[0]?.trim();
      const link = el.find("a[href]").first().attr("href");
      if (link && !detailHref) detailHref = link;
    });
    if (!when || !venue) return;
    // 対象9市町村外（五所川原市・斜陽館・津軽鉄道・鰺ヶ沢町・深浦町・中泊町等）を除外
    if (/五所川原|金木|斜陽館|鰺ヶ沢|鯵ヶ沢|深浦|中泊|津軽鉄道/.test(title + " " + venue)) return;
    const municipality = inferMunicipalityFromText(venue + " " + title);
    if (!municipality) return;
    const dates = parseOfficialDates("日時 " + when, ref);
    if (!dates.length) return;
    const detail = detailHref && URL.canParse(detailHref, url) ? new URL(detailHref, url) : null;
    items.push({
      title,
      municipality,
      dates,
      venue,
      organizer,
      text: "日時：" + when + "\n会場：" + venue,
      detailUrl: detail && /^https?:$/.test(detail.protocol) && !detail.username && !detail.password ? detail.href : undefined,
    });
  });
  return items;
}

function aeonTsugaru($: CheerioAPI, url: string, ref: string): OfficialListing[] {
  const items: OfficialListing[] = [];
  const seen = new Set<string>();
  const PROMO_EXCLUDE = /イオンペイ|黄色いレシート|正夢袋|スタンプ巡り|カプセルトイ|靴祭|アンバサダー|専門店.*セール|GAMELAND|抽選ビンゴ/;
  $("a.result-box-link[href^='/event/'], a[href^='/event/']").each((_, node) => {
    const href = $(node).attr("href");
    if (!href || !/^\/event\/[0-9a-f-]+$/i.test(href) || seen.has(href)) return;
    seen.add(href);
    const raw = clean($(node).text()).replace(/^(?:開催中|予告|終了|NEW)\s*/g, "");
    const dateMatch = raw.match(/(20\d{2}\/\d{1,2}\/\d{1,2}[\s\S]*)$/);
    if (!dateMatch) return;
    const title = raw.slice(0, dateMatch.index).trim();
    const dateText = dateMatch[1].replace(/\s*-\s*$/, "").trim();
    if (!title || title.length < 3 || PROMO_EXCLUDE.test(title)) return;
    const dates = parseOfficialDates("期間 " + dateText, ref);
    if (!dates.length) return;
    // 90日超の常設・通年企画はイベント一覧から除外
    const first = dates[0];
    if (first.startAt && first.endAt && Date.parse(first.endAt) - Date.parse(first.startAt) > 95 * 86_400_000) return;
    const venue = /つがる市立図書館/.test(title) ? "つがる市立図書館" : "イオンモールつがる柏";
    const detail = new URL(href, url);
    items.push({
      title,
      municipality: "tsugaru",
      dates,
      venue,
      organizer: venue === "つがる市立図書館" ? "つがる市立図書館" : "イオンモールつがる柏",
      text: dateText + "\n会場：" + venue,
      detailUrl: detail.href,
    });
  });
  return items;
}

function sakuranoHirosaki($: CheerioAPI, url: string, ref: string): OfficialListing[] {
  const items: OfficialListing[] = [];
  const seen = new Set<string>();
  const PROMO_EXCLUDE = /キャンペーン|予約福袋|買い替え|クリスマスソフト|歳末大感謝祭|おせち|ケーキご予約|ごちそうメニュー|イベントカレンダー|銘菓セレクション|販売開始|おすすめメニュー|さくら野のクリスマス|初売り|大歳の市|展示販売会|ひな人形/;
  $("a[href*='news_detail.html?post=']").each((_, node) => {
    const href = $(node).attr("href");
    if (!href || !URL.canParse(href, url)) return;
    const detail = new URL(href, url);
    const key = detail.searchParams.get("post");
    if (!key || seen.has(key)) return;
    const raw = clean($(node).text());
    if (!raw || raw.length < 8 || !/期間[:：]/.test(raw)) return;
    seen.add(key);
    const periodIdx = raw.search(/期間[:：]/);
    const title = raw.slice(0, periodIdx).trim();
    const rest = raw.slice(periodIdx);
    if (!title || title.length < 3 || PROMO_EXCLUDE.test(title)) return;
    const periodText = rest.split(/場所[:：]|対象売場[:：]|時間[:：]/)[0]?.trim() ?? rest;
    const timeText = rest.match(/時間[:：]([^場所※\n]{2,40})/)?.[0] ?? "";
    const dates = parseOfficialDates(periodText + (timeText ? " " + timeText : ""), ref);
    if (!dates.length) return;
    const first = dates[0];
    if (first.startAt && first.endAt && Date.parse(first.endAt) - Date.parse(first.startAt) > 95 * 86_400_000) return;
    items.push({
      title,
      municipality: "hirosaki",
      dates,
      venue: "さくら野百貨店 弘前店",
      organizer: "さくら野百貨店 弘前店",
      text: rest + "\n会場：さくら野百貨店 弘前店",
      detailUrl: detail.href,
    });
  });
  return items;
}

function tsugarukoiki($: CheerioAPI, url: string, ref: string): OfficialListing[] {
  const items: OfficialListing[] = [];
  $("li, p").each((_, node) => {
    const raw = clean($(node).text());
    if (!/イベント名|ｲﾍﾞﾝﾄ名/.test(raw) || !/場所/.test(raw)) return;
    const titleMatch = raw.match(/(?:イベント名|ｲﾍﾞﾝﾄ名)\s*(.+?)\s*(?:場所|時間|日時|参加費|定員)/);
    const venueMatch = raw.match(/場所\s*(.+?)\s*(?:時間|日時|参加費|定員|対象|$)/);
    const title = titleMatch?.[1]?.trim();
    const venue = venueMatch?.[1]?.trim();
    if (!title || !venue) return;
    const municipality = inferMunicipalityFromText(venue) ?? "hirosaki";
    const dates = parseOfficialDates("日時 " + raw, ref);
    if (!dates.length) return;
    const link = $(node).find("a[href]").first().attr("href");
    const detail = link && URL.canParse(link, url) ? new URL(link, url) : null;
    items.push({
      title: `津軽のものづくり体験教室「${title}」`,
      municipality,
      dates,
      venue,
      organizer: "津軽広域連合",
      text: raw,
      detailUrl: detail && /^https?:$/.test(detail.protocol) ? detail.href : undefined,
    });
  });
  return items;
}

export function enrichScheduleListingFromDetailHtml(
  html: string,
  item: OfficialListing,
  ref: string
): OfficialListing {
  const $ = load(html);
  $("script,style,nav,header,footer").remove();
  $("br").replaceWith("\n");
  $("p,div,dt,dd,li,tr").append("\n");
  const rawBody = ($("main, article, .event-detail, #main").first().text() || $("body").text())
    .normalize("NFKC")
    .split(/このページをシェアする|最新のイベント|関連イベント|イベント情報一覧に戻る/)[0]
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();

  const base = item.dates[0];
  if (!base?.startAt) return item;
  const startKey = base.startAt.slice(0, 10);
  const endKey = base.endAt?.slice(0, 10) ?? null;

  // 時間ブロック（例：時間 ①11:00～ ②14:00～ / 2027年1月16日(土)17:30-18:30）を優先抽出
  const timeSection =
    rawBody.match(/(?:時間|開催時間|日時)[：:\s]*([^\n]{3,120}(?:\n[^\n]{1,60})?)/)?.[1] ??
    rawBody.match(/20\d{2}年\d{1,2}月\d{1,2}日[^\n]{0,80}/)?.[0] ??
    rawBody.slice(0, 400);

  const parsed = parseOfficialDates(`${startKey.replace(/-/g, "/")} ${timeSection}`, ref);
  let nextDates = item.dates;
  if (parsed.length > 0 && parsed.some(d => d.hasTime)) {
    if (base.datePrecision === "multi_day_range" && endKey) {
      const firstTimed = parsed[0];
      const st = firstTimed.startAt!.slice(11, 16);
      const et = firstTimed.endAt ? firstTimed.endAt.slice(11, 16) : "23:59";
      nextDates = [{
        startAt: `${startKey}T${st}:00+09:00`,
        endAt: `${endKey}T${et}:00+09:00`,
        datePrecision: "multi_day_range",
        hasTime: true,
      }];
    } else {
      nextDates = parsed.filter(d => d.hasTime).map(d => ({
        ...d,
        startAt: `${startKey}T${d.startAt!.slice(11)}`,
        endAt: d.endAt ? `${startKey}T${d.endAt.slice(11)}` : null,
      }));
    }
  }

  const feeLine = rawBody.match(/(?:料金|入場料|参加費|観覧無料)[^\n]{0,60}/)?.[0] ?? "";
  return {
    ...item,
    dates: nextDates,
    text: [item.text, feeLine].filter(Boolean).join("\n"),
  };
}

export function parseSchedule(key: ScheduleKey, url: string, html: string, ref: string): OfficialListing[] {
  const $ = load(html);
  $("script,style").remove();
  $("br").replaceWith("\n");
  $("p").append("\n");
  if (key === "chunan") return chunan($, ref);
  if (key === "seihoku") return seihoku($, url, ref);
  if (key === "aeon_tsugaru") return aeonTsugaru($, url, ref);
  if (key === "sakurano_hirosaki") return sakuranoHirosaki($, url, ref);
  if (key === "tsugarukoiki") return tsugarukoiki($, url, ref);
  if (key === "bunka") return cultureCenter($, url, ref);

  const items: OfficialListing[] = [];
  if (key === "moca") {
    $(".new-events-list").first().find("li a[href]").each((_, node) => {
      const card = $(node);
      const title = clean(card.find("h4").text());
      const text = clean(card.find(".date").text());
      const href = card.attr("href")!;
      if (!title || /駐車場|休館|アプリ/.test(title) || !URL.canParse(href, url)) return;
      const detail = new URL(href, url);
      if (detail.origin !== new URL(url).origin) return;
      items.push({ title, text, dates: parseOfficialDates(text, ref), detailUrl: detail.href,
        municipality: "hirosaki", venue: "弘前れんが倉庫美術館" });
    });
  } else if (key === "tenjikan") {
    const year = url.match(/schedule_(\d{4})_/)?.[1];
    if (!year) return [];
    $("h3").each((_, node) => {
      const title = clean($(node).text());
      const lines = $(node).nextUntil("h2,h3,h4").text().split("\n").map(clean);
      const times = lines.filter(l => /^\d{1,2}月\d{1,2}日/.test(l));
      if (!times.length) return;
      const dates = times.flatMap(l => parseOfficialDates(year + "年" + l, ref));
      const text = lines.filter(l => /月\d{1,2}日|展示室|入場料|料金|無料/.test(l)).join("\n");
      items.push({ title, text, dates, municipality: "hirosaki", venue: "弘前市立百石町展示館",
        review: /発表会/.test(title) ? "一般入場の可否を確認" : undefined });
    });
  } else if (key === "kaikan") {
    const ym = clean($("h2").text()).match(/20\d\d年\s*\d{1,2}月/)?.[0];
    if (!ym) return [];
    $(".event_list_table tr").each((_, row) => {
      const day = clean($(row).find("th").text()).match(/^\d{1,2}日/)?.[0];
      if (!day) return;
      $(row).find(".detail").each((_, detail) => {
        const title = clean($(detail).find("h3").text());
        const field = (key: string) => clean($(detail).find("dt").filter((_, el) => clean($(el).text()).startsWith(key)).first().next("dd").text());
        const time = field("時間");
        const fee = field("入場料");
        if (!title || /遊戯会|礼拝|二十歳の祭典|関係者|貸切|研修会/.test(title + fee)) return;
        items.push({ title, dates: parseOfficialDates(ym + day + " " + time, ref),
          text: time + "\n" + fee, municipality: "hirosaki", venue: "弘前市民会館",
          organizer: field("主催"), review: !fee || /^[-–―]$/.test(fee) ? "一般入場の可否を確認" : undefined });
      });
    });
  }
  return items;
}
