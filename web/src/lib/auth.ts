export const SESSION_COOKIE = "svm_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

/** The configured access key, or null when SITE_ACCESS_KEY is unset (site stays locked). */
export function accessKey(): string | null {
  const key = process.env.SITE_ACCESS_KEY?.trim();
  return key ? key : null;
}

/** Session token stored in the cookie: a hash of the key, so the key itself never sits in the browser. */
export async function sessionToken(key: string): Promise<string> {
  const data = new TextEncoder().encode(`svm-session-v1:${key}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** True when the given cookie value is a valid session for the configured key. */
export async function isValidSession(cookieValue: string | undefined): Promise<boolean> {
  const key = accessKey();
  if (!key || !cookieValue) return false;
  return safeEqual(cookieValue, await sessionToken(key));
}
