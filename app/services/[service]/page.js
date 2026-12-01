// app/services/[service]/page.js
import Link from "next/link";
import { notFound } from "next/navigation";
import { site } from "@/data/config";
import { regions } from "@/data/locations";
import SuburbLinks from "@/components/SuburbLinks";
import { servicePages, serviceSlugs, getServicePage } from "@/data/services-data";
import CallButton from "@/components/CallButton";
import ContactForm from "@/components/ContactForm";
import HeroCalculatorMini from "@/components/HeroCalculatorMini";

export function generateStaticParams() {
  return serviceSlugs.map((slug) => ({ service: slug }));
}

export async function generateMetadata({ params }) {
  const { service } = await params;
  const s = getServicePage(service);
  if (!s) return {};
  // Pages flagged hasImages: false don't have a hero image yet — fall back
  // to the site-wide share image so the preview never points at a 404.
  const img = s.hasImages === false ? site.ogImage : `/images/service-${s.slug}.webp`;
  return {
    title: s.metaTitle,
    description: s.metaDescription,
    alternates: { canonical: `${site.url}/services/${s.slug}` },
    openGraph: {
      title: s.metaTitle,
      description: s.metaDescription,
      url: `${site.url}/services/${s.slug}`,
      type: "website",
      images: [{ url: img, width: 1200, height: 630, alt: `${s.name} in Adelaide` }],
    },
  };
}

function RoofIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 32 32" aria-hidden="true" className="mt-0.5 shrink-0">
      <path d="M16 4 4 16h4v10h6v-6h4v6h6V16h4L16 4Z" fill="#BC5B3A" />
    </svg>
  );
}

// Calculator + ebook teaser cards — same visual style as ArticleSidebar's
// cards, but laid out for a footer CTA rather than a sticky article
// sidebar (no `md:sticky`, since there's no scrolling content beside it
// here).
// (Small calculator/ebook teaser cards removed — the real HeroCalculatorMini
// above the FAQ section now handles calculator lead capture directly, and
// duplicating it here in miniature right before the Contact form was
// redundant distraction rather than a second useful CTA. Ebook teaser will
// come back in a later pass per the plan.)

export default async function ServiceDetailPage({ params }) {
  const { service } = await params;
  const s = getServicePage(service);
  if (!s) notFound();

  const heroImage = s.hasImages === false ? null : `/images/service-${s.slug}.webp`;
  const hasSections = Boolean(s.sections && s.sections.length > 0);
  const showOverview = !hasSections;
  const hasSigns = Boolean(s.signs && s.signs.length > 0);
  const hasRelated = Boolean(s.relatedLinks && s.relatedLinks.length > 0);

  const serviceSchema = {
    "@context": "https://schema.org",
    "@type": "Service",
    name: s.keyword,
    serviceType: s.name,
    provider: { "@type": "Organization", name: site.brand, url: site.url },
    areaServed: {
      "@type": "City",
      name: "Adelaide",
      containedInPlace: { "@type": "State", name: "South Australia" },
    },
    url: `${site.url}/services/${s.slug}`,
  };

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: s.faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { name: "Home", url: `${site.url}/` },
      { name: "Services", url: `${site.url}/services` },
      { name: s.name, url: `${site.url}/services/${s.slug}` },
    ].map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: it.url })),
  };

  const others = serviceSlugs.filter((sl) => sl !== s.slug).slice(0, 4);

  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(serviceSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }} />

      {/* ── HERO (image background, matches suburb pages) ──── */}
      <section className="relative overflow-hidden bg-ink text-paper">
        {heroImage && (
          <div
            className="absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: `url(${heroImage})` }}
            aria-hidden="true"
          />
        )}
        {/* Uniform dark overlay + text-shadow, not a left-to-right fade —
            same fix applied to suburb pages and the services hub, so
            legibility holds regardless of how bright any given service's
            hero photo is. */}
        <div className="absolute inset-0 bg-ink/80" aria-hidden="true" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink/60 via-transparent to-transparent" aria-hidden="true" />
        <div
          className="relative mx-auto max-w-wrap px-5 py-20 md:py-28"
          style={{ textShadow: "0 2px 12px rgba(0,0,0,0.45)" }}
        >
          <nav className="mb-4 font-body text-sm text-paper/70">
            <Link href="/" className="transition hover:text-clay">Home</Link>
            <span className="px-1.5">/</span>
            <Link href="/services" className="transition hover:text-clay">Services</Link>
            <span className="px-1.5">/</span>
            <span className="text-paper/85">{s.name}</span>
          </nav>
          <span className="eyebrow text-clay">{s.keyword}</span>
          <h1 className="mt-2 max-w-3xl font-display text-4xl font-extrabold leading-[1.07] tracking-tight md:text-5xl">
            {s.headline}
          </h1>
          <p className="mt-6 max-w-2xl font-body text-lg leading-relaxed text-paper/90">{s.intro}</p>
          {s.quickFacts && s.quickFacts.length > 0 && (
            <dl className="mt-7 grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-3">
              {s.quickFacts.map((f) => (
                <div key={f.label} className="rounded-xl border border-paper/20 bg-paper/10 px-4 py-3">
                  <dt className="font-body text-xs uppercase tracking-wide text-paper/65">{f.label}</dt>
                  <dd className="mt-1 font-display text-lg font-bold tracking-tight text-paper">{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
            <CallButton />
            {s.quickFacts && (
              <a href="#estimate" className="font-display text-sm font-semibold text-clay hover:underline">
                Get an instant estimate ↓
              </a>
            )}
          </div>
        </div>
      </section>

      {/* ── OVERVIEW + WHAT'S INCLUDED ─────────────────────── */}
      {/* Pages with their own answer-first `sections` skip the generic
          overview and "Typically includes" box, which would only repeat
          them. Signs and related links still show if a page has them. */}
      {(showOverview || hasSigns || hasRelated) && (
      <section className="border-y border-mortar bg-white">
        <div className="mx-auto max-w-wrap px-5 py-16">
          {showOverview && (
          <div className="grid gap-12 md:grid-cols-[1.1fr_1fr]">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-ink md:text-3xl">
                What {s.name.toLowerCase()} involves
              </h2>
              <p className="mt-5 font-body leading-relaxed text-ink/70">{s.overview}</p>
            </div>
            <div className="rounded-2xl border border-mortar bg-paper p-7">
              <h3 className="font-display text-lg font-bold tracking-tight text-ink">Typically includes</h3>
              <ul className="mt-4 space-y-3">
                {s.included.map((item) => (
                  <li key={item} className="flex items-start gap-3">
                    <RoofIcon />
                    <span className="font-body text-sm leading-relaxed text-ink/70">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          )}

          {hasSigns && (
            <div className={showOverview ? "mt-14" : ""}>
              <h2 className="font-display text-2xl font-bold tracking-tight text-ink md:text-3xl">
                Signs you might need this
              </h2>
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                {s.signs.map((sign) => (
                  <div key={sign} className="rounded-xl border border-mortar bg-paper p-5 font-body text-sm leading-relaxed text-ink/70">
                    {sign}
                  </div>
                ))}
              </div>
              {s.decisionGuide && (
                <p className="mt-6 font-body text-sm leading-relaxed text-ink/65">
                  Not sure if it&apos;s a repair, restoration or full replacement?{" "}
                  <Link href="/blog/repair-vs-replace" className="font-semibold text-clay hover:text-clay-deep">
                    Take the repair vs replace quiz →
                  </Link>
                </p>
              )}
            </div>
          )}

          {hasRelated && (
            <div className="mt-4 space-y-2">
              {s.relatedLinks.map((l) => (
                <p key={l.href} className="font-body text-sm leading-relaxed text-ink/65">
                  {l.text}{" "}
                  <Link href={l.href} className="font-semibold text-clay hover:text-clay-deep">
                    {l.label} →
                  </Link>
                </p>
              ))}
            </div>
          )}
        </div>
      </section>
      )}

      {/* ── OPTIONAL ANSWER-FIRST SECTIONS (only pages with `sections`) ── */}
      {s.sections && s.sections.length > 0 && (
        <section className="mx-auto max-w-wrap px-5 py-16">
          <div className="max-w-3xl space-y-14">
            {s.sections.map((sec) => (
              <article key={sec.q}>
                <h2 className="font-display text-2xl font-bold tracking-tight text-ink md:text-3xl">
                  {sec.q}
                </h2>
                <p className="mt-4 font-body text-lg leading-relaxed text-ink/80">{sec.a}</p>
                {sec.points && sec.points.length > 0 && (
                  <ul className="mt-5 space-y-3">
                    {sec.points.map((pt) => (
                      <li key={pt} className="flex items-start gap-3">
                        <RoofIcon />
                        <span className="font-body leading-relaxed text-ink/70">{pt}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {sec.groups &&
                  sec.groups.map((g) => (
                    <div key={g.heading} className="mt-6">
                      <h3 className="font-display text-lg font-bold tracking-tight text-ink">{g.heading}</h3>
                      <ul className="mt-3 space-y-3">
                        {g.points.map((pt) => (
                          <li key={pt} className="flex items-start gap-3">
                            <RoofIcon />
                            <span className="font-body leading-relaxed text-ink/70">{pt}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                {sec.more && (
                  <p className="mt-5 font-body leading-relaxed text-ink/70">{sec.more}</p>
                )}
                {sec.link && (
                  <p className="mt-5 font-body leading-relaxed text-ink/70">
                    {sec.link.text}{" "}
                    <Link href={sec.link.href} className="font-semibold text-clay hover:text-clay-deep">
                      {sec.link.label} →
                    </Link>
                  </p>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {/* ── OPTIONAL GUIDE LINKS (only pages with `guides`) ─────── */}
      {s.guides && s.guides.links.length > 0 && (
        <section className="mx-auto max-w-wrap px-5 py-16">
          <div className="max-w-3xl">
            <h2 className="font-display text-2xl font-bold tracking-tight text-ink md:text-3xl">
              {s.guides.heading}
            </h2>
            {s.guides.intro && (
              <p className="mt-4 font-body leading-relaxed text-ink/70">{s.guides.intro}</p>
            )}
          </div>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {s.guides.links.map((g) => (
              <li key={g.href} className="rounded-xl border border-mortar bg-white p-5">
                <Link href={g.href} className="font-display font-bold tracking-tight text-clay hover:text-clay-deep">
                  {g.label} →
                </Link>
                {g.text && (
                  <p className="mt-2 font-body text-sm leading-relaxed text-ink/65">{g.text}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ── CALCULATOR — primary lead capture, right where cost   ── */}
      {/* ── intent peaks: after they've read what the job involves,── */}
      {/* ── right before the FAQ answers the same "how much" ─────── */}
      <section id="estimate" className="scroll-mt-24 border-y border-mortar bg-paper">
        <div className="mx-auto max-w-wrap px-5 py-16 md:py-20">
          <div className="grid gap-10 md:grid-cols-[1fr_1fr] md:items-center">
            <div>
              <span className="eyebrow text-clay">Know before you call</span>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-ink md:text-4xl">
                See what your job actually costs, before talking to a roofer.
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

      {/* ── FAQS ───────────────────────────────────────────── */}
      <section className="mx-auto max-w-wrap px-5 py-16">
        <p className="mb-6 max-w-3xl font-body text-sm leading-relaxed text-ink/55">
          Have a broader roofing question?{" "}
          <Link href="/faq" className="font-semibold text-clay hover:text-clay-deep">
            See our full FAQ hub
          </Link>{" "}
          — cost, licensing, materials, timing and more.
        </p>
        <h2 className="font-display text-2xl font-bold tracking-tight text-ink md:text-3xl">
          {s.name} — common questions
        </h2>
        <div className="mt-8 max-w-3xl divide-y divide-mortar">
          {s.faqs.map((f) => (
            <div key={f.q} className="py-6 first:pt-0 last:pb-0">
              <h3 className="font-display text-lg font-bold tracking-tight text-ink">{f.q}</h3>
              <p className="mt-2.5 font-body leading-relaxed text-ink/70">{f.a}</p>
              {f.link && (
                <p className="mt-3 font-body leading-relaxed text-ink/70">
                  {f.link.text}{" "}
                  <Link href={f.link.href} className="font-semibold text-clay hover:text-clay-deep">
                    {f.link.label}
                  </Link>
                  .
                </p>
              )}
              {/* Cost/finance-flavoured questions get a direct link to the
                  calculator — a short answer plus "get a real number"
                  beats trying to cram pricing detail into FAQ copy. */}
              {/cost|much does|financ|insurance/i.test(f.q) && (
                <Link
                  href="/calculator"
                  className="mt-3 inline-flex items-center gap-1.5 font-display text-sm font-semibold text-clay hover:text-clay-deep"
                >
                  Get a personalised estimate →
                </Link>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* ── AREAS + OTHER SERVICES ─────────────────────────── */}
      <section className="border-y border-mortar bg-white">
        <div className="mx-auto max-w-wrap px-5 py-16">
          <div className="grid gap-12 md:grid-cols-2">
            <div>
              <h2 className="font-display text-xl font-bold tracking-tight text-ink">Across Adelaide</h2>
              <p className="mt-3 font-body text-sm leading-relaxed text-ink/65">
                We connect homeowners with local roofers right across the metro area. Find your region:
              </p>
              <div className="mt-5 grid grid-cols-2 gap-3">
                {Object.values(regions).map((r) => (
                  <Link key={r.slug} href={`/${r.slug}`} className="rounded-xl border border-mortar bg-paper p-4 font-display text-sm font-semibold text-ink transition hover:border-clay">
                    {r.name} →
                  </Link>
                ))}
              </div>
              <h3 className="mt-8 font-display text-base font-bold tracking-tight text-ink">
                {s.name} by suburb
              </h3>
              <div className="mt-4">
                <SuburbLinks compact />
              </div>
            </div>
            <div>
              <h2 className="font-display text-xl font-bold tracking-tight text-ink">Other roofing services</h2>
              <ul className="mt-4 space-y-2.5">
                {others.map((sl) => (
                  <li key={sl}>
                    <Link href={`/services/${sl}`} className="font-body text-sm font-medium text-clay hover:text-clay-deep">
                      {servicePages[sl].name} →
                    </Link>
                  </li>
                ))}
                <li>
                  <Link href="/services" className="font-body text-sm font-medium text-steel hover:text-ink">
                    View all services →
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ── CONTACT (final section) — exact match of the homepage's
          Contact section, so the two stay identical if either changes ── */}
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
