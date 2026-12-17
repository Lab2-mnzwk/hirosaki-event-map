import type { EventCategory, Municipality, MunicipalityCode, MunicipalityUiGroup } from "@/types/domain";

export const MUNICIPALITIES: Municipality[] = [
  {
    code: "hirosaki",
    jisCode: "022021",
    name: "弘前市",
    kana: "ひろさきし",
    uiGroup: "弘前市",
    centerLat: 40.6031,
    centerLng: 140.464,
    displayOrder: 10,
    color: "#C84B31",
  },
  {
    code: "hirakawa",
    jisCode: "022101",
    name: "平川市",
    kana: "ひらかわし",
    uiGroup: "平川市・大鰐町",
    centerLat: 40.5877,
    centerLng: 140.5664,
    displayOrder: 20,
    color: "#2D6A4F",
  },
  {
    code: "owani",
    jisCode: "023621",
    name: "大鰐町",
    kana: "おおわにまち",
    uiGroup: "平川市・大鰐町",
    centerLat: 40.5208,
    centerLng: 140.5692,
    displayOrder: 30,
    color: "#40916C",
  },
  {
    code: "kuroishi",
    jisCode: "022047",
    name: "黒石市",
    kana: "くろいしし",
    uiGroup: "黒石市",
    centerLat: 40.6443,
    centerLng: 140.5966,
    displayOrder: 40,
    color: "#B45309",
  },
  {
    code: "fujisaki",
    jisCode: "023612",
    name: "藤崎町",
    kana: "ふじさきまち",
    uiGroup: "藤崎・板柳・鶴田",
    centerLat: 40.6548,
    centerLng: 140.4959,
    displayOrder: 50,
    color: "#1E3A5F",
  },
  {
    code: "itayanagi",
    jisCode: "023817",
    name: "板柳町",
    kana: "いたやなぎまち",
    uiGroup: "藤崎・板柳・鶴田",
    centerLat: 40.7037,
    centerLng: 140.4567,
    displayOrder: 60,
    color: "#2563EB",
  },
  {
    code: "tsuruta",
    jisCode: "023841",
    name: "鶴田町",
    kana: "つるたまち",
    uiGroup: "藤崎・板柳・鶴田",
    centerLat: 40.7547,
    centerLng: 140.4368,
    displayOrder: 70,
    color: "#0284C7",
  },
  {
    code: "tsugaru",
    jisCode: "022098",
    name: "つがる市",
    kana: "つがるし",
    uiGroup: "つがる市",
    centerLat: 40.8087,
    centerLng: 140.3761,
    displayOrder: 80,
    color: "#7C3AED",
  },
  {
    code: "nishimeya",
    jisCode: "023434",
    name: "西目屋村",
    kana: "にしめやむら",
    uiGroup: "西目屋村",
    centerLat: 40.5754,
    centerLng: 140.2925,
    displayOrder: 90,
    color: "#0F766E",
  },
];

export const MUNICIPALITY_MAP: Record<MunicipalityCode, Municipality> = Object.fromEntries(
  MUNICIPALITIES.map((m) => [m.code, m])
) as Record<MunicipalityCode, Municipality>;

export const MUNICIPALITY_UI_GROUPS: Array<{
  group: MunicipalityUiGroup;
  codes: MunicipalityCode[];
}> = [
  { group: "弘前市", codes: ["hirosaki"] },
  { group: "平川市・大鰐町", codes: ["hirakawa", "owani"] },
  { group: "黒石市", codes: ["kuroishi"] },
  { group: "藤崎・板柳・鶴田", codes: ["fujisaki", "itayanagi", "tsuruta"] },
  { group: "つがる市", codes: ["tsugaru"] },
  { group: "西目屋村", codes: ["nishimeya"] },
];

/** 津軽地域の旧町村名・通称・ランドマーク → 対象自治体マッピング */
export const LOCAL_AREA_KEYWORDS: Record<MunicipalityCode, string[]> = {
  hirosaki: ["弘前", "岩木", "相馬", "百沢", "嶽", "土手町", "鍛冶町", "吉野町", "下白銀", "賀田", "ヒロロ", "りんご公園"],
  hirakawa: ["平川", "平賀", "尾上", "碇ヶ関", "碇ケ関", "いかりがせき", "猿賀", "南田", "ひらかドーム"],
  owani: ["大鰐", "おおわに", "蔵館", "鰐come", "わにかむ", "あじゃら", "大鰐温泉"],
  kuroishi: ["黒石", "温湯", "ぬるゆ", "落合温泉", "こみせ", "中町こみせ", "浅瀬石", "中野もみじ山", "伝承工芸館"],
  fujisaki: ["藤崎", "常盤", "ときわ", "榊", "食彩テラス"],
  itayanagi: ["板柳", "ふるさとセンター", "あぷる", "りんごの里"],
  tsuruta: ["鶴田", "鶴の舞橋", "富士見湖", "廻堰", "あるじゃ", "道の駅つるた"],
  tsugaru: ["つがる市", "木造", "きづくり", "森田", "柏", "稲垣", "車力", "つがる柏", "しゃこちゃん"],
  nishimeya: ["西目屋", "白神", "暗門", "田代", "ビーチにしめや", "津軽白神"],
};

/** 対象外となる隣接自治体（誤混入防止用） */
export const OUTSIDE_AREA_KEYWORDS = [
  "青森市",
  "五所川原市",
  "五所川原",
  "鰺ヶ沢町",
  "鯵ヶ沢町",
  "鰺ヶ沢",
  "深浦町",
  "中泊町",
  "大館市",
  "秋田県",
  "八戸市",
  "十和田市",
  "三沢市",
  "むつ市",
  "浪岡",
];

/** 広域外れ値チェック用バウンディングボックス */
export const WIDE_AREA_BBOX = {
  minLat: 40.35,
  maxLat: 41.0,
  minLng: 140.05,
  maxLng: 140.9,
} as const;

export const CATEGORY_LABELS: Record<EventCategory, { label: string; color: string }> = {
  festival: { label: "祭り・季節行事", color: "#C84B31" },
  marche: { label: "マルシェ・市", color: "#D97706" },
  workshop: { label: "体験・ワークショップ", color: "#0F766E" },
  exhibition: { label: "展示・アート", color: "#6D28D9" },
  music_stage: { label: "音楽・ステージ", color: "#BE185D" },
  kids_family: { label: "親子・子ども", color: "#0284C7" },
  food_drink: { label: "食・グルメ", color: "#B45309" },
  sports_outdoor: { label: "自然・アウトドア", color: "#15803D" },
  community: { label: "地域・講座", color: "#1E3A5F" },
  other: { label: "その他", color: "#475569" },
};
