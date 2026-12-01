// scripts/gate/browser.mjs — a headless Chrome/Edge driven over the
// DevTools protocol (no extra packages), for the predeploy/postdeploy checks.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findBrowser() {
  const found = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].filter(Boolean).find((p) => existsSync(p));
  if (!found) throw new Error("No Chrome or Edge found (set CHROME_PATH)");
  return found;
}

export async function launchBrowser(port = 9411) {
  const profile = mkdtempSync(join(tmpdir(), "gate-"));
  const proc = spawn(findBrowser(), ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
  let wsUrl;
  for (let i = 0; i < 75 && !wsUrl; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      wsUrl = list.find((t) => t.type === "page")?.webSocketDebuggerUrl;
    } catch {}
    if (!wsUrl) await sleep(200);
  }
  if (!wsUrl) throw new Error("the headless browser did not start");
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else listeners.forEach((fn) => fn(m));
  };
  const send = (method, params = {}) => new Promise((res) => { const n = ++id; pending.set(n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
  const until = async (expr, ms = 15000) => {
    for (let t = 0; t < ms; t += 250) { if (await evaluate(expr)) return true; await sleep(250); }
    return false;
  };
  const on = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  const close = async () => {
    try { ws.close(); } catch {}
    proc.kill();
    await sleep(400);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
  };
  return { send, evaluate, until, on, close };
}

// Common page bits.
export const ADDRESS_INPUT = `document.querySelector('input[placeholder="Start typing your address"]')`;
export const SUGGESTION_LIST = `${ADDRESS_INPUT}?.parentElement.querySelector("div.absolute")`;
export const button = (re) => `[...document.querySelectorAll("button")].find((b) => ${re}.test(b.innerText) && !b.disabled)`;

// Types into the address box once the page is ready. A box that hasn't
// finished starting up ignores typing, so if nothing happens (no list, no
// message) it clears the box and types again once.
export async function typeAddress({ send, evaluate, until }, text) {
  await until(`document.readyState === "complete"`, 20000);
  await sleep(1200);
  const reacted = `${SUGGESTION_LIST}?.querySelectorAll("button").length > 0 || !!document.querySelector('[role=status]')`;
  for (let attempt = 0; attempt < 2; attempt++) {
    await evaluate(`(() => { const i = ${ADDRESS_INPUT}; i.focus(); i.select(); })()`);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
    await send("Input.insertText", { text });
    if (await until(reacted, attempt ? 25000 : 12000)) return true;
  }
  return false;
}
