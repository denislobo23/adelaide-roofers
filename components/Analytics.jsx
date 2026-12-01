"use client";
// Loads Google Analytics unless this browser has tracking switched off
// (smoke tests, or ?notrack=1; see lib/analytics.js).

import { useEffect, useState } from "react";
import { GoogleAnalytics } from "@next/third-parties/google";
import { trackingDisabled } from "@/lib/analytics";

export default function Analytics({ gaId }) {
  const [load, setLoad] = useState(false);
  useEffect(() => {
    setLoad(!trackingDisabled());
  }, []);
  return load ? <GoogleAnalytics gaId={gaId} /> : null;
}
