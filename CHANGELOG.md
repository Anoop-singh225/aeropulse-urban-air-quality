# Changelog

## v1.1.0 — Modular Architecture, ESLint, ARIA Combobox & Security Hardening
- Refactored UI orchestration into modular single-responsibility controllers (`src/ui/renderers.js`, `src/ui/citySearch.js`, `src/ui/aiPanel.js`).
- Added ESLint v9 flat config (`eslint.config.mjs`), `jsconfig.json`, complete JSDoc contracts, and zero empty `catch` blocks across codebase.
- Upgraded city search into an accessible ARIA combobox (`role="combobox"`, `aria-expanded`, `aria-controls`, `ArrowUp`/`ArrowDown`/`Enter`/`Escape` keyboard support).
- Hardened `/api/air-assistant` serverless function with `415 Unsupported Media Type` check, `16 KB` payload cap (`413`), strict profile allowlist, numeric telemetry bounds clamping, and structured fallback logging.
- Added comprehensive mocked-fetch, sanitizer, and SVG chart unit tests plus coverage reporting (`npm run test:coverage`) and CI lint gate.

## v1.0.0 — Initial Release
- Launched AeroPulse Urban Air Quality Assistant on Netlify with live Open-Meteo telemetry, WHO 24h benchmarks, 24-hour clean-air window finder, 6 health risk profiles, multi-city comparison, and Google Gemini 2.5 Flash advisory.
