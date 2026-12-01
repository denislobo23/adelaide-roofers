// components/SuburbLinks.jsx
//
// Every ready suburb page, grouped by region: homepage "Suburbs we service"
// and the service pages' "Across Adelaide" block. Plain links, so search
// engines can reach every suburb page from the main pages.

import Link from "next/link";
import { regions, suburbs } from "@/data/locations";

export default function SuburbLinks({ compact = false }) {
  return (
    <div className={compact ? "grid gap-6 sm:grid-cols-2" : "grid gap-8 sm:grid-cols-2 lg:grid-cols-4"}>
      {Object.values(regions).map((r) => {
        const list = r.suburbs.map((sl) => suburbs[sl]).filter((s) => s?.ready);
        return (
          <div key={r.slug}>
            <h3 className="font-display text-sm font-bold tracking-tight text-ink">
              <Link href={`/${r.slug}`} className="hover:text-clay">
                {r.name}
              </Link>
            </h3>
            <ul className={`mt-2.5 ${compact ? "flex flex-wrap gap-x-3 gap-y-1.5" : "space-y-1.5"}`}>
              {list.map((s) => (
                <li key={s.slug}>
                  <Link
                    href={`/${s.region}/${s.slug}`}
                    className="font-body text-sm text-steel underline-offset-2 hover:text-clay hover:underline"
                  >
                    {compact ? s.name : `Roofers in ${s.name}`}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
