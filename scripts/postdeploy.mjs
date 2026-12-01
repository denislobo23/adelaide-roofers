// scripts/postdeploy.mjs — `npm run postdeploy`: checks the LIVE site after
// a deploy. Fails loudly, with a plain-English reason, if:
//   - the site or the phone number shown is not what this code says;
//   - address suggestions don't appear for a real Adelaide address, or
//     picking one doesn't show the map and the Solar roof-size suggestion;
//   - a smoke-mode estimate doesn't build the PDF (with the guide-price
//     SMS line). Smoke mode never sends an SMS or email; the test PDF and
//     lead are deleted straight away.
// Needs the live SMOKE_TEST_TOKEN: from the environment, or a line
// SMOKE_TEST_TOKEN=... in ~/.adelaide-roofers/secrets.env (never in the repo).
// Uses one Solar lookup and one Nominatim lookup per run.
// POSTDEPLOY_URL overrides the site (default https://adelaideroofers.com.au).

import { existsSync, readFileSync } from "node:fs";
import { check, heading, seconds, GateFailure } from "./gate/report.mjs";
import { launchBrowser, sleep, ADDRESS_INPUT, SUGGESTION_LIST, button } from "./gate/browser.mjs";
import { PRIVATE_FILE } from "./gate/secrets.mjs";
import { PHONE_DISPLAY, PHONE_HREF } from "../lib/siteConfig.js";
import { GUIDE_NOTICE_SMS } from "../lib/guideNotice.js";

const SITE = (process.env.POSTDEPLOY_URL || "https://adelaideroofers.com.au").replace(/\/$/, "");
const HOUSE = "11 Stuart Road, Dulwich";
const started = Date.now();
const fail = (what, todo) => { throw new GateFailure(what, todo); };

function smokeToken() {
  if (process.env.SMOKE_TEST_TOKEN) return process.env.SMOKE_TEST_TOKEN;
  if (!existsSync(PRIVATE_FILE)) return "";
  const line = readFileSync(PRIVATE_FILE, "utf8").split(/\r?\n/).find((l) => /^\s*SMOKE_TEST_TOKEN\s*=/.test(l));
  return line ? line.split("=").slice(1).join("=").trim().replace(/^["']|["']$/g, "") : "";
}

async function main() {
  let ok = true;
  const step = async (name, fn) => { ok = (await check(name, fn)) && ok; return ok; };
  console.log(`Checking the live site: ${SITE}`);

  heading("1. Site and phone number");
  await step("site is up", async () => {
    const res = await fetch(`${SITE}/`, { signal: AbortSignal.timeout(20000) }).catch((e) => ({ ok: false, status: e.name }));
    if (!res.ok) fail(`the homepage answered ${res.status}`, "The site is down or the deploy failed: check the latest deployment in Vercel.");
    const html = await res.text();
    if (!html.includes(PHONE_HREF) || !html.includes(PHONE_DISPLAY)) {
      const shown = (html.match(/tel:\+?\d+/) || ["none"])[0];
      fail(`the homepage does not show the expected phone number ${PHONE_DISPLAY} (found link: ${shown})`, "The live site is not running this code, or the phone number in lib/siteConfig.js changed. Check before customers call the wrong number.");
    }
    return `phone ${PHONE_DISPLAY} shown`;
  });

  heading("2. Address search, map and Solar suggestion");
  const browser = await launchBrowser(9412);
  try {
    await step("address suggestions", async () => {
      const { send, evaluate, until } = browser;
      await send("Page.navigate", { url: `${SITE}/calculator?notrack=1` });
      if (!(await until(`!!${ADDRESS_INPUT}`, 20000))) fail("the calculator page did not load", "Open /calculator on the live site and look for an error.");
      await sleep(800);
      await evaluate(`${ADDRESS_INPUT}.focus()`);
      await send("Input.insertText", { text: HOUSE });
      if (!(await until(`${SUGGESTION_LIST}?.querySelectorAll("button").length > 0`, 25000))) {
        const msg = await evaluate(`document.querySelector('[role=status]')?.innerText || "nothing"`);
        fail(`no suggestions for "${HOUSE}" (the box says: ${msg})`, "Customers can't pick their address: check Nominatim (operations.osmfoundation.org) and the Vercel logs for /api/address/suggest.");
      }
      return `first: "${await evaluate(`${SUGGESTION_LIST}.querySelector("button").innerText`)}"`;
    });
    if (ok) await step("map and Solar suggestion", async () => {
      const { evaluate, until } = browser;
      await evaluate(`${SUGGESTION_LIST}.querySelector("button").click()`);
      if (!(await until(`!!document.querySelector('iframe[title="Your roof"]')`, 10000))) fail("the satellite map did not appear after picking the address", "Check the Google Maps embed key and settings in Vercel.");
      await evaluate(`${button("/That.s my roof|Use this address/")}.click()`);
      await sleep(500);
      await evaluate(`${button("/^Roof Restoration/")}.click()`);
      await sleep(300);
      await evaluate(`${button("/^Continue/")}.click()`);
      const solarBtn = button(String.raw`/^Use \d+ m²/`);
      if (!(await until(`!!${solarBtn}`, 15000))) fail("the Solar roof-size suggestion did not appear", "Check SOLAR_AUTOFILL_ENABLED and GOOGLE_SOLAR_API_KEY in Vercel, the Solar API in Google Cloud, and the daily cap (SOLAR_DAILY_LIMIT). The same visitor only gets 3 Solar lookups per 10 minutes, so wait 10 minutes if you just ran this.");
      return (await evaluate(`${solarBtn}.innerText`)).trim();
    });
  } finally {
    await browser.close();
  }

  heading("3. Estimate PDF (smoke mode: no SMS, no email)");
  await step("smoke estimate", async () => {
    const token = smokeToken();
    if (!token) fail("the live SMOKE_TEST_TOKEN is not available here", `Put a line SMOKE_TEST_TOKEN=... (the value from Vercel) in ${PRIVATE_FILE}, or set it in the environment, then run again.`);
    const res = await fetch(`${SITE}/api/send-estimate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-smoke-test": token },
      body: JSON.stringify({
        customer: { name: "Postdeploy Check", mobile: "0400000000", email: "" },
        timeframe: "exploring",
        answers: { jobType: "restoration", roofSizeM2: 200, storeys: "single", material: "concreteTile", complexity: "hip", address: "1 Smoke Test St, Marion SA", suburb: "Marion" },
      }),
      signal: AbortSignal.timeout(60000),
    }).catch((e) => ({ ok: false, status: e.name, json: async () => ({}) }));
    const body = await res.json().catch(() => ({}));
    if (res.status === 403) fail("the live site refused the smoke token", `The SMOKE_TEST_TOKEN in ${PRIVATE_FILE} doesn't match Vercel's: update it.`);
    if (!body.smokeTest) fail(`the estimate route did not answer in smoke mode (HTTP ${res.status})`, "Stop and check app/api/send-estimate in the live deploy.");
    if (!body.success) fail(`the estimate failed on the live site: ${JSON.stringify(body.checks || {}).slice(0, 200)}`, "Customers may not be getting their estimate: check Supabase (storage and leads) and the Vercel logs now.");
    if (!(body.checks?.pdfBytes > 1000)) fail("the PDF was not built", "Check the PDF code and the Vercel logs.");
    if (body.checks.smsPreview !== undefined && !body.checks.smsPreview.includes(GUIDE_NOTICE_SMS)) fail("the customer SMS text is missing the guide-price line", "Check customerSmsText in lib/guideNotice.js.");
    return `estimate $${body.estimate.low}-$${body.estimate.high}, PDF ${body.checks.pdfBytes} bytes, uploaded and deleted, lead saved and deleted, SMS skipped`;
  });

  console.log("");
  if (ok) console.log(`LIVE SITE OK (${seconds(Date.now() - started)}).`);
  else console.log(`LIVE SITE PROBLEM: see the FAIL line(s) above. Customers may be affected; fix it now or roll back the deploy in Vercel (Deployments > previous > Promote).`);
  process.exitCode = ok ? 0 : 1;
}

main().catch((err) => {
  console.log(`FAIL  postdeploy could not run: ${err.message}`);
  console.log("LIVE SITE NOT CHECKED: fix the error above and run npm run postdeploy again.");
  process.exitCode = 1;
});
