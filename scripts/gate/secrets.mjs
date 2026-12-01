// scripts/gate/secrets.mjs — secrets and rules scan for `npm run predeploy`.
//
// Looks only at what is about to leave this machine: staged changes plus
// commits not yet pushed (compared with origin/main). Fails if any of them:
//  - adds a file named .env / .env.* (except .env.example) or anything inside
//    "Finding a partner/";
//  - adds a line with a real-looking key or token (Google, Supabase/JWT,
//    Resend, private keys, ...);
//  - adds a line containing the value of any key in .env.local, or of
//    SMOKE_TEST_TOKEN (from the environment or from the private file below);
//  - adds a line with an Australian mobile number in any format (0412 345
//    678, +61 412 345 678, 61412345678, ...), other than the dummy test
//    number 0400 000 000. This covers the owner's private mobile without
//    the number itself ever being written in this repository.
// Optional private file, outside the repo: ~/.adelaide-roofers/secrets.env
// (KEY=value lines, e.g. SMOKE_TEST_TOKEN=...); every value in it is
// treated as secret too.
// Never prints a matched value: only the file, line number and kind.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const PRIVATE_FILE = join(homedir(), ".adelaide-roofers", "secrets.env");

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

function readEnvValues(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/))
    .filter(Boolean)
    .map(([, name, v]) => ({ name, value: v.replace(/^["']|["']$/g, "") }))
    // Short or obviously public values (flags, URLs, ids, emails) aren't secrets.
    .filter(({ name, value }) => value.length >= 12 && !/^(true|false)$/i.test(value) && !/^https?:\/\//.test(value) && !/^NEXT_PUBLIC_(GA_ID|SUPABASE_URL)$/.test(name) && !/@/.test(value));
}

const KEY_PATTERNS = [
  ["Google API key", /AIza[0-9A-Za-z_-]{35}/],
  ["JWT / Supabase key", /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ["Resend key", /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{8,}/],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["live secret key", /\b(sk|rk)_live_[A-Za-z0-9]{10,}/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}/],
  ["Slack token", /\bxox[abpr]-[A-Za-z0-9-]{10,}/],
  ["AWS key", /\bAKIA[0-9A-Z]{16}\b/],
  ["hard-coded secret", /\b(api[_-]?key|secret|token|password)\b["']?\s*[:=]\s*["'][A-Za-z0-9_\-+/=]{24,}["']/i],
];
const MOBILE = /(?<!\d)(?:\+?61[\s.()-]{0,2}0?[\s.()-]{0,2}|0)4(?:[\s.()-]{0,2}\d){8}(?!\d)/g;
const MOBILE_ALLOWED = new Set(["0400000000"]);
const mobileDigits = (s) => "0" + s.replace(/\D/g, "").replace(/^(61)?0?/, "");

// The diff that would be pushed: unpushed commits plus staged changes.
function outgoingDiff() {
  let base = "";
  try { base = git("merge-base", "HEAD", "origin/main").trim(); } catch {}
  const parts = [];
  if (base) parts.push(git("diff", "--no-color", "--no-ext-diff", "-U0", "--text", `${base}..HEAD`));
  parts.push(git("diff", "--no-color", "--no-ext-diff", "-U0", "--text", "--cached"));
  return parts.join("\n");
}

export function scanDiff(diff, secretValues) {
  const problems = [];
  let file = "";
  let line = 0;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("+++ ")) {
      file = raw.slice(4).replace(/^b\//, "").replace(/^"b\//, "").replace(/"$/, "");
      if (file === "/dev/null") continue;
      if (/(^|\/)\.env(\.|$)/.test(file) && !/\.env\.example$/.test(file)) problems.push(`${file}: env file must never be committed`);
      if (/^Finding a partner\//.test(file)) problems.push(`${file}: "Finding a partner/" must never be committed`);
      continue;
    }
    const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (hunk) { line = Number(hunk[1]); continue; }
    if (!raw.startsWith("+") || raw.startsWith("+++")) continue;
    const text = raw.slice(1);
    const where = `${file}:${line}`;
    line++;
    for (const [kind, re] of KEY_PATTERNS) if (re.test(text)) problems.push(`${where}: looks like a ${kind}`);
    for (const { name, value } of secretValues) if (text.includes(value)) problems.push(`${where}: contains the value of ${name}`);
    for (const m of text.matchAll(MOBILE)) if (!MOBILE_ALLOWED.has(mobileDigits(m[0]))) problems.push(`${where}: contains a mobile phone number`);
  }
  return [...new Set(problems)];
}

export function secretsScan() {
  const values = [
    ...readEnvValues(".env.local"),
    ...readEnvValues(PRIVATE_FILE),
    ...(process.env.SMOKE_TEST_TOKEN ? [{ name: "SMOKE_TEST_TOKEN", value: process.env.SMOKE_TEST_TOKEN }] : []),
  ];
  const problems = scanDiff(outgoingDiff(), values);
  const knowsSmokeToken = values.some((v) => v.name === "SMOKE_TEST_TOKEN");
  return { problems, checkedValues: values.length, knowsSmokeToken };
}
