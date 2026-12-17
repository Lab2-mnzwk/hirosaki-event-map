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
    } else if (key === "aomori_tourism") {
      if (target.pathname === "/event/index_2_1________.html") {
        months.set("page-2", target.href);
      }
      return;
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

function resolveTripTsugaruMunicipality(areaText: string): MunicipalityCode | null {
  const normalized = clean(areaText);
  if (!normalized || normalized === "―" || normalized === "-") return null;
  for (const m of MUNICIPALITIES) {
    if (normalized.includes(m.name)) return m.code;
  }
  if (/弘南鉄道大鰐線/.test(normalized)) return "owani";
  return null;
}

function cleanTripTsugaruTitle(raw: string): { title: string; requiresReservation: boolean } {
  // NFKC 正規化前に丸数字（①〜㉛）と先頭絵文字を除去する（NFKC が ① を 1 に変換するため）
  const requiresReservation = /【要予約】|【要申込】/.test(raw);
  const stripped = raw
    .replace(/^[\p{Extended_Pictographic}\u200D\uFE0F\u{1F3FB}-\u{1F3FF}\s]+/gu, "")
    .replace(/^【(?:要予約|要申込)】\s*/, "")
    .replace(/\s*[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳㉑㉒㉓㉔㉕㉖㉗㉘㉙㉚㉛](?:\s*※(?:初日|最終日))?$/u, "")
    .replace(/\s*※(?:初日|最終日)$/, "");
  return { title: clean(stripped), requiresReservation };
}

function inferVenueFromTitleOrUrl(title: string, detailUrl?: string): string | undefined {
  const hay = `${title} ${detailUrl ?? ""}`.normalize("NFKC");
  for (const v of SEED_VENUES) {
    if (hay.includes(v.name) || v.aliases.some(a => a.length >= 3 && hay.includes(a))) {
      return v.name;
    }
  }
  if (/hirorosquare\.jp/i.test(detailUrl ?? "")) return "ヒロロ（弘前市民文化交流館）";
  if (/hirosaki-kaikan\.jp/i.test(detailUrl ?? "")) return "弘前市民会館";
  if (/hirosaki-moca\.jp/i.test(detailUrl ?? "")) return "弘前れんが倉庫美術館";
  if (/hirosaki-bach-ensemble|教会コンサート/.test(hay)) return "日本キリスト教団弘前教会";
  if (/takaoka-rekishikan/i.test(detailUrl ?? "")) return "高岡の森弘前藩歴史館";
  return undefined;
}

function parseTripTsugaruHeadingYm(heading: string, ref: string): { year: number; month: number } | null {
  const norm = clean(heading);
  if (!norm || /※終了|終了/.test(norm)) return null;
  const reiwa = norm.match(/令和\s*(元|\d{1,2})年\s*(\d{1,2})月/);
  if (reiwa) {
    const y = 2018 + (reiwa[1] === "元" ? 1 : Number(reiwa[1]));
    const mo = Number(reiwa[2]);
    if (mo >= 1 && mo <= 12) return { year: y, month: mo };
  }
  const western = norm.match(/(20\d{2})年\s*(\d{1,2})月/);
  if (western) {
    const mo = Number(western[2]);
    if (mo >= 1 && mo <= 12) return { year: Number(western[1]), month: mo };
  }
  const monthOnly = norm.match(/^(\d{1,2})月(?:\s|$)/);
  if (monthOnly) {
    const mo = Number(monthOnly[1]);
    if (mo >= 1 && mo <= 12) {
      const refY = Number(ref.slice(0, 4));
      const refM = Number(ref.slice(5, 7));
      const y = refM >= 10 && mo <= 3 ? refY + 1 : refM <= 3 && mo >= 10 ? refY - 1 : refY;
      return { year: y, month: mo };
    }
  }
  return null;
}

function tripTsugaru($: CheerioAPI, url: string, ref: string): OfficialListing[] {
  const items: OfficialListing[] = [];

  $("table").each((_, tbl) => {
    const table = $(tbl);
    const prevHeading = clean(table.prevAll("h2, h3, h4, p, div").first().text());
    const rows = table.find("tr").toArray();
    if (rows.length < 2) return;
    const header = clean($(rows[0]).text());
    if (!header.includes("開催地") || !header.includes("イベント名")) return;

    const isLongTerm = /長期開催/.test(prevHeading) || /開始順/.test(header);
    const ym = isLongTerm ? null : parseTripTsugaruHeadingYm(prevHeading, ref);
    if (!isLongTerm && !ym) return;

    let currentDayText = "";
    let dayRowspanLeft = 0;
    const grouped = new Map<string, OfficialListing>();

    for (const row of rows.slice(1)) {
      const cells = $(row).children("td, th").toArray();
      if (cells.length < 2) continue;
      let areaCell: typeof cells[number];
      let eventCell: typeof cells[number];

      if (dayRowspanLeft > 0 && cells.length === 2) {
        dayRowspanLeft--;
        areaCell = cells[0];
        eventCell = cells[1];
      } else if (cells.length >= 3) {
        currentDayText = clean($(cells[0]).text());
        const rs = Number($(cells[0]).attr("rowspan") ?? "1");
        dayRowspanLeft = Number.isFinite(rs) && rs > 1 ? rs - 1 : 0;
        areaCell = cells[1];
        eventCell = cells[2];
      } else {
        continue;
      }

      const muni = resolveTripTsugaruMunicipality($(areaCell).text());
      if (!muni) continue;

      const anchors = $(eventCell).find("a[href]").toArray();
      const entries: Array<{ title: string; requiresReservation: boolean; detailUrl?: string }> = [];
      if (anchors.length > 0) {
        for (const a of anchors) {
          const parsed = cleanTripTsugaruTitle($(a).text());
          const href = $(a).attr("href");
          const detail = href && URL.canParse(href, url) ? new URL(href, url) : null;
          if (parsed.title.length >= 2) {
            entries.push({
              title: parsed.title,
              requiresReservation: parsed.requiresReservation,
              detailUrl:
                detail && /^https?:$/.test(detail.protocol) && !detail.username && !detail.password
                  ? detail.href
                  : undefined,
            });
          }
        }
      } else {
        const parsed = cleanTripTsugaruTitle($(eventCell).text());
        if (parsed.title.length >= 2 && parsed.title !== "―" && parsed.title !== "-") {
          entries.push({ title: parsed.title, requiresReservation: parsed.requiresReservation });
        }
      }

      for (const entry of entries) {
        const noteSuffix = entry.requiresReservation ? "\n※要予約" : "";
        if (isLongTerm) {
          const dates = parseOfficialDates("期間 " + currentDayText, ref);
          if (!dates.length) continue;
          const venue = inferVenueFromTitleOrUrl(entry.title, entry.detailUrl);
          items.push({
            title: entry.title,
            municipality: muni,
            dates,
            venue,
            organizer: "Time Trip Tsugaru（青森県津軽地域観光情報）",
            text: `開催期間：${currentDayText}${venue ? `\n会場：${venue}` : ""}${noteSuffix}`,
            detailUrl: entry.detailUrl,
          });
        } else if (ym) {
          const dayNum = Number(currentDayText.match(/^(\d{1,2})/)?.[1]);
          if (!dayNum || dayNum < 1 || dayNum > 31) continue;
          const dateStr = `${ym.year}年${ym.month}月${dayNum}日`;
          const dates = parseOfficialDates("開催日 " + dateStr, ref);
          if (!dates.length) continue;
          const venue = inferVenueFromTitleOrUrl(entry.title, entry.detailUrl);
          const groupKey = `${muni}#${entry.title.toLowerCase()}`;
          const prev = grouped.get(groupKey);
          if (prev) {
            prev.dates.push(...dates);
            if (!prev.detailUrl && entry.detailUrl) prev.detailUrl = entry.detailUrl;
            if (!prev.venue && venue) prev.venue = venue;
          } else {
            grouped.set(groupKey, {
              title: entry.title,
              municipality: muni,
              dates: [...dates],
              venue,
              organizer: "Time Trip Tsugaru（青森県津軽地域観光情報）",
              text: `開催日：${dateStr}${venue ? `\n会場：${venue}` : ""}${noteSuffix}`,
              detailUrl: entry.detailUrl,
            });
          }
        }
      }
    }

    for (const item of grouped.values()) {
      items.push(item);
    }
  });

  return items;
}

const AOMORI_TOURISM_OUTSIDE_HINT =
  /アスパム|青森夜市|八甲田丸|浅虫|田舎館|五所川原|青森県立美術館|あおもり灯り|あおもり冬のワンダーランド|あおもりホワイトビーチ|青森冬まつり|もつけ祭り|ストーブ列車|津軽鉄道|深浦|鰺ヶ沢|鯵ヶ沢|中泊|外ヶ浜|今別|蓬田|平内|十和田|八戸|三沢|むつ|下北|野辺地/;

function aomoriTourism($: CheerioAPI, url: string, ref: string): OfficialListing[] {
  const items: OfficialListing[] = [];
  const seen = new Set<string>();
  $(".spotList dl").each((_, dl) => {
    const box = $(dl);
    const title = clean(box.find("dt").first().text());
    const areaTags = box.find("ul li").map((__, li) => clean($(li).text())).get().join(" ");
    const timeText = clean(box.find("time").first().text());
    const desc = clean(box.find("dd").eq(2).text());
    const href = box.find("a[href*='detail_']").first().attr("href");
    if (!title || !href || !areaTags.includes("津軽")) return;
    if (AOMORI_TOURISM_OUTSIDE_HINT.test(title + " " + desc)) return;
    if (!URL.canParse(href, url)) return;
    const detail = new URL(href, url);
    if (detail.origin !== new URL(url).origin || seen.has(detail.href)) return;
    seen.add(detail.href);

    const inferredMuni = inferMunicipalityFromText(title + " " + desc);
    if (!inferredMuni) return;
    const dates = parseOfficialDates("開催期間 " + timeText.replace(/…$/, ""), ref);
    if (!dates.length) return;
    const venue = inferVenueFromTitleOrUrl(title + " " + desc, detail.href);
    items.push({
      title,
      municipality: inferredMuni,
      dates,
      venue,
      organizer: "青森県観光情報サイト Amazing AOMORI",
      text: [timeText, desc, venue ? `会場：${venue}` : ""].filter(Boolean).join("\n"),
      detailUrl: detail.href,
    });
  });
  return items;
}

/** Amazing AOMORI 詳細ページの構造化 <dl>（エリア・開催期間・開催時間・開催場所・住所）から高精度補完する */
export function enrichAomoriTourismDetailHtml(
  html: string,
  item: OfficialListing,
  ref: string
): OfficialListing | null {
  const $ = load(html);
  const fields = new Map<string, string>();
  $("dl").each((_, dl) => {
    let key = "";
    $(dl).children("dt, dd").each((__, el) => {
      const txt = clean($(el).text());
      if (el.tagName === "dt") {
        key = txt;
      } else if (key && txt) {
        const prev = fields.get(key);
        fields.set(key, prev ? `${prev} ${txt}` : txt);
      }
    });
  });

  const areaField = fields.get("エリア") ?? "";
  if (areaField) {
    const matchedMuni = MUNICIPALITIES.find(m => areaField.includes(m.name));
    if (!matchedMuni) return null; // 青森市・田舎館村・五所川原市等のエリア外を厳密除外
    item = { ...item, municipality: matchedMuni.code };
  }

  const period = fields.get("開催期間") ?? "";
  const hours = fields.get("開催時間") ?? "";
  const place = fields.get("開催場所") ?? "";
  const address = fields.get("住所") ?? "";
  const fee = fields.get("料金") ?? fields.get("入場料") ?? "";

  let dates = item.dates;
  if (period) {
    const parsedPeriod = parseOfficialDates(`開催期間 ${period}${hours ? " " + hours : ""}`, ref);
    if (parsedPeriod.length > 0) {
      dates = parsedPeriod;
    }
  }

  const venue = place || item.venue;
  const textParts = [
    period ? `開催期間：${period}` : "",
    hours ? `開催時間：${hours}` : "",
    venue ? `会場：${venue}` : "",
    address ? `住所：${address}` : "",
    fee ? `料金：${fee}` : "",
  ].filter(Boolean);

  return {
    ...item,
    dates,
    venue,
    text: textParts.length > 0 ? textParts.join("\n") : item.text,
  };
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
  if (key === "trip_tsugaru") return tripTsugaru($, url, ref);
  if (key === "aomori_tourism") return aomoriTourism($, url, ref);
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
