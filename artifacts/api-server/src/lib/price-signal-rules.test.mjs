import assert from "node:assert/strict";
import test from "node:test";
import {
  getPricePeriodRule,
  matchesAbsolutePercentRange,
  matchesPriceDirection,
} from "./price-signal-rules.ts";

test("percent thresholds include both configured boundaries", () => {
  const range = { fromPct: 1, toPct: 10 };
  assert.equal(matchesAbsolutePercentRange(1, range), true);
  assert.equal(matchesAbsolutePercentRange(-1, range), true);
  assert.equal(matchesAbsolutePercentRange(10, range), true);
  assert.equal(matchesAbsolutePercentRange(-10, range), true);
});

test("percent thresholds reject values outside the configured range", () => {
  const range = { fromPct: 1, toPct: 10 };
  assert.equal(matchesAbsolutePercentRange(0.999, range), false);
  assert.equal(matchesAbsolutePercentRange(-0.999, range), false);
  assert.equal(matchesAbsolutePercentRange(10.001, range), false);
  assert.equal(matchesAbsolutePercentRange(-10.001, range), false);
});

test("invalid or non-finite signal data never matches", () => {
  assert.equal(matchesAbsolutePercentRange(Number.NaN, { fromPct: 0, toPct: 100 }), false);
  assert.equal(matchesAbsolutePercentRange(Number.POSITIVE_INFINITY, { fromPct: 0, toPct: 100 }), false);
  assert.equal(matchesAbsolutePercentRange(5, { fromPct: 6, toPct: 5 }), false);
  assert.equal(matchesAbsolutePercentRange(5, { fromPct: 0, toPct: 101 }), false);
});

test("direction filters reject zero and the opposite direction", () => {
  assert.equal(matchesPriceDirection(2, "growth"), true);
  assert.equal(matchesPriceDirection(-2, "growth"), false);
  assert.equal(matchesPriceDirection(-2, "fall"), true);
  assert.equal(matchesPriceDirection(2, "fall"), false);
  assert.equal(matchesPriceDirection(2, "both"), true);
  assert.equal(matchesPriceDirection(0, "both"), false);
  assert.equal(matchesPriceDirection(Number.NaN, "both"), false);
});

test("each timeframe uses only its own enabled flag and percent range", () => {
  const settings = {
    changePeriod: "15m",
    changeThresholdFromPct: 0,
    changeThresholdToPct: 100,
    watchPrice: true,
    changeThresholdsByPeriod: {
      "15m": { enabled: true, fromPct: 2, toPct: 100 },
      "1h": { enabled: true, fromPct: 5, toPct: 10 },
      "4h": { enabled: false, fromPct: 1, toPct: 3 },
    },
  };
  const rule15m = getPricePeriodRule(settings, "15m");
  const rule1h = getPricePeriodRule(settings, "1h");
  const rule4h = getPricePeriodRule(settings, "4h");

  assert.equal(rule15m.enabled, true);
  assert.equal(matchesAbsolutePercentRange(0.53, rule15m.range), false);
  assert.equal(matchesAbsolutePercentRange(2, rule15m.range), true);
  assert.equal(rule1h.enabled, true);
  assert.equal(matchesAbsolutePercentRange(2, rule1h.range), false);
  assert.equal(matchesAbsolutePercentRange(5, rule1h.range), true);
  assert.equal(rule4h.enabled, false);
  assert.equal(matchesAbsolutePercentRange(2, rule4h.range), true);
});

test("legacy threshold settings apply only to the selected timeframe", () => {
  const settings = {
    changePeriod: "15m",
    changeThresholdFromPct: 2,
    changeThresholdToPct: 10,
    changeThresholdsByPeriod: {},
    watchPrice: true,
  };
  const rule15m = getPricePeriodRule(settings, "15m");
  const rule1h = getPricePeriodRule(settings, "1h");
  assert.equal(rule15m.enabled, true);
  assert.deepEqual(rule15m.range, { fromPct: 2, toPct: 10 });
  assert.equal(rule1h.enabled, false);
});
