// lib/nominatimShared.js — used by the browser (components/AddressSearch.jsx)
// and the server (lib/nominatim.js). Pure: builds the Nominatim search URL
// and turns its answer into our suggestions.

import { formatNominatimAddress, suburbOf } from "./formatAddress.js";

export const SEARCH_URL = "https://nominatim.openstreetmap.org/search";
// South Australia's borders: 129°E to 141°E, 26°S to the coast (~38.1°S).
export const SA_VIEWBOX = "129,-25.99,141,-38.1";

// Search inside SA only (bounded viewbox), Australian results, 5 at most.
export function searchUrl(q) {
  const url = new URL(SEARCH_URL);
  url.search = new URLSearchParams({
    format: "jsonv2",
    addressdetails: "1",
    countrycodes: "au",
    limit: "5",
    viewbox: SA_VIEWBOX,
    bounded: "1",
    q,
  }).toString();
  return url.toString();
}

// Nominatim's answer -> [{ id, address, suburb, lat, lon, exact }], South
// Australian addresses only (tested in scripts/estimate.test.mjs).
export function parseResults(data) {
  if (!Array.isArray(data)) return [];
  const seen = new Set();
  const out = [];
  for (const item of data) {
    const a = item?.address || {};
    if (a.state !== "South Australia" && a["ISO3166-2-lvl4"] !== "AU-SA") continue;
    const lat = parseFloat(item?.lat);
    const lon = parseFloat(item?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const address = formatNominatimAddress(item);
    if (!address || seen.has(address)) continue;
    seen.add(address);
    // exact: OpenStreetMap has this house number, so lat/lon is the house
    // itself (not just somewhere on the street). Only exact picks are used
    // for a satellite roof-size suggestion.
    out.push({ id: String(item.place_id ?? out.length), address, suburb: suburbOf(item), lat, lon, exact: Boolean(a.house_number) });
  }
  return out.slice(0, 5);
}
