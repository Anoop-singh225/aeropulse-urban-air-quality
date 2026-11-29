import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getAqiCategory,
  computeWhoRatios,
  buildHealthAdvisory,
  findBestOutdoorWindow,
  generateGroundedFallbackReply
} from '../src/core/aqiEngine.js';
import { LruTtlCache } from '../src/core/cache.js';

test('getAqiCategory maps all 6 US EPA AQI bands accurately', () => {
  assert.equal(getAqiCategory(25).colorToken, 'good');
  assert.equal(getAqiCategory(50).label, 'Good');
  assert.equal(getAqiCategory(82).colorToken, 'moderate');
  assert.equal(getAqiCategory(125).colorToken, 'sensitive');
  assert.equal(getAqiCategory(178).colorToken, 'unhealthy');
  assert.equal(getAqiCategory(245).colorToken, 'very-unhealthy');
  assert.equal(getAqiCategory(355).colorToken, 'hazardous');
});

test('computeWhoRatios identifies dominant pollutant vs WHO 24h limits', () => {
  const res = computeWhoRatios({
    pm2_5: 90,
    pm10: 135,
    nitrogen_dioxide: 25,
    ozone: 50,
    sulphur_dioxide: 10,
    carbon_monoxide: 800
  });
  assert.equal(res.dominantPollutant.label, 'PM2.5');
  assert.equal(res.dominantPollutant.ratio, 6);
  assert.equal(res.dominantPollutant.exceeds, true);
});

test('buildHealthAdvisory escalates risk tier for asthma/child/senior & athlete at >=75 AQI', () => {
  const pollutants = { pm2_5: 42, pm10: 70 };
  const general = buildHealthAdvisory(115, pollutants, 'general');
  const asthma = buildHealthAdvisory(115, pollutants, 'asthma');
  assert.equal(general.effectiveCategory.colorToken, 'sensitive');
  assert.equal(asthma.escalated, true);
  assert.equal(asthma.effectiveCategory.colorToken, 'unhealthy');

  const athleteMod = buildHealthAdvisory(82, pollutants, 'athlete');
  assert.equal(athleteMod.escalated, true);
  assert.equal(athleteMod.effectiveCategory.colorToken, 'sensitive');
});

test('findBestOutdoorWindow locates cleanest contiguous 3-hour window and peak hour', () => {
  const times = Array.from({ length: 24 }, (_, i) => `2026-11-29T${String(i).padStart(2, '0')}:00`);
  const aqi = times.map((_, i) => {
    if (i >= 13 && i <= 15) return 45; // cleanest 3h window
    if (i === 8) return 220; // peak hour
    return 120;
  });
  const win = findBestOutdoorWindow(times, aqi);
  assert.equal(win.startTime, '2026-11-29T13:00');
  assert.equal(win.endTime, '2026-11-29T15:00');
  assert.equal(win.avgAqi, 45);
  assert.equal(win.peakTime, '2026-11-29T08:00');
  assert.equal(win.peakAqi, 220);
});

test('LruTtlCache enforces LRU eviction and TTL expiration deterministically', () => {
  let now = 1000;
  const cache = new LruTtlCache({ maxEntries: 3, ttlMs: 500, nowFn: () => now });
  cache.set('a', 1);
  cache.set('b', 2);
  cache.set('c', 3);
  assert.equal(cache.get('a'), 1); // touch 'a' so 'b' is oldest
  cache.set('d', 4);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.size, 3);

  now = 2000; // past TTL
  assert.equal(cache.get('a'), undefined);
});

test('generateGroundedFallbackReply includes live telemetry and profile specifics', () => {
  const txt = generateGroundedFallbackReply({
    question: 'Can I jog outside today?',
    city: 'New Delhi',
    current: { us_aqi: 184, pm2_5: 96.4 },
    forecastSummary: {
      startTime: '2026-11-29T14:00',
      endTime: '2026-11-29T16:00',
      avgAqi: 132
    },
    profileId: 'asthma'
  });
  assert.match(txt, /New Delhi/);
  assert.match(txt, /184/);
  assert.match(txt, /14:00–16:00/);
});
