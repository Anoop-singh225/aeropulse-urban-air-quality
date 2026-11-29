import { PRESET_CITIES, fetchCityAirQuality } from './core/airApi.js';
import { setupAiPanel } from './ui/aiPanel.js';
import { setupCitySearch } from './ui/citySearch.js';
import {
  renderAdvisory,
  renderForecastSection,
  renderHeroAndPollutants,
  renderMultiCityComparison,
  renderPresets,
  renderProfiles
} from './ui/renderers.js';

const $ = id => document.getElementById(id);

const state = {
  activeCity: PRESET_CITIES[0],
  telemetry: null,
  profileId: loadSaved('ap_profile', 'general'),
  theme: loadSaved('ap_theme', 'light'),
  pinnedCities: [PRESET_CITIES[0], PRESET_CITIES[1], PRESET_CITIES[2], PRESET_CITIES[6]],
  airAbort: null
};

/**
 * Safely reads a preference value from localStorage.
 * @param {string} key
 * @param {string} fallback
 * @returns {string}
 */
function loadSaved(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch (err) {
    console.warn('Preference read skipped:', err?.message || 'unavailable');
    return fallback;
  }
}

/**
 * Safely persists a preference value into localStorage.
 * @param {string} key
 * @param {string} val
 */
function savePref(key, val) {
  try {
    localStorage.setItem(key, val);
  } catch (err) {
    console.warn('Preference write skipped:', err?.message || 'unavailable');
  }
}

/**
 * Applies light, dark, or high-contrast accessible theme mode.
 * @param {string} theme
 */
function applyTheme(theme) {
  const valid = ['light', 'dark', 'high-contrast'].includes(theme) ? theme : 'light';
  state.theme = valid;
  document.documentElement.setAttribute('data-theme', valid);
  savePref('ap_theme', valid);
  document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.setAttribute('aria-pressed', btn.dataset.themeChoice === valid ? 'true' : 'false');
  });
}

/**
 * Loads live telemetry and updates hero, pollutants, forecast, and health advisory sections.
 * @param {object} city
 */
async function selectCity(city) {
  state.activeCity = city;
  renderPresets($('presetCitiesRow'), state.activeCity.id, selectCity);

  if (state.airAbort) {
    state.airAbort.abort();
  }
  state.airAbort = new AbortController();

  state.telemetry = await fetchCityAirQuality(city, { signal: state.airAbort.signal });
  renderHeroAndPollutants(state.telemetry, $);
  renderForecastSection(state.telemetry, $);
  renderAdvisory(state.telemetry, state.profileId, $('healthAdvisoryBody'));
}

function handleProfileChange(profileId) {
  state.profileId = profileId;
  savePref('ap_profile', profileId);
  renderProfiles($('healthProfilesRow'), state.profileId, handleProfileChange);
  renderAdvisory(state.telemetry, state.profileId, $('healthAdvisoryBody'));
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
    renderMultiCityComparison(state.pinnedCities, $('compareTableBody'));
  });

  setupCitySearch({
    inputEl: /** @type {HTMLInputElement | null} */ ($('citySearchInput')),
    dropdownEl: $('citySearchDropdown'),
    onSelectCity: selectCity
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

  setupAiPanel({
    historyEl: $('aiChatHistory'),
    formEl: /** @type {HTMLFormElement | null} */ ($('aiQuestionForm')),
    inputEl: /** @type {HTMLInputElement | null} */ ($('aiQuestionInput')),
    submitBtn: /** @type {HTMLButtonElement | null} */ ($('btnAskAi')),
    enginePillEl: $('aiEnginePill'),
    promptButtons: document.querySelectorAll('.prompt-chip'),
    getContext: () => ({ telemetry: state.telemetry, profileId: state.profileId })
  });

  window.addEventListener('error', e => console.error('AeroPulse error:', e.error || e.message));
  window.addEventListener('unhandledrejection', e => console.error('AeroPulse rejection:', e.reason));
}

async function init() {
  applyTheme(state.theme);
  renderPresets($('presetCitiesRow'), state.activeCity.id, selectCity);
  renderProfiles($('healthProfilesRow'), state.profileId, handleProfileChange);
  bindEvents();

  await Promise.all([
    selectCity(state.activeCity),
    renderMultiCityComparison(state.pinnedCities, $('compareTableBody'))
  ]);
}

init();
