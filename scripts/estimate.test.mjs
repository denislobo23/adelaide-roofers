// scripts/estimate.test.mjs — run with `npm test`
//
// Checks the calculator's pricing, PDF breakdown and address formatting:
// - restoration / painting breakdowns follow the roof material
// - line items always add up exactly to the midpoint of the range
// - asbestos is never broken down as a restoration or painting job
// - addresses read "4 Tintern Crescent", not "4, Tintern Crescent"

import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateCost, liveRange, MAX_RANGE_RATIO, normaliseAnswers } from "../lib/pricing.js";
import { buildEstimateBreakdown, allocate, answersSentence } from "../lib/estimateBreakdown.js";
import { formatNominatimAddress, suburbFromAddress, looksLikeAddress, tidyAddress, withTypedNumber } from "../lib/formatAddress.js";
import { parseResults } from "../lib/nominatim.js";
import { rankSuggestions } from "../lib/rankSuggestions.js";
import { roofFromInsights, shapeFromSegments, distanceM, roofDetails } from "../lib/roofFromSolar.js";
import { makeSolarCache } from "../lib/solarCache.js";
import { GUIDE_NOTICE, GUIDE_NOTICE_HEADLINE, GUIDE_NOTICE_BODY, GUIDE_NOTICE_SMS, NEXT_STEPS, customerSmsText, smsSegments } from "../lib/guideNotice.js";
import { takeSolarCall, dailyLimit } from "../lib/solarBudget.js";
import { solarEnabled } from "../lib/solar.js";
import { satelliteEmbedSrc, areaMapEmbedSrc } from "../lib/satelliteEmbed.js";

const METALS = ["colorbond", "galvanised", "zincalume"];
const TILES = ["concreteTile", "terracotta", "notSure"];
const NEW = ["slate", "pressedMetal"];
const SHAPES = ["flat", "gable", "hip", "dutchGable", "multiLevel"];

function breakdownFor(answers) {
  const estimate = estimateCost(answers);
  return { estimate, b: buildEstimateBreakdown({ answers, estimate }) };
}

function allItems(b) {
  return [...b.materialLineItems, ...b.labourLineItems, ...b.supportingLineItems];
}

function assertAddsUp(b, estimate, context) {
  const midpoint = (estimate.low + estimate.high) / 2;
  const items = allItems(b);
  const sum = b.isSimpleJob ? b.materialsTotal + b.labourTotal : items.reduce((t, i) => t + i.cost, 0);
  assert.equal(sum, midpoint, `${context}: items add to ${sum}, midpoint ${midpoint}`);
  for (const i of items) assert.equal(i.cost % 10, 0, `${context}: ${i.label} ${i.cost} not a whole $10`);
  if (!b.isSimpleJob) {
    const sumOf = (list) => list.reduce((t, i) => t + i.cost, 0);
    assert.equal(sumOf(b.materialLineItems), b.materialsTotal, `${context}: materials subtotal`);
    assert.equal(sumOf(b.labourLineItems), b.labourTotal, `${context}: labour subtotal`);
  }
}

const labels = (b) => allItems(b).map((i) => i.label).join(" | ");

for (const material of METALS) {
  test(`metal restoration breakdown: ${material}`, () => {
    const { b } = breakdownFor({ jobType: "restoration", material, storeys: "single", complexity: "gable", roofSizeM2: 200 });
    const text = labels(b);
    assert.doesNotMatch(text, /tile|ridge|bedding|pointing/i, text);
    for (const needed of [/clean/i, /screw/i, /rust/i, /flashing/i, /sealant/i, /primer|priming/i, /coating/i]) {
      assert.match(text, needed, `missing ${needed} in: ${text}`);
    }
    assert.doesNotMatch(b.includedItems.join(" "), /tile|ridge/i);
  });
  test(`metal painting breakdown: ${material}`, () => {
    const { b } = breakdownFor({ jobType: "painting", material, storeys: "single", complexity: "gable", roofSizeM2: 200 });
    assert.doesNotMatch(labels(b), /tile|ridge|bedding|pointing/i, labels(b));
    assert.match(labels(b), /coating/i);
  });
}

for (const material of TILES) {
  test(`tile restoration breakdown: ${material}`, () => {
    const { b } = breakdownFor({ jobType: "restoration", material, storeys: "single", complexity: "gable", roofSizeM2: 200 });
    const text = labels(b);
    for (const needed of [/tiles/i, /ridge/i, /bedding|re-bedding/i, /pointing/i, /coating/i]) {
      assert.match(text, needed, `missing ${needed} in: ${text}`);
    }
    assert.doesNotMatch(text, /screw|rust/i, text);
  });
  test(`tile painting breakdown: ${material}`, () => {
    const { b } = breakdownFor({ jobType: "painting", material, storeys: "single", complexity: "gable", roofSizeM2: 200 });
    assert.doesNotMatch(labels(b), /screw|rust/i, labels(b));
    assert.match(labels(b), /coating/i);
  });
}

for (const jobType of ["restoration", "painting"]) {
  test(`asbestos ${jobType} is broken down as a replacement only`, () => {
    const { b } = breakdownFor({
      jobType, material: "asbestos", storeys: "single", complexity: "gable", roofSizeM2: 200, desiredMaterial: "",
    });
    assert.equal(b.jobTypeLabel, "Roof Replacement");
    assert.match(labels(b), /Licensed asbestos removal/);
    assert.doesNotMatch(labels(b), /coating|ridge|rust treatment/i);
  });
}

const base200 = { storeys: "single", complexity: "gable", roofSizeM2: 200 };

test("slate restoration breakdown: slates, tingles, ridges, flashings; never coated", () => {
  const { b } = breakdownFor({ ...base200, jobType: "restoration", material: "slate" });
  const text = labels(b);
  for (const needed of [/slates/i, /tingles/i, /ridge/i, /pointing/i, /flashing/i]) {
    assert.match(text, needed, `missing ${needed} in: ${text}`);
  }
  assert.doesNotMatch(text, /coating|primer|paint|screw|rust/i, text);
});

test("slate painting is priced and broken down as a slate restoration", () => {
  const a = { ...base200, jobType: "painting", material: "slate" };
  const { b, estimate } = breakdownFor(a);
  assert.equal(b.jobTypeLabel, "Roof Restoration");
  assert.doesNotMatch(labels(b), /coating|primer|paint/i);
  assert.deepEqual(estimate, estimateCost({ ...a, jobType: "restoration" }));
});

test("pressed metal tile restoration breakdown: metal-tile items, no ridge re-bed", () => {
  const { b } = breakdownFor({ ...base200, jobType: "restoration", material: "pressedMetal" });
  const text = labels(b);
  for (const needed of [/pressed metal tiles/i, /re-fixing/i, /rust/i, /sealer|primer/i, /coating/i]) {
    assert.match(text, needed, `missing ${needed} in: ${text}`);
  }
  assert.doesNotMatch(text, /bedding|re-bed|pointing|slate/i, text);
  assert.doesNotMatch(b.includedItems.join(" "), /re-bed|pointing/i);
});

test("pressed metal tile painting breakdown: coating, no ridge re-bed", () => {
  const { b } = breakdownFor({ ...base200, jobType: "painting", material: "pressedMetal" });
  assert.match(labels(b), /coating/i);
  assert.doesNotMatch(labels(b), /bedding|pointing/i);
});

test("slate and pressed metal price ranges (200 m², gable)", () => {
  const p = (extra) => estimateCost({ ...base200, ...extra });
  assert.deepEqual(p({ jobType: "restoration", material: "slate" }), { low: 9200, high: 15000 });
  assert.deepEqual(p({ jobType: "restoration", material: "slate", storeys: "double" }), { low: 12200, high: 18800 });
  assert.deepEqual(p({ jobType: "restoration", material: "pressedMetal" }), { low: 4500, high: 8000 });
  assert.deepEqual(p({ jobType: "painting", material: "pressedMetal" }), { low: 3500, high: 5000 });
});

test("live range never widens a painting estimate with slate", () => {
  const r = liveRange({ jobType: "painting", roofSizeM2: 200, storeys: "single" });
  const slateRestore = estimateCost({ ...base200, jobType: "restoration", material: "slate" });
  assert.ok(r.high < slateRestore.high, `painting high ${r.high}`);
});

test("line items add up to the midpoint for every job, material and size", () => {
  let cases = 0;
  for (const storeys of ["single", "double"]) {
    for (const roofSizeM2 of [80, 150, 200, 250, 500]) {
      for (const complexity of SHAPES) {
        for (const material of [...METALS, ...TILES, ...NEW, "asbestos"]) {
          for (const jobType of ["restoration", "painting"]) {
            const a = { jobType, material, storeys, complexity, roofSizeM2 };
            const { b, estimate } = breakdownFor(a);
            assertAddsUp(b, estimate, JSON.stringify(a));
            cases++;
          }
          for (const desiredMaterial of [...METALS, ...NEW, "concreteTile", "terracotta"]) {
            const a = { jobType: "replacement", currentMaterial: material, desiredMaterial, storeys, complexity, roofSizeM2 };
            const { b, estimate } = breakdownFor(a);
            assertAddsUp(b, estimate, JSON.stringify(a));
            cases++;
          }
        }
      }
    }
    for (const material of [...METALS, ...TILES, ...NEW, "asbestos"]) {
      for (const repairAreas of ["one", "few", "many"]) {
        const a = { jobType: "repairs", material, storeys, repairAreas };
        const { b, estimate } = breakdownFor(a);
        assertAddsUp(b, estimate, JSON.stringify(a));
        cases++;
      }
      for (const leakDuration of ["just_noticed", "few_weeks", "months", "recurring"]) {
        const a = { jobType: "leak", material, storeys, leakDuration };
        const { b, estimate } = breakdownFor(a);
        assertAddsUp(b, estimate, JSON.stringify(a));
        cases++;
      }
    }
    for (const gutterLengthM of [10, 25, 80]) {
      const a = { jobType: "gutters", storeys, gutterLengthM };
      const { b, estimate } = breakdownFor(a);
      assertAddsUp(b, estimate, JSON.stringify(a));
      cases++;
    }
  }
  assert.ok(cases > 1000, `only ${cases} cases`);
});

test("allocate() keeps whole $10s and the exact total", () => {
  const items = [{ label: "a", ratio: 1 / 3 }, { label: "b", ratio: 1 / 3 }, { label: "c", ratio: 1 / 3 }];
  const out = allocate(100, items);
  assert.deepEqual(out.map((i) => i.cost), [40, 30, 30]);
  assert.equal(allocate(6250, items).reduce((t, i) => t + i.cost, 0), 6250);
});

test("restoration price tiers still match the article (200 m², single storey)", () => {
  const base = { jobType: "restoration", storeys: "single", complexity: "gable", roofSizeM2: 200 };
  assert.deepEqual(estimateCost({ ...base, material: "concreteTile" }), { low: 4500, high: 8000 });
  assert.deepEqual(estimateCost({ ...base, material: "colorbond" }), { low: 3500, high: 7000 });
  assert.deepEqual(estimateCost({ ...base, material: "terracotta" }), { low: 7500, high: 12000 });
});

const TINTERN = {
  place_id: 1,
  lat: "-35.1327",
  lon: "138.5208",
  display_name: "4, Tintern Crescent, Morphett Vale, Adelaide, City of Onkaparinga, South Australia, 5162, Australia",
  address: {
    house_number: "4", road: "Tintern Crescent", suburb: "Morphett Vale",
    city: "Adelaide", state: "South Australia", postcode: "5162", country: "Australia",
  },
};

test("addresses have no comma after the street number", () => {
  assert.equal(formatNominatimAddress(TINTERN), "4 Tintern Crescent, Morphett Vale SA 5162");
  assert.equal(tidyAddress("4, Tintern Crescent, Morphett Vale"), "4 Tintern Crescent, Morphett Vale");
  assert.equal(tidyAddress("12A, Smith St, Marion"), "12A Smith St, Marion");
  assert.equal(tidyAddress("3/14, King Rd, Unley"), "3/14 King Rd, Unley");
  assert.equal(tidyAddress("4 Tintern Crescent, Morphett Vale"), "4 Tintern Crescent, Morphett Vale");
  assert.equal(
    formatNominatimAddress({ display_name: "7, Some Lane, Aldinga, South Australia", address: { state: "South Australia" } }),
    "7 Some Lane, Aldinga, South Australia"
  );
});

test("suburb is taken from a chosen or typed address", () => {
  assert.equal(suburbFromAddress("4 Tintern Crescent, Morphett Vale SA 5162"), "Morphett Vale");
  assert.equal(suburbFromAddress("4 Tintern Cres, Morphett Vale"), "Morphett Vale");
  assert.equal(suburbFromAddress("4 Tintern Cres Morphett Vale"), "");
});

test("a typed address is accepted only if it looks like one", () => {
  assert.ok(looksLikeAddress("4 Tintern Cres Morphett Vale"));
  assert.ok(looksLikeAddress("Lot 12, New Road, Aldinga"));
  assert.ok(!looksLikeAddress("Morphett Vale"));
  assert.ok(!looksLikeAddress("4 Tin"));
});

test("Nominatim results become suggestions with a location", () => {
  assert.deepEqual(parseResults([TINTERN, { ...TINTERN, place_id: 2 }, { place_id: 3, lat: "x", lon: "y", address: {} }]), [
    { id: "1", address: "4 Tintern Crescent, Morphett Vale SA 5162", suburb: "Morphett Vale", lat: -35.1327, lon: 138.5208, exact: true },
  ]);
  assert.deepEqual(parseResults({ error: "Access denied" }), []);
});

test("suggestions are South Australian addresses only", () => {
  const vic = {
    place_id: 9, lat: "-37.8868", lon: "145.2229",
    address: { house_number: "4", road: "Tintern Crescent", suburb: "Wantirna South", state: "Victoria", postcode: "3152" },
  };
  assert.deepEqual(parseResults([vic, TINTERN]).map((x) => x.address), ["4 Tintern Crescent, Morphett Vale SA 5162"]);
});

test("the typed house number is kept when the suggestion has none", () => {
  const street = "King William Street, Adelaide SA 5000";
  assert.equal(withTypedNumber(street, "128 King William Street Adelaide"), "128 King William Street, Adelaide SA 5000");
  assert.equal(withTypedNumber(street, "128A King William St"), "128A King William Street, Adelaide SA 5000");
  assert.equal(withTypedNumber(street, "3 / 14 King William"), "3/14 King William Street, Adelaide SA 5000");
  assert.equal(withTypedNumber(street, "Unit 3 14 King William"), "Unit 3 14 King William Street, Adelaide SA 5000");
  assert.equal(withTypedNumber(street, "12 3rd Avenue"), "12 King William Street, Adelaide SA 5000");
  // Nothing typed to restore, or the suggestion already has its number.
  assert.equal(withTypedNumber(street, "King William Street"), street);
  assert.equal(withTypedNumber("287 Diagonal Road, Oaklands Park SA 5046", "300 Diagonal"), "287 Diagonal Road, Oaklands Park SA 5046");
});

// As Nominatim returned them live: Kent Town first.
const KING_WILLIAM = [
  { id: "1", address: "King William Street, Kent Town SA 5067", suburb: "Kent Town", lat: -34.9207, lon: 138.6155 },
  { id: "2", address: "King William Street, Adelaide SA 5000", suburb: "Adelaide", lat: -34.9297, lon: 138.6004 },
];

test("suggestions in the typed suburb come first: 128 King William Street Adelaide", () => {
  const typed = "128 King William Street Adelaide";
  const r = rankSuggestions(KING_WILLIAM, typed);
  assert.equal(r.suggestions[0].suburb, "Adelaide");
  assert.equal(withTypedNumber(r.suggestions[0].address, typed), "128 King William Street, Adelaide SA 5000");
  assert.equal(r.typedSuburb, "Adelaide");
  assert.equal(r.offerTyped, false);
  // Also with commas, state and postcode, or a part-typed suburb.
  assert.equal(rankSuggestions(KING_WILLIAM, "128 King William St, Adelaide SA 5000").suggestions[0].suburb, "Adelaide");
  assert.equal(rankSuggestions(KING_WILLIAM, "128 King William Street Adel").suggestions[0].suburb, "Adelaide");
  assert.equal(rankSuggestions(KING_WILLIAM, "128 king william st kent town").suggestions[0].suburb, "Kent Town");
});

test("no suburb typed: Nominatim's order is kept and nothing extra is offered", () => {
  for (const typed of ["128 King William Street", "128 King Wil"]) {
    const r = rankSuggestions(KING_WILLIAM, typed);
    assert.deepEqual(r.suggestions.map((x) => x.suburb), ["Kent Town", "Adelaide"]);
    assert.equal(r.offerTyped, false);
  }
});

test("a typed suburb with no matching suggestion offers the typed address first", () => {
  const r = rankSuggestions(KING_WILLIAM, "128 King William Street Glenelg");
  assert.equal(r.offerTyped, true);
  assert.equal(r.typedSuburb, "Glenelg");
  assert.equal(r.suggestions.length, 2); // still shown, below the typed option
  assert.equal(rankSuggestions([], "128 King William Street Glenelg").offerTyped, false);
});

// ── Replacement, repairs, leaks, gutters (2026 guide targets) ─────────────
const REPLACE = { jobType: "replacement", roofSizeM2: 200, storeys: "single", complexity: "gable" };
const rep = (currentMaterial, desiredMaterial, extra = {}) =>
  estimateCost({ ...REPLACE, currentMaterial, desiredMaterial, ...extra });
const inside = (r, [lo, hi], label) =>
  assert.ok(r.low >= lo && r.high <= hi, `${label}: $${r.low}–$${r.high} outside $${lo}–$${hi}`);

test("replacement prices sit inside the 2026 targets (200 m², gable)", () => {
  inside(rep("concreteTile", "colorbond"), [18000, 30000], "tile → Colorbond");
  inside(rep("concreteTile", "concreteTile"), [18500, 32000], "tile → tile");
  inside(rep("terracotta", "terracotta"), [25000, 40000], "terracotta → terracotta");
  inside(rep("colorbond", "colorbond"), [15000, 25000], "Colorbond → Colorbond");
  inside(rep("pressedMetal", "colorbond"), [15000, 25000], "pressed metal → Colorbond");
  inside(rep("asbestos", "colorbond"), [22000, 40000], "asbestos → Colorbond");
  assert.deepEqual(rep("concreteTile", "colorbond"), { low: 18000, high: 28800 });
  assert.deepEqual(rep("concreteTile", "slate"), { low: 37000, high: 50000 });
});

test("double storey and multi-level soften on replacements", () => {
  const single = rep("concreteTile", "colorbond");
  const double = rep("concreteTile", "colorbond", { storeys: "double" });
  const step1 = double.low / single.low;
  assert.ok(step1 >= 1.24 && step1 <= 1.36, `double storey low ×${step1}`);
  const both = rep("concreteTile", "colorbond", { storeys: "double", complexity: "multiLevel" });
  assert.ok(both.low / double.low < step1, "the second factor adds less than the first");
});

test("every replacement, repair, leak and gutter range is at most 1.6× wide", () => {
  const all = [];
  const mats = [...METALS, ...TILES, ...NEW, "asbestos"];
  for (const storeys of ["single", "double"]) {
    for (const roofSizeM2 of [50, 80, 200, 500]) {
      for (const complexity of SHAPES) {
        for (const currentMaterial of mats) {
          for (const desiredMaterial of [...METALS, ...NEW, "concreteTile", "terracotta"]) {
            all.push({ ...REPLACE, storeys, roofSizeM2, complexity, currentMaterial, desiredMaterial });
          }
        }
      }
    }
    for (const material of mats) {
      for (const repairAreas of ["one", "few", "many"]) all.push({ jobType: "repairs", material, storeys, repairAreas });
      for (const leakDuration of ["just_noticed", "few_weeks", "months", "recurring"]) {
        all.push({ jobType: "leak", material, storeys, leakDuration });
      }
    }
    for (const gutterLengthM of [10, 25, 40, 80]) all.push({ jobType: "gutters", storeys, gutterLengthM });
  }
  for (const a of all) {
    const r = estimateCost(a);
    assert.ok(r.high <= r.low * MAX_RANGE_RATIO, `${JSON.stringify(a)}: $${r.low}–$${r.high}`);
    assert.ok(r.high > r.low, `${JSON.stringify(a)}: empty range`);
  }
});

test("single-storey repairs and leaks sit inside the targets for every material", () => {
  const REP_T = { one: [300, 900], few: [700, 1800], many: [1500, 3500] };
  const LEAK_T = { just_noticed: [250, 750], few_weeks: [400, 1200], months: [400, 1200], recurring: [600, 1500] };
  for (const material of [...METALS, ...TILES, ...NEW, "asbestos"]) {
    for (const [repairAreas, t] of Object.entries(REP_T)) {
      inside(estimateCost({ jobType: "repairs", material, storeys: "single", repairAreas }), t, `repairs ${repairAreas} ${material}`);
    }
    for (const [leakDuration, t] of Object.entries(LEAK_T)) {
      inside(estimateCost({ jobType: "leak", material, storeys: "single", leakDuration }), t, `leak ${leakDuration} ${material}`);
    }
  }
});

test("gutters stay at $40–$80 per metre and say downpipes are included", () => {
  for (const m of [15, 25, 40]) {
    inside(estimateCost({ jobType: "gutters", storeys: "single", gutterLengthM: m }), [40 * m, 80 * m], `gutters ${m} m`);
  }
  const { b } = breakdownFor({ jobType: "gutters", storeys: "single", gutterLengthM: 25 });
  assert.match(b.detailRows.map((r) => r.value).join(" "), /includes downpipes/);
  assert.match(labels(b), /Downpipes \(included\)/);
});

// ── Satellite roof-size suggestion (Google Solar) ─────────────────────────
const HOUSE = { lat: -34.9, lon: 138.6 };
const seg = (pitchDegrees, azimuthDegrees, areaMeters2) => ({ pitchDegrees, azimuthDegrees, stats: { areaMeters2 } });
const insights = (over = {}) => ({
  imageryQuality: "MEDIUM",
  center: { latitude: HOUSE.lat + 0.00005, longitude: HOUSE.lon }, // ~5.6 m away
  solarPotential: {
    wholeRoofStats: { areaMeters2: 213.4 },
    roofSegmentStats: [seg(22, 0, 100), seg(22, 180, 100), seg(20, 90, 8)],
  },
  ...over,
});

test("solar: roof area is rounded to 10 m² and kept within the slider's 80–500 m²", () => {
  assert.equal(roofFromInsights(insights(), HOUSE).areaM2, 210);
  const withArea = (areaMeters2) =>
    roofFromInsights(insights({ solarPotential: { wholeRoofStats: { areaMeters2 } } }), HOUSE);
  assert.equal(withArea(75), null);
  assert.equal(withArea(620), null);
  assert.equal(withArea(84).areaM2, 80);
  assert.equal(withArea(497).areaM2, 500);
  assert.equal(withArea(504), null);
});

test("solar: building must be within 25 m and imagery at least MEDIUM", () => {
  const at = (metresNorth) =>
    roofFromInsights(insights({ center: { latitude: HOUSE.lat + metresNorth / 111195, longitude: HOUSE.lon } }), HOUSE);
  assert.ok(at(10));
  assert.equal(at(40), null);
  assert.ok(Math.abs(distanceM(HOUSE, { lat: HOUSE.lat + 0.001, lon: HOUSE.lon }) - 111.2) < 0.5);
  assert.ok(roofFromInsights(insights({ imageryQuality: "HIGH" }), HOUSE));
  assert.equal(roofFromInsights(insights({ imageryQuality: "LOW" }), HOUSE), null);
});

test("solar: missing or partial responses give no suggestion and never throw", () => {
  for (const bad of [null, undefined, {}, "x", insights({ center: undefined }), insights({ solarPotential: undefined }),
    insights({ solarPotential: { wholeRoofStats: {} } })]) {
    assert.equal(roofFromInsights(bad, HOUSE), null);
  }
  // Area but no segments: size only, no shape.
  assert.deepEqual(roofFromInsights(insights({ solarPotential: { wholeRoofStats: { areaMeters2: 200 } } }), HOUSE), { areaM2: 200, shape: null });
});

test("solar: shape is suggested only in clear cases", () => {
  assert.equal(shapeFromSegments([seg(3, 10, 150), seg(5, 190, 40)]), "flat");
  assert.equal(shapeFromSegments([seg(22, 0, 100), seg(22, 180, 100), seg(20, 90, 8)]), "gable");
  assert.equal(shapeFromSegments([seg(22, 5, 60), seg(22, 95, 50), seg(22, 185, 60), seg(22, 275, 50)]), "hip");
  // Two opposite faces but only 70% of the roof: too untidy.
  assert.equal(shapeFromSegments([seg(22, 0, 70), seg(22, 180, 70), seg(22, 90, 30), seg(22, 270, 30)].slice(0, 3)), null);
  // Six mixed faces (Dutch gable / multi-level look): no suggestion.
  assert.equal(shapeFromSegments([seg(22, 0, 50), seg(22, 180, 50), seg(30, 90, 30), seg(30, 270, 30), seg(15, 45, 25), seg(15, 225, 25)]), null);
  assert.equal(shapeFromSegments([]), null);
  assert.equal(shapeFromSegments(undefined), null);
});

test("solar: daily cap allows calls up to the limit, then refuses; fails closed", async () => {
  let count = 0;
  const stub = { rpc: async (_name, { p_limit }) => ({ data: ++count <= p_limit, error: null }) };
  const results = [];
  for (let i = 0; i < 51; i++) results.push(await takeSolarCall(stub, 50));
  assert.equal(results.filter(Boolean).length, 50);
  assert.equal(results[50], false);
  assert.equal(await takeSolarCall({ rpc: async () => ({ data: null, error: { message: "down" } }) }, 50), false);
  assert.equal(await takeSolarCall({ rpc: async () => { throw new Error("network"); } }, 50), false);
  assert.equal(await takeSolarCall(null, 50), false);
  assert.equal(await takeSolarCall(stub, 0), false);
  assert.equal(dailyLimit({}), 50);
  assert.equal(dailyLimit({ SOLAR_DAILY_LIMIT: "20" }), 20);
  assert.equal(dailyLimit({ SOLAR_DAILY_LIMIT: "nonsense" }), 50);
});

test("solar: switched off unless SOLAR_AUTOFILL_ENABLED=true and a key is set", () => {
  assert.equal(solarEnabled({}), false);
  assert.equal(solarEnabled({ GOOGLE_SOLAR_API_KEY: "k" }), false);
  assert.equal(solarEnabled({ GOOGLE_SOLAR_API_KEY: "k", SOLAR_AUTOFILL_ENABLED: "false" }), false);
  assert.equal(solarEnabled({ SOLAR_AUTOFILL_ENABLED: "true" }), false);
  assert.equal(solarEnabled({ GOOGLE_SOLAR_API_KEY: "k", SOLAR_AUTOFILL_ENABLED: "true" }), true);
});

test("only suggestions with OpenStreetMap's own house number are exact", () => {
  const [house] = parseResults([TINTERN]);
  assert.equal(house.exact, true);
  const [street] = parseResults([{ ...TINTERN, address: { ...TINTERN.address, house_number: undefined } }]);
  assert.equal(street.exact, false);
  // Putting the typed number back doesn't make the point the house.
  assert.notEqual(withTypedNumber(street.address, "4 Tintern Crescent"), street.address);
});

test("satellite map: official Maps Embed API with a key, keyless embed without", () => {
  const withKey = new URL(satelliteEmbedSrc(-34.935852, 138.6313694, "test-key"));
  assert.equal(withKey.origin + withKey.pathname, "https://www.google.com/maps/embed/v1/place");
  assert.equal(withKey.searchParams.get("key"), "test-key");
  assert.equal(withKey.searchParams.get("q"), "-34.935852,138.6313694");
  assert.equal(withKey.searchParams.get("maptype"), "satellite");
  assert.equal(withKey.searchParams.get("zoom"), "20");
  assert.equal(
    satelliteEmbedSrc(-34.935852, 138.6313694, ""),
    "https://maps.google.com/maps?q=-34.935852,138.6313694&z=20&t=k&output=embed"
  );
  assert.equal(satelliteEmbedSrc(null, 138.6, "k"), null);
  assert.equal(satelliteEmbedSrc(-34.9, undefined, "k"), null);
  assert.equal(satelliteEmbedSrc("x", 138.6, "k"), null);
});

test("area maps: directions between two suburbs with a key, keyless 'A to B' embed without", () => {
  const u = new URL(areaMapEmbedSrc("Salisbury", "Golden Grove", "test-key"));
  assert.equal(u.origin + u.pathname, "https://www.google.com/maps/embed/v1/directions");
  assert.equal(u.searchParams.get("key"), "test-key");
  assert.equal(u.searchParams.get("origin"), "Salisbury, South Australia");
  assert.equal(u.searchParams.get("destination"), "Golden Grove, South Australia");
  assert.equal(u.searchParams.get("maptype"), "roadmap");
  assert.equal(
    areaMapEmbedSrc("Salisbury", "Golden Grove", ""),
    "https://maps.google.com/maps?q=Salisbury%20to%20Golden%20Grove%2C%20South%20Australia&z=11&output=embed"
  );
});

test("nearby suburbs: 6–8 per page, same region, and every suburb linked from at least 3 others", async () => {
  // lib/nearbySuburbs.js uses the @/ alias; load the data directly instead.
  const { regions, suburbs } = await import("../data/locations.js");
  const { suburbCoords } = await import("../data/suburbCoords.js");
  const src = (await import("node:fs")).readFileSync(new URL("../lib/nearbySuburbs.js", import.meta.url), "utf8")
    .replace(/import \{ regions, suburbs \} from "@\/data\/locations";\n/, "")
    .replace(/import \{ suburbCoords \} from "@\/data\/suburbCoords";\n/, "");
  const mod = await import("data:text/javascript," + encodeURIComponent(
    `const regions = ${JSON.stringify(regions)}; const suburbs = ${JSON.stringify(suburbs)}; const suburbCoords = ${JSON.stringify(suburbCoords)};\n` + src
  ));
  const map = mod.buildNearbyMap(regions, suburbs);
  const all = Object.values(suburbs).filter((s) => s.ready);
  assert.equal(Object.keys(map).length, all.length);
  for (const s of all) {
    const list = map[s.slug];
    assert.ok(list.length >= 6 && list.length <= 8, `${s.slug} has ${list.length}`);
    assert.ok(!list.includes(s.slug), `${s.slug} links to itself`);
    assert.equal(new Set(list).size, list.length, `${s.slug} has duplicates`);
    for (const o of list) assert.equal(suburbs[o].region, s.region, `${s.slug} → ${o} crosses regions`);
    const incoming = all.filter((f) => map[f.slug].includes(s.slug)).length;
    assert.ok(incoming >= 3, `${s.slug} gets ${incoming} incoming`);
  }
  assert.equal(Object.keys(suburbCoords).length, all.length, "every suburb has coordinates");
});

test("suburb content batches: complete, no overlap, and each suburb exists in the right region", async () => {
  const { suburbs } = await import("../data/locations.js");
  const fs = await import("node:fs");
  const read = (n) => JSON.parse(fs.readFileSync(new URL(`../data/suburbContentBatch${n}.json`, import.meta.url), "utf8")).suburbs;
  const b1 = read(1), b2 = read(2);
  assert.deepEqual(Object.keys(b1).sort(), ["campbelltown", "findon", "flagstaff-hill", "happy-valley", "payneham", "reynella", "seaton"]);
  assert.deepEqual(Object.keys(b2).sort(), ["christies-beach", "elizabeth", "glenelg", "marion", "modbury", "port-adelaide", "salisbury"]);
  const data = { ...b1, ...b2 };
  for (const [slug, c] of Object.entries(data)) {
    assert.ok(suburbs[slug]?.ready, `${slug} missing`);
    assert.equal(c.region, suburbs[slug].region, `${slug} region`);
    assert.ok(c.heading && c.localIntro.length && c.atAGlance.length, `${slug} incomplete`);
    assert.ok(c.faqs.length >= 3 && c.faqs.every((f) => f.q && f.a), `${slug} faqs`);
  }
});

test("phone: tracking number shown and linked the same way everywhere", async () => {
  const { PHONE_DISPLAY, PHONE_HREF } = await import("../lib/siteConfig.js");
  assert.equal(PHONE_DISPLAY, "08 7110 5092");
  assert.equal(PHONE_HREF, "tel:+61871105092");
  assert.equal("tel:+61" + PHONE_DISPLAY.replace(/\s/g, "").slice(1), PHONE_HREF);
});

test("solar details: area-weighted pitch, ground area, segments, imagery date and quality", () => {
  const seg = (pitch, area) => ({ pitchDegrees: pitch, azimuthDegrees: 0, stats: { areaMeters2: area } });
  const d = roofDetails({
    imageryQuality: "MEDIUM",
    imageryDate: { year: 2023, month: 3, day: 9 },
    solarPotential: {
      wholeRoofStats: { areaMeters2: 230.4, groundAreaMeters2: 205.6 },
      roofSegmentStats: [seg(20, 100), seg(30, 100), seg(10, 50), seg(25, 0), { pitchDegrees: "x" }],
    },
  });
  // (20×100 + 30×100 + 10×50) / 250 = 22
  assert.deepEqual(d, { groundAreaM2: 206, segments: 3, pitchDeg: 22, imageryDate: "2023-03-09", imageryQuality: "MEDIUM" });
  assert.equal(roofDetails({ imageryDate: { year: 2022, month: 11 } }).imageryDate, "2022-11");
  assert.deepEqual(roofDetails({}), { groundAreaM2: null, segments: null, pitchDeg: null, imageryDate: null, imageryQuality: null });
  assert.deepEqual(roofDetails(null), { groundAreaM2: null, segments: null, pitchDeg: null, imageryDate: null, imageryQuality: null });
});

test("solar cache: 4-decimal keys, 24 h expiry, size cap", () => {
  let t = 0;
  const c = makeSolarCache({ ttlMs: 1000, max: 2, now: () => t });
  c.set(-34.928512, 138.600744, { areaM2: 200 });
  assert.deepEqual(c.get(-34.92849, 138.60071), { areaM2: 200 }); // same 4-decimal cell
  assert.equal(c.get(-34.9286, 138.6007), undefined); // next cell
  c.set(-35, 138, {}); // "no suggestion" is cached too
  assert.deepEqual(c.get(-35, 138), {});
  t = 1001;
  assert.equal(c.get(-34.928512, 138.600744), undefined);
  c.set(1, 1, { a: 1 }); c.set(2, 2, { a: 2 }); c.set(3, 3, { a: 3 });
  assert.equal(c.size, 2);
  assert.equal(c.get(1, 1), undefined);
});

test("pitch is information only: satelliteRoofPitchDeg never changes a price or the breakdown", () => {
  const cases = [
    { jobType: "restoration", roofSizeM2: 200, storeys: "single", material: "concreteTile", complexity: "hip" },
    { jobType: "replacement", roofSizeM2: 220, storeys: "double", currentMaterial: "concreteTile", desiredMaterial: "colorbond", complexity: "gable" },
    { jobType: "painting", roofSizeM2: 150, storeys: "single", material: "colorbond", complexity: "flat" },
  ];
  for (const a of cases) {
    for (const pitch of [5, 22, 45]) {
      assert.deepEqual(estimateCost({ ...a, satelliteRoofPitchDeg: pitch }), estimateCost(a));
      const with_ = buildEstimateBreakdown({ answers: { ...a, satelliteRoofPitchDeg: pitch }, estimate: estimateCost(a) });
      assert.deepEqual(with_, buildEstimateBreakdown({ answers: a, estimate: estimateCost(a) }));
    }
  }
});

test("guide-price change: prices and breakdown totals are exactly as before (golden values, 1 Dec 2026)", () => {
  const cases = {
    restoration: [{ jobType: "restoration", roofSizeM2: 210, storeys: "single", material: "concreteTile", complexity: "hip" }, [4700, 8400, 2620, 3140]],
    replacement: [{ jobType: "replacement", roofSizeM2: 220, storeys: "double", currentMaterial: "concreteTile", desiredMaterial: "colorbond", complexity: "gable" }, [24800, 39600, 12880, 12880]],
    asbestos: [{ jobType: "restoration", roofSizeM2: 180, storeys: "single", material: "asbestos", complexity: "hip" }, [22400, 35800, 11640, 13970]],
    painting: [{ jobType: "painting", roofSizeM2: 150, storeys: "single", material: "colorbond", complexity: "flat" }, [2600, 3800, 1280, 1540]],
    repairs: [{ jobType: "repairs", storeys: "single", material: "concreteTile", repairAreas: "few" }, [1000, 1400, 420, 780]],
    gutters: [{ jobType: "gutters", storeys: "single", gutterLengthM: 40 }, [2200, 2900, 1020, 1220]],
  };
  for (const [name, [raw, want]] of Object.entries(cases)) {
    const a = normaliseAnswers(raw);
    const e = estimateCost(a);
    const b = buildEstimateBreakdown({ answers: a, estimate: e });
    assert.deepEqual([e.low, e.high, b.materialsTotal, b.labourTotal], want, name);
  }
});

test("guide-price notice: SMS line, wording and length", async () => {
  const sms = customerSmsText({ firstName: "Sam", address: "1 Example Street, Marion SA 5043", shortUrl: "https://adelaideroofers.com.au/e/AR-20261201-1234", phone: "08 7110 5092" });
  assert.ok(sms.includes("Guide price only. A roofer confirms the price after inspecting your roof."));
  assert.ok(sms.startsWith("Hi Sam, here's your Adelaide Roofers estimate for 1 Example Street, Marion SA 5043: https://adelaideroofers.com.au/e/AR-20261201-1234 "));
  assert.ok(sms.endsWith("Questions? Call 08 7110 5092."));
  // 3 Dec 2026 wording: one character shorter than before (238), still 2 parts.
  assert.deepEqual(smsSegments(sms), { encoding: "GSM-7", length: 237, segments: 2 });
  assert.equal(smsSegments("x".repeat(160)).segments, 1);
  assert.equal(smsSegments("x".repeat(161)).segments, 2);
  assert.equal(smsSegments("€".repeat(80)).segments, 1); // € counts double in GSM-7
  assert.equal(smsSegments("Hi 😀").encoding, "UCS-2");
  assert.equal(GUIDE_NOTICE, "GUIDE PRICE ONLY. A ROOFER MUST INSPECT YOUR ROOF AND CONFIRM THE PRICE BEFORE ANY WORK IS BOOKED. THE FINAL PRICE MAY BE HIGHER OR LOWER.");
  assert.equal(GUIDE_NOTICE_SMS, "Guide price only. A roofer confirms the price after inspecting your roof.");
  assert.equal(GUIDE_NOTICE_HEADLINE + ". " + GUIDE_NOTICE_BODY.toUpperCase(), GUIDE_NOTICE, "PDF headline + body say the same as the panel notice");
  // The PDF uses the shared wording and never any Solar figure.
  const fs = await import("node:fs");
  const pdf = fs.readFileSync(new URL("../components/pdf/EstimatePDF.jsx", import.meta.url), "utf8");
  for (const name of ["GUIDE_NOTICE_HEADLINE}", "GUIDE_NOTICE_BODY}", "GUIDE_NOTICE_SHORT}", "ASSUMPTIONS_TITLE}", "ASSUMPTIONS_NOTE}", "REFERRAL_LINE}", "BREAKDOWN_TITLE}", "NEXT_STEPS}", "PHONE_DISPLAY}"]) assert.ok(pdf.includes(name), name);
  assert.ok(!pdf.includes("genuine, calculated"), "old 'not a random guess' line removed");
  assert.ok(!/pitch|segment|groundArea|imagery|roofSizeFromSatellite/i.test(pdf.replace(/\/\/.*|\{\/\*[\s\S]*?\*\/\}/g, "")), "Solar figure in the PDF");
});

// Golden values captured on 3 Dec 2026, BEFORE the one-page PDF change:
// [low, high, midpoint, materials, labour, waste, every line item].
const PDF_CHANGE_CASES = {
    restoration: { jobType: "restoration", roofSizeM2: 210, storeys: "single", material: "concreteTile", complexity: "hip" },
    replacement: { jobType: "replacement", roofSizeM2: 220, storeys: "double", currentMaterial: "concreteTile", desiredMaterial: "colorbond", complexity: "gable" },
    painting: { jobType: "painting", roofSizeM2: 150, storeys: "single", material: "colorbond", complexity: "flat" },
    repairs: { jobType: "repairs", storeys: "single", material: "concreteTile", repairAreas: "few" },
    leak: { jobType: "leak", storeys: "single", material: "concreteTile", leakDuration: "few_weeks" },
    gutters: { jobType: "gutters", storeys: "single", gutterLengthM: 40 },
    asbestosDouble: { jobType: "replacement", roofSizeM2: 180, storeys: "double", currentMaterial: "asbestos", desiredMaterial: "colorbond", complexity: "hip" },
  };
const PDF_CHANGE_GOLDEN = {
    restoration: [4700, 8400, 6550, 2620, 3140, 790, [790, 790, 390, 650, 790, 470, 1100, 780, 320, 470]],
    replacement: [24800, 39600, 32200, 12880, 12880, 6440, [5800, 1930, 1930, 1290, 1930, 3860, 5800, 1930, 1290, 2580, 3860]],
    painting: [2600, 3800, 3200, 1280, 1540, 380, [190, 380, 710, 540, 310, 690, 380]],
    repairs: [1000, 1400, 1200, 420, 780, 0, []],
    leak: [600, 800, 700, 250, 450, 0, []],
    gutters: [2200, 2900, 2550, 1020, 1220, 310, [610, 260, 150, 370, 850, 310]],
    asbestosDouble: [28000, 44800, 36400, 14560, 14560, 7280, [6550, 2190, 2180, 1460, 2180, 4370, 6550, 2180, 1460, 2910, 4370]],
};

test("one-page PDF change: prices and every breakdown figure unchanged, totals add up to the midpoint", () => {
  for (const [name, a] of Object.entries(PDF_CHANGE_CASES)) {
    const e = estimateCost(a);
    const b = buildEstimateBreakdown({ answers: a, estimate: e });
    const items = [...b.materialLineItems, ...b.labourLineItems, ...b.supportingLineItems].map((i) => i.cost);
    assert.deepEqual([e.low, e.high, b.midpoint, b.materialsTotal, b.labourTotal, b.wasteTotal, items], PDF_CHANGE_GOLDEN[name], name);
    assert.equal(b.materialsTotal + b.labourTotal + b.wasteTotal, b.midpoint, `${name}: buckets add to the midpoint`);
    if (items.length) assert.equal(items.reduce((x, y) => x + y, 0), b.midpoint, `${name}: line items add to the midpoint`);
  }
});

test("one-page PDF change: answers sentence, leak label, not-included list, no Solar figure", () => {
  const sentence = (a) => answersSentence(a);
  assert.equal(sentence(PDF_CHANGE_CASES.leak), "This estimate uses your answers: a single-storey concrete tile roof with a leak that's been going for a few weeks.");
  assert.equal(sentence(PDF_CHANGE_CASES.restoration), "This estimate uses your answers: a 210 m², single-storey concrete tile roof with a hip shape.");
  assert.equal(sentence(PDF_CHANGE_CASES.replacement), "This estimate uses your answers: a 220 m², double-storey gable roof, now concrete tile, replaced with Colorbond.");
  assert.equal(sentence(PDF_CHANGE_CASES.repairs), "This estimate uses your answers: a single-storey concrete tile roof with a few areas (2–3) needing repair.");
  assert.equal(sentence(PDF_CHANGE_CASES.gutters), "This estimate uses your answers: about 40 m of guttering (downpipes included) on a single-storey home.");
  assert.equal(sentence(PDF_CHANGE_CASES.painting), "This estimate uses your answers: a 150 m², single-storey Colorbond roof with a flat or gently sloped shape.");
  // Only the questions each job asked: no size or shape for leaks, repairs or gutters.
  for (const k of ["leak", "repairs", "gutters"]) assert.doesNotMatch(sentence(PDF_CHANGE_CASES[k]), /m²|shape/, k);
  // Asbestos restoration is priced (and described) as an asbestos replacement.
  assert.match(sentence({ jobType: "restoration", roofSizeM2: 200, storeys: "single", material: "asbestos", complexity: "gable" }), /now asbestos cement \(fibro\), replaced with Colorbond/);
  for (const [name, a] of Object.entries(PDF_CHANGE_CASES)) {
    const b = buildEstimateBreakdown({ answers: a, estimate: estimateCost(a) });
    const labels = b.detailRows.map((r) => r.label);
    assert.equal(labels.includes("How long it's been leaking"), name === "leak", name);
    assert.ok(!labels.includes("Duration"), name);
    const asbestosIncluded = name === "asbestosDouble";
    assert.equal(b.notIncludedItems.includes("Asbestos removal or testing"), !asbestosIncluded, name);
    assert.ok(b.notIncludedItems.includes("Structural repairs or rotten timber found on inspection"), name);
    assert.ok(b.notIncludedItems.includes("Scaffolding or special access beyond normal"), name);
    // A Solar suggestion on the answers never reaches the PDF's text.
    const solar = { ...a, roofSizeFromSatellite: true, satelliteRoofPitchDeg: 27.4 };
    const text = JSON.stringify(buildEstimateBreakdown({ answers: solar, estimate: estimateCost(solar) })) + answersSentence(solar);
    // ("fall/pitch" of a gutter is its slope, not a Solar figure.)
    assert.doesNotMatch(text, /27\.4|°|satellite|solar/i, name);
  }
  assert.match(NEXT_STEPS, /^We'll call or text you within one business day/);
});

test("address box: direct Nominatim lookup (SA only) with the server route as fallback", async () => {
  const { searchUrl } = await import("../lib/nominatimShared.js");
  const u = new URL(searchUrl("57 McLaren Parade, Port Adelaide"));
  assert.equal(u.origin + u.pathname, "https://nominatim.openstreetmap.org/search");
  assert.equal(u.searchParams.get("countrycodes"), "au");
  assert.equal(u.searchParams.get("viewbox"), "129,-25.99,141,-38.1");
  assert.equal(u.searchParams.get("bounded"), "1");
  assert.equal(u.searchParams.get("addressdetails"), "1");
  assert.equal(u.searchParams.get("q"), "57 McLaren Parade, Port Adelaide");
  const src = (await import("node:fs")).readFileSync(new URL("../components/AddressSearch.jsx", import.meta.url), "utf8");
  assert.ok(src.indexOf("directLookup(query, signal)") < src.indexOf("serverLookup(query, signal)"), "direct first, then fallback");
  assert.match(src, /parseResults\(await res\.json\(\)\)/, "SA filter + exact flag applied to direct results");
});

test("predeploy secrets scan: keys, secret values, mobiles in any format, env files, private folder", async () => {
  const { scanDiff } = await import("./gate/secrets.mjs");
  const diff = (file, line) => `+++ b/${file}\n@@ -0,0 +1 @@\n+${line}\n`;
  const scan = (file, line, values = []) => scanDiff(diff(file, line), values);
  // Built from pieces so this file never contains a real-looking number or key.
  const mob = ["04" + "12 345 678", "04" + "12345678", "+61 4" + "12 345 678", "614" + "12345678", "(04" + "12) 345-678"];
  for (const m of mob) assert.equal(scan("a.js", `call ${m} now`).length, 1, m);
  assert.deepEqual(scan("a.js", "mobile: '04" + "00000000'"), [], "dummy test number allowed");
  assert.deepEqual(scan("a.js", "phone 08 7110 5092"), [], "landline is fine");
  assert.match(scan("a.js", `k = "AIza${"x".repeat(35)}"`)[0], /Google API key/);
  assert.match(scan("a.js", "eyJ" + "a".repeat(12) + ".eyJ" + "b".repeat(12) + "." + "c".repeat(12))[0], /JWT/);
  const secret = "s3cr3t-" + "v".repeat(20);
  assert.match(scan("a.js", `x ${secret} y`, [{ name: "SMOKE_TEST_TOKEN", value: secret }])[0], /value of SMOKE_TEST_TOKEN/);
  assert.ok(!scan("a.js", `x ${secret} y`, [{ name: "SMOKE_TEST_TOKEN", value: secret }])[0].includes(secret), "never prints the value");
  assert.match(scan(".env.local", "A=1")[0], /env file/);
  assert.deepEqual(scan(".env.example", "A="), []);
  assert.match(scan("Finding a partner/notes.md", "hi")[0], /Finding a partner/);
});

test("predeploy stand-ins: only local URLs, never on Vercel", async () => {
  const { stubBase } = await import("../lib/testStubs.js");
  assert.equal(stubBase({}), "");
  assert.equal(stubBase({ PREDEPLOY_STUBS: "http://127.0.0.1:3199" }), "http://127.0.0.1:3199");
  assert.equal(stubBase({ PREDEPLOY_STUBS: "http://127.0.0.1:3199", VERCEL: "1" }), "");
  assert.equal(stubBase({ PREDEPLOY_STUBS: "https://evil.example.com" }), "");
});
