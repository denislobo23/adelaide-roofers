// components/pdf/EstimatePDF.jsx
//
// The estimate PDF, built with @react-pdf/renderer (server-side, inside
// /api/send-estimate). One A4 page for every job type: body text is 9 pt or
// larger. Assumptions, "included" and "not included" sit in the left
// column, beside the cost split, to fit.
//
// It shows the customer's own answers only. Never any Google Solar figure
// (pitch etc.): those may not be kept past 30 days.

import { Document, Page, Text, View, StyleSheet, Font } from "@react-pdf/renderer";
import { RANGE_LABEL, ASBESTOS_RESTORE_MESSAGE, SLATE_PAINT_MESSAGE } from "@/lib/pricing";
import {
  GUIDE_NOTICE_HEADLINE,
  GUIDE_NOTICE_BODY,
  GUIDE_NOTICE_SHORT,
  ASSUMPTIONS_TITLE,
  ASSUMPTIONS_NOTE,
  REFERRAL_LINE,
  BREAKDOWN_TITLE,
  NEXT_STEPS_TITLE,
  NEXT_STEPS,
} from "@/lib/guideNotice";
import { answersSentence } from "@/lib/estimateBreakdown";
import { PHONE_DISPLAY } from "@/lib/siteConfig";

// Wrap whole words; no "val-leys" style hyphenation.
Font.registerHyphenationCallback((word) => [word]);

const INK = "#2A2724";
const MUTED = "#6B6259";
const BODY = "#4A4540";
const CLAY = "#C05621";
const RULE = "#EDE7DE";

const styles = StyleSheet.create({
  page: {
    paddingTop: 22,
    paddingHorizontal: 36,
    paddingBottom: 44,
    fontSize: 9.5,
    fontFamily: "Helvetica",
    color: INK,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    borderBottom: `2px solid ${CLAY}`,
    paddingBottom: 6,
  },
  brand: { fontSize: 16, fontFamily: "Helvetica-Bold" },
  brandSub: { fontSize: 9, color: MUTED, marginTop: 1 },
  refText: { fontSize: 9, color: MUTED, textAlign: "right" },
  referral: { fontSize: 9, color: BODY, marginTop: 4, marginBottom: 4 },
  sectionTitle: {
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    color: CLAY,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginTop: 7,
    marginBottom: 3,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 1.4,
    borderBottom: `1px solid ${RULE}`,
  },
  rowLabel: { fontSize: 9, color: MUTED, flexShrink: 1, paddingRight: 6 },
  rowValue: { fontSize: 9, fontFamily: "Helvetica-Bold", textAlign: "right", maxWidth: "62%", flexShrink: 1 },
  itemLabel: { fontSize: 9, color: MUTED, paddingLeft: 7, flexShrink: 1, paddingRight: 6 },
  groupTitle: { fontSize: 9, fontFamily: "Helvetica-Bold", color: INK, marginTop: 4, marginBottom: 1 },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: 3,
    marginTop: 2,
    borderTop: `1.5px solid ${INK}`,
  },
  totalText: { fontSize: 9.5, fontFamily: "Helvetica-Bold" },
  headlineBox: {
    backgroundColor: INK,
    paddingVertical: 6,
    borderRadius: 6,
    alignItems: "center",
    marginTop: 6,
  },
  headlineLabel: { fontSize: 9, color: "#B8AFA4", textTransform: "uppercase", letterSpacing: 0.8 },
  headlineValue: { fontSize: 22, fontFamily: "Helvetica-Bold", color: "#E9945F", marginTop: 2 },
  // "GUIDE PRICE ONLY": a large headline, the rest in bold underneath.
  guideNotice: {
    borderWidth: 2.5,
    borderStyle: "solid",
    borderColor: INK,
    backgroundColor: "#FFF1B8",
    borderRadius: 6,
    paddingVertical: 5,
    paddingHorizontal: 14,
    marginTop: 5,
    alignItems: "center",
  },
  guideNoticeHeadline: { fontSize: 22, fontFamily: "Helvetica-Bold", color: "#1A1816", letterSpacing: 0.5 },
  guideNoticeBody: { fontSize: 10.5, fontFamily: "Helvetica-Bold", color: "#1A1816", textAlign: "center", lineHeight: 1.3, marginTop: 2 },
  redirect: { fontSize: 9, color: BODY, marginTop: 5 },
  columns: { flexDirection: "row", marginTop: 2 },
  colLeft: { width: "46%", paddingRight: 10 },
  colRight: { width: "54%", paddingLeft: 10 },
  assumptionsBox: {
    borderWidth: 1.5,
    borderStyle: "solid",
    borderColor: "#C9BFB3",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 4,
    marginTop: 7,
  },
  assumptionsTitle: { fontSize: 10, fontFamily: "Helvetica-Bold", color: "#C2512A", textTransform: "uppercase", letterSpacing: 0.8 },
  assumptionsNote: { fontSize: 9, fontFamily: "Helvetica-Bold", color: INK, marginTop: 2, marginBottom: 3, lineHeight: 1.25 },
  bulletRow: { flexDirection: "row", marginBottom: 1.5 },
  bulletDot: { width: 9, fontSize: 9, color: CLAY },
  bulletText: { flex: 1, fontSize: 9, color: BODY, lineHeight: 1.25 },
  howToUseText: { fontSize: 9.5, color: BODY, lineHeight: 1.35 },
  nextText: { fontSize: 9.5, color: BODY, lineHeight: 1.35 },
  // Phone box: unchanged from before this layout (padding, sizes, wording).
  ctaBox: { marginTop: 6, padding: 14, backgroundColor: "#F7F4EF", borderRadius: 6 },
  ctaText: { fontSize: 10, color: INK },
  ctaPhone: { fontSize: 13, fontFamily: "Helvetica-Bold", color: CLAY, marginTop: 4 },
  closingNotice: { fontSize: 11, fontFamily: "Helvetica-Bold", color: "#1A1816", textAlign: "center", marginTop: 6 },
  footer: {
    position: "absolute",
    bottom: 18,
    left: 36,
    right: 36,
    borderTop: `1px solid ${RULE}`,
    paddingTop: 6,
    fontSize: 8,
    color: "#8A8078",
    textAlign: "center",
  },
});

function formatCurrency(n) {
  return `$${Math.round(n).toLocaleString()}`;
}

const Row = ({ label, value, item }) => (
  <View style={styles.row}>
    <Text style={item ? styles.itemLabel : styles.rowLabel}>{label}</Text>
    <Text style={styles.rowValue}>{value}</Text>
  </View>
);

const Bullets = ({ items }) =>
  items.map((item) => (
    <View style={styles.bulletRow} key={item}>
      <Text style={styles.bulletDot}>•</Text>
      <Text style={styles.bulletText}>{item}</Text>
    </View>
  ));

export default function EstimatePDF({ customer, answers, estimate, breakdown, refNumber }) {
  const dateStr = new Date().toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" });
  const included = breakdown.includedItems || [];
  const notIncluded = breakdown.notIncludedItems || [];
  const groups = breakdown.isSimpleJob
    ? []
    : [
        { title: "Materials", total: breakdown.materialsTotal, items: breakdown.materialLineItems },
        { title: "Labour", total: breakdown.labourTotal, items: breakdown.labourLineItems },
        { title: "Supporting items", total: breakdown.wasteTotal, items: breakdown.supportingLineItems },
      ].filter((g) => g.items.length > 0);

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        {/* Header */}
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.brand}>Adelaide Roofers</Text>
            <Text style={styles.brandSub}>Your Roof Estimate</Text>
          </View>
          <View>
            <Text style={styles.refText}>Ref: {refNumber}</Text>
            <Text style={styles.refText}>{dateStr}</Text>
          </View>
        </View>
        <Text style={styles.referral}>{REFERRAL_LINE}</Text>

        {/* Customer & property */}
        <Row label="Prepared for" value={customer.name} />
        <Row label="Property address" value={answers.address} />
        <Row label="Job requested" value={breakdown.jobTypeLabel} />

        {/* Headline estimate */}
        <View style={styles.headlineBox}>
          <Text style={styles.headlineLabel}>{RANGE_LABEL}</Text>
          <Text style={styles.headlineValue}>
            {formatCurrency(estimate.low)} – {formatCurrency(estimate.high)}
          </Text>
        </View>

        {/* Guide price notice, directly under the range */}
        <View style={styles.guideNotice} wrap={false}>
          <Text style={styles.guideNoticeHeadline}>{GUIDE_NOTICE_HEADLINE}</Text>
          <Text style={styles.guideNoticeBody}>{GUIDE_NOTICE_BODY}</Text>
        </View>

        {answers.asbestosRedirect && <Text style={styles.redirect}>{ASBESTOS_RESTORE_MESSAGE}</Text>}
        {answers.slateRedirect && <Text style={styles.redirect}>{SLATE_PAINT_MESSAGE}</Text>}

        {/* Left: assumptions, then included / not included. Right: the cost split. */}
        <View style={styles.columns}>
          <View style={styles.colLeft}>
            <View style={styles.assumptionsBox} wrap={false}>
              <Text style={styles.assumptionsTitle}>{ASSUMPTIONS_TITLE}</Text>
              <Text style={styles.assumptionsNote}>{ASSUMPTIONS_NOTE}</Text>
              {breakdown.detailRows.map((row) => (
                <Row key={row.label} label={row.label} value={row.value} />
              ))}
            </View>
            {included.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>What&apos;s typically included</Text>
                <Bullets items={included} />
              </>
            )}
            <Text style={styles.sectionTitle}>Not included</Text>
            <Bullets items={notIncluded} />
          </View>
          <View style={styles.colRight}>
            <Text style={styles.sectionTitle}>{BREAKDOWN_TITLE}</Text>
            {breakdown.isSimpleJob ? (
              <>
                <Row label="Materials" value={formatCurrency(breakdown.materialsTotal)} />
                <Row label="Labour" value={formatCurrency(breakdown.labourTotal)} />
              </>
            ) : (
              groups.map((g) => (
                <View key={g.title}>
                  <Text style={styles.groupTitle}>
                    {g.title}: {formatCurrency(g.total)}
                  </Text>
                  {g.items.map((item) => (
                    <Row key={item.label} item label={item.label} value={formatCurrency(item.cost)} />
                  ))}
                </View>
              ))
            )}
            <View style={styles.totalRow}>
              <Text style={styles.totalText}>Total (midpoint of the range)</Text>
              <Text style={styles.totalText}>{formatCurrency(breakdown.midpoint)}</Text>
            </View>
          </View>
        </View>

        {/* How to use this estimate */}
        <Text style={styles.sectionTitle}>How to use this estimate</Text>
        <Text style={styles.howToUseText}>
          {answersSentence(answers)} A roofer will check the roof in person and may find things that change the
          job, such as hidden damage or difficult access. Use it as a starting point for your budget and your
          conversation with the roofer, not as a fixed price.
        </Text>

        {/* What happens next, then the phone box (as it has always been) */}
        <View wrap={false}>
          <Text style={styles.sectionTitle}>{NEXT_STEPS_TITLE}</Text>
          <Text style={styles.nextText}>{NEXT_STEPS}</Text>
        </View>
        <View style={styles.ctaBox} wrap={false}>
          <Text style={styles.ctaText}>Ready to move forward, or want to talk it through first?</Text>
          <Text style={styles.ctaPhone}>{PHONE_DISPLAY}</Text>
        </View>

        <Text style={styles.closingNotice} wrap={false}>
          {GUIDE_NOTICE_SHORT}
        </Text>

        {/* Footer */}
        <Text style={styles.footer} fixed>
          Adelaide Roofers — adelaideroofers.com.au — Operated by NETLOCAL CONSULTING PTY LTD
          (ABN 69 607 380 638) trading as Roofing Digital
        </Text>
      </Page>
    </Document>
  );
}
