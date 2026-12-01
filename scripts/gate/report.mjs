// scripts/gate/report.mjs — short PASS/FAIL lines for a non-developer.
// Every FAIL says, in one line, what to do about it.

const useColour = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, s) => (useColour ? `\x1b[${code}m${s}\x1b[0m` : s);

export class GateFailure extends Error {
  constructor(what, todo) {
    super(what);
    this.todo = todo;
  }
}

export const pass = (name, detail = "") => console.log(`${paint("32;1", "PASS")}  ${name}${detail ? ` - ${detail}` : ""}`);
export const warn = (name, detail = "") => console.log(`${paint("33;1", "WARN")}  ${name}${detail ? ` - ${detail}` : ""}`);
export function fail(name, what, todo) {
  console.log(`${paint("31;1", "FAIL")}  ${name} - ${what}`);
  if (todo) console.log(`      What to do: ${todo}`);
}
export const heading = (s) => console.log(`\n${paint("1", s)}`);
export const seconds = (ms) => `${Math.round(ms / 1000)} s`;

// Runs a check: it returns a detail string (PASS) or throws a GateFailure.
export async function check(name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    pass(name, [detail, seconds(Date.now() - t0)].filter(Boolean).join(", "));
    return true;
  } catch (err) {
    fail(name, err.message, err.todo || "Read the line above, fix it, and run the check again.");
    return false;
  }
}
