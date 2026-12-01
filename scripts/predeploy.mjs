// scripts/predeploy.mjs — `npm run predeploy`: the full check before
// anything goes to Vercel. Runs in order and stops at the first failure:
//   1. lint, unit tests, production build
//   2. secrets and rules scan of what is about to be committed/pushed
//   3. the built app, started locally, through the whole customer journey
//      for all six job types (smoke mode: no SMS, no email; Supabase, Solar
//      and the server-side address lookup are local stand-ins)
//   4. 50 requests at once to our address, roof-estimate and estimate
//      routes (outside services stood in), and the per-visitor and daily
//      limits
//   5. one real call each to Nominatim and Google Solar
// The git pre-push hook (.githooks/pre-push) runs this and blocks the push
// if it fails. PREDEPLOY_SKIP_BUILD=1 re-uses the last build (for re-runs).

import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { check, heading, warn, seconds, GateFailure } from "./gate/report.mjs";
import { secretsScan, PRIVATE_FILE } from "./gate/secrets.mjs";
import { startStubs } from "./gate/stubs.mjs";
import { runJourneys } from "./gate/journey.mjs";
import { stressAddress, stressSolar, stressEstimate } from "./gate/stress.mjs";
import { searchUrl, parseResults } from "../lib/nominatimShared.js";

const APP_PORT = 3100;
const STUB_PORT = 3199;
const BASE = `http://127.0.0.1:${APP_PORT}`;
const DAILY_LIMIT = 25;
const TEST_HOUSE = { text: "11 Stuart Road, Dulwich", lat: -34.935852, lon: 138.6313694 };
const started = Date.now();
const fail = (what, todo) => { throw new GateFailure(what, todo); };

function run(cmd, args, todo) {
  // One command string (npm/npx are .cmd files on Windows and need a shell).
  const r = spawnSync([cmd, ...args].join(" "), { encoding: "utf8", shell: true, maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout || ""}${r.stderr || ""}`;
  if (r.status !== 0) {
    const tail = out.trim().split(/\r?\n/).slice(-12).join("\n      ");
    fail(`exit code ${r.status}. Last lines:\n      ${tail}`, todo);
  }
  return out;
}

function envFile(path) {
  if (!existsSync(path)) return {};
  return Object.fromEntries(readFileSync(path, "utf8").split(/\r?\n/).map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)).filter(Boolean).map(([, k, v]) => [k, v.replace(/^["']|["']$/g, "")]));
}

let app = null;
let stubs = null;
async function stopAll() {
  if (app) { app.kill(); app = null; }
  if (stubs) { await stubs.close(); stubs = null; }
}

function finish(ok, failedAt) {
  const took = seconds(Date.now() - started);
  console.log("");
  if (ok) {
    console.log(`ALL CHECKS PASSED in ${took}. Safe to deploy.`);
  } else {
    console.log(`PREDEPLOY FAILED at "${failedAt}" after ${took}. Nothing should be deployed until this passes.`);
    console.log("Fix the problem above, then run: npm run predeploy");
    console.log("Emergency only (site down, fix can't wait): git push --no-verify   <- skips this check");
  }
  process.exitCode = ok ? 0 : 1;
}

async function main() {
  const steps = [];
  const step = async (name, fn) => {
    const ok = await check(name, fn);
    if (!ok) throw Object.assign(new Error("stop"), { failedAt: name });
    steps.push(name);
  };

  heading("1. Code checks");
  await step("lint", () => { run("npx", ["eslint", "."], "Fix the lint errors listed (npx eslint .)."); return "no errors"; });
  await step("unit tests", () => {
    const out = run("npm", ["test"], "Run npm test to see which test failed, and fix the code (or the test, if the change was intended).");
    const n = out.match(/ℹ pass (\d+)/);
    return n ? `${n[1]} passed` : "passed";
  });
  if (process.env.PREDEPLOY_SKIP_BUILD === "1" && existsSync(".next/BUILD_ID")) warn("production build", "skipped (PREDEPLOY_SKIP_BUILD=1), using the last build");
  else await step("production build", () => { run("npm", ["run", "build"], "Run npm run build to see the error."); return "built"; });

  heading("2. Secrets and rules");
  await step("secrets scan", () => {
    const r = secretsScan();
    if (r.problems.length) {
      fail(`${r.problems.length} problem(s) in what you are about to commit/push:\n      ${r.problems.slice(0, 12).join("\n      ")}`,
        "Remove the secret, number or file from those lines (git restore --staged <file> to unstage it). If a real key got into a commit, change that key.");
    }
    if (!r.knowsSmokeToken) warn("secrets scan", `SMOKE_TEST_TOKEN value not known here, so it can't be checked for. Put SMOKE_TEST_TOKEN=... in ${PRIVATE_FILE}`);
    return `clean (env files, "Finding a partner/", key patterns, ${r.checkedValues} secret values, mobile numbers)`;
  });

  heading("3. Customer journey (local app, smoke mode)");
  const smokeToken = randomBytes(16).toString("hex");
  stubs = await startStubs(STUB_PORT);
  app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(APP_PORT), "-H", "127.0.0.1"], {
    stdio: ["ignore", "ignore", "pipe"],
    env: {
      ...process.env,
      NODE_ENV: "production",
      PREDEPLOY_STUBS: `http://127.0.0.1:${STUB_PORT}`,
      SMOKE_TEST_TOKEN: smokeToken,
      SOLAR_AUTOFILL_ENABLED: "true",
      GOOGLE_SOLAR_API_KEY: "stub",
      SOLAR_DAILY_LIMIT: String(DAILY_LIMIT),
      SUPABASE_SERVICE_ROLE_KEY: "stub",
      CLICKSEND_USERNAME: "disabled",
      CLICKSEND_API_KEY: "disabled",
      RESEND_API_KEY: "disabled",
      MAILERLITE_API_KEY: "disabled",
      NOTIFY_EMAIL: "disabled@example.invalid",
    },
  });
  let appErr = "";
  app.stderr.on("data", (d) => { appErr = (appErr + d).slice(-2000); });
  await step("start the built app", async () => {
    for (let i = 0; i < 60; i++) {
      try { if ((await fetch(`${BASE}/`)).ok) return `on port ${APP_PORT}`; } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    fail(`it did not answer within 30 s. ${appErr.trim().split("\n").slice(-3).join(" ")}`, `Is port ${APP_PORT} already in use? Close other servers and try again.`);
  });
  const journeysOk = await runJourneys({
    base: BASE,
    smokeToken,
    port: 9411,
    getPdf: (ref) => stubs.state.uploads.get(`smoke-tests/${ref}.pdf`),
    // 1: the real Nominatim from the browser; 2: direct lookup broken, so
    // the server route must answer; others: a canned Nominatim answer.
    plan: (i) => (i === 0 ? { addressText: TEST_HOUSE.text, addressMode: "real" } : i === 1 ? { addressText: "11 Stuart Road Dulwich SA", addressMode: "fallback" } : { addressText: `1${i} Stuart Road, Dulwich`, addressMode: "mock" }),
    check,
  });
  if (!journeysOk) throw Object.assign(new Error("stop"), { failedAt: "customer journey" });
  if (stubs.state.unexpected.length) await step("stand-in calls", () => fail(`the app made calls the check doesn't know: ${stubs.state.unexpected.slice(0, 3).join(", ")}`, "Add them to scripts/gate/stubs.mjs (or check the change that added them)."));

  heading("4. Load: 50 requests at once (outside services stood in)");
  await step("address route", () => stressAddress(BASE, stubs));
  await step("roof-estimate route", () => stressSolar(BASE, stubs, DAILY_LIMIT));
  await step("estimate route", () => stressEstimate(BASE, smokeToken));
  await stopAll();

  heading("5. Outside services, one real call each");
  await step("Nominatim (real)", async () => {
    const res = await fetch(searchUrl(TEST_HOUSE.text), { headers: { "User-Agent": "AdelaideRoofers/1.0 (+https://adelaideroofers.com.au) predeploy", Referer: "https://adelaideroofers.com.au/" }, signal: AbortSignal.timeout(10000) }).catch((e) => ({ ok: false, status: e.name }));
    if (!res.ok) fail(`Nominatim answered ${res.status}`, "Nominatim may be down or refusing us (403/429). Try again in a few minutes; if it persists, check operations.osmfoundation.org.");
    const list = parseResults(await res.json());
    if (!list.length) fail(`no result for "${TEST_HOUSE.text}"`, "Nominatim answered but found nothing: try again later, or check the search URL in lib/nominatimShared.js.");
    return `"${list[0].address}"${list[0].exact ? " (exact house)" : ""}`;
  });
  await step("Google Solar (real)", async () => {
    const key = process.env.GOOGLE_SOLAR_API_KEY || envFile(".env.local").GOOGLE_SOLAR_API_KEY;
    if (!key) fail("no GOOGLE_SOLAR_API_KEY in .env.local", "Add the Solar key to .env.local (same value as in Vercel).");
    const url = new URL("https://solar.googleapis.com/v1/buildingInsights:findClosest");
    url.search = new URLSearchParams({ "location.latitude": String(TEST_HOUSE.lat), "location.longitude": String(TEST_HOUSE.lon), requiredQuality: "MEDIUM", key }).toString();
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) }).catch((e) => ({ ok: false, status: e.name }));
    if (!res.ok) fail(`Google Solar answered ${res.status}`, res.status === 403 ? "The key was refused: check the Solar API is enabled and the key's restrictions in Google Cloud." : "Google Solar may be down or out of quota: check Google Cloud > APIs > Solar API.");
    const data = await res.json();
    return `building found, ${data.imageryQuality} imagery`;
  });

  finish(true);
}

main()
  .catch((err) => finish(false, err.failedAt || (console.log(`FAIL  ${err.message}`), "unexpected error")))
  .finally(stopAll);
