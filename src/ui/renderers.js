import {
  HEALTH_PROFILES,
  buildHealthAdvisory,
  computeWhoRatios,
  findBestOutdoorWindow,
  getAqiCategory
} from '../core/aqiEngine.js';
import { PRESET_CITIES, fetchCityAirQuality } from '../core/airApi.js';
import { escapeHtml, formatNumber } from '../core/sanitize.js';
import { renderForecastSvgChart } from './chart.js';

/**
 * Formats an ISO timestamp string to HH:MM.
 * @param {string} iso
 * @returns {string}
 */
export function formatHourShort(iso) {
  const m = String(iso || '').match(/T(\d{2}:\d{2})/);
  return m ? m[1] : String(iso || '--');
}

/**
 * Renders quick-select preset city chips with active aria-pressed states.
 * @param {HTMLElement | null} rowEl
 * @param {string} activeCityId
 * @param {(city: object) => void} onSelect
 */
export function renderPresets(rowEl, activeCityId, onSelect) {
  if (!rowEl) {
    return;
  }
  rowEl.innerHTML = PRESET_CITIES.map(c => {
    const active = activeCityId === c.id ? 'true' : 'false';
    return `<button class="preset-btn" data-city-id="${escapeHtml(c.id)}" type="button" aria-pressed="${active}">${escapeHtml(c.name)}</button>`;
  }).join('');

  rowEl.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const city = PRESET_CITIES.find(c => c.id === btn.dataset.cityId);
      if (city) {
        onSelect(city);
      }
    });
  });
}

/**
 * Renders health risk profile selection buttons with aria-pressed state.
 * @param {HTMLElement | null} rowEl
 * @param {string} activeProfileId
 * @param {(profileId: string) => void} onSelectProfile
 */
export function renderProfiles(rowEl, activeProfileId, onSelectProfile) {
  if (!rowEl) {
    return;
  }
  rowEl.innerHTML = HEALTH_PROFILES.map(p => {
    const active = activeProfileId === p.id ? 'true' : 'false';
    return `<button class="profile-btn" data-profile-id="${escapeHtml(p.id)}" type="button" aria-pressed="${active}">${escapeHtml(p.icon)} ${escapeHtml(p.label)}</button>`;
  }).join('');

  rowEl.querySelectorAll('.profile-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      onSelectProfile(btn.dataset.profileId);
    });
  });
}

/**
 * Renders the hero AQI badge, live alerts, and WHO 24-hour pollutant benchmark cards.
 * @param {object | null} data - Normalized city telemetry payload.
 * @param {(id: string) => HTMLElement | null} byId
 */
export function renderHeroAndPollutants(data, byId) {
  if (!data) {
    return;
  }
  const cur = data.current || {};
  const cat = getAqiCategory(cur.us_aqi);
  const { items, dominantPollutant } = computeWhoRatios(cur);

  byId('heroHeading').textContent = `${data.city.name}${data.city.admin1 ? `, ${data.city.admin1}` : ''}`;
  byId('heroUpdatedText').textContent = `${data.isFallback ? 'Offline cached estimate' : 'Live Open-Meteo telemetry'} · Updated ${formatHourShort(data.fetchedAt)}`;

  const badge = byId('heroAqiBadge');
  badge.className = `aqi-badge ${cat.colorToken}`;
  byId('heroAqiIcon').textContent = cat.icon;
  byId('heroAqiValue').textContent = String(cat.aqi);
  byId('heroAqiLabel').textContent = cat.label;
  byId('heroGuidanceText').textContent = cat.guidance;

  byId('statDominant').textContent = `${dominantPollutant.label} (${dominantPollutant.ratio}x WHO)`;
  byId('statEuAqi').textContent = String(Math.round(Number(cur.european_aqi) || 0));
  byId('statUv').textContent = formatNumber(cur.uv_index, 1);
  byId('statDust').textContent = `${formatNumber(cur.dust, 1)} µg/m³`;

  const hazardBanner = byId('hazardAlertBanner');
  if (cat.aqi > 150) {
    hazardBanner.textContent = `⚠️ Health Alert for ${data.city.name}: US AQI is ${cat.aqi} (${cat.label}). Wear an N95 mask outdoors and limit prolonged exertion.`;
    hazardBanner.classList.remove('hidden');
  } else {
    hazardBanner.classList.add('hidden');
  }

  byId('statusAnnouncer').textContent = `${data.city.name} air quality updated: US AQI ${cat.aqi}, ${cat.label}.`;

  const grid = byId('pollutantsGrid');
  if (grid) {
    grid.innerHTML = items
      .map(p => {
        const widthPct = Math.min(100, p.percentOfLimit);
        return `
          <article class="pollutant-card">
            <div class="pol-top">
              <strong>${escapeHtml(p.label)} <span class="muted">(${escapeHtml(p.fullName)})</span></strong>
              <span class="pol-val">${formatNumber(p.value, 1)} <small>${escapeHtml(p.unit)}</small></span>
            </div>
            <div class="who-track" role="progressbar" aria-label="${escapeHtml(p.label)} percent of WHO safe limit" aria-valuenow="${p.percentOfLimit}" aria-valuemin="0" aria-valuemax="200">
              <div class="who-fill${p.exceeds ? ' exceeds' : ''}" style="width:${widthPct}%"></div>
            </div>
            <div class="muted">${p.ratio}x WHO 24h limit (${p.limit} ${escapeHtml(p.unit)})</div>
          </article>
        `;
      })
      .join('');
  }
}

/**
 * Renders the 24-hour clean-air window callouts and accessible SVG bar chart.
 * @param {object | null} data
 * @param {(id: string) => HTMLElement | null} byId
 */
export function renderForecastSection(data, byId) {
  if (!data) {
    return;
  }
  const summary = findBestOutdoorWindow(data.hourly?.time || [], data.hourly?.us_aqi || []);
  const callouts = byId('windowCallouts');
  if (callouts) {
    if (summary) {
      callouts.innerHTML = `
        <div class="window-card">
          <strong>🌿 Best 3-Hour Outdoor Window</strong>
          <div style="font-size:1.15rem;font-weight:800;margin:4px 0;">${escapeHtml(formatHourShort(summary.startTime))} – ${escapeHtml(formatHourShort(summary.endTime))}</div>
          <div class="muted">Predicted average US AQI: ${summary.avgAqi} (${escapeHtml(summary.category.label)})</div>
        </div>
        <div class="window-card">
          <strong>⏰ Peak Pollution Window</strong>
          <div style="font-size:1.15rem;font-weight:800;margin:4px 0;">Around ${escapeHtml(formatHourShort(summary.peakTime))}</div>
          <div class="muted">Predicted peak US AQI: ${summary.peakAqi} — plan indoor tasks then</div>
        </div>
      `;
    } else {
      callouts.innerHTML = '';
    }
  }

  renderForecastSvgChart(byId('forecastChartContainer'), byId('chartHoverReadout'), data.hourly);
}

/**
 * Renders personalized risk tier, mask guidance, exercise safety, and commute checklist.
 * @param {object | null} data
 * @param {string} profileId
 * @param {HTMLElement | null} bodyEl
 */
export function renderAdvisory(data, profileId, bodyEl) {
  if (!data || !bodyEl) {
    return;
  }
  const adv = buildHealthAdvisory(data.current?.us_aqi, data.current, profileId);
  const tipsHtml = adv.commuteTips.map(t => `<li>${escapeHtml(t)}</li>`).join('');

  bodyEl.innerHTML = `
    <div class="adv-box">
      <h3>${escapeHtml(adv.profile.icon)} Risk Tier: ${escapeHtml(adv.riskLabel)}${adv.escalated ? ' (Sensitive Buffer +1)' : ''}</h3>
      <p class="muted">${escapeHtml(adv.profile.summary)}</p>
      <p style="margin-top:8px;"><strong>Mask Guidance:</strong> ${escapeHtml(adv.maskAdvice)}</p>
    </div>
    <div class="adv-box">
      <h3>🏃 Outdoor Exercise &amp; Ventilation</h3>
      <p><strong>Activity:</strong> ${escapeHtml(adv.outdoorExercise)}</p>
      <p style="margin-top:6px;"><strong>Home Air:</strong> ${escapeHtml(adv.ventilationAdvice)}</p>
    </div>
    <div class="adv-box" style="grid-column:1 / -1;">
      <h3>🚇 Daily Commute Checklist</h3>
      <ul class="adv-list">${tipsHtml}</ul>
    </div>
  `;
}

/**
 * Fetches and renders side-by-side live city comparison rows sorted cleanest first.
 * @param {Array<object>} cities
 * @param {HTMLElement | null} tbodyEl
 * @returns {Promise<void>}
 */
export async function renderMultiCityComparison(cities, tbodyEl) {
  if (!tbodyEl) {
    return;
  }
  tbodyEl.innerHTML = '<tr><td colspan="5" class="muted">Loading live city comparison...</td></tr>';

  const results = await Promise.allSettled(cities.map(c => fetchCityAirQuality(c)));
  const rows = results
    .filter(r => r.status === 'fulfilled')
    .map(r => r.value)
    .sort((a, b) => (a.current?.us_aqi || 0) - (b.current?.us_aqi || 0));

  tbodyEl.innerHTML = rows
    .map(r => {
      const cat = getAqiCategory(r.current?.us_aqi);
      const { dominantPollutant } = computeWhoRatios(r.current);
      return `
        <tr>
          <td><strong>${escapeHtml(r.city.name)}</strong></td>
          <td>${cat.aqi}</td>
          <td>${formatNumber(r.current?.pm2_5, 1)}</td>
          <td>${escapeHtml(dominantPollutant.label)} (${dominantPollutant.ratio}x)</td>
          <td><span class="status-chip" style="background:${cat.hex}">${escapeHtml(cat.shortLabel)}</span></td>
        </tr>
      `;
    })
    .join('');
}
