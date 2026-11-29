import test from 'node:test';
import assert from 'node:assert/strict';

import handler, { __resetRateLimitStore } from '../netlify/functions/air-assistant.mjs';

function makeReq(method, body, headers = { 'Content-Type': 'application/json' }) {
  return new Request('https://aeropulse.example/api/air-assistant', {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
  });
}

test('air-assistant rejects non-POST methods with 405 and Allow header', async () => {
  __resetRateLimitStore();
  const res = await handler(makeReq('GET'), { ip: '10.0.0.1' });
  assert.equal(res.status, 405);
  assert.equal(res.headers.get('Allow'), 'POST');
});

test('air-assistant rejects non-JSON Content-Type with 415 and oversized payload with 413', async () => {
  __resetRateLimitStore();

  const badType = await handler(makeReq('POST', 'question=hi', { 'Content-Type': 'text/plain' }), { ip: '10.0.0.10' });
  assert.equal(badType.status, 415);

  const hugeBody = JSON.stringify({ question: 'hi', padding: 'a'.repeat(17000) });
  const tooLarge = await handler(makeReq('POST', hugeBody), { ip: '10.0.0.10' });
  assert.equal(tooLarge.status, 413);
});

test('air-assistant validates JSON body, empty question, and 500-char limit', async () => {
  __resetRateLimitStore();

  const badJson = await handler(makeReq('POST', '{not-json'), { ip: '10.0.0.2' });
  assert.equal(badJson.status, 400);

  const emptyQ = await handler(makeReq('POST', { question: '   ' }), { ip: '10.0.0.2' });
  assert.equal(emptyQ.status, 400);

  const longQ = await handler(makeReq('POST', { question: 'x'.repeat(501) }), { ip: '10.0.0.2' });
  assert.equal(longQ.status, 400);
});

test('air-assistant returns grounded 200 JSON and normalizes unknown profileId', async () => {
  __resetRateLimitStore();
  const res = await handler(
    makeReq('POST', {
      question: 'Should I wear an N95 mask on my morning commute?',
      city: 'New Delhi',
      profileId: 'untrusted_injected_profile',
      current: { us_aqi: 192, pm2_5: 108.5 },
      forecastSummary: { startTime: '2026-11-29T14:00', endTime: '2026-11-29T16:00', avgAqi: 140, peakTime: '2026-11-29T08:00', peakAqi: 215 }
    }),
    { ip: '10.0.0.3' }
  );

  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  const json = await res.json();
  assert.ok(json.answer.includes('New Delhi'));
  assert.ok(['gemini', 'grounded-local'].includes(json.engine));
  assert.ok(json.generatedAt);
});

test('air-assistant enforces per-IP rate limit (15 requests/min -> 16th returns 429)', async () => {
  __resetRateLimitStore();
  const payload = { question: 'Check current air quality', city: 'Pune', current: { us_aqi: 78, pm2_5: 24 } };

  for (let i = 0; i < 15; i++) {
    const okRes = await handler(makeReq('POST', payload), { ip: '10.0.0.99' });
    assert.equal(okRes.status, 200);
  }

  const limited = await handler(makeReq('POST', payload), { ip: '10.0.0.99' });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '60');
});
