import { GoogleGenAI } from '@google/genai';
import { buildHealthAdvisory, generateGroundedFallbackReply } from '../../src/core/aqiEngine.js';

const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 15;
const ipWindows = new Map();

export function __resetRateLimitStore() {
  ipWindows.clear();
}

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

function buildGroundedPrompt({ question, city, current, forecastSummary, profileId }) {
  const adv = buildHealthAdvisory(current?.us_aqi, current, profileId);
  const bestWindow = forecastSummary
    ? `${forecastSummary.startTime} to ${forecastSummary.endTime} (avg US AQI ${forecastSummary.avgAqi}, peak ${forecastSummary.peakAqi} at ${forecastSummary.peakTime})`
    : 'Unavailable';

  return [
    'You are AeroPulse, a concise urban air quality & public health assistant.',
    'Answer strictly using the live sensor telemetry below in 3 short practical bullet points. Never fabricate numbers.',
    `City: ${String(city || 'Unknown').slice(0, 80)}`,
    `User Risk Profile: ${adv.profile.label} (Effective tier: ${adv.effectiveCategory.label})`,
    `Current US AQI: ${Math.round(Number(current?.us_aqi) || 0)} | PM2.5: ${Number(current?.pm2_5) || 0} µg/m³ | PM10: ${Number(current?.pm10) || 0} µg/m³ | NO2: ${Number(current?.nitrogen_dioxide) || 0} µg/m³ | O3: ${Number(current?.ozone) || 0} µg/m³ | UV: ${Number(current?.uv_index) || 0}`,
    `Dominant Pollutant: ${adv.dominantPollutant.label} (${adv.dominantPollutant.ratio}x WHO 24h limit)`,
    `Cleanest 3-Hour Outdoor Window (next 24h): ${bestWindow}`,
    `User Question: ${question}`
  ].join('\n');
}

export default async function handler(req, context) {
  if (req.method !== 'POST') {
    return Response.json(
      { error: 'Method Not Allowed. Use POST.' },
      { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } }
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

  let body;
  try {
    body = await req.json();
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
  const current = body.current && typeof body.current === 'object' ? body.current : {};
  const forecastSummary = body.forecastSummary && typeof body.forecastSummary === 'object' ? body.forecastSummary : null;
  const profileId = typeof body.profileId === 'string' ? body.profileId : 'general';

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
    } catch {
      // Fall back cleanly to deterministic grounded telemetry advisory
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
