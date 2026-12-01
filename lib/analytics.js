// lib/analytics.js — browser only.
//
// One place for Google Analytics events, so every event respects the
// "don't track this browser" switch used by our smoke tests:
//   - any page opened with ?notrack=1 sets it (kept in localStorage), and
//     ?notrack=0 clears it;
//   - the smoke tests set it before any page script runs.
// With the switch on, the GA script isn't loaded at all (components/
// Analytics.jsx) and track() sends nothing.
//
// Never pass personal data (names, phones, emails, addresses) in params.

export const NO_TRACK_KEY = "ar_notrack";

export function trackingDisabled() {
  if (typeof window === "undefined") return true;
  try {
    const flag = new URLSearchParams(window.location.search).get("notrack");
    if (flag === "1") localStorage.setItem(NO_TRACK_KEY, "1");
    if (flag === "0") localStorage.removeItem(NO_TRACK_KEY);
    return localStorage.getItem(NO_TRACK_KEY) === "1";
  } catch {
    return false;
  }
}

export function track(name, params = {}) {
  if (trackingDisabled()) return;
  if (typeof window.gtag === "function") window.gtag("event", name, params);
}
