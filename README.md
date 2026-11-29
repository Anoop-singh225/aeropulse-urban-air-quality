# AeroPulse — Urban Air Quality Assistant

**Real-time hyperlocal air quality telemetry, WHO guideline analysis, 24-hour clean-air window planning, WCAG 2.1 AA accessibility, and grounded Google Gemini AI health guidance.**

Built for **Challenge 6 — Urban Air Quality Assistant**.

---

## Key Capabilities

- **Live Telemetry & City Search:** Real-time US EPA AQI, European AQI, PM2.5, PM10, NO₂, O₃, SO₂, CO, UV Index, and Dust via Open-Meteo Air Quality & Geocoding APIs, with 7 Indian urban metro presets and GPS geolocation support.
- **WHO 24h Safe-Limit Benchmarks:** Compares every pollutant against WHO 24-hour limits (`PM2.5 <= 15 µg/m³`, `PM10 <= 45 µg/m³`, `NO₂ <= 25 µg/m³`, `O₃ <= 100 µg/m³`, `SO₂ <= 40 µg/m³`, `CO <= 4000 µg/m³`) and highlights the dominant pollutant driving risk.
- **24-Hour Forecast & Clean-Air Window Finder:** Interactive accessible `<svg>` forecast chart with automatic **Best 3-Hour Outdoor Window** and **Peak Pollution Window** recommendations.
- **Personalized Health & Commute Advisory:** Tailored risk escalation and actionable mask/exercise/ventilation checklists across 6 profiles (`General`, `Child`, `Senior`, `Asthma`, `Outdoor Athlete`, `Pregnant`).
- **Gen-AI Urban Air Assistant (`POST /api/air-assistant`):** Serverless Netlify Function using `@google/genai` (auto-wired to Netlify AI Gateway Gemini credentials in production) with rate limiting, strict input validation, and deterministic telemetry-grounded fallback.
- **Security & Accessibility (WCAG 2.1 AA):** Strict CSP, HSTS, `X-Frame-Options: DENY`, XSS escaping, skip link, semantic landmarks, `aria-live` announcements, Light / Dark / High-Contrast themes, and `prefers-reduced-motion` support.

---

## Architecture

```mermaid
flowchart LR
    U["Web Browser (Desktop & Mobile)"] -->|"HTTPS + Strict CSP"| CDN["Netlify Global CDN (dist/)"]
    U -->|"Live Telemetry & Search"| OM["Open-Meteo Air Quality & Geocoding APIs"]
    U -->|"POST /api/air-assistant"| FN["Netlify Function (air-assistant.mjs)"]
    FN -->|"Rate-Limited Grounded Prompt"| AI["Google Gemini (@google/genai / AI Gateway)"]
    FN -.->|"Offline / Unconfigured Fallback"| FB["Deterministic Telemetry Advisory Engine"]
```

---

## Local Development & Verification

```bash
npm install
npm run build
npm test
npm run dev
```

Open `http://127.0.0.1:4600` to test both the dashboard and the live `/api/air-assistant` serverless route locally.
