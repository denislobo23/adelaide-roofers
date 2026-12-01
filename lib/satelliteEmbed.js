// lib/satelliteEmbed.js
//
// Google map embeds: the satellite view of the customer's roof in both
// calculators, and the homepage's area maps (areaMapEmbedSrc, below).
//
// Satellite view:
// Uses the official Google Maps Embed API (place mode: satellite, pin on the
// address) with NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY. That key is public by
// design: it's restricted in Google Cloud to our domains and to the Maps
// Embed API only. Without a key (local builds, or if it's ever removed),
// falls back to the old keyless maps.google.com embed so the map still shows.

export const SATELLITE_ZOOM = 20;

// `key` is passed in only by tests; the app uses the build-time env var.
// (process.env.NEXT_PUBLIC_… must be written out in full for Next.js to
// inline it into the browser bundle.)
export function satelliteEmbedSrc(lat, lon, key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY) {
  if (lat == null || lon == null || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) return null;
  const q = `${Number(lat)},${Number(lon)}`;
  if (key) {
    const params = new URLSearchParams({ key, q, zoom: String(SATELLITE_ZOOM), maptype: "satellite" });
    return `https://www.google.com/maps/embed/v1/place?${params}`;
  }
  return `https://maps.google.com/maps?q=${q}&z=${SATELLITE_ZOOM}&t=k&output=embed`;
}

// The homepage's "areas we cover" cards: a road map showing the drive
// between two suburbs at the edges of each area (Maps Embed API directions
// mode). The old keyless embed got the same look by searching "A to B".
export function areaMapEmbedSrc(from, to, key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY) {
  if (key) {
    const params = new URLSearchParams({
      key,
      origin: `${from}, South Australia`,
      destination: `${to}, South Australia`,
      mode: "driving",
      maptype: "roadmap",
      region: "au",
    });
    return `https://www.google.com/maps/embed/v1/directions?${params}`;
  }
  return `https://maps.google.com/maps?q=${encodeURIComponent(`${from} to ${to}, South Australia`)}&z=11&output=embed`;
}
