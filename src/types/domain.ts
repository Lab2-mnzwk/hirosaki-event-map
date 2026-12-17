export type MunicipalityCode =
  | "hirosaki"
  | "kuroishi"
  | "hirakawa"
  | "tsugaru"
  | "owani"
  | "fujisaki"
  | "itayanagi"
  | "tsuruta"
  | "nishimeya";

export type MunicipalityUiGroup =
  | "弘前市"
  | "平川市・大鰐町"
  | "黒石市"
  | "藤崎・板柳・鶴田"
  | "つがる市"
  | "西目屋村";

export interface Municipality {
  code: MunicipalityCode;
  jisCode: string;
  name: string;
  kana: string;
  uiGroup: MunicipalityUiGroup;
  centerLat: number;
  centerLng: number;
  displayOrder: number;
  color: string;
}

export type SourceTrustTier = "official" | "verified_organizer" | "community_manual";

export type VisibilityScope = "open_public" | "community_limited" | "unclear";

export type EventCategory =
  | "marche"
  | "workshop"
  | "exhibition"
  | "music_stage"
  | "kids_family"
  | "food_drink"
  | "sports_outdoor"
  | "community"
  | "festival"
  | "other";

export type EventStatus = "scheduled" | "postponed" | "cancelled";

export type PublishStatus =
  | "draft"
  | "needs_review"
  | "published"
  | "archived"
  | "out_of_area"
  | "excluded_private";

export type LocationSource =
  | "master_dict"
  | "geocoding"
  | "organizer_default"
  | "official_coords"
  | "manual"
  | "unresolved";

export type IgCollectionMode =
  | "hashtag_optin_only"
  | "all_public_with_optout"
  | "manual_only";

export type IgAccountType = "BUSINESS" | "CREATOR" | "PERSONAL" | "UNKNOWN";

export interface Venue {
  id: string;
  name: string;
  normalizedName: string;
  aliases: string[];
  municipalityCode: MunicipalityCode;
  address: string;
  latitude: number;
  longitude: number;
  isVerified: boolean;
}

export interface OfficialSource {
  id: string;
  name: string;
  orgType: "municipality" | "tourism_assoc" | "public_facility" | "prefecture_opendata";
  municipalityCode: MunicipalityCode | null;
  fetchType: "rss" | "ics" | "html_list" | "json_ld" | "csv_opendata";
  sourceUrl: string;
  parserKey: string;
  attributionText: string;
  licenseNote: string;
  fetchIntervalH: number;
  isActive: boolean;
  lastFetchedAt: string | null;
  consecutiveErrors: number;
}

export interface Organizer {
  id: string;
  igUsername: string | null;
  igUserId: string | null;
  igAccountType: IgAccountType;
  igCollectionMode: IgCollectionMode;
  optinHashtags: string[];
  optoutHashtags: string[];
  displayName: string;
  genres: string[];
  primaryMunicipalities: MunicipalityCode[];
  defaultVenueId: string | null;
  consentVersion: string;
  consentImageCache: boolean;
  consentAgreedAt: string;
  status: "pending" | "active" | "paused" | "rejected";
  lastFetchedAt: string | null;
  consecutiveErrors: number;
}

export interface EventOccurrence {
  id: string;
  startAt: string; // ISO8601 +09:00
  endAt: string | null;
  isAllDay: boolean;
  datePrecision: "exact_time" | "date_only" | "multi_day_range";
}

export interface EventSourceLink {
  sourceType:
    | "instagram_api"
    | "external_ai_webhook"
    | "official_web"
    | "official_rss"
    | "official_ics"
    | "open_data"
    | "manual_form";
  sourceRole: "official_primary" | "primary" | "related_ig" | "reminder" | "update" | "cancellation" | "manual";
  label: string;
  url: string;
  publishedAt: string;
}

export interface EventRecord {
  id: string;
  organizerId: string | null;
  organizerName: string;
  sourceTrustTier: SourceTrustTier;
  visibilityScope: VisibilityScope;
  title: string;
  summary: string;
  category: EventCategory;
  tags: string[];
  isFree: boolean | null;
  priceText: string | null;
  municipalityCode: MunicipalityCode | null;
  venueId: string | null;
  venueName: string;
  rawLocationText: string | null;
  resolvedAddress: string | null;
  resolvedLat: number | null;
  resolvedLng: number | null;
  locationSource: LocationSource;
  scheduleNote: string | null;
  firstStartAt: string;
  lastEndAt: string | null;
  occurrences: EventOccurrence[];
  primarySourceUrl: string | null;
  attributionText: string | null;
  sources: EventSourceLink[];
  eventStatus: EventStatus;
  extractionConfidence: number;
  reviewReasons: string[];
  possibleDuplicateOf: string | null;
  publishStatus: PublishStatus;
  createdAt: string;
  /** 公式巡回で最後にこの日程を確認した日時（巡回由来イベントのみ） */
  lastSeenAt?: string | null;
  /** 公式ページを取得できたのにこの日程が見つからなかった連続回数 */
  missedCrawlCount?: number;
  /** システムが自動で非公開にした理由（再掲載時に自動で公開へ戻すための印） */
  autoHiddenReason?: "source_missing" | null;
}

export interface CronRunRecord {
  id: string;
  jobName: string;
  startedAt: string;
  finishedAt: string;
  status: "succeeded" | "partial_error" | "failed";
  itemsProcessed: number;
  itemsFailed: number;
  summary: string;
}

export interface RuntimeStoreData {
  organizers: Organizer[];
  officialSources: OfficialSource[];
  venues: Venue[];
  events: EventRecord[];
  cronRuns: CronRunRecord[];
}
