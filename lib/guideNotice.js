// lib/guideNotice.js
//
// "Guide price only" wording, shared by the estimate PDF, the calculator's
// price panel and the customer SMS, so it reads the same everywhere.

export const GUIDE_NOTICE =
  "GUIDE PRICE ONLY. A ROOFER MUST INSPECT YOUR ROOF AND CONFIRM THE PRICE BEFORE ANY WORK IS BOOKED. THE FINAL PRICE MAY BE HIGHER OR LOWER.";

// Bottom of the PDF's last page.
export const GUIDE_NOTICE_SHORT = "Guide price only - the roofer confirms the final price after inspecting your roof.";

// One line in the customer SMS.
export const GUIDE_NOTICE_SMS = "Guide price only - a roofer confirms the price after inspecting your roof.";

export const ASSUMPTIONS_TITLE = "Assumptions used";
export const ASSUMPTIONS_NOTE = "Based on your answers. If any are wrong, tell the roofer when they visit.";

// The text sent to the customer with their estimate link.
export function customerSmsText({ firstName, address, shortUrl, phone }) {
  return `Hi ${firstName}, here's your Adelaide Roofers estimate for ${address}: ${shortUrl} ${GUIDE_NOTICE_SMS} Questions? Call ${phone}.`;
}

// SMS segments: GSM-7 is 160 characters in one message, 153 per part when
// split; anything outside GSM-7 switches to UCS-2 (70, then 67 per part).
const GSM7 = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà^{}\[~\]|€]*$/;
const GSM7_EXT = /[\^{}\[~\]|€]/g;
export function smsSegments(text) {
  if (GSM7.test(text)) {
    const len = text.length + (text.match(GSM7_EXT) || []).length;
    return { encoding: "GSM-7", length: len, segments: len <= 160 ? 1 : Math.ceil(len / 153) };
  }
  const len = [...text].length;
  return { encoding: "UCS-2", length: len, segments: len <= 70 ? 1 : Math.ceil(len / 67) };
}
