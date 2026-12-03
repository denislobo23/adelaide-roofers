// lib/guideNotice.js
//
// "Guide price only" wording, shared by the estimate PDF, the calculator's
// price panel and the customer SMS, so it reads the same everywhere.

export const GUIDE_NOTICE =
  "GUIDE PRICE ONLY. A ROOFER MUST INSPECT YOUR ROOF AND CONFIRM THE PRICE BEFORE ANY WORK IS BOOKED. THE FINAL PRICE MAY BE HIGHER OR LOWER.";

// The PDF shows it as a large headline plus one normal-case bold line.
export const GUIDE_NOTICE_HEADLINE = "GUIDE PRICE ONLY";
export const GUIDE_NOTICE_BODY =
  "A roofer must inspect your roof and confirm the price before any work is booked. The final price may be higher or lower.";

// Bottom of the PDF's last page.
export const GUIDE_NOTICE_SHORT = "Guide price only - the roofer confirms the final price after inspecting your roof.";

// One line in the customer SMS.
export const GUIDE_NOTICE_SMS = "Guide price only. A roofer confirms the price after inspecting your roof.";

export const ASSUMPTIONS_TITLE = "Assumptions used";
export const ASSUMPTIONS_NOTE = "Based on your answers. If any are wrong, tell the roofer when they visit.";

// PDF only.
export const REFERRAL_LINE =
  "Adelaide Roofers is a free referral service. We connect you with a licensed local roofer; we don't do the work ourselves.";
export const BREAKDOWN_TITLE = "Indicative split of a typical job (the midpoint of the range)";
export const NEXT_STEPS_TITLE = "What happens next";
export const NEXT_STEPS =
  "We'll call or text you within one business day to talk through your estimate and answer your questions. Want to talk sooner? Call us on the number below, or request a roofer at adelaideroofers.com.au/contact.";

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
