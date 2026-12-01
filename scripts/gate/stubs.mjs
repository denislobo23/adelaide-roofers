// scripts/gate/stubs.mjs — local stand-ins for Nominatim, Google Solar and
// Supabase, used by `npm run predeploy` (the app is started with
// PREDEPLOY_STUBS pointing here; see lib/testStubs.js). Nothing leaves this
// machine. Counts every call so the checks can see what the app did.

import { createServer } from "node:http";

// A house in Dulwich, the way Nominatim describes it.
export const STUB_PLACE = {
  place_id: 900001,
  lat: "-34.9358520",
  lon: "138.6313694",
  display_name: "11, Stuart Road, Dulwich, Adelaide, South Australia, 5065, Australia",
  address: { house_number: "11", road: "Stuart Road", suburb: "Dulwich", state: "South Australia", "ISO3166-2-lvl4": "AU-SA", postcode: "5065", country_code: "au" },
};

// Google Solar answer for any point: a tidy 213 m² hip roof at that point.
function solarInsights(lat, lon) {
  const seg = (azimuth) => ({ pitchDegrees: 22, azimuthDegrees: azimuth, stats: { areaMeters2: 53 } });
  return {
    center: { latitude: lat, longitude: lon },
    imageryQuality: "MEDIUM",
    imageryDate: { year: 2024, month: 3, day: 9 },
    solarPotential: { wholeRoofStats: { areaMeters2: 213.4, groundAreaMeters2: 198 }, roofSegmentStats: [seg(0), seg(90), seg(180), seg(270)] },
  };
}

export function startStubs(port) {
  const state = { nominatim: 0, solar: 0, solarBudgetUsed: 0, uploads: new Map(), leads: new Map(), unexpected: [] };
  const reset = () => {
    state.nominatim = 0;
    state.solar = 0;
    state.solarBudgetUsed = 0;
  };
  const send = (res, code, body, type = "application/json") => {
    res.writeHead(code, { "Content-Type": type });
    res.end(body === undefined ? "" : typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const url = new URL(req.url, "http://stub");
      const p = url.pathname;
      try {
        if (p === "/nominatim/search") {
          state.nominatim++;
          return send(res, 200, [STUB_PLACE]);
        }
        if (p === "/solar") {
          state.solar++;
          const lat = Number(url.searchParams.get("location.latitude"));
          const lon = Number(url.searchParams.get("location.longitude"));
          return send(res, 200, solarInsights(lat, lon));
        }
        // Supabase: the daily Solar budget (take_solar_call).
        if (p === "/rest/v1/rpc/take_solar_call") {
          const limit = JSON.parse(body.toString() || "{}").p_limit;
          const allowed = state.solarBudgetUsed < limit;
          if (allowed) state.solarBudgetUsed++;
          return send(res, 200, allowed);
        }
        // Supabase storage: the estimate PDF.
        if (p.startsWith("/storage/v1/object/estimates/") && req.method === "POST") {
          const key = decodeURIComponent(p.slice("/storage/v1/object/estimates/".length));
          state.uploads.set(key, body);
          return send(res, 200, { Key: `estimates/${key}`, Id: key });
        }
        if (p === "/storage/v1/object/estimates" && req.method === "DELETE") return send(res, 200, []);
        // Supabase table: leads.
        if (p === "/rest/v1/leads") {
          if (req.method === "POST") {
            for (const row of [].concat(JSON.parse(body.toString()))) state.leads.set(row.ref_number, row);
            return send(res, 201, "");
          }
          const ref = (url.searchParams.get("ref_number") || "").replace(/^eq\./, "");
          if (req.method === "GET") {
            const row = state.leads.get(ref);
            if (!row) return send(res, 406, { message: "no rows" });
            return send(res, 200, { address: row.address, suburb: row.suburb, message: row.message, roof_size_from_satellite: row.roof_size_from_satellite });
          }
          if (req.method === "DELETE") return send(res, 204);
        }
        state.unexpected.push(`${req.method} ${p}`);
        return send(res, 404, { message: "not stubbed" });
      } catch (err) {
        state.unexpected.push(`${req.method} ${p}: ${err.message}`);
        return send(res, 500, { message: err.message });
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({ state, reset, close: () => new Promise((r) => server.close(r)) }));
  });
}
