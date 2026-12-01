// lib/testStubs.js — SERVER ONLY.
//
// For `npm run predeploy` only: when the app is started locally with
// PREDEPLOY_STUBS=http://127.0.0.1:<port>, server calls to Nominatim, Google
// Solar and Supabase go to a local stand-in (scripts/gate/stubs.mjs), so the
// full check costs no quota and writes nothing real. Ignored on Vercel.

export function stubBase(env = process.env) {
  if (env.VERCEL) return "";
  const base = env.PREDEPLOY_STUBS || "";
  return /^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(base) ? base.replace(/\/$/, "") : "";
}
