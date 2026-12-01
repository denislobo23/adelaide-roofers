// scripts/gate/pdftext.mjs — pulls the visible text out of an estimate PDF
// (made by @react-pdf/renderer with the built-in Helvetica fonts), so the
// checks can confirm the guide-price notice is in it. Returns the text with
// all whitespace removed, which is how it should be compared.

import { inflateSync } from "node:zlib";

export function pdfText(buf) {
  const src = buf.toString("latin1");
  let out = "";
  const re = /stream\r?\n/g;
  let m;
  while ((m = re.exec(src))) {
    const start = m.index + m[0].length;
    const end = src.indexOf("endstream", start);
    if (end < 0) break;
    let content;
    try {
      content = inflateSync(Buffer.from(src.slice(start, end), "latin1")).toString("latin1");
    } catch {
      continue; // images, fonts or other non-text streams
    }
    // Text drawn with Tj/TJ: hex <...> or literal (...) strings.
    for (const t of content.matchAll(/\[((?:[^\]])*)\]\s*TJ|(<[0-9A-Fa-f]*>|\((?:\\.|[^\\)])*\))\s*Tj/g)) {
      const parts = t[1] !== undefined ? t[1].match(/<[0-9A-Fa-f]*>|\((?:\\.|[^\\)])*\)/g) || [] : [t[2]];
      for (const s of parts) {
        if (s.startsWith("<")) out += Buffer.from(s.slice(1, -1), "hex").toString("latin1");
        else out += s.slice(1, -1).replace(/\\([()\\])/g, "$1");
      }
    }
    re.lastIndex = end;
  }
  return out.replace(/\s+/g, "");
}

export const squash = (text) => String(text).replace(/\s+/g, "");
