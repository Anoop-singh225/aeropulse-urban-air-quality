import {
  HEALTH_PROFILES,
  buildHealthAdvisory,
  computeWhoRatios,
  findBestOutdoorWindow,
  getAqiCategory
} from './core/aqiEngine.js';
import {
  PRESET_CITIES,
  askAirAssistant,
  fetchCityAirQuality,
  searchCities
} from './core/airApi.js';
import { escapeHtml, formatNumber } from './core/sanitize.js';
import { renderForecastSvgChart } from './ui/chart.js';

const $ = id => document.getElementById(id);

const state = {
  activeCity: PRESET_CITIES[0],
  telemetry: null,
  profileId: loadSaved('ap_profile', 'general'),
  theme: loadSaved('ap_theme', 'light'),
  pinnedCities: [PRESET_CITIES[0], PRESET_CITIES[1], PRESET_CITIES[2], PRESET_CITIES[6]],
  searchAbort: null,
  airAbort: null
};

function loadSaved(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function savePref(key, val) {
  try {
    localStorage.setItem(key, val);
  } catch {
    // Ignore storage error in restricted mode
  }
}

function applyTheme(theme) {
  const valid = ['light', 'dark', 'high-contrast'].includes(theme) ? theme : 'light';
  state.theme = valid;
  document.documentElement.setAttribute('data-theme', valid);
  savePref('ap_theme', valid);
  document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.setAttribute('aria-pressed', btn.dataset.themeChoice === valid ? 'true' : 'false');
  });
}

function formatHourShort(iso) {
  const m = String(iso || '').match(/T(\d{2}:\d{2})/);
  return m ? m[1] : String(iso || '--');
}

function formatSimpleMarkdown(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br />');
}

function renderPresets() {
  const row = $('presetCitiesRow');
  if (!row) return;
  row.innerHTML = PRESET_CITIES.map(c => {
    const active = state.activeCity.id === c.id ? 'true' : 'false';
    return `<button class="preset-btn" data-city-id="${escapeHtml(c.id)}" type="button" aria-pressed="${active}">${escapeHtml(c.name)}</button>`;
  }).join('');

  row.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const city = PRESET_CITIES.find(c => c.id === btn.dataset.cityId);
      if (city) selectCity(city);
    });
  });
}

function renderProfiles() {
  const row = $('healthProfilesRow');
  if (!row) return;
  row.innerHTML = HEALTH_PROFILES.map(p => {
    const active = state.profileId === p.id ? 'true' : 'false';
    return `<button class="profile-btn" data-profile-id="${escapeHtml(p.id)}" type="button" aria-pressed="${active}">${escapeHtml(p.icon)} ${escapeHtml(p.label)}</button>`;
  }).join('');

  row.querySelectorAll('.profile-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.profileId = btn.dataset.profileId;
      savePref('ap_profile', state.profileId);
      renderProfiles();
      renderAdvisory();
    });
  });
}

function renderHeroAndPollutants() {
  const data = state.telemetry;
  if (!data) return;

  const cur = data.current || {};
  const cat = getAqiCategory(cur.us_aqi);
  const { items, dominantPollutant } = computeWhoRatios(cur);

  $('heroHeading').textContent = `${data.city.name}${data.city.admin1 ? `, ${data.city.admin1}` : ''}`;
  $('heroUpdatedText').textContent = `${data.isFallback ? 'Offline cached estimate' : 'Live Open-Meteo telemetry'} · Updated ${formatHourShort(data.fetchedAt)}`;

  const badge = $('heroAqiBadge');
  badge.className = `aqi-badge ${cat.colorToken}`;
  $('heroAqiIcon').textContent = cat.icon;
  $('heroAqiValue').textContent = String(cat.aqi);
  $('heroAqiLabel').textContent = cat.label;
  $('heroGuidanceText').textContent = cat.guidance;

  $('statDominant').textContent = `${dominantPollutant.label} (${dominantPollutant.ratio}x WHO)`;
  $('statEuAqi').textContent = String(Math.round(Number(cur.european_aqi) || 0));
  $('statUv').textContent = formatNumber(cur.uv_index, 1);
  $('statDust').textContent = `${formatNumber(cur.dust, 1)} µg/m³`;

  const hazardBanner = $('hazardAlertBanner');
  if (cat.aqi > 150) {
    hazardBanner.textContent = `⚠️ Health Alert for ${data.city.name}: US AQI is ${cat.aqi} (${cat.label}). Wear an N95 mask outdoors and limit prolonged exertion.`;
    hazardBanner.classList.remove('hidden');
  } else {
    hazardBanner.classList.add('hidden');
  }

  $('statusAnnouncer').textContent = `${data.city.name} air quality updated: US AQI ${cat.aqi}, ${cat.label}.`;

  const grid = $('pollutantsGrid');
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

function renderForecastSection() {
  const data = state.telemetry;
  if (!data) return;

  const summary = findBestOutdoorWindow(data.hourly?.time || [], data.hourly?.us_aqi || []);
  const callouts = $('windowCallouts');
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

  renderForecastSvgChart($('forecastChartContainer'), $('chartHoverReadout'), data.hourly);
}

function renderAdvisory() {
  const data = state.telemetry;
  const body = $('healthAdvisoryBody');
  if (!data || !body) return;

  const adv = buildHealthAdvisory(data.current?.us_aqi, data.current, state.profileId);
  const tipsHtml = adv.commuteTips.map(t => `<li>${escapeHtml(t)}</li>`).join('');

  body.innerHTML = `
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

async function renderMultiCityComparison() {
  const tbody = $('compareTableBody');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="5" class="muted">Loading live city comparison...</td></tr>';

  const results = await Promise.allSettled(state.pinnedCities.map(c => fetchCityAirQuality(c)));
  const rows = results
    .filter(r => r.status === 'fulfilled')
    .map(r => r.value)
    .sort((a, b) => (a.current?.us_aqi || 0) - (b.current?.us_aqi || 0));

  tbody.innerHTML = rows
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

function appendAiMessage(role, text, meta = '') {
  const log = $('aiChatHistory');
  if (!log) return;
  const div = document.createElement('div');
  div.className = `ai-msg ${role}`;
  div.innerHTML = role === 'bot' ? formatSimpleMarkdown(text) : escapeHtml(text);
  if (meta) {
    const tag = document.createElement('div');
    tag.className = 'muted';
    tag.style.marginTop = '6px';
    tag.textContent = meta;
    div.appendChild(tag);
  }
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

async function handleAiSubmit(questionText) {
  const q = String(questionText || '').trim();
  if (!q || !state.telemetry) return;

  appendAiMessage('user', q);
  const btn = $('btnAskAi');
  if (btn) btn.disabled = true;

  try {
    const res = await askAirAssistant({
      question: q,
      city: state.telemetry.city,
      current: state.telemetry.current,
      hourly: state.telemetry.hourly,
      profileId: state.profileId
    });
    const engineText = res.engine === 'gemini' ? `✨ Gemini (${res.model})` : '⚡ Grounded Local Advisory';
    if ($('aiEnginePill')) $('aiEnginePill').textContent = engineText;
    appendAiMessage('bot', res.answer, engineText);
  } catch (err) {
    appendAiMessage('bot', err?.message || 'Unable to reach assistant right now.');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function selectCity(city) {
  state.activeCity = city;
  renderPresets();

  if (state.airAbort) state.airAbort.abort();
  state.airAbort = new AbortController();

  state.telemetry = await fetchCityAirQuality(city, { signal: state.airAbort.signal });
  renderHeroAndPollutants();
  renderForecastSection();
  renderAdvisory();
}

function bindEvents() {
  document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeChoice));
  });

  $('btnRefreshData')?.addEventListener('click', () => selectCity(state.activeCity));

  $('btnPinCurrentCity')?.addEventListener('click', () => {
    if (!state.pinnedCities.some(c => c.id === state.activeCity.id)) {
      state.pinnedCities = [...state.pinnedCities, state.activeCity].slice(-6);
    }
    renderMultiCityComparison();
  });

  let searchTimer = null;
  const searchInput = $('citySearchInput');
  const dropdown = $('citySearchDropdown');

  searchInput?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const q = searchInput.value.trim();
    if (q.length < 2) {
      dropdown?.classList.add('hidden');
      return;
    }
    searchTimer = setTimeout(async () => {
      try {
        if (state.searchAbort) state.searchAbort.abort();
        state.searchAbort = new AbortController();
        const cities = await searchCities(q, { signal: state.searchAbort.signal });
        if (!cities.length) {
          dropdown.classList.add('hidden');
          return;
        }
        dropdown.innerHTML = cities
          .map(
            (c, idx) =>
              `<button class="search-option" role="option" data-idx="${idx}" type="button"><span>${escapeHtml(c.name)}</span><span class="muted">${escapeHtml([c.admin1, c.country].filter(Boolean).join(', '))}</span></button>`
          )
          .join('');
        dropdown.classList.remove('hidden');
        dropdown.querySelectorAll('.search-option').forEach(opt => {
          opt.addEventListener('click', () => {
            const chosen = cities[Number(opt.dataset.idx)];
            dropdown.classList.add('hidden');
            searchInput.value = chosen.name;
            selectCity(chosen);
          });
        });
      } catch {
        dropdown?.classList.add('hidden');
      }
    }, 240);
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('.search-cluster')) {
      dropdown?.classList.add('hidden');
    }
  });

  $('btnUseLocation')?.addEventListener('click', () => {
    if (!navigator.geolocation) {
      $('heroUpdatedText').textContent = 'Geolocation not supported by this browser.';
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => {
        selectCity({
          id: 'geo_me',
          name: 'My Current Location',
          admin1: `${pos.coords.latitude.toFixed(2)}, ${pos.coords.longitude.toFixed(2)}`,
          country: '',
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude
        });
      },
      () => {
        $('heroUpdatedText').textContent = 'Location permission denied — showing selected city.';
      },
      { timeout: 6000 }
    );
  });

  document.querySelectorAll('.prompt-chip').forEach(chip => {
    chip.addEventListener('click', () => handleAiSubmit(chip.textContent));
  });

  $('aiQuestionForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const inp = $('aiQuestionInput');
    const q = inp.value;
    inp.value = '';
    handleAiSubmit(q);
  });

  window.addEventListener('error', e => console.error('AeroPulse error:', e.error || e.message));
  window.addEventListener('unhandledrejection', e => console.error('AeroPulse rejection:', e.reason));
}

async function init() {
  applyTheme(state.theme);
  renderPresets();
  renderProfiles();
  bindEvents();

  appendAiMessage(
    'bot',
    'Hi! Ask me anything about outdoor exercise, N95 masks, school commutes, or when to open windows based on live air quality.'
  );

  await Promise.all([selectCity(state.activeCity), renderMultiCityComparison()]);
}

init();
