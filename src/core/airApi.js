import { LruTtlCache } from './cache.js';
import { findBestOutdoorWindow, generateGroundedFallbackReply } from './aqiEngine.js';
import { sanitizeQuery } from './sanitize.js';

/**
 * @typedef {object} CityLocation
 * @property {string} id
 * @property {string} name
 * @property {string} admin1
 * @property {string} country
 * @property {number} latitude
 * @property {number} longitude
 */

/** @type {CityLocation[]} */
export const PRESET_CITIES = [
  { id: 'delhi', name: 'New Delhi', admin1: 'Delhi', country: 'India', latitude: 28.6139, longitude: 77.209 },
  { id: 'mumbai', name: 'Mumbai', admin1: 'Maharashtra', country: 'India', latitude: 19.076, longitude: 72.8777 },
  { id: 'bengaluru', name: 'Bengaluru', admin1: 'Karnataka', country: 'India', latitude: 12.9716, longitude: 77.5946 },
  { id: 'kolkata', name: 'Kolkata', admin1: 'West Bengal', country: 'India', latitude: 22.5726, longitude: 88.3639 },
  { id: 'chennai', name: 'Chennai', admin1: 'Tamil Nadu', country: 'India', latitude: 13.0827, longitude: 80.2707 },
  { id: 'hyderabad', name: 'Hyderabad', admin1: 'Telangana', country: 'India', latitude: 17.385, longitude: 78.4867 },
  { id: 'pune', name: 'Pune', admin1: 'Maharashtra', country: 'India', latitude: 18.5204, longitude: 73.8567 }
];

const geoCache = new LruTtlCache({ maxEntries: 50, ttlMs: 10 * 60 * 1000 });
const airCache = new LruTtlCache({ maxEntries: 60, ttlMs: 5 * 60 * 1000 });

/** Clears internal API caches (useful for test isolation). */
export function __clearApiCaches() {
  geoCache.clear();
  airCache.clear();
}

/**
 * Searches cities via Open-Meteo Geocoding API with LRU+TTL caching.
 * @param {string} query
 * @param {object} [options]
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<CityLocation[]>}
 */
export async function searchCities(query, { signal } = {}) {
  const clean = sanitizeQuery(query);
  if (clean.length < 2) {
    return [];
  }

  const cached = /** @type {CityLocation[] | undefined} */ (geoCache.get(clean.toLowerCase()));
  if (cached) {
    return cached;
  }

  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=6&language=en&format=json`;
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Geocoding failed (${res.status})`);
  }
  const data = await res.json();

  const mapped = (data.results || []).map(r => ({
    id: `${Number(r.latitude).toFixed(3)}_${Number(r.longitude).toFixed(3)}`,
    name: r.name,
    admin1: r.admin1 || '',
    country: r.country || '',
    latitude: r.latitude,
    longitude: r.longitude
  }));

  geoCache.set(clean.toLowerCase(), mapped);
  return mapped;
}

/**
 * Generates deterministic offline fallback telemetry so UI stays resilient during network outages.
 * @param {CityLocation} city
 * @returns {object}
 */
function buildFallbackTelemetry(city) {
  const now = new Date();
  const baseAqi = city.id === 'delhi' ? 178 : city.id === 'bengaluru' ? 58 : 104;
  const hourlyTimes = [];
  const hourlyAqi = [];
  for (let i = 0; i < 24; i++) {
    const dt = new Date(now.getTime() + i * 3600 * 1000);
    hourlyTimes.push(dt.toISOString().slice(0, 16));
    const wave = Math.round(Math.sin((i / 24) * Math.PI * 2) * 18);
    hourlyAqi.push(Math.max(25, baseAqi + wave));
  }
  return {
    city,
    isFallback: true,
    fetchedAt: now.toISOString(),
    current: {
      us_aqi: baseAqi,
      european_aqi: Math.round(baseAqi * 0.65),
      pm2_5: Number((baseAqi * 0.52).toFixed(1)),
      pm10: Number((baseAqi * 0.88).toFixed(1)),
      nitrogen_dioxide: 24.5,
      ozone: 48.0,
      sulphur_dioxide: 11.2,
      carbon_monoxide: 540,
      dust: 18.0,
      uv_index: 3.5
    },
    hourly: {
      time: hourlyTimes,
      us_aqi: hourlyAqi
    }
  };
}

/**
 * Fetches live air quality telemetry and 24-hour forecast for a given city.
 * @param {CityLocation} city
 * @param {object} [options]
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<object>}
 */
export async function fetchCityAirQuality(city, { signal } = {}) {
  const key = `${Number(city.latitude).toFixed(3)}:${Number(city.longitude).toFixed(3)}`;
  const cached = airCache.get(key);
  if (cached) {
    return cached;
  }

  const url =
    `https://air-quality-api.open-meteo.com/v1/air-quality` +
    `?latitude=${encodeURIComponent(city.latitude)}` +
    `&longitude=${encodeURIComponent(city.longitude)}` +
    `&current=us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,dust,uv_index` +
    `&hourly=us_aqi,pm2_5,pm10` +
    `&forecast_days=2&timezone=auto`;

  try {
    const res = await fetch(url, { signal });
    if (!res.ok) {
      throw new Error(`Air Quality API error (${res.status})`);
    }
    const data = await res.json();

    const nowHourIso = String(data.current?.time || '').slice(0, 13);
    const allTimes = data.hourly?.time || [];
    const allAqi = data.hourly?.us_aqi || [];
    let startIdx = allTimes.findIndex(t => String(t).startsWith(nowHourIso));
    if (startIdx < 0) {
      startIdx = 0;
    }

    const payload = {
      city,
      isFallback: false,
      fetchedAt: data.current?.time || new Date().toISOString(),
      current: data.current || {},
      hourly: {
        time: allTimes.slice(startIdx, startIdx + 24),
        us_aqi: allAqi.slice(startIdx, startIdx + 24)
      }
    };
    airCache.set(key, payload);
    return payload;
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    console.warn('Air quality fetch failed; using offline fallback:', err?.message || 'unknown');
    return buildFallbackTelemetry(city);
  }
}

/**
 * Calls the serverless Gen-AI assistant endpoint with deterministic telemetry-grounded fallback.
 * @param {object} params
 * @param {string} params.question
 * @param {CityLocation} params.city
 * @param {object} params.current
 * @param {object} params.hourly
 * @param {string} params.profileId
 * @returns {Promise<{answer: string, engine: string, model: string, generatedAt: string}>}
 */
export async function askAirAssistant({ question, city, current, hourly, profileId }) {
  const forecastSummary = findBestOutdoorWindow(hourly?.time || [], hourly?.us_aqi || []);
  try {
    const res = await fetch('/api/air-assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question,
        city: city?.name || 'Urban Area',
        current,
        forecastSummary,
        profileId
      })
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || `Assistant returned HTTP ${res.status}`);
    }
    return await res.json();
  } catch (err) {
    if (/rate limit/i.test(String(err?.message || ''))) {
      throw err;
    }
    console.warn('AI assistant request fell back locally:', err?.message || 'unknown');
    return {
      answer: generateGroundedFallbackReply({
        question,
        city: city?.name || 'Urban Area',
        current,
        forecastSummary,
        profileId
      }),
      engine: 'grounded-local',
      model: 'aeropulse-deterministic-v1',
      generatedAt: new Date().toISOString()
    };
  }
}
