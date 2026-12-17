/**
 * シークレット検証ユーティリティ（Edge middleware / Node Route Handler 両対応・Web Crypto のみ使用）
 *
 * 方針：未設定・短すぎる・.env.example の初期値のままのシークレットは「設定なし」とみなし、
 * 認証を素通りさせず必ず拒否する（fail-closed）。
 */

const encoder = new TextEncoder();

/** .env.example に書かれた初期値・プレースホルダーの検出 */
const PLACEHOLDER_PATTERN = /change-me|changeme|example|your[-_]?secret/i;

export function isUsableSecret(value: string | undefined | null, minLength = 24): value is string {
  if (!value) return false;
  if (value.length < minLength) return false;
  if (PLACEHOLDER_PATTERN.test(value)) return false;
  return true;
}

async function sha256(input: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(input)));
}

/** 長さ・内容によらず一定時間で比較する（SHA-256 で長さを揃えてから XOR 比較） */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** Authorization: Bearer <secret> の検証。expected が使用不可なら常に false。 */
export async function verifyBearer(authHeader: string | null, expected: string | undefined): Promise<boolean> {
  if (!isUsableSecret(expected)) return false;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  return safeEqual(authHeader.slice("Bearer ".length), expected);
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  try {
    const b64 = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
    const bin = atob(b64);
    const out = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

export async function signHmac(secret: string, message: string): Promise<string> {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(message));
  return toBase64Url(new Uint8Array(sig));
}

/** crypto.subtle.verify は一定時間比較 */
export async function verifyHmac(secret: string, message: string, signature: string): Promise<boolean> {
  const sigBytes = fromBase64Url(signature);
  if (!sigBytes) return false;
  return crypto.subtle.verify("HMAC", await hmacKey(secret), sigBytes, encoder.encode(message));
}
