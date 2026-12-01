// lib/nearbySuburbs.js
//
// Which other suburbs each suburb page links to ("Nearby suburbs" block).
//
// Rules:
//   - same region only, never itself;
//   - start with the 6 geographically nearest (data/suburbCoords.js);
//   - then make sure every suburb gets at least MIN_INCOMING links from
//     other suburb pages: a suburb short of links is added to the lists of
//     its nearest neighbours that still have room (up to MAX_LINKS);
//   - each list is shown nearest first.
// Suburbs without coordinates fall back to a rotating selection (the next
// ones after it in the region list), so a new suburb is never left out.
// Computed once per build, deterministic.

import { regions, suburbs } from "@/data/locations";
import { suburbCoords } from "@/data/suburbCoords";

export const BASE_LINKS = 6;
export const MAX_LINKS = 8;
export const MIN_INCOMING = 3;

const toRad = (d) => (d * Math.PI) / 180;
function km(a, b) {
  const ca = suburbCoords[a];
  const cb = suburbCoords[b];
  if (!ca || !cb) return null;
  const dLat = toRad(cb.lat - ca.lat);
  const dLon = toRad(cb.lon - ca.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(ca.lat)) * Math.cos(toRad(cb.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// Others in the region, nearest first (rotating order when there's no data).
function byDistance(slug, list) {
  const i = list.indexOf(slug);
  const rotated = [...list.slice(i + 1), ...list.slice(0, i)];
  return rotated
    .map((other, n) => ({ other, d: km(slug, other), n }))
    .sort((x, y) => (x.d == null || y.d == null ? x.n - y.n : x.d - y.d || x.n - y.n))
    .map((x) => x.other);
}

export function buildNearbyMap(regionList = regions, suburbMap = suburbs) {
  const map = {};
  for (const region of Object.values(regionList)) {
    const list = region.suburbs.filter((sl) => suburbMap[sl]?.ready);
    const order = Object.fromEntries(list.map((sl) => [sl, byDistance(sl, list)]));
    for (const sl of list) map[sl] = order[sl].slice(0, BASE_LINKS);

    const incoming = (sl) => list.filter((from) => map[from]?.includes(sl)).length;
    for (const sl of list) {
      // Ask its nearest neighbours (with room) to link to it.
      for (const from of order[sl]) {
        if (incoming(sl) >= MIN_INCOMING) break;
        if (!map[from].includes(sl) && map[from].length < MAX_LINKS) map[from].push(sl);
      }
    }
    // Keep each list nearest first.
    for (const sl of list) map[sl].sort((a, b) => order[sl].indexOf(a) - order[sl].indexOf(b));
  }
  return map;
}

const NEARBY = buildNearbyMap();

export function nearbySuburbs(slug) {
  return (NEARBY[slug] || []).map((sl) => suburbs[sl]);
}
