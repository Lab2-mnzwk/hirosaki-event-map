/**
 * 外部由来テキスト（公式サイト・投稿フォーム・外部AI連携）を HTML 文字列へ埋め込む際のエスケープ。
 * Leaflet の bindTooltip / divIcon は innerHTML として解釈するため、必ずこれを通す。
 */
export function escapeHtml(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** http/https の URL のみ許可（javascript: / data: 等を排除）。不正なら null。 */
export function toSafeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isSafeHttpUrl(raw: string): boolean {
  return toSafeHttpUrl(raw) !== null;
}
