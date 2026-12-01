// lib/siteConfig.js
//
// The ONE place the public phone number lives. Everything reads it from
// here: header, footer, CTAs and schema (via data/config.js), the estimate
// thank-you screen, the PDF, the customer SMS and the lead emails.
// This is the Avanser call-tracking number (since 1 December 2026); it
// forwards to a private mobile, which must never appear in this repo.

export const PHONE_DISPLAY = "08 7110 5092";
export const PHONE_HREF = "tel:+61871105092"; // E.164 format for click-to-call
