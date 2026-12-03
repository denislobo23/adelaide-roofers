// scripts/gate/journey.mjs — the full customer journey in a headless
// browser, for each job type: type an Adelaide address, require suggestions,
// pick one, require the map (and, for jobs with a roof-size step, the Solar
// suggestion), answer every question, require a price range with the
// "guide price only" notice, submit in smoke mode, and require the PDF to
// contain the notice and the SMS text the guide-price line.
//
// Smoke mode never sends an SMS or email. Against the local app, Supabase,
// Solar and the server-side address lookup are local stand-ins
// (scripts/gate/stubs.mjs); `addressMode` decides where the browser's own
// address lookup goes:
//   "real"     the real Nominatim (one lookup)
//   "mock"     a canned Nominatim answer (no network)
//   "fallback" the direct lookup is made to fail, so our server route must
//              answer instead

import { launchBrowser, sleep, typeAddress, ADDRESS_INPUT, SUGGESTION_LIST, button } from "./browser.mjs";
import { STUB_PLACE } from "./stubs.mjs";
import { pdfText, squash } from "./pdftext.mjs";
import { GateFailure } from "./report.mjs";
import { GUIDE_NOTICE, GUIDE_NOTICE_HEADLINE, GUIDE_NOTICE_BODY, GUIDE_NOTICE_SHORT, GUIDE_NOTICE_SMS, NEXT_STEPS } from "../../lib/guideNotice.js";

export const JOBS = [
  { v: "restoration", label: "Roof Restoration", size: true },
  { v: "replacement", label: "Roof Replacement", size: true },
  { v: "painting", label: "Roof Painting", size: true },
  { v: "repairs", label: "Roof Repairs", size: false },
  { v: "leak", label: "Roof Leak Repair", size: false },
  { v: "gutters", label: "Gutter Repairs", size: false },
];

const fail = (what, todo) => { throw new GateFailure(what, todo); };

// One journey. Returns a one-line summary; throws GateFailure on a problem.
// opts: { base, smokeToken, addressText, addressMode, fakeIp, getPdf(ref) }
export async function runJourney(browser, job, opts) {
  const { send, evaluate, until, on } = browser;
  const { base, smokeToken, addressText, addressMode, fakeIp, getPdf } = opts;
  let apiResponse = null;
  let directCalls = 0;
  let routeCalls = 0;
  const jsErrors = [];

  const offErr = on((m) => {
    if (m.method === "Runtime.exceptionThrown") jsErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
  // Intercept: the browser's direct address lookup (mock/fail), add the
  // smoke header to the estimate request, give the Solar request its own
  // visitor address (so the per-visitor limit applies per journey), and
  // read the estimate response.
  const offFetch = on(async (m) => {
    if (m.method !== "Fetch.requestPaused") return;
    const p = m.params;
    const url = p.request.url;
    if (url.includes("nominatim.openstreetmap.org")) {
      directCalls++;
      if (addressMode === "real") return send("Fetch.continueRequest", { requestId: p.requestId });
      const body = addressMode === "mock" ? JSON.stringify([STUB_PLACE]) : "[]";
      return send("Fetch.fulfillRequest", {
        requestId: p.requestId, responseCode: addressMode === "mock" ? 200 : 503,
        responseHeaders: [{ name: "Content-Type", value: "application/json" }, { name: "Access-Control-Allow-Origin", value: "*" }],
        body: Buffer.from(body).toString("base64"),
      });
    }
    if (url.includes("/api/address/")) routeCalls++;
    if (p.responseStatusCode !== undefined) {
      const body = await send("Fetch.getResponseBody", { requestId: p.requestId });
      const raw = body.result?.base64Encoded ? Buffer.from(body.result.body, "base64").toString("utf8") : body.result?.body;
      try { apiResponse = JSON.parse(raw); } catch { apiResponse = { unparsed: String(raw).slice(0, 200) }; }
      return send("Fetch.continueRequest", { requestId: p.requestId });
    }
    const headers = Object.entries(p.request.headers).map(([name, value]) => ({ name, value }));
    if (url.includes("/api/send-estimate")) headers.push({ name: "x-smoke-test", value: smokeToken });
    if (fakeIp && (url.includes("/api/roof-estimate") || url.includes("/api/address/"))) headers.push({ name: "x-forwarded-for", value: fakeIp });
    return send("Fetch.continueRequest", { requestId: p.requestId, headers });
  });
  await send("Fetch.enable", {
    patterns: [
      { urlPattern: "*nominatim.openstreetmap.org/*" },
      { urlPattern: "*/api/address/*" },
      { urlPattern: "*/api/roof-estimate*" },
      { urlPattern: "*/api/send-estimate*", requestStage: "Request" },
      { urlPattern: "*/api/send-estimate*", requestStage: "Response" },
    ],
  });

  try {
    // 1. Address
    await send("Page.navigate", { url: `${base}/calculator?notrack=1` });
    if (!(await until(`!!${ADDRESS_INPUT}`, 20000))) fail("the calculator page did not load", "Open /calculator in a browser and look for an error.");
    await typeAddress(browser, addressText);
    const listed = await until(`${SUGGESTION_LIST}?.querySelectorAll("button").length > 0`, 5000);
    if (!listed) {
      const msg = await evaluate(`document.querySelector('[role=status]')?.innerText || "nothing"`);
      fail(`no address suggestions appeared for "${addressText}" (the box says: ${msg})`,
        "The address search is broken: check components/AddressSearch.jsx and /api/address/suggest.");
    }
    if (addressMode !== "fallback" && routeCalls > 0) {
      fail(addressMode === "real"
        ? "the browser's own address lookup (straight to Nominatim) failed, so the suggestions came from the server fallback"
        : "the browser's own address lookup could not read a normal Nominatim answer, so it fell back to the server",
      addressMode === "real"
        ? "Check lookup() in components/AddressSearch.jsx. If Nominatim is just slow right now, run the check again in a few minutes."
        : "Check directLookup() in components/AddressSearch.jsx and parseResults in lib/nominatimShared.js.");
    }
    if (addressMode === "fallback" && routeCalls === 0) fail("the direct lookup failed but the server fallback was not used", "Check the fallback in components/AddressSearch.jsx.");
    await evaluate(`${SUGGESTION_LIST}.querySelector("button").click()`);
    if (!(await until(`!!document.querySelector('iframe[title="Your roof"]')`, 8000))) fail("the satellite map did not appear after picking the address", "Check the map (lib/satelliteEmbed.js) and the picked address coordinates.");
    if (!(await until(`!!${button("/That.s my roof|Use this address/")}`, 5000))) fail("the address step's button stayed disabled after picking a suggestion", "Check the address step in components/RoofCalculator.jsx.");
    await evaluate(`${button("/That.s my roof|Use this address/")}.click()`);

    // 2. Job type
    const jobBtn = button(`/^${job.label.replace(/[/]/g, "\\/")}/`);
    if (!(await until(`!!${jobBtn}`, 8000))) fail(`the "${job.label}" job button is missing`, "Check JOB_TYPES in components/RoofCalculator.jsx.");
    await evaluate(`${jobBtn}.click()`);
    await sleep(300);
    await evaluate(`${button("/^Continue/")}?.click()`);
    await sleep(500);

    // 3. Questions, until "See my estimate"
    let sawSolar = false;
    let priceSeen = "";
    let noticeSeen = false;
    for (let step = 0; step < 10; step++) {
      const kind = await evaluate(`(() => {
        if (document.querySelector('input[type=range]')) return "slider";
        return "options";
      })()`);
      if (kind === "slider") {
        const isRoofSize = await evaluate(`/how big is your roof/i.test(document.body.innerText)`);
        if (isRoofSize && job.size) {
          const solarBtn = button(String.raw`/^Use \d+ m²/`);
          sawSolar = await until(`!!${solarBtn}`, 10000);
          if (!sawSolar) fail("the satellite (Solar) roof-size suggestion did not appear", "Check /api/roof-estimate, lib/solar.js and the 'exact' flag on the picked address.");
          await evaluate(`${solarBtn}.click()`);
        } else {
          await evaluate(`${button("/Use a typical/")}?.click()`);
        }
      } else {
        // The first answer tile in the current question's card.
        await evaluate(`(() => {
          const h = [...document.querySelectorAll("h3")].find((x) => x.offsetParent);
          const card = h && h.closest("div");
          const tiles = card ? [...card.querySelectorAll("button")].filter((b) => !b.disabled && !/Back|Continue|See my estimate|Use a typical|^Use \\d/.test(b.innerText)) : [];
          tiles[0]?.click();
        })()`);
      }
      await sleep(350);
      // The price panel (not yet blurred) must show a range and the notice.
      const panel = await evaluate(`(() => {
        const n = document.querySelector("[data-guide-notice]");
        if (!n) return null;
        const box = n.parentElement.innerText;
        const range = (box.match(/\\$[\\d,]+\\s*[–-]\\s*\\$[\\d,]+/) || [""])[0];
        return { range, notice: n.innerText.trim() };
      })()`);
      if (panel?.range) {
        priceSeen = panel.range;
        noticeSeen = squash(panel.notice).toUpperCase() === squash(GUIDE_NOTICE).toUpperCase();
      }
      const finish = await evaluate(`!!${button("/See my estimate/")}`);
      if (finish) {
        if (!priceSeen) fail("no price range was shown during the questions", "Check LivePrice in components/RoofCalculator.jsx.");
        if (!noticeSeen) fail("the price range was shown without the 'guide price only' notice", "Check GUIDE_NOTICE in LivePrice (components/RoofCalculator.jsx).");
        await evaluate(`${button("/See my estimate/")}.click()`);
        break;
      }
      const cont = await until(`!!${button("/^Continue/")}`, 3000);
      if (!cont) fail(`stuck on a question (step ${step + 2}): Continue stayed disabled`, "Answer that step by hand in /calculator to see what is wrong.");
      await evaluate(`${button("/^Continue/")}.click()`);
      await sleep(400);
    }

    // 4. Name, mobile, timeframe; submit (smoke mode: no SMS, no email)
    if (!(await until(`!!document.querySelector("#name") && document.querySelectorAll("#timeframe option").length > 3`, 15000))) fail("the 'get my estimate' form did not load", "Open /get-my-estimate after a calculator run and look for an error.");
    await evaluate(`document.querySelector("#name").focus()`);
    await send("Input.insertText", { text: "Gate Test" });
    await evaluate(`document.querySelector("#mobile").focus()`);
    await send("Input.insertText", { text: "0400000000" });
    await evaluate(`(() => { const s = document.querySelector("#timeframe"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, "exploring"); s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await sleep(200);
    await evaluate(`document.querySelector("#timeframe").closest("form").requestSubmit()`);
    for (let i = 0; i < 120 && !apiResponse; i++) await sleep(250);
    if (!apiResponse) fail("the estimate was not submitted (no answer from /api/send-estimate)", "Check app/api/send-estimate/route.js and the server log.");
    if (!apiResponse.smokeTest) fail("the estimate request was not in smoke mode", "Stop: check SMOKE_TEST_TOKEN handling before going further.");
    if (!apiResponse.success) fail(`the estimate failed: ${JSON.stringify(apiResponse.checks || apiResponse).slice(0, 200)}`, "Check app/api/send-estimate/route.js and the server log.");
    if (!(await until(`/Check your phone/i.test(document.body.innerText)`, 10000))) fail("the 'Check your phone' screen did not appear", "Check app/get-my-estimate.");
    const sms = apiResponse.checks?.smsPreview || "";
    if (!sms.includes(GUIDE_NOTICE_SMS)) fail("the customer SMS text does not include the guide-price line", "Check customerSmsText in lib/guideNotice.js.");
    if (getPdf) {
      const pdf = getPdf(apiResponse.refNumber);
      if (!pdf) fail("the PDF was not uploaded", "Check the PDF upload in app/api/send-estimate/route.js.");
      const text = pdfText(pdf);
      if (!text.includes(squash(GUIDE_NOTICE_HEADLINE)) || !text.includes(squash(GUIDE_NOTICE_BODY))) fail("the PDF does not contain the 'GUIDE PRICE ONLY' notice", "Check components/pdf/EstimatePDF.jsx.");
      if (!text.includes(squash(NEXT_STEPS))) fail("the PDF does not contain the 'What happens next' text", "Check components/pdf/EstimatePDF.jsx.");
      if (/satellite|solar|°/i.test(text)) fail("the PDF shows a Google Solar figure or wording", "Remove it: Solar figures may not be kept past 30 days (components/pdf/EstimatePDF.jsx).");
      if (!text.includes(squash(GUIDE_NOTICE_SHORT))) fail("the PDF does not contain the closing guide-price line", "Check components/pdf/EstimatePDF.jsx.");
    }
    if (jsErrors.length) fail(`JavaScript error on the page: ${jsErrors[0].slice(0, 160)}`, "Open the page in a browser with the console open.");
    const e = apiResponse.estimate;
    return `${addressMode} address, ${job.size ? "Solar suggestion shown, " : ""}${priceSeen}, estimate $${e.low}-$${e.high}, PDF ${apiResponse.checks.pdfBytes} bytes with notice, SMS line ok`;
  } finally {
    await send("Fetch.disable");
    offFetch();
    offErr();
  }
}

export async function runJourneys({ base, smokeToken, getPdf, plan, check, port }) {
  const browser = await launchBrowser(port);
  let ok = true;
  try {
    for (const [i, job] of JOBS.entries()) {
      const p = plan(i);
      ok = (await check(`journey ${i + 1}/6 ${job.label}`, () => runJourney(browser, job, { base, smokeToken, getPdf, fakeIp: `10.77.0.${i + 1}`, ...p }))) && ok;
      if (!ok) break;
    }
  } finally {
    await browser.close();
  }
  return ok;
}
