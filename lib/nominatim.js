// lib/nominatim.js — SERVER ONLY.
//
// Address suggestions from OpenStreetMap's public Nominatim service, for
// /api/address/suggest. Since 2 Dec 2026 the address box asks Nominatim
// straight from the visitor's browser (as it did from July), and only
// falls back to this route when that fails. Here we follow the Nominatim
// usage policy (operations.osmfoundation.org/policies/nominatim):
//  - an absolute maximum of 1 request per second for the whole site, so
//    calls are paced below (per server instance);
//  - a User-Agent identifying the site (stock library ones get blocked);
//  - cache results on our side, so a repeated query costs nothing;
//  - show "© OpenStreetMap contributors" (components/AddressCredit.jsx).
// Suggestions are South Australian addresses only (searched inside SA's
// bounding box, then filtered by state). Customers elsewhere can still type
// their address by hand.
// Nominatim can block or withdraw access at any time; the calculator then
// lets the customer type the address by hand.

import { parseResults, searchUrl } from "./nominatimShared.js";
import { stubBase } from "./testStubs.js";

const USER_AGENT = "AdelaideRoofers/1.0 (+https://adelaideroofers.com.au)";
// Nominatim's public server is sometimes slow for requests from cloud
// servers (Vercel): with 4 s, about 1 lookup in 7 timed out (2 Dec 2026).
const TIMEOUT_MS = 8000;
const SLOW_MS = 3000; // log the time (never the query) of slower calls
const MIN_GAP_MS = 1000;
export const MAX_QUERY_LENGTH = 120;

export class LookupUnavailable extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

// ── Pacing: one call at a time, at least 1 s apart ────────────────────────
// A call that would wait more than ~2 s fails as "busy" (the customer keeps
// typing, or carries on with the address as typed).
let nextSlot = 0;
async function takeSlot() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  if (at - now > 2000) throw new LookupUnavailable("busy");
  nextSlot = at + MIN_GAP_MS;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

// ── Cache: same query, same answer, for a day (an hour if nothing found) ─
const CACHE_MS = 24 * 60 * 60 * 1000;
const EMPTY_CACHE_MS = 60 * 60 * 1000;
const cache = new Map();
const cacheKey = (q) => q.toLowerCase().replace(/[\s,]+/g, " ").trim();

// Parsing and the search URL are shared with the browser (lib/nominatimShared.js).
export { parseResults };

export async function suggestAddresses(query, { signal } = {}) {
  const q = query.slice(0, MAX_QUERY_LENGTH);
  const key = cacheKey(q);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.results.length ? CACHE_MS : EMPTY_CACHE_MS)) return hit.results;

  await takeSlot();
  if (signal?.aborted) throw new LookupUnavailable("cancelled");
  const stub = stubBase(); // npm run predeploy only
  const url = stub ? searchUrl(q).replace("https://nominatim.openstreetmap.org", `${stub}/nominatim`) : searchUrl(q);
  let res;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const started = Date.now();
  try {
    res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Referer: "https://adelaideroofers.com.au/",
        "Accept-Language": "en-AU,en",
      },
      signal: signal && typeof AbortSignal.any === "function" ? AbortSignal.any([timeout, signal]) : timeout,
      cache: "no-store",
    });
  } catch (err) {
    if (signal?.aborted && !timeout.aborted) throw new LookupUnavailable("cancelled");
    throw new LookupUnavailable(err?.name === "TimeoutError" || timeout.aborted ? "timeout" : "network");
  } finally {
    const ms = Date.now() - started;
    if (ms > SLOW_MS) console.warn(`Nominatim slow: ${ms} ms`);
  }
  if (res.status === 429) throw new LookupUnavailable("rate_limited");
  if (res.status === 403) throw new LookupUnavailable("blocked");
  if (!res.ok) throw new LookupUnavailable(`upstream_${res.status}`);
  let data;
  try {
    data = await res.json();
  } catch {
    throw new LookupUnavailable("bad_response");
  }
  const results = parseResults(data);
  if (cache.size > 2000) cache.clear(); // keep memory bounded
  cache.set(key, { at: Date.now(), results });
  return results;
}
