import { getWeatherIconSvg } from './weather-icons.js';
import {
  aggregateDailyForecast,
  extractHourlyForecast,
  formatCityLocalTime,
  formatTemperature,
  formatVisibility,
  formatWindSpeed,
  getDaylightProgress,
  getHumidityInsight,
  getPressureInsight,
  getWeatherTheme,
  getWindDirectionLabel,
  isNightObservation,
  titleCase
} from './weather-utils.js';

const STORAGE_KEYS = Object.freeze({
  UNIT: 'skypulse_unit',
  RECENT: 'skypulse_recent_cities',
  LAST_LOCATION: 'skypulse_last_location'
});

const SESSION_KEY_STORAGE = 'skypulse_session_owm_key';
const DEFAULT_CITIES = ['Dhaka', 'London', 'Tokyo', 'New York'];
const MAX_RECENT = 6;
const OWM_DIRECT_BASE = 'https://api.openweathermap.org';

const state = {
  unit: localStorage.getItem(STORAGE_KEYS.UNIT) === 'imperial' ? 'imperial' : 'metric',
  mode: 'checking', // 'proxy' | 'session' | 'unconfigured'
  sessionKey: sessionStorage.getItem(SESSION_KEY_STORAGE) || '',
  recentCities: loadRecentCities(),
  activeLocation: null, // { q?, lat?, lon?, label? }
  lastAttempt: null,
  abortController: null,
  suggestController: null,
  suggestTimer: null,
  geoRequestId: 0
};

const els = {
  body: document.body,
  mainContent: document.getElementById('main-content'),
  unitButtons: Array.from(document.querySelectorAll('.unit-btn')),
  apiStatusBtn: document.getElementById('api-status-btn'),
  statusIndicator: document.getElementById('status-indicator'),
  statusLabel: document.getElementById('status-label'),
  setupDrawer: document.getElementById('setup-drawer'),
  setupDescription: document.getElementById('setup-description'),
  closeSetupBtn: document.getElementById('close-setup-btn'),
  sessionKeyForm: document.getElementById('session-key-form'),
  sessionKeyInput: document.getElementById('session-key-input'),
  clearSessionKeyBtn: document.getElementById('clear-session-key-btn'),
  searchForm: document.getElementById('search-form'),
  cityInput: document.getElementById('city-input'),
  searchBtn: document.getElementById('search-btn'),
  locateBtn: document.getElementById('locate-btn'),
  suggestionsList: document.getElementById('suggestions-list'),
  quickCitiesHeading: document.getElementById('quick-cities-heading'),
  cityChips: document.getElementById('city-chips'),
  clearRecentBtn: document.getElementById('clear-recent-btn'),
  errorBanner: document.getElementById('error-banner'),
  errorTitle: document.getElementById('error-title'),
  errorMessage: document.getElementById('error-message'),
  retryBtn: document.getElementById('retry-btn'),
  dismissErrorBtn: document.getElementById('dismiss-error-btn'),
  loadingOverlay: document.getElementById('loading-overlay'),
  loadingText: document.getElementById('loading-text'),
  welcomeState: document.getElementById('welcome-state'),
  welcomeIcon: document.getElementById('welcome-icon'),
  welcomeCopy: document.getElementById('welcome-copy'),
  sampleCityButtons: Array.from(document.querySelectorAll('[data-sample-city]')),
  dashboard: document.getElementById('weather-dashboard'),
  cityName: document.getElementById('city-name'),
  countryBadge: document.getElementById('country-badge'),
  dayNightPill: document.getElementById('day-night-pill'),
  localDatetime: document.getElementById('local-datetime'),
  coordsLabel: document.getElementById('coords-label'),
  currentIcon: document.getElementById('current-icon'),
  currentTemp: document.getElementById('current-temp'),
  conditionDesc: document.getElementById('condition-desc'),
  feelsLikePill: document.getElementById('feels-like-pill'),
  highLowPill: document.getElementById('high-low-pill'),
  humidityValue: document.getElementById('humidity-value'),
  humidityInsight: document.getElementById('humidity-insight'),
  humidityBar: document.getElementById('humidity-bar'),
  windSpeedValue: document.getElementById('wind-speed-value'),
  windDirLabel: document.getElementById('wind-dir-label'),
  windCompassArrow: document.getElementById('wind-compass-arrow'),
  windSecondary: document.getElementById('wind-secondary'),
  pressureValue: document.getElementById('pressure-value'),
  pressureInsight: document.getElementById('pressure-insight'),
  visibilityValue: document.getElementById('visibility-value'),
  visibilityInsight: document.getElementById('visibility-insight'),
  cloudsValue: document.getElementById('clouds-value'),
  cloudsBar: document.getElementById('clouds-bar'),
  sunriseTime: document.getElementById('sunrise-time'),
  sunsetTime: document.getElementById('sunset-time'),
  daylightStatus: document.getElementById('daylight-status'),
  daylightBar: document.getElementById('daylight-bar'),
  hourlyMeta: document.getElementById('hourly-meta'),
  hourlySparklineWrap: document.getElementById('hourly-sparkline-wrap'),
  hourlyStrip: document.getElementById('hourly-strip'),
  dailyGrid: document.getElementById('daily-grid'),
  lastUpdatedLabel: document.getElementById('last-updated-label')
};

class WeatherApiError extends Error {
  constructor(message, code = 'FETCH_ERROR', status = 500) {
    super(message);
    this.name = 'WeatherApiError';
    this.code = code;
    this.status = status;
  }
}

function loadRecentCities() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.RECENT);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item => item && typeof item.label === 'string' && typeof item.query === 'string').slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

function saveRecentCities(cities) {
  state.recentCities = cities.slice(0, MAX_RECENT);
  try {
    localStorage.setItem(STORAGE_KEYS.RECENT, JSON.stringify(state.recentCities));
  } catch {
    // Ignore storage quota restrictions
  }
  renderCityChips();
}

function addRecentCity(entry) {
  const normalizedLabel = entry.label.trim();
  const filtered = state.recentCities.filter(
    item => item.label.toLowerCase() !== normalizedLabel.toLowerCase()
  );
  saveRecentCities([{ ...entry, label: normalizedLabel }, ...filtered]);
}

function renderCityChips() {
  els.cityChips.replaceChildren();
  const hasRecent = state.recentCities.length > 0;
  els.quickCitiesHeading.textContent = hasRecent ? 'Recent:' : 'Explore:';
  els.clearRecentBtn.classList.toggle('hidden', !hasRecent);

  const items = hasRecent
    ? state.recentCities
    : DEFAULT_CITIES.map(city => ({ label: city, query: city }));

  for (const item of items) {
    const wrapper = document.createElement('div');
    wrapper.className = 'city-chip';
    wrapper.setAttribute('role', 'listitem');

    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'city-chip-select';
    selectBtn.textContent = item.label;
    selectBtn.addEventListener('click', () => {
      els.cityInput.value = item.label;
      closeSuggestions();
      if (Number.isFinite(item.lat) && Number.isFinite(item.lon)) {
        loadWeather({ lat: item.lat, lon: item.lon, label: item.label });
      } else {
        loadWeather({ q: item.query, label: item.label });
      }
    });
    wrapper.appendChild(selectBtn);

    if (hasRecent) {
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'city-chip-remove';
      removeBtn.setAttribute('aria-label', `Remove ${item.label} from recent searches`);
      removeBtn.textContent = '×';
      removeBtn.addEventListener('click', () => {
        saveRecentCities(state.recentCities.filter(c => c.label !== item.label));
      });
      wrapper.appendChild(removeBtn);
    }

    els.cityChips.appendChild(wrapper);
  }
}

function setSvgContent(container, svgMarkup) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgMarkup.trim(), 'image/svg+xml');
  const svgNode = doc.documentElement;
  if (svgNode && svgNode.nodeName.toLowerCase() === 'svg') {
    container.replaceChildren(document.importNode(svgNode, true));
  } else {
    container.replaceChildren();
  }
}

function updateUnitButtons() {
  for (const btn of els.unitButtons) {
    const active = btn.dataset.unit === state.unit;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
}

function setLoading(isLoading, message = 'Fetching live climate telemetry...') {
  els.loadingText.textContent = message;
  els.loadingOverlay.classList.toggle('hidden', !isLoading);
  els.mainContent.setAttribute('aria-busy', String(isLoading));
  els.searchBtn.disabled = isLoading;
  els.locateBtn.disabled = isLoading;
}

function showError(title, message, canRetry = true) {
  els.errorTitle.textContent = title;
  els.errorMessage.textContent = message;
  els.retryBtn.classList.toggle('hidden', !canRetry || !state.lastAttempt);
  els.errorBanner.classList.remove('hidden');
}

function hideError() {
  els.errorBanner.classList.add('hidden');
}

function toggleSetupDrawer(forceOpen) {
  const shouldOpen = typeof forceOpen === 'boolean'
    ? forceOpen
    : els.setupDrawer.classList.contains('hidden');
  els.setupDrawer.classList.toggle('hidden', !shouldOpen);
  els.apiStatusBtn.setAttribute('aria-expanded', String(shouldOpen));
}

function updateApiStatusUI() {
  els.statusIndicator.classList.remove('is-ready', 'is-warn');
  els.clearSessionKeyBtn.classList.toggle('hidden', !state.sessionKey);

  if (state.mode === 'proxy') {
    els.statusIndicator.classList.add('is-ready');
    els.statusLabel.textContent = 'Proxy Ready';
    els.setupDescription.textContent =
      'Server OpenWeatherMap proxy is active. Your API key stays secured in .env and never reaches browser JavaScript.';
  } else if (state.mode === 'session') {
    els.statusIndicator.classList.add('is-ready');
    els.statusLabel.textContent = 'Session Key';
    els.setupDescription.textContent =
      'Using a temporary key stored only in sessionStorage for this browser tab. For deployment, configure OPENWEATHER_API_KEY in .env.';
  } else {
    els.statusIndicator.classList.add('is-warn');
    els.statusLabel.textContent = 'API Setup';
    els.setupDescription.textContent =
      'OpenWeatherMap API key is not configured yet. Add OPENWEATHER_API_KEY to .env and start the Node server, or enter a temporary session key below.';
  }
}

async function detectApiMode() {
  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    if (response.ok) {
      const data = await response.json();
      if (data?.configured) {
        state.mode = 'proxy';
        updateApiStatusUI();
        return;
      }
    }
  } catch {
    // Running statically without Node server
  }

  state.mode = state.sessionKey ? 'session' : 'unconfigured';
  updateApiStatusUI();
}

function buildApiUrl(endpoint, params) {
  const useDirect = state.mode === 'session' && state.sessionKey;
  const url = useDirect
    ? new URL(endpoint, OWM_DIRECT_BASE)
    : new URL(endpoint.replace('/data/2.5/', '/api/').replace('/geo/1.0/direct', '/api/geocode'), window.location.origin);

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }

  if (useDirect) {
    url.searchParams.set('appid', state.sessionKey);
  }

  return url.toString();
}

async function fetchJsonEndpoint(endpoint, params, signal) {
  const url = buildApiUrl(endpoint, params);
  let response;

  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new WeatherApiError(
      'Network error while reaching weather telemetry service. Check your connection and ensure the server is running.',
      'NETWORK_ERROR',
      0
    );
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const message =
      payload?.message ||
      (response.status === 404
        ? 'City not found. Check spelling or try adding a country code (e.g., "Dhaka, BD").'
        : response.status === 401
          ? 'OpenWeatherMap rejected the API key. Verify your key is valid and activated.'
          : 'Unable to fetch weather data right now.');
    throw new WeatherApiError(message, payload?.error || `HTTP_${response.status}`, response.status);
  }

  return payload;
}

async function loadWeather(location, loadingMessage, fromGeolocation = false) {
  if (!fromGeolocation) {
    state.geoRequestId += 1;
  }

  if (state.mode === 'unconfigured') {
    toggleSetupDrawer(true);
    showError(
      'OpenWeatherMap API key required',
      'Configure OPENWEATHER_API_KEY in .env (recommended) or enter a temporary session key in the setup panel above.',
      false
    );
    return;
  }

  state.lastAttempt = location;
  hideError();

  if (state.abortController) {
    state.abortController.abort();
  }
  const controller = new AbortController();
  state.abortController = controller;

  const queryParams = Number.isFinite(location.lat) && Number.isFinite(location.lon)
    ? { lat: location.lat, lon: location.lon, units: state.unit }
    : { q: location.q, units: state.unit };

  setLoading(true, loadingMessage || `Loading live weather for ${location.label || location.q || 'your location'}...`);

  try {
    const [currentData, forecastData] = await Promise.all([
      fetchJsonEndpoint('/data/2.5/weather', queryParams, controller.signal),
      fetchJsonEndpoint('/data/2.5/forecast', queryParams, controller.signal)
    ]);

    if (controller.signal.aborted) return;

    state.activeLocation = {
      q: `${currentData.name}${currentData.sys?.country ? `, ${currentData.sys.country}` : ''}`,
      lat: currentData.coord?.lat,
      lon: currentData.coord?.lon,
      label: `${currentData.name}${currentData.sys?.country ? `, ${currentData.sys.country}` : ''}`
    };

    try {
      localStorage.setItem(STORAGE_KEYS.LAST_LOCATION, JSON.stringify(state.activeLocation));
    } catch {
      // Ignore storage errors
    }

    addRecentCity(state.activeLocation);
    renderWeatherDashboard(currentData, forecastData);
  } catch (err) {
    if (err?.name === 'AbortError') return;

    const title = err.status === 404
      ? 'City not found'
      : err.status === 401 || err.code === 'API_KEY_MISSING'
        ? 'API configuration issue'
        : 'Weather request failed';

    if (err.code === 'API_KEY_MISSING' || err.status === 503) {
      state.mode = state.sessionKey ? 'session' : 'unconfigured';
      updateApiStatusUI();
      toggleSetupDrawer(true);
    }

    showError(title, err.message || 'An unexpected error occurred while fetching weather telemetry.');
  } finally {
    if (state.abortController === controller) {
      setLoading(false);
    }
  }
}

function renderWeatherDashboard(current, forecast) {
  const weatherInfo = current.weather?.[0] || {};
  const tzOffset = current.timezone ?? forecast?.city?.timezone ?? 0;
  const conditionId = weatherInfo.id;
  const iconCode = weatherInfo.icon;
  const isNight = isNightObservation(iconCode, current.dt, current.sys?.sunrise, current.sys?.sunset);
  const theme = getWeatherTheme(conditionId, iconCode);

  els.body.dataset.weather = theme;
  els.welcomeState.classList.add('hidden');
  els.dashboard.classList.remove('hidden');

  // Location & current hero reading
  els.cityName.textContent = current.name || 'Unknown Location';
  els.countryBadge.textContent = current.sys?.country || 'GLOBAL';
  els.dayNightPill.textContent = isNight ? 'Nighttime' : 'Daytime';

  els.localDatetime.textContent = `${formatCityLocalTime(current.dt, tzOffset, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  })} local time`;

  const lat = Number.isFinite(current.coord?.lat) ? current.coord.lat.toFixed(2) : '--';
  const lon = Number.isFinite(current.coord?.lon) ? current.coord.lon.toFixed(2) : '--';
  els.coordsLabel.textContent = `Coordinates: ${lat}°, ${lon}°`;

  setSvgContent(els.currentIcon, getWeatherIconSvg(conditionId, iconCode));
  els.currentTemp.textContent = formatTemperature(current.main?.temp, state.unit);
  els.conditionDesc.textContent = titleCase(weatherInfo.description || weatherInfo.main || 'Clear');
  els.feelsLikePill.textContent = `Feels like ${formatTemperature(current.main?.feels_like, state.unit)}`;
  els.highLowPill.textContent = `H ${formatTemperature(current.main?.temp_max, state.unit)} · L ${formatTemperature(current.main?.temp_min, state.unit)}`;

  // 6-card telemetry grid
  const humidity = current.main?.humidity;
  els.humidityValue.textContent = Number.isFinite(humidity) ? `${humidity}%` : '--%';
  els.humidityInsight.textContent = getHumidityInsight(humidity);
  els.humidityBar.style.width = Number.isFinite(humidity) ? `${Math.min(Math.max(humidity, 0), 100)}%` : '0%';

  const windFormatted = formatWindSpeed(current.wind?.speed, state.unit);
  const windDeg = current.wind?.deg;
  els.windSpeedValue.textContent = windFormatted.primary;
  els.windSecondary.textContent = windFormatted.secondary ? `≈ ${windFormatted.secondary}` : 'Calm air';
  els.windDirLabel.textContent = getWindDirectionLabel(windDeg);
  if (Number.isFinite(windDeg)) {
    els.windCompassArrow.style.transform = `rotate(${Math.round(windDeg)}deg)`;
    els.windCompassArrow.title = `Wind azimuth ${Math.round(windDeg)}° (${getWindDirectionLabel(windDeg)})`;
  } else {
    els.windCompassArrow.style.transform = 'rotate(0deg)';
  }

  const pressure = current.main?.pressure;
  els.pressureValue.textContent = Number.isFinite(pressure) ? `${pressure} hPa` : '-- hPa';
  els.pressureInsight.textContent = getPressureInsight(pressure);

  const visibility = formatVisibility(current.visibility, state.unit);
  els.visibilityValue.textContent = visibility.value;
  els.visibilityInsight.textContent = visibility.label;

  const clouds = current.clouds?.all;
  els.cloudsValue.textContent = Number.isFinite(clouds) ? `${clouds}%` : '--%';
  els.cloudsBar.style.width = Number.isFinite(clouds) ? `${Math.min(Math.max(clouds, 0), 100)}%` : '0%';

  const sunrise = current.sys?.sunrise;
  const sunset = current.sys?.sunset;
  els.sunriseTime.textContent = Number.isFinite(sunrise)
    ? formatCityLocalTime(sunrise, tzOffset, { hour: 'numeric', minute: '2-digit', hour12: true })
    : '--';
  els.sunsetTime.textContent = Number.isFinite(sunset)
    ? formatCityLocalTime(sunset, tzOffset, { hour: 'numeric', minute: '2-digit', hour12: true })
    : '--';

  const daylight = getDaylightProgress(current.dt, sunrise, sunset);
  els.daylightStatus.textContent = daylight.isDaylight
    ? `${daylight.percent}% elapsed`
    : daylight.percent === 100
      ? 'After sunset'
      : 'Before sunrise';
  els.daylightBar.style.width = `${daylight.percent}%`;

  // Hourly 24h strip & SVG sparkline
  const hourlyItems = extractHourlyForecast(forecast?.list, tzOffset, 8);
  renderHourlyForecast(hourlyItems);

  // 5-day aggregated forecast cards
  const dailyItems = aggregateDailyForecast(forecast?.list, tzOffset, current.dt);
  renderDailyForecast(dailyItems);

  els.lastUpdatedLabel.textContent = `Updated ${new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit'
  }).format(new Date())}`;
}

function renderHourlyForecast(hourlyItems) {
  els.hourlyStrip.replaceChildren();
  els.hourlySparklineWrap.replaceChildren();

  if (hourlyItems.length === 0) {
    els.hourlyMeta.textContent = 'Hourly steps unavailable';
    return;
  }

  els.hourlyMeta.textContent = `${hourlyItems.length} intervals (${hourlyItems.length * 3}h outlook)`;

  // Build SVG sparkline safely using SVG namespace
  const svgNs = 'http://www.w3.org/2000/svg';
  const width = 640;
  const height = 64;
  const padX = 24;
  const padY = 14;
  const temps = hourlyItems.map(item => item.temp);
  const minT = Math.min(...temps);
  const maxT = Math.max(...temps);
  const span = Math.max(maxT - minT, 1);

  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'sparkline-svg');

  const points = hourlyItems.map((item, idx) => {
    const x = hourlyItems.length === 1
      ? width / 2
      : padX + (idx / (hourlyItems.length - 1)) * (width - padX * 2);
    const y = height - padY - ((item.temp - minT) / span) * (height - padY * 2);
    return { x, y, temp: item.temp };
  });

  const areaPath = document.createElementNS(svgNs, 'path');
  const lineCmds = points.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ');
  const areaD = `${lineCmds} L ${points[points.length - 1].x.toFixed(1)} ${height} L ${points[0].x.toFixed(1)} ${height} Z`;
  areaPath.setAttribute('d', areaD);
  areaPath.setAttribute('fill', 'rgba(56, 189, 248, 0.16)');
  svg.appendChild(areaPath);

  const polyline = document.createElementNS(svgNs, 'polyline');
  polyline.setAttribute('fill', 'none');
  polyline.setAttribute('stroke', '#38bdf8');
  polyline.setAttribute('stroke-width', '2.5');
  polyline.setAttribute('stroke-linecap', 'round');
  polyline.setAttribute('stroke-linejoin', 'round');
  polyline.setAttribute('points', points.map(pt => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' '));
  svg.appendChild(polyline);

  for (const pt of points) {
    const dot = document.createElementNS(svgNs, 'circle');
    dot.setAttribute('cx', pt.x.toFixed(1));
    dot.setAttribute('cy', pt.y.toFixed(1));
    dot.setAttribute('r', '3.5');
    dot.setAttribute('fill', '#fbbf24');
    svg.appendChild(dot);
  }

  els.hourlySparklineWrap.appendChild(svg);

  hourlyItems.map(item => {
    const card = document.createElement('article');
    card.className = 'hourly-card';
    card.setAttribute('role', 'listitem');

    const timeEl = document.createElement('span');
    timeEl.className = 'hourly-time';
    timeEl.textContent = item.shortHourLabel;

    const iconWrap = document.createElement('div');
    iconWrap.className = 'hourly-icon';
    setSvgContent(iconWrap, getWeatherIconSvg(item.conditionId, item.iconCode));

    const tempEl = document.createElement('strong');
    tempEl.className = 'hourly-temp';
    tempEl.textContent = formatTemperature(item.temp, state.unit);

    const popEl = document.createElement('span');
    popEl.className = 'hourly-pop';
    popEl.textContent = `💧 ${item.popPercent}%`;

    card.append(timeEl, iconWrap, tempEl, popEl);
    els.hourlyStrip.appendChild(card);
    return card;
  });
}

function renderDailyForecast(dailyItems) {
  els.dailyGrid.replaceChildren();

  dailyItems.map(day => {
    const card = document.createElement('article');
    card.className = 'daily-card';
    card.setAttribute('role', 'listitem');

    const head = document.createElement('div');
    head.className = 'daily-head';
    const dayNameEl = document.createElement('strong');
    dayNameEl.textContent = day.dayName;
    const dateLabelEl = document.createElement('span');
    dateLabelEl.textContent = day.dateLabel;
    head.append(dayNameEl, dateLabelEl);

    const visual = document.createElement('div');
    visual.className = 'daily-visual';
    const iconWrap = document.createElement('div');
    iconWrap.className = 'daily-icon';
    setSvgContent(iconWrap, getWeatherIconSvg(day.conditionId, day.iconCode));
    const descEl = document.createElement('p');
    descEl.className = 'daily-cond';
    descEl.textContent = day.description;
    visual.append(iconWrap, descEl);

    const rangeRow = document.createElement('div');
    rangeRow.className = 'daily-range-row';
    const lowEl = document.createElement('span');
    lowEl.className = 'daily-low';
    lowEl.textContent = formatTemperature(day.minTemp, state.unit);

    const track = document.createElement('div');
    track.className = 'daily-range-track';
    track.setAttribute('aria-hidden', 'true');
    const bar = document.createElement('span');
    bar.className = 'daily-range-bar';
    bar.style.left = `${day.rangeStartPercent}%`;
    bar.style.width = `${day.rangeWidthPercent}%`;
    track.appendChild(bar);

    const highEl = document.createElement('span');
    highEl.className = 'daily-high';
    highEl.textContent = formatTemperature(day.maxTemp, state.unit);
    rangeRow.append(lowEl, track, highEl);

    const stats = document.createElement('div');
    stats.className = 'daily-stats';
    const popEl = document.createElement('span');
    popEl.textContent = `💧 ${day.popPercent}% precip`;
    const humEl = document.createElement('span');
    humEl.textContent = `RH ${day.avgHumidity}%`;
    stats.append(popEl, humEl);

    card.append(head, visual, rangeRow, stats);
    els.dailyGrid.appendChild(card);
    return card;
  });
}

function closeSuggestions(cancelPending = false) {
  if (cancelPending) {
    clearTimeout(state.suggestTimer);
    if (state.suggestController) {
      state.suggestController.abort();
      state.suggestController = null;
    }
  }
  els.suggestionsList.classList.add('hidden');
  els.suggestionsList.replaceChildren();
  els.cityInput.setAttribute('aria-expanded', 'false');
}

async function fetchSuggestions(query) {
  if (state.mode === 'unconfigured' || query.length < 2) {
    closeSuggestions();
    return;
  }

  if (state.suggestController) {
    state.suggestController.abort();
  }
  const controller = new AbortController();
  state.suggestController = controller;

  try {
    const matches = await fetchJsonEndpoint('/geo/1.0/direct', { q: query, limit: 5 }, controller.signal);
    if (controller.signal.aborted || !Array.isArray(matches) || matches.length === 0) {
      if (!controller.signal.aborted) closeSuggestions();
      return;
    }

    els.suggestionsList.replaceChildren();
    for (const item of matches) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'suggestion-item';
      btn.setAttribute('role', 'option');

      const placeParts = [item.name, item.state, item.country].filter(Boolean);
      const label = placeParts.join(', ');

      const nameSpan = document.createElement('span');
      nameSpan.textContent = label;
      const metaSpan = document.createElement('span');
      metaSpan.className = 'suggestion-meta';
      metaSpan.textContent = `${item.lat.toFixed(2)}, ${item.lon.toFixed(2)}`;

      btn.append(nameSpan, metaSpan);
      btn.addEventListener('click', () => {
        els.cityInput.value = label;
        closeSuggestions();
        loadWeather({ lat: item.lat, lon: item.lon, label: `${item.name}, ${item.country || ''}`.replace(/,\s*$/, '') });
      });

      li.appendChild(btn);
      els.suggestionsList.appendChild(li);
    }

    els.suggestionsList.classList.remove('hidden');
    els.cityInput.setAttribute('aria-expanded', 'true');
  } catch {
    closeSuggestions();
  }
}

function handleSearchSubmit(event) {
  event.preventDefault();
  closeSuggestions(true);

  const city = els.cityInput.value.trim();
  if (!city) {
    showError('City name required', 'Please enter a city name such as "Dhaka", "London", or "Tokyo".', false);
    els.cityInput.focus();
    return;
  }

  loadWeather({ q: city, label: city });
}

function handleLocateMe() {
  closeSuggestions(true);
  if (!('geolocation' in navigator)) {
    showError('Geolocation unavailable', 'Your browser does not support device location lookup.', false);
    return;
  }

  const requestId = ++state.geoRequestId;
  setLoading(true, 'Requesting your current location coordinates...');
  hideError();

  navigator.geolocation.getCurrentPosition(
    pos => {
      if (requestId !== state.geoRequestId) return;
      loadWeather(
        {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          label: 'Current Location'
        },
        'Loading weather for your current location...',
        true
      );
    },
    err => {
      if (requestId !== state.geoRequestId) return;
      setLoading(false);
      const messages = {
        1: 'Location permission was denied. Search a city manually or enable location access in browser settings.',
        2: 'Location information is currently unavailable from your device.',
        3: 'Location request timed out. Please try again or search a city by name.'
      };
      showError('Location unavailable', messages[err.code] || 'Could not determine your location.', false);
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
  );
}

function bindEvents() {
  els.searchForm.addEventListener('submit', handleSearchSubmit);
  els.locateBtn.addEventListener('click', handleLocateMe);

  els.cityInput.addEventListener('input', () => {
    clearTimeout(state.suggestTimer);
    const val = els.cityInput.value.trim();
    if (val.length < 2) {
      closeSuggestions(true);
      return;
    }
    state.suggestTimer = setTimeout(() => fetchSuggestions(val), 320);
  });

  els.cityInput.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeSuggestions(true);
      return;
    }
    if (event.key === 'ArrowDown' && !els.suggestionsList.classList.contains('hidden')) {
      const firstOption = els.suggestionsList.querySelector('.suggestion-item');
      if (firstOption) {
        event.preventDefault();
        firstOption.focus();
      }
    }
  });

  els.suggestionsList.addEventListener('keydown', event => {
    const options = Array.from(els.suggestionsList.querySelectorAll('.suggestion-item'));
    const idx = options.indexOf(document.activeElement);
    if (event.key === 'Escape') {
      closeSuggestions(true);
      els.cityInput.focus();
    } else if (event.key === 'ArrowDown' && options.length > 0) {
      event.preventDefault();
      options[(idx + 1) % options.length].focus();
    } else if (event.key === 'ArrowUp' && options.length > 0) {
      event.preventDefault();
      if (idx <= 0) els.cityInput.focus();
      else options[idx - 1].focus();
    }
  });

  document.addEventListener('click', event => {
    if (!els.searchForm.contains(event.target)) {
      closeSuggestions();
    }
  });

  for (const btn of els.unitButtons) {
    btn.addEventListener('click', () => {
      const chosen = btn.dataset.unit;
      if (chosen !== 'metric' && chosen !== 'imperial') return;
      if (chosen === state.unit) return;
      state.unit = chosen;
      try {
        localStorage.setItem(STORAGE_KEYS.UNIT, chosen);
      } catch {
        // Ignore storage errors
      }
      updateUnitButtons();
      if (state.activeLocation) {
        loadWeather(state.activeLocation, `Switching units to ${chosen === 'imperial' ? '°F' : '°C'}...`);
      }
    });
  }

  for (const btn of els.sampleCityButtons) {
    btn.addEventListener('click', () => {
      const city = btn.dataset.sampleCity;
      if (!city) return;
      els.cityInput.value = city;
      loadWeather({ q: city, label: city });
    });
  }

  els.clearRecentBtn.addEventListener('click', () => {
    saveRecentCities([]);
    try {
      localStorage.removeItem(STORAGE_KEYS.LAST_LOCATION);
    } catch {
      // Ignore storage errors
    }
  });

  els.apiStatusBtn.addEventListener('click', () => toggleSetupDrawer());
  els.closeSetupBtn.addEventListener('click', () => toggleSetupDrawer(false));

  els.sessionKeyForm.addEventListener('submit', async event => {
    event.preventDefault();
    const entered = els.sessionKeyInput.value.trim();
    if (!entered) {
      showError('Missing API key', 'Enter an OpenWeatherMap API key or configure OPENWEATHER_API_KEY in .env.', false);
      return;
    }
    state.sessionKey = entered;
    sessionStorage.setItem(SESSION_KEY_STORAGE, entered);
    state.mode = 'session';
    els.sessionKeyInput.value = '';
    updateApiStatusUI();
    toggleSetupDrawer(false);
    hideError();

    if (state.lastAttempt) {
      loadWeather(state.lastAttempt);
    } else {
      loadWeather({ q: 'Dhaka', label: 'Dhaka' });
    }
  });

  els.clearSessionKeyBtn.addEventListener('click', async () => {
    state.sessionKey = '';
    sessionStorage.removeItem(SESSION_KEY_STORAGE);
    await detectApiMode();
  });

  els.retryBtn.addEventListener('click', () => {
    if (state.lastAttempt) {
      loadWeather(state.lastAttempt);
    }
  });

  els.dismissErrorBtn.addEventListener('click', hideError);
}

async function init() {
  setSvgContent(els.welcomeIcon, getWeatherIconSvg(800, '01d'));
  updateUnitButtons();
  renderCityChips();
  bindEvents();

  await detectApiMode();

  if (state.mode !== 'unconfigured') {
    let initialLocation = null;
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.LAST_LOCATION);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && (parsed.q || (Number.isFinite(parsed.lat) && Number.isFinite(parsed.lon)))) {
          initialLocation = parsed;
        }
      }
    } catch {
      initialLocation = null;
    }

    if (initialLocation) {
      els.cityInput.value = initialLocation.label || initialLocation.q || '';
      await loadWeather(initialLocation);
    }
  } else {
    els.welcomeCopy.textContent =
      'Add your OpenWeatherMap API key in .env and start the server (or click "API Setup" above to preview with a temporary session key).';
  }
}

init();
