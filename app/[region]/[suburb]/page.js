// app/[region]/[suburb]/page.js
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { suburbs, regions, getSuburb } from "@/data/locations";
import { nearbySuburbs } from "@/lib/nearbySuburbs";
import { site } from "@/data/config";
import CallButton from "@/components/CallButton";
import RidgeDivider from "@/components/RidgeDivider";
import ContactForm from "@/components/ContactForm";
import EbookCaptureForm from "@/components/EbookCaptureForm";
import HeroCalculatorMini from "@/components/HeroCalculatorMini";
import { SuburbSchema, BreadcrumbSchema } from "@/components/SchemaMarkup";
import { servicePages } from "@/data/services-data";
import batch1 from "@/data/suburbContentBatch1.json";
import batch2 from "@/data/suburbContentBatch2.json";

// New local content for some suburbs (data/suburbContentBatch*.json). Where
// it exists it replaces the old local section text, service cards and FAQs.
// Its "sources" field is for checking only and is never displayed.
const LOCAL = { ...batch1.suburbs, ...batch2.suburbs };

// Service pages the old service cards covered, as plain links. A card can
// point to more than one page ("Tile-to-Colorbond re-roofing"); any other
// repair card points to Roof Repairs.
const CARD_SERVICES = [
  [/restoration/i, "roof-restoration"],
  [/re-?point|re-?bed/i, "ridge-capping"],
  [/leak/i, "roof-leak-repair"],
  [/colorbond/i, "colorbond-roofing"],
  [/re-?roof|replacement/i, "roof-replacement"],
  [/gutter/i, "gutter-repairs"],
];
function cardServiceLinks(cards) {
  const slugs = cards.flatMap((c) => {
    const hits = CARD_SERVICES.filter(([re]) => re.test(c.title)).map(([, sl]) => sl);
    if (!hits.length || (/repair/i.test(c.title) && !/leak/i.test(c.title))) hits.push("roof-repairs");
    return hits;
  });
  return [...new Set(slugs)].filter((sl) => servicePages[sl]);
}

// Same list as app/page.js and app/free-guide/page.js — keep all three in
// sync if this changes.
const EBOOK_CONTENTS = [
  "The three main roofing materials — their pros, cons, lifespan, and which is best for your home",
  "How roofing quotes are really calculated so you can spot overpriced or suspicious estimates",
  "What happens on installation day, from preparation through to final inspection",
  "Repair, restore or replace? A simple framework to help you make the right decision",
  "The subcontractor question that many homeowners forget to ask — and why it matters",
  "What your warranty actually covers, including the common mistakes that can void it",
  "Real Adelaide roofing price ranges for 2026, so you know what you should expect to pay",
  "A 60-second pre-signing checklist to review before accepting any roofing quote",
];

// Only generate suburbs that have real content (ready: true).
export function generateStaticParams() {
  return Object.values(suburbs)
    .filter((s) => s.ready)
    .map((s) => ({ region: s.region, suburb: s.slug }));
}

export async function generateMetadata({ params }) {
  const { suburb } = await params;
  const s = getSuburb(suburb);
  if (!s || !s.ready) return {};
  return {
    title: s.metaTitle,
    description: s.metaDescription,
    alternates: { canonical: `${site.url}/${s.region}/${s.slug}` },
  };
}

export default async function SuburbPage({ params }) {
  const { region, suburb } = await params;
  const s = getSuburb(suburb);
  // Guard: must exist, be ready, and sit under the right region in the URL.
  if (!s || !s.ready || s.region !== region) notFound();

  const r = regions[s.region];
  // 6–8 nearest suburbs in the region, chosen so every suburb page gets
  // links from at least 3 others (lib/nearbySuburbs.js).
  const siblings = nearbySuburbs(s.slug);
  const local = LOCAL[s.slug];
  const faqs = local ? local.faqs : s.faqs;

  return (
    <main>
      <SuburbSchema suburb={{ ...s, faqs }} />
      <BreadcrumbSchema
        items={[
          { name: "Home", url: "/" },
          { name: r.name, url: `/${r.slug}` },
          { name: s.name, url: `/${r.slug}/${s.slug}` },
        ]}
      />

      {/* ── HERO ───────────────────────────────────────────── */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${s.heroImage})` }} aria-hidden="true" />
        {/* Darkened and made more uniform (was a left-to-right fade tuned
            for a two-column layout) — now the whole hero needs to be
            reliably readable since text can sit over any part of the
            image, not just the darkest left edge. */}
        <div className="absolute inset-0 bg-ink/80" aria-hidden="true" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink/60 via-transparent to-transparent" aria-hidden="true" />
        <div className="relative mx-auto max-w-wrap px-5 py-20 md:py-24">
          <div className="max-w-2xl text-paper" style={{ textShadow: "0 2px 12px rgba(0,0,0,0.45)" }}>
            <nav className="mb-4 font-body text-sm text-paper/70">
              <Link href="/" className="hover:text-clay">Home</Link>
              <span className="px-1.5">/</span>
              <Link href={`/${r.slug}`} className="hover:text-clay">{r.name}</Link>
              <span className="px-1.5">/</span>
              {s.name}
            </nav>
            <span className="eyebrow text-clay">Roofers in {s.name}, SA {s.postcode}</span>
            <h1 className="mt-2 font-display text-4xl font-extrabold leading-tight tracking-tight md:text-5xl">
              {s.headline}
            </h1>
            <p className="mt-5 font-body text-lg leading-relaxed text-paper/90">{s.intro}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                href="/calculator"
                className="inline-flex items-center justify-center rounded-xl bg-clay px-7 py-4 font-display text-lg font-bold tracking-tight text-ink transition hover:brightness-95"
              >
                Get an instant price estimate
              </Link>
              <CallButton region={s.region} />
            </div>
          </div>
        </div>
      </section>

      <RidgeDivider />

      {/* ── LOCAL CONTEXT (the genuinely unique part) ──────── */}
      <section className="mx-auto max-w-wrap px-5 py-16">
        <div className="grid gap-12 md:grid-cols-[1.4fr_0.6fr] md:items-start">
          {local ? (
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-ink md:text-3xl">
              {local.heading}
            </h2>
            {local.localIntro.map((para, i) => (
              <p key={i} className={`${i ? "mt-4" : "mt-5"} font-body leading-relaxed text-ink/75`}>{para}</p>
            ))}

            <figure className="mt-8 overflow-hidden rounded-2xl border border-mortar">
              <img src={s.problemImage} alt={`Common roof issues on homes around ${s.name}`} className="h-64 w-full object-cover" />
            </figure>

            <p className="mt-8 flex flex-wrap gap-x-5 gap-y-2 font-body text-sm">
              <span className="font-semibold text-ink">Related services:</span>
              {cardServiceLinks(s.services).map((sl) => (
                <Link key={sl} href={`/services/${sl}`} className="font-medium text-clay hover:text-clay-deep">
                  {servicePages[sl].name}
                </Link>
              ))}
            </p>
          </div>
          ) : (
          <div>
            <span className="eyebrow text-clay">Roofing in {s.name}</span>
            <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-ink md:text-3xl">
              What roofs in {s.name} are usually dealing with
            </h2>
            <p className="mt-5 font-body leading-relaxed text-ink/75">{s.roofStock}</p>
            <p className="mt-4 font-body leading-relaxed text-ink/75">{s.localNote}</p>

            {/* Problem image — illustrative, NOT captioned as our own work */}
            <figure className="mt-8 overflow-hidden rounded-2xl border border-mortar">
              <img src={s.problemImage} alt={`Common roof issues on homes around ${s.name}`} className="h-64 w-full object-cover" />
            </figure>

            <h3 className="mt-10 font-display text-xl font-bold tracking-tight text-ink">
              Common jobs we get asked about in {s.name}
            </h3>
            <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
              {s.commonIssues.map((issue, i) => (
                <li key={i} className="flex items-start gap-2.5 font-body text-sm text-ink/75">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-clay" aria-hidden="true" />
                  {issue}
                </li>
              ))}
            </ul>

            <h3 className="mt-10 font-display text-xl font-bold tracking-tight text-ink">
              What local roofers typically handle
            </h3>
            <div className="mt-4 grid gap-3">
              {s.services.map((srv, i) => (
                <div key={i} className="rounded-xl border border-mortar bg-white p-5">
                  <h4 className="font-display font-semibold tracking-tight text-ink">{srv.title}</h4>
                  <p className="mt-1.5 font-body text-sm leading-relaxed text-ink/65">{srv.description}</p>
                </div>
              ))}
            </div>
          </div>
          )}

          {/* Sidebar: map + areas covered */}
          <aside className="space-y-6 md:sticky md:top-24">
            {local && (
              <div className="rounded-2xl border border-mortar bg-white p-5">
                <span className="eyebrow text-steel">{s.name} at a glance</span>
                <dl className="mt-3 space-y-2.5">
                  {local.atAGlance.map((row) => (
                    <div key={row.label}>
                      <dt className="font-body text-xs text-ink/55">{row.label}</dt>
                      <dd className="font-body text-sm font-medium text-ink">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
            <div className="overflow-hidden rounded-2xl border border-mortar bg-white">
              <img src={s.mapImage} alt={`Map of the ${s.name} area`} className="h-48 w-full object-cover" />
              <div className="p-4">
                <span className="eyebrow text-steel">Areas covered</span>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {s.landmarks.map((l, i) => (
                    <span key={i} className="rounded-md bg-mortar/60 px-2.5 py-1 font-body text-xs text-ink/70">{l}</span>
                  ))}
                </div>
              </div>
            </div>
          </aside>
        </div>
      </section>

      {/* ── CALCULATOR — primary lead capture, right where cost   ── */}
      {/* ── intent peaks: after they've read what the roof needs, ── */}
      {/* ── right before the FAQ answers the same "how much" ─────── */}
      <section className="border-y border-mortar bg-paper">
        <div className="mx-auto max-w-wrap px-5 py-16 md:py-20">
          <div className="grid gap-10 md:grid-cols-[1fr_1fr] md:items-center">
            <div>
              <span className="eyebrow text-clay">Know before you call</span>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-ink md:text-4xl">
                See what your {s.name} job actually costs, before talking to a roofer.
              </h2>
              <p className="mt-4 font-body leading-relaxed text-ink/70">
                Enter your address, answer a few quick questions about your roof, and see how the
                price is built — no roofer, no obligation.
              </p>
              <ol className="mt-8 space-y-5">
                {[
                  { t: "Enter your address", d: "See your roof on satellite imagery instantly." },
                  { t: "Answer a few quick questions", d: "Size, material, condition — takes about a minute." },
                  { t: "Get your report", d: "A detailed, itemised PDF sent as a download link straight to your phone, ready to save, share, or show a roofer on the spot." },
                ].map((step, i) => (
                  <li key={step.t} className="flex gap-4">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-clay font-display text-sm font-bold text-white">
                      {i + 1}
                    </span>
                    <div>
                      <h3 className="font-display text-base font-bold tracking-tight text-ink">{step.t}</h3>
                      <p className="mt-1 font-body text-sm leading-relaxed text-ink/65">{step.d}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <HeroCalculatorMini />
          </div>
        </div>
      </section>

      {/* ── EBOOK — exact match of the homepage's Ebook section, for  ── */}
      {/* ── visitors not ready to submit contact details yet ────────── */}
      <section className="border-y border-mortar bg-paper">
        <div className="mx-auto max-w-wrap px-5 py-20">
          <div className="grid gap-12 md:grid-cols-[300px_1fr] md:gap-14">
            <div className="mx-auto w-full max-w-[300px] md:mx-0">
              <Image
                src="/images/before-you-call-a-roofer-cover.jpg"
                alt="Before You Call a Roofer — the complete Adelaide homeowner's guide to getting a fair quote, finding a trustworthy roofer, and avoiding costly mistakes"
                width={765}
                height={1024}
                className="w-full rounded-lg shadow-xl"
              />
            </div>

            <div>
              <span className="eyebrow text-clay">Free 2026 Adelaide Roofing Buyer&apos;s Guide</span>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-ink md:text-4xl">
                Before You Call a Roofer
              </h2>
              <p className="mt-4 max-w-2xl font-body text-ink/65">
                Buying a new roof or restoring an existing one can cost thousands of dollars. One
                wrong decision can leave you paying far more than you should — or dealing with
                problems that surface years later.
              </p>
              <p className="mt-3 max-w-2xl font-body text-ink/65">
                This free guide shows Adelaide homeowners how to compare quotes with confidence,
                choose the right roofing contractor, and avoid the expensive mistakes that catch
                many people out.
              </p>

              <h3 className="mt-6 font-display text-sm font-bold uppercase tracking-wider text-ink/50">
                Inside You&apos;ll Discover
              </h3>
              <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
                {EBOOK_CONTENTS.map((item) => (
                  <li key={item} className="flex gap-2.5 font-body text-sm leading-snug text-ink/70">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="mt-0.5 h-4 w-4 shrink-0 text-clay"
                    >
                      <path d="M5 13l4 4L19 7" />
                    </svg>
                    {item}
                  </li>
                ))}
              </ul>

              <div className="mt-7">
                <EbookCaptureForm />
              </div>
              <p className="mt-3 font-body text-xs text-ink/45">
                No spam. No sales pressure. Just practical advice to help you make an informed
                decision.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── FAQ ────────────────────────────────────────────── */}
      <section className="border-t border-mortar bg-white">
        <div className="mx-auto max-w-3xl px-5 py-16">
          <span className="eyebrow text-clay">Questions</span>
          <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-ink md:text-3xl">
            {s.name} roofing FAQs
          </h2>
          <div className="mt-8 divide-y divide-mortar">
            {faqs.map((f, i) => (
              <details key={i} className="group py-5">
                <summary className="flex cursor-pointer items-center justify-between font-display font-semibold tracking-tight text-ink marker:content-['']">
                  {f.q}
                  <span className="ml-4 text-clay transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 font-body leading-relaxed text-ink/70">{f.a}</p>
              </details>
            ))}
          </div>
          <p className="mt-8 font-body text-sm leading-relaxed text-ink/55">
            Got a broader roofing question?{" "}
            <Link href="/faq" className="font-semibold text-clay hover:text-clay-deep">
              See our full FAQ hub
            </Link>{" "}
            — cost, licensing, materials, timing and more.
          </p>
        </div>
      </section>

      {/* ── NEARBY (real geographic internal linking) ──────── */}
      {siblings.length > 0 && (
        <section className="mx-auto max-w-wrap px-5 py-16">
          <h2 className="font-display text-xl font-bold tracking-tight text-ink">
            Nearby suburbs in the {r.name.toLowerCase()}
          </h2>
          <div className="mt-6 flex flex-wrap gap-3">
            {siblings.map((sib) => {
              const linkable = sib.ready;
              return linkable ? (
                <Link key={sib.slug} href={`/${sib.region}/${sib.slug}`} className="rounded-lg border border-mortar bg-white px-4 py-2 font-display text-sm font-semibold text-steel transition hover:border-clay hover:text-clay">
                  Roof repairs in {sib.name}
                </Link>
              ) : (
                <span key={sib.slug} className="rounded-lg border border-dashed border-mortar px-4 py-2 font-display text-sm font-semibold text-ink/35">
                  {sib.name}
                </span>
              );
            })}
          </div>
        </section>
      )}

      {/* ── CONTACT (final section) — exact match of the homepage's
          Contact section, so all three (home, service, suburb pages)
          stay identical if any of them change ── */}
      <section id="contact" className="bg-ink">
        <div className="mx-auto max-w-wrap px-5 py-20">
          <div className="mx-auto grid max-w-5xl items-start gap-12 md:grid-cols-2 md:gap-16">
            <div>
              <h2 className="font-display text-3xl font-bold tracking-tight text-paper md:text-4xl">
                Ready to be matched with a vetted roofer in your area?
              </h2>
              <p className="mt-4 font-body text-paper/70">
                Tell us your suburb and what&apos;s going on with your roof, and we&apos;ll take
                it from there.
              </p>

              <ul className="mt-8 space-y-4">
                {[
                  "Free — we're paid by the roofer, not by you",
                  "Every roofer checked for licensing, insurance, and track record",
                  "Matched to someone who already works your suburb",
                ].map((item) => (
                  <li key={item} className="flex gap-3 font-body text-paper/85">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="mt-0.5 h-5 w-5 shrink-0 text-clay"
                    >
                      <path d="M5 13l4 4L19 7" />
                    </svg>
                    {item}
                  </li>
                ))}
              </ul>

              <p className="mt-8 font-body text-sm text-paper/50">
                Prefer to talk it through first?{" "}
                <a href={site.phoneHref} className="font-semibold text-clay underline-offset-2 hover:underline">
                  Call {site.phoneDisplay}
                </a>
              </p>
            </div>

            <div>
              <ContactForm />
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
