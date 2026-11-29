import { getAqiCategory } from '../core/aqiEngine.js';
import { escapeHtml } from '../core/sanitize.js';

/**
 * Formats an ISO timestamp string to HH:MM for chart axis labels.
 * @param {string} iso
 * @returns {string}
 */
function shortHour(iso) {
  const m = String(iso || '').match(/T(\d{2}:\d{2})/);
  return m ? m[1] : String(iso || '').slice(-5);
}

/**
 * Renders an accessible 24-hour US AQI SVG bar chart with keyboard-focusable bars.
 * @param {HTMLElement | null} containerEl
 * @param {HTMLElement | null} readoutEl
 * @param {{ time?: string[], us_aqi?: number[] }} [hourly]
 */
export function renderForecastSvgChart(containerEl, readoutEl, hourly = {}) {
  if (!containerEl) {
    return;
  }
  const times = (hourly.time || []).slice(0, 24);
  const values = (hourly.us_aqi || []).slice(0, 24).map(v => Math.max(0, Math.round(Number(v) || 0)));

  if (times.length === 0 || values.length === 0) {
    containerEl.innerHTML = '<p class="muted">Hourly forecast data unavailable.</p>';
    return;
  }

  const maxVal = Math.max(150, ...values);
  const width = 760;
  const height = 210;
  const padLeft = 40;
  const padBottom = 28;
  const padTop = 14;
  const plotW = width - padLeft - 14;
  const plotH = height - padTop - padBottom;
  const step = plotW / values.length;
  const barW = Math.max(12, step - 6);

  const gridLines = [0, 50, 100, 150, 200, 300]
    .filter(v => v <= maxVal)
    .map(v => {
      const y = padTop + plotH - (v / maxVal) * plotH;
      return `
        <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - 10}" y2="${y.toFixed(1)}" stroke="currentColor" stroke-opacity="0.14" stroke-dasharray="3 3" />
        <text x="${padLeft - 6}" y="${(y + 4).toFixed(1)}" font-size="11" text-anchor="end" fill="currentColor" opacity="0.72">${v}</text>
      `;
    })
    .join('');

  const bars = values
    .map((val, i) => {
      const cat = getAqiCategory(val);
      const barH = Math.max(6, (val / maxVal) * plotH);
      const x = padLeft + i * step + (step - barW) / 2;
      const y = padTop + plotH - barH;
      const hr = shortHour(times[i]);
      const showLabel = i % 3 === 0 || i === values.length - 1;
      const aria = `${hr}: US AQI ${val} (${cat.label})`;

      return `
        <g class="forecast-bar" tabindex="0" role="listitem" aria-label="${escapeHtml(aria)}" data-hour="${escapeHtml(hr)}" data-aqi="${val}" data-cat="${escapeHtml(cat.label)}">
          <title>${escapeHtml(aria)}</title>
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="4" fill="${cat.hex}" />
          ${showLabel ? `<text x="${(x + barW / 2).toFixed(1)}" y="${height - 8}" font-size="11" text-anchor="middle" fill="currentColor" opacity="0.8">${escapeHtml(hr)}</text>` : ''}
        </g>
      `;
    })
    .join('');

  containerEl.innerHTML = `
    <svg class="forecast-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="24-hour US AQI forecast bar chart">
      ${gridLines}
      <g role="list">${bars}</g>
    </svg>
  `;

  if (readoutEl && typeof containerEl.querySelectorAll === 'function') {
    containerEl.querySelectorAll('.forecast-bar').forEach(bar => {
      const updateReadout = () => {
        readoutEl.textContent = `${bar.dataset.hour} — Predicted US AQI: ${bar.dataset.aqi} (${bar.dataset.cat})`;
      };
      bar.addEventListener('mouseenter', updateReadout);
      bar.addEventListener('focus', updateReadout);
    });
  }
}
