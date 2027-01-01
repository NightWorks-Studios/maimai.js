import { InvalidJsonError } from '../exceptions';

const COOKIE_ATTR_NAMES = new Set([
  'expires',
  'max-age',
  'domain',
  'path',
  'secure',
  'httponly',
  'samesite',
  'priority',
  'partitioned',
]);

/**
 * Extract only `name=value` cookie pairs from one or more `Set-Cookie` header values,
 * stripping response attributes like `Path`, `HttpOnly`, `Expires`, `SameSite`, etc.
 */
export function extractCookiesFromSetCookie(
  setCookie: string | string[] | null | undefined,
  filterNames?: string[]
): string {
  if (!setCookie) return '';
  const rawList = Array.isArray(setCookie) ? setCookie : [setCookie];
  const filterSet = filterNames ? new Set(filterNames.map(n => n.toLowerCase())) : null;
  const pairs: string[] = [];

  for (const raw of rawList) {
    // Split multiple Set-Cookie headers joined by comma, being careful not to split inside Expires=Wed, 21 Oct ...
    const cookies = raw.split(/,(?=\s*[^;=,\s]+=[^;]*)/);
    for (const cookie of cookies) {
      const firstSemi = cookie.indexOf(';');
      const pair = (firstSemi >= 0 ? cookie.slice(0, firstSemi) : cookie).trim();
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = pair.slice(0, eqIdx).trim();
      if (COOKIE_ATTR_NAMES.has(name.toLowerCase())) continue;
      if (filterSet && !filterSet.has(name.toLowerCase())) continue;
      pairs.push(pair);
    }
  }
  return pairs.join('; ');
}

/**
 * Safely read a Response body once as text and attempt JSON.parse,
 * preventing `TypeError: Body has already been read`.
 */
export async function safeReadJson(resp: Response): Promise<{ text: string; json: any | null }> {
  const text = await resp.text();
  if (!text) return { text, json: null };
  try {
    return { text, json: JSON.parse(text) };
  } catch {
    return { text, json: null };
  }
}

export async function requireJson(resp: Response): Promise<any> {
  const { text, json } = await safeReadJson(resp);
  if (json === null) {
    throw new InvalidJsonError(text || `Invalid JSON response (HTTP ${resp.status})`, resp.status);
  }
  return json;
}

/**
 * Attach an AbortSignal.timeout to fetch RequestInit when no caller signal is provided.
 */
export function withTimeout(options?: RequestInit, timeoutMs = 30000): RequestInit {
  if (options?.signal || timeoutMs <= 0 || typeof AbortSignal === 'undefined' || typeof AbortSignal.timeout !== 'function') {
    return options || {};
  }
  return {
    ...options,
    signal: AbortSignal.timeout(timeoutMs),
  };
}
