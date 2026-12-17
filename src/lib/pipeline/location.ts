import type { LocationSource, MunicipalityCode, Venue } from "@/types/domain";
import {
  LOCAL_AREA_KEYWORDS,
  MUNICIPALITIES,
  OUTSIDE_AREA_KEYWORDS,
  WIDE_AREA_BBOX,
} from "@/data/municipalities";
import { normalizeVenueName } from "@/data/venues";

export interface LocationResolutionResult {
  status: "resolved" | "out_of_area" | "unresolved";
  municipalityCode: MunicipalityCode | null;
  outsideAreaName: string | null;
  venueId: string | null;
  venueName: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  locationSource: LocationSource;
  notes: string[];
}

export function isWithinWideAreaBBox(lat: number, lng: number): boolean {
  return (
    lat >= WIDE_AREA_BBOX.minLat &&
    lat <= WIDE_AREA_BBOX.maxLat &&
    lng >= WIDE_AREA_BBOX.minLng &&
    lng <= WIDE_AREA_BBOX.maxLng
  );
}

/** 住所文字列から対象9市町村の自治体コードを厳密判定する */
export function detectMunicipalityFromAddress(address: string): {
  code: MunicipalityCode | null;
  outsideName: string | null;
} {
  const normalized = address.normalize("NFKC");
  for (const m of MUNICIPALITIES) {
    if (normalized.includes(m.name)) {
      return { code: m.code, outsideName: null };
    }
  }
  for (const outside of OUTSIDE_AREA_KEYWORDS) {
    if (normalized.includes(outside)) {
      return { code: null, outsideName: outside };
    }
  }
  return { code: null, outsideName: null };
}

/**
 * 4段階の位置情報・自治体解決パイプライン
 * 1. エリア外明記チェック
 * 2. ローカル会場マスター辞書照合（最優先・API課金ゼロ）
 * 3. 旧町村名・地域キーワード推定 + 外部ジオコーディング（国土地理院API）
 * 4. フォールバック（主催者デフォルト拠点 → 要確認扱い）
 */
export async function resolveEventLocation(params: {
  rawText: string;
  rawVenueName?: string | null;
  rawAddress?: string | null;
  hintedMunicipality?: MunicipalityCode | null;
  venues: Venue[];
  defaultVenueId?: string | null;
  enableExternalGeocoding?: boolean;
}): Promise<LocationResolutionResult> {
  const notes: string[] = [];
  const combined = `${params.rawVenueName ?? ""} ${params.rawAddress ?? ""} ${params.rawText}`.normalize("NFKC");
  const normalizedCombined = normalizeVenueName(combined);

  // Step 1: 対象外自治体が明記されているか確認（ただし対象9市町村名も同時出現する場合は会場辞書を優先）
  const explicitTargetMuni = MUNICIPALITIES.find((m) => combined.includes(m.name))?.code ?? null;
  if (!explicitTargetMuni) {
    const explicitOutside = OUTSIDE_AREA_KEYWORDS.find((k) => combined.includes(k));
    if (explicitOutside) {
      return {
        status: "out_of_area",
        municipalityCode: null,
        outsideAreaName: explicitOutside,
        venueId: null,
        venueName: params.rawVenueName ?? null,
        address: params.rawAddress ?? null,
        latitude: null,
        longitude: null,
        locationSource: "unresolved",
        notes: [`対象外エリア（${explicitOutside}）と明記されているため除外`],
      };
    }
  }

  // Step 2: ローカル会場マスター辞書照合（明示された会場名・住所を本文より優先する）
  const normalizedVenueField = normalizeVenueName(`${params.rawVenueName ?? ""} ${params.rawAddress ?? ""}`);
  const matchVenueIn = (haystack: string) => {
    if (!haystack) return null;
    for (const venue of params.venues) {
      const candidates = [venue.name, ...venue.aliases].map(normalizeVenueName).filter((c) => c.length >= 2);
      if (candidates.some((c) => haystack.includes(c))) return venue;
    }
    return null;
  };
  const matchedVenue = matchVenueIn(normalizedVenueField) ?? matchVenueIn(normalizedCombined);
  if (matchedVenue) {
    notes.push(`会場マスター辞書「${matchedVenue.name}」と一致`);
    return {
      status: "resolved",
      municipalityCode: matchedVenue.municipalityCode,
      outsideAreaName: null,
      venueId: matchedVenue.id,
      venueName: matchedVenue.name,
      address: matchedVenue.address,
      latitude: matchedVenue.latitude,
      longitude: matchedVenue.longitude,
      locationSource: "master_dict",
      notes,
    };
  }

  // Step 2.5: 旧町村名・地域通称キーワードからの自治体推定
  let inferredMuni: MunicipalityCode | null = explicitTargetMuni ?? params.hintedMunicipality ?? null;
  if (!inferredMuni) {
    for (const [code, keywords] of Object.entries(LOCAL_AREA_KEYWORDS) as Array<[MunicipalityCode, string[]]>) {
      const hit = keywords.find((k) => combined.includes(k));
      if (hit) {
        inferredMuni = code;
        notes.push(`地域通称・旧町村名「${hit}」から自治体（${code}）を推定`);
        break;
      }
    }
  }

  // Step 3: 外部ジオコーディング（国土地理院 住所検索API：無料）
  if (params.enableExternalGeocoding && (params.rawAddress || params.rawVenueName)) {
    const muniName = inferredMuni ? MUNICIPALITIES.find((m) => m.code === inferredMuni)?.name ?? "" : "";
    const query = `青森県${muniName}${params.rawAddress ?? params.rawVenueName ?? ""}`;
    try {
      const res = await fetch(
        `https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(query)}`,
        { signal: AbortSignal.timeout(4000) }
      );
      if (res.ok) {
        const items = (await res.json()) as Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: { title?: string };
        }>;
        const first = items[0];
        const coords = first?.geometry?.coordinates;
        const title = first?.properties?.title ?? "";
        if (coords && isWithinWideAreaBBox(coords[1], coords[0])) {
          const check = detectMunicipalityFromAddress(title);
          if (check.outsideName) {
            return {
              status: "out_of_area",
              municipalityCode: null,
              outsideAreaName: check.outsideName,
              venueId: null,
              venueName: params.rawVenueName ?? null,
              address: title,
              latitude: null,
              longitude: null,
              locationSource: "geocoding",
              notes: [`国土地理院API解決結果が対象外自治体（${check.outsideName}）のため除外`],
            };
          }
          if (check.code) {
            notes.push(`国土地理院APIで座標解決（${title}）`);
            return {
              status: "resolved",
              municipalityCode: check.code,
              outsideAreaName: null,
              venueId: null,
              venueName: params.rawVenueName ?? title,
              address: title,
              latitude: coords[1],
              longitude: coords[0],
              locationSource: "geocoding",
              notes,
            };
          }
        }
      }
    } catch {
      notes.push("外部ジオコーディングAPI接続をスキップ（タイムアウトまたはオフライン）");
    }
  }

  // Step 4: フォールバック（主催者デフォルト拠点）
  if (params.defaultVenueId) {
    const fallbackVenue = params.venues.find((v) => v.id === params.defaultVenueId);
    if (fallbackVenue) {
      notes.push(`会場未特定のため主催者デフォルト拠点「${fallbackVenue.name}」を仮割当（要確認）`);
      return {
        status: "resolved",
        municipalityCode: fallbackVenue.municipalityCode,
        outsideAreaName: null,
        venueId: fallbackVenue.id,
        venueName: fallbackVenue.name,
        address: fallbackVenue.address,
        latitude: fallbackVenue.latitude,
        longitude: fallbackVenue.longitude,
        locationSource: "organizer_default",
        notes,
      };
    }
  }

  return {
    status: "unresolved",
    municipalityCode: inferredMuni,
    outsideAreaName: null,
    venueId: null,
    venueName: params.rawVenueName ?? null,
    address: params.rawAddress ?? null,
    latitude: null,
    longitude: null,
    locationSource: "unresolved",
    notes: [...notes, "会場・座標を特定できず（管理画面レビュー行き）"],
  };
}
