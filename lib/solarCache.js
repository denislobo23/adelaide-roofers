// lib/solarCache.js — SERVER ONLY.
//
// Small in-memory cache for /api/roof-estimate, so looking up the same
// address again doesn't call the Solar API again. Keyed on coordinates
// rounded to 4 decimals (about 11 m). Holds only the figures we show (or
// "no suggestion"), never the raw response.
//
// Google's Solar API terms (Service Specific Terms, 21.2) allow caching
// Building Insights for up to 30 consecutive days; entries here expire
// after 24 hours, and the cache is per server instance and lost on every
// deploy or cold start.

export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const CACHE_MAX = 500;

export function makeSolarCache({ ttlMs = CACHE_TTL_MS, max = CACHE_MAX, now = () => Date.now() } = {}) {
  const map = new Map();
  const key = (lat, lon) => `${lat.toFixed(4)},${lon.toFixed(4)}`;
  return {
    key,
    get(lat, lon) {
      const k = key(lat, lon);
      const hit = map.get(k);
      if (!hit) return undefined;
      if (now() - hit.at > ttlMs) {
        map.delete(k);
        return undefined;
      }
      return hit.value;
    },
    set(lat, lon, value) {
      const k = key(lat, lon);
      map.delete(k);
      map.set(k, { at: now(), value });
      while (map.size > max) map.delete(map.keys().next().value); // oldest first
    },
    get size() {
      return map.size;
    },
  };
}
