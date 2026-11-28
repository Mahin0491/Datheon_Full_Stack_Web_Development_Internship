# SkyPulse — Weather Forecast & Climate Telemetry App

**DATHEON Full Stack Web Development Internship · Task 3**

A responsive, real-time weather dashboard and 5-day forecast application built with semantic HTML5, modern CSS3, ES6+ JavaScript, and a zero-dependency Node.js / Vercel serverless proxy for the **OpenWeatherMap API**.

**Live Demo:** [https://mahin-weather-app.vercel.app/](https://mahin-weather-app.vercel.app/)

---

## Features

- **Global City Search & Autocomplete:** Debounced geocoding suggestions with keyboard navigation (`ArrowUp`, `ArrowDown`, `Enter`, `Escape`) and instant selection.
- **Current Location Lookup:** Fetch live telemetry for your device coordinates via the browser Geolocation API with stale-callback protection.
- **Live Climate Telemetry:**
  - Current temperature, "Feels like", daily high/low, and instant `°C` / `°F` switching
  - Target city local date & time calculated from OpenWeatherMap's `timezone` offset
  - Custom inline SVG weather icons mapped to OpenWeatherMap condition codes (day and night)
  - Humidity, Wind Speed & Compass Direction, Atmospheric Pressure, Visibility, Cloud Cover, and Sunrise/Sunset daylight progress
- **24-Hour & 5-Day Forecasts:**
  - 3-hour interval trajectory for the next 24 hours with an inline SVG temperature sparkline
  - 5-day temperature forecast aggregated by the target city's local calendar dates using `.map()`, showing precipitation probability, humidity, and min/max range bars
- **Dynamic Atmospheric UI:** Background gradients and ambient lighting adapt automatically to live weather conditions and day/night state while maintaining high text contrast.
- **Resilient State & Error Handling:** Loading spinner, `AbortController` cancellation for rapid searches, and user-friendly messages for empty queries, unknown cities (`404`), invalid/missing API keys (`401`/`503`), rate limits (`429`), geolocation denial, and network failures.
- **Recent Searches Persistence:** Saves up to 6 recent locations in `localStorage` with one-click reload and removal.

---

## Technologies Used

- **Frontend:** Semantic HTML5, CSS3 (Grid, Flexbox, Custom Properties, Glassmorphism), Vanilla ES6+ JavaScript Modules, Inline SVG Graphics
- **Backend / Serverless Proxy:** Node.js 20+ (`node:http`, `node:fs`, `node:path`, native `fetch`) + Vercel Node Serverless Functions (`api/*.js`) with zero external runtime dependencies
- **API:** [OpenWeatherMap API](https://openweathermap.org/api) (`/data/2.5/weather`, `/data/2.5/forecast`, `/geo/1.0/direct`)
- **Testing:** Built-in `node:test` runner (`npm test`)

---

## Security & Secret Management

- **Never commit secrets:** `.env`, `.env.local`, and `*.env` files are ignored in [.gitignore](.gitignore).
- **Server-side API key injection:** Browser requests call `/api/weather`, `/api/forecast`, and `/api/geocode`. Both [local-server.js](local-server.js) and [api/*.js](api/) inject `OPENWEATHER_API_KEY` strictly on the server side so secrets never reach client bundles or browser DevTools.
- **Static isolation & headers:** [local-server.js](local-server.js) serves static files exclusively from `public/`, blocks dotfiles and path traversal (`403`), and applies `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, and `Referrer-Policy` headers (mirrored in [vercel.json](vercel.json)).

---

## API Architecture

| Endpoint | Query Parameters | Upstream OpenWeatherMap Route | Purpose |
|---|---|---|---|
| `GET /api/health` | — | — | Returns `{ ok, configured, provider, mode }` without exposing any key |
| `GET /api/weather` | `q` or `lat`+`lon`, `units` (`metric` \| `imperial`) | `/data/2.5/weather` | Current weather telemetry |
| `GET /api/forecast` | `q` or `lat`+`lon`, `units` (`metric` \| `imperial`) | `/data/2.5/forecast` | 5-day / 3-hour forecast intervals |
| `GET /api/geocode` | `q`, `limit` (`1..5`) | `/geo/1.0/direct` | City autocomplete & disambiguation |

---

## Project Structure

```text
Task-3-Weather-App/
├── .env.example              # Safe environment variable template
├── .gitignore                # Excludes .env files, dependencies, and logs
├── package.json              # Node.js scripts (start, dev, test)
├── vercel.json               # Static public/, serverless api/, and security headers
├── local-server.js           # Local Node.js server & OpenWeatherMap API proxy
├── api/
│   ├── _lib/
│   │   ├── env.js            # Zero-dependency .env loader and key validation
│   │   └── openweather.js    # Input validation, upstream fetch, error normalization
│   ├── forecast.js           # GET /api/forecast serverless handler
│   ├── geocode.js            # GET /api/geocode serverless handler
│   ├── health.js             # GET /api/health configuration check
│   └── weather.js            # GET /api/weather serverless handler
├── public/
│   ├── index.html            # Semantic accessible markup
│   ├── css/
│   │   └── styles.css        # Mobile-first responsive CSS & dynamic weather themes
│   └── js/
│       ├── app.js            # State, async fetch orchestration, DOM rendering
│       ├── weather-icons.js  # Custom inline SVG weather icon set
│       └── weather-utils.js  # Pure forecast aggregation & telemetry helpers
├── tests/
│   ├── server.test.js        # Proxy, serverless handler, header & path guard tests
│   └── weather-utils.test.js # Unit tests for timezone, forecast & formatting utils
└── README.md
```

---

## Installation & Local Development

### Prerequisites
- **Node.js 20+** (zero third-party `npm install` packages required)
- A free API key from [OpenWeatherMap](https://openweathermap.org/api)

### Setup & Run
1. Enter the project directory:
   ```bash
   cd Task-3-Weather-App
   ```
2. Create your local environment file from the template:
   ```bash
   cp .env.example .env
   ```
   *(PowerShell: `Copy-Item .env.example .env`)*
3. Add your API key inside `.env`:
   ```env
   OPENWEATHER_API_KEY=your_actual_openweathermap_api_key
   PORT=3000
   ```
4. Start the server (or run with file watching during development):
   ```bash
   npm start
   # or auto-reload on edits:
   npm run dev
   ```
5. Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Testing

Run the automated unit, server proxy, and Vercel serverless handler tests:

```bash
npm test
```

---

## Vercel Deployment

1. Import the project repository (or set Root Directory to `Task-3-Weather-App` if deploying from a monorepo) in Vercel.
2. In Vercel Project Settings -> **Environment Variables**, add:
   - Name: `OPENWEATHER_API_KEY`
   - Value: your OpenWeatherMap API key
3. Leave Build Command empty (`vercel.json` sets `"framework": null` and `"outputDirectory": "public"`).
4. Vercel will serve `public/` over CDN, deploy `api/*.js` as Node serverless functions (`/api/health`, `/api/weather`, `/api/forecast`, `/api/geocode`), and apply security headers from `vercel.json`.

---

## Live Demo

- **Production URL:** [https://mahin-weather-app.vercel.app/](https://mahin-weather-app.vercel.app/)
