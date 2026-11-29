/**
 * Escapes HTML special characters to prevent XSS in dynamic markup.
 * @param {unknown} str - Raw value to escape.
 * @returns {string} HTML-escaped string.
 */
export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

/**
 * Strips ASCII control characters, trims whitespace, and caps length to 80 characters.
 * @param {unknown} raw - Raw user search query.
 * @returns {string} Sanitized query string.
 */
export function sanitizeQuery(raw) {
  return Array.from(String(raw ?? ''))
    .filter(ch => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim()
    .slice(0, 80);
}

/**
 * Formats finite numeric telemetry safely with a fixed decimal count.
 * @param {unknown} value - Input reading.
 * @param {number} [decimals=1] - Decimal places.
 * @returns {string} Formatted numeric string.
 */
export function formatNumber(value, decimals = 1) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return '0';
  }
  return num.toFixed(decimals);
}
