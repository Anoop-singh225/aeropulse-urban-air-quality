import { GoogleGenAI } from '@google/genai';
import { buildHealthAdvisory, generateGroundedFallbackReply } from '../../src/core/aqiEngine.js';

const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 15;
const MAX_BODY_BYTES = 16384;
const VALID_PROFILES = new Set(['general', 'child', 'senior', 'asthma', 'athlete', 'pregnant']);
const ipWindows = new Map();

/** Clears in-memory rate-limit windows (for unit tests). */
export function __resetRateLimitStore() {
  ipWindows.clear();
}

/**
 * Sliding-window per-IP rate limiter.
 * @param {string} ipKey
 * @param {number} [nowMs]
 * @returns {boolean} True when caller exceeds RATE_MAX_REQUESTS per window.
 */
function isRateLimited(ipKey, nowMs = Date.now()) {
  const arr = (ipWindows.get(ipKey) || []).filter(ts => nowMs - ts < RATE_WINDOW_MS);
  if (arr.length >= RATE_MAX_REQUESTS) {
    ipWindows.set(ipKey, arr);
    return true;
  }
  arr.push(nowMs);
  ipWindows.set(ipKey, arr);

  if (ipWindows.size > 1000) {
    const firstKey = ipWindows.keys().next().value;
    ipWindows.delete(firstKey);
  }
  return false;
}

/**
 * Clamps incoming numeric telemetry within physical bounds.
 * @param {unknown} val
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clampFinite(val, min, max) {
  const num = Number(val);
  if (!Number.isFinite(num)) {
    return 0;
  }
  return Math.min(Math.max(num, min), max);
}

/**
 * Sanitizes incoming telemetry payload so prompts cannot carry malformed numbers.
 * @param {Record<string, unknown>} raw
 * @returns {Record<string, number>}
 */
function sanitizeTelemetry(raw) {
  return {
    us_aqi: Math.round(clampFinite(raw?.us_aqi, 0, 1000)),
    pm2_5: Number(clampFinite(raw?.pm2_5, 0, 2000).toFixed(1)),
    pm10: Number(clampFinite(raw?.pm10, 0, 3000).toFixed(1)),
    nitrogen_dioxide: Number(clampFinite(raw?.nitrogen_dioxide, 0, 2000).toFixed(1)),
    ozone: Number(clampFinite(raw?.ozone, 0, 2000).toFixed(1)),
    sulphur_dioxide: Number(clampFinite(raw?.sulphur_dioxide, 0, 2000).toFixed(1)),
    carbon_monoxide: Math.round(clampFinite(raw?.carbon_monoxide, 0, 50000)),
    uv_index: Number(clampFinite(raw?.uv_index, 0, 25).toFixed(1))
  };
}

/**
 * Builds a concise prompt strictly grounded in live sensor telemetry.
 * @param {object} params
 * @returns {string}
 */
function buildGroundedPrompt({ question, city, current, forecastSummary, profileId }) {
  const adv = buildHealthAdvisory(current.us_aqi, current, profileId);
  const bestWindow = forecastSummary
    ? `${forecastSummary.startTime} to ${forecastSummary.endTime} (avg US AQI ${Math.round(clampFinite(forecastSummary.avgAqi, 0, 1000))}, peak ${Math.round(clampFinite(forecastSummary.peakAqi, 0, 1000))} at ${forecastSummary.peakTime})`
    : 'Unavailable';

  return [
    'You are AeroPulse, a concise urban air quality & public health assistant.',
    'Answer strictly using the live sensor telemetry below in 3 short practical bullet points. Never fabricate numbers.',
    `City: ${city}`,
    `User Risk Profile: ${adv.profile.label} (Effective tier: ${adv.effectiveCategory.label})`,
    `Current US AQI: ${current.us_aqi} | PM2.5: ${current.pm2_5} µg/m³ | PM10: ${current.pm10} µg/m³ | NO2: ${current.nitrogen_dioxide} µg/m³ | O3: ${current.ozone} µg/m³ | UV: ${current.uv_index}`,
    `Dominant Pollutant: ${adv.dominantPollutant.label} (${adv.dominantPollutant.ratio}x WHO 24h limit)`,
    `Cleanest 3-Hour Outdoor Window (next 24h): ${bestWindow}`,
    `User Question: ${question}`
  ].join('\n');
}

/**
 * Netlify Serverless Function entrypoint for POST /api/air-assistant.
 * @param {Request} req
 * @param {{ ip?: string }} [context]
 * @returns {Promise<Response>}
 */
export default async function handler(req, context) {
  if (req.method !== 'POST') {
    return Response.json(
      { error: 'Method Not Allowed. Use POST.' },
      { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } }
    );
  }

  const contentType = String(req.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return Response.json(
      { error: 'Unsupported Media Type. Send Content-Type: application/json.' },
      { status: 415, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const clientIp =
    context?.ip ||
    req.headers.get('x-nf-client-connection-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'local-client';

  if (isRateLimited(clientIp)) {
    return Response.json(
      { error: 'Rate limit exceeded (max 15 requests per minute). Please try again shortly.' },
      { status: 429, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } }
    );
  }

  const rawBody = await req.text();
  if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
    return Response.json(
      { error: 'Payload too large (max 16 KB).' },
      { status: 413, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return Response.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!question) {
    return Response.json(
      { error: 'Question cannot be empty.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  if (question.length > 500) {
    return Response.json(
      { error: 'Question exceeds 500 character limit.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const city = typeof body.city === 'string' ? body.city.trim().slice(0, 80) : 'Urban Area';
  const current = sanitizeTelemetry(body.current && typeof body.current === 'object' ? body.current : {});
  const forecastSummary =
    body.forecastSummary && typeof body.forecastSummary === 'object' ? body.forecastSummary : null;
  const rawProfile = typeof body.profileId === 'string' ? body.profileId : 'general';
  const profileId = VALID_PROFILES.has(rawProfile) ? rawProfile : 'general';

  const hasGeminiGateway = Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_BASE_URL);
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

  if (hasGeminiGateway) {
    try {
      const genAI = new GoogleGenAI({});
      const result = await genAI.models.generateContent({
        model,
        contents: buildGroundedPrompt({ question, city, current, forecastSummary, profileId })
      });
      const answerText = result?.text?.trim();
      if (answerText) {
        return Response.json(
          {
            answer: answerText,
            engine: 'gemini',
            model,
            generatedAt: new Date().toISOString()
          },
          { status: 200, headers: { 'Cache-Control': 'no-store' } }
        );
      }
    } catch (err) {
      console.warn('Gemini invocation fell back to local engine:', err?.message || 'unknown');
    }
  }

  return Response.json(
    {
      answer: generateGroundedFallbackReply({ question, city, current, forecastSummary, profileId }),
      engine: 'grounded-local',
      model: 'aeropulse-deterministic-v1',
      generatedAt: new Date().toISOString()
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

export const config = {
  path: '/api/air-assistant'
};
