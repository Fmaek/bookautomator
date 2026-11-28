// Cookie de session signé (HMAC-SHA256 via Web Crypto) : uniquement des API standard, compatible avec proxy.ts.

export const SESSION_COOKIE = "ba_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type AuthConfig =
  | { mode: "off" }
  | { mode: "on"; password: string; secret: string }
  | { mode: "misconfigured"; reason: string };

/** Sans APP_PASSWORD : pas d'auth (usage local). Avec APP_PASSWORD mais sans APP_SECRET : refus explicite. */
export function authConfig(env: Record<string, string | undefined> = process.env): AuthConfig {
  const password = env.APP_PASSWORD ?? "";
  const secret = env.APP_SECRET ?? "";
  if (!password) return { mode: "off" };
  if (!secret) return { mode: "misconfigured", reason: "APP_PASSWORD est défini mais APP_SECRET est absent : authentification désactivée par sécurité." };
  return { mode: "on", password, secret };
}

const enc = new TextEncoder();

function toBase64Url(buf: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toBase64Url(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

/** Comparaison en temps constant de deux chaînes de même longueur (sinon false). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Compare le mot de passe via leurs empreintes HMAC : même longueur, donc ni la longueur ni le contenu ne fuient. */
export async function passwordMatches(given: string, expected: string, secret: string): Promise<boolean> {
  return safeEqual(await hmac(secret, `pw:${given}`), await hmac(secret, `pw:${expected}`));
}

/** Jeton « expiration.identifiant.signature ». */
export async function signSession(secret: string, now: number = Date.now(), ttlMs: number = SESSION_TTL_MS): Promise<string> {
  const sid = toBase64Url(crypto.getRandomValues(new Uint8Array(16)).buffer);
  const body = `${now + ttlMs}.${sid}`;
  return `${body}.${await hmac(secret, body)}`;
}

export async function verifySession(secret: string, token: string | undefined, now: number = Date.now()): Promise<{ sid: string } | null> {
  if (!secret || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [exp, sid, sig] = parts;
  if (!/^\d+$/.test(exp) || Number(exp) <= now) return null;
  return safeEqual(sig, await hmac(secret, `${exp}.${sid}`)) ? { sid } : null;
}
