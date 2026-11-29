import test from 'node:test';
import assert from 'node:assert/strict';

import { escapeHtml, sanitizeQuery, formatNumber } from '../src/core/sanitize.js';
import { __clearApiCaches, fetchCityAirQuality, searchCities, PRESET_CITIES } from '../src/core/airApi.js';
import { renderForecastSvgChart } from '../src/ui/chart.js';

test('sanitize helpers escape XSS, strip control chars, clamp 80 chars, and format numbers', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');

  const dirty = `  \u0000\u001FNew\u007F Delhi  ${'x'.repeat(100)}`;
  const cleaned = sanitizeQuery(dirty);
  assert.equal(cleaned.length, 80);
  assert.ok(cleaned.startsWith('New Delhi'));

  assert.equal(formatNumber(42.567, 1), '42.6');
  assert.equal(formatNumber('not-a-num', 1), '0');
});

test('searchCities caches results and fetchCityAirQuality falls back gracefully offline', async () => {
  __clearApiCaches();
  const originalFetch = globalThis.fetch;
  let callCount = 0;

  try {
    globalThis.fetch = async url => {
      callCount++;
      if (String(url).includes('geocoding-api.open-meteo.com')) {
        return new Response(
          JSON.stringify({
            results: [{ name: 'Pune', admin1: 'Maharashtra', country: 'India', latitude: 18.52, longitude: 73.85 }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error('Simulated offline outage');
    };

    const first = await searchCities('Pune');
    const second = await searchCities('pune');
    assert.equal(first.length, 1);
    assert.equal(second[0].name, 'Pune');
    assert.equal(callCount, 1);

    const fallback = await fetchCityAirQuality(PRESET_CITIES[0]);
    assert.equal(fallback.isFallback, true);
    assert.equal(fallback.hourly.us_aqi.length, 24);
    assert.ok(fallback.current.us_aqi > 0);
  } finally {
    globalThis.fetch = originalFetch;
    __clearApiCaches();
  }
});

test('renderForecastSvgChart outputs accessible SVG with hourly rect bars', () => {
  const container = { innerHTML: '' };
  const readout = { textContent: '' };
  const times = Array.from({ length: 6 }, (_, i) => `2026-11-29T0${i}:00`);
  const aqi = [40, 80, 120, 165, 220, 310];

  renderForecastSvgChart(container, readout, { time: times, us_aqi: aqi });

  assert.match(container.innerHTML, /<svg[^>]*role="img"[^>]*aria-label="24-hour US AQI forecast bar chart"/);
  const rectCount = (container.innerHTML.match(/<rect\b/g) || []).length;
  assert.equal(rectCount, 6);
});
