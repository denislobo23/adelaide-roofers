// scripts/gate/stress.mjs — 50 requests at once to our own routes, with
// every outside service replaced by the local stand-ins (no quota used, no
// risk of being blocked). Also checks that the per-visitor and daily limits
// kick in. Each function returns a summary line or throws GateFailure.

import { GateFailure } from "./report.mjs";

const N = 50;
const fail = (what, todo) => { throw new GateFailure(what, todo); };

async function timed(url, init) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, init);
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); } catch { body = text; }
    return { status: res.status, body, ms: Date.now() - t0 };
  } catch (err) {
    return { status: 0, body: String(err.message), ms: Date.now() - t0 };
  }
}
const slowest = (rs) => Math.max(...rs.map((r) => r.ms));
const ip = (n) => ({ "x-forwarded-for": `10.88.${Math.floor(n / 250)}.${(n % 250) + 1}` });

// /api/address/suggest
export async function stressAddress(base, stubs) {
  const q = (s) => `${base}/api/address/suggest?q=${encodeURIComponent(s)}`;
  // a) 50 at once, the same address (after one warm-up): all from cache.
  stubs.reset();
  await timed(q("11 Stuart Road Dulwich"), { headers: ip(900) });
  const same = await Promise.all(Array.from({ length: N }, (_, i) => timed(q("11 Stuart Road Dulwich"), { headers: ip(i) })));
  const sameBad = same.filter((r) => r.status !== 200 || !r.body?.suggestions?.length);
  if (sameBad.length) fail(`${sameBad.length} of ${N} identical address lookups failed (first: HTTP ${sameBad[0].status} ${JSON.stringify(sameBad[0].body).slice(0, 80)})`, "Check lib/nominatim.js (cache) and app/api/address/suggest/route.js.");
  // b) 50 at once, all different: the 1-per-second pacing must protect
  //    Nominatim (most answer "busy", none crash or hang).
  stubs.reset();
  const diff = await Promise.all(Array.from({ length: N }, (_, i) => timed(q(`${i + 1} Test Street Dulwich`), { headers: ip(100 + i) })));
  const served = diff.filter((r) => r.status === 200).length;
  const busy = diff.filter((r) => r.status === 503 && r.body?.error === "busy").length;
  const other = diff.filter((r) => !(r.status === 200 || (r.status === 503 && r.body?.error === "busy")));
  if (other.length) fail(`${other.length} of ${N} different address lookups gave an unexpected answer (first: HTTP ${other[0].status} ${JSON.stringify(other[0].body).slice(0, 80)})`, "Check app/api/address/suggest/route.js and the server log.");
  if (stubs.state.nominatim > 4) fail(`a burst of ${N} lookups made ${stubs.state.nominatim} calls to Nominatim (should be about 3: one a second)`, "The 1-per-second pacing in lib/nominatim.js is broken; fix it before Nominatim blocks the site.");
  // c) Per-visitor limit: 40 lookups per 5 minutes, then refused.
  const one = [];
  for (let i = 0; i < 45; i++) one.push(await timed(q("11 Stuart Road Dulwich"), { headers: ip(999) }));
  const firstRefused = one.findIndex((r) => r.status === 503 && r.body?.error === "too_many");
  if (firstRefused !== 40) fail(`the per-visitor address limit did not start at lookup 41 (it started at ${firstRefused + 1 || "never"})`, "Check guardAddressRequest in lib/addressRoute.js.");
  return `50 identical: all OK, slowest ${slowest(same)} ms; 50 different: ${served} served, ${busy} told "busy" by the pacing, ${stubs.state.nominatim} Nominatim calls, slowest ${slowest(diff)} ms; per-visitor limit starts at lookup 41`;
}

// /api/roof-estimate
export async function stressSolar(base, stubs, dailyLimit) {
  const q = (lat, lon) => `${base}/api/roof-estimate?lat=${lat}&lon=${lon}`;
  // a) Per-visitor: 5 different roofs from one visitor; only 3 get looked up.
  stubs.reset();
  const mine = [];
  for (let i = 0; i < 5; i++) mine.push(await timed(q(-34.93 - i * 0.001, 138.63), { headers: ip(2000) }));
  const got = mine.filter((r) => r.body?.areaM2).length;
  if (got !== 3 || stubs.state.solar !== 3) fail(`one visitor got ${got} Solar suggestions from 5 tries (should be 3), ${stubs.state.solar} Solar calls made`, "Check the per-visitor guard in app/api/roof-estimate/route.js.");
  // b) 50 visitors at once, all different roofs: the daily cap must hold.
  stubs.reset();
  const many = await Promise.all(Array.from({ length: N }, (_, i) => timed(q(-34.80 - i * 0.002, 138.60), { headers: ip(3000 + i) })));
  const errors = many.filter((r) => r.status !== 200);
  if (errors.length) fail(`${errors.length} of ${N} roof-estimate requests failed (first: HTTP ${errors[0].status})`, "Check app/api/roof-estimate/route.js and the server log.");
  const suggested = many.filter((r) => r.body?.areaM2).length;
  if (stubs.state.solar !== dailyLimit || suggested !== dailyLimit) fail(`with a daily cap of ${dailyLimit}, ${stubs.state.solar} Solar calls were made (${suggested} suggestions)`, "Check the daily cap (lib/solarBudget.js, takeSolarCall).");
  return `per-visitor limit: 3 of 5; 50 at once: all HTTP 200, daily cap held at exactly ${dailyLimit} Solar calls, slowest ${slowest(many)} ms`;
}

// /api/send-estimate (smoke mode: PDF built, no SMS, no email)
export async function stressEstimate(base, smokeToken) {
  const body = (i) => JSON.stringify({
    customer: { name: `Load Test ${i}`, mobile: "0400000000", email: "" },
    timeframe: "exploring",
    answers: { jobType: "restoration", roofSizeM2: 180 + i, storeys: "single", material: "concreteTile", complexity: "hip", address: `${i + 1} Test Street, Dulwich SA 5065`, suburb: "Dulwich" },
  });
  const rs = await Promise.all(Array.from({ length: N }, (_, i) => timed(`${base}/api/send-estimate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-smoke-test": smokeToken, ...ip(4000 + i) },
    body: body(i),
  })));
  const bad = rs.filter((r) => r.status !== 200 || r.body?.success !== true || r.body?.smokeTest !== true || !(r.body?.checks?.pdfBytes > 1000));
  if (bad.length) fail(`${bad.length} of ${N} estimates failed (first: HTTP ${bad[0].status} ${JSON.stringify(bad[0].body).slice(0, 120)})`, "Check app/api/send-estimate/route.js and the server log.");
  const sent = rs.filter((r) => r.body?.checks?.customerSms !== "skipped (smoke test)");
  if (sent.length) fail("an estimate in smoke mode did not skip the SMS", "Stop: check smoke mode in app/api/send-estimate/route.js.");
  return `50 at once: all built a PDF, no SMS or email sent, slowest ${slowest(rs)} ms`;
}
