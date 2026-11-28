const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/**
 * Determines whether a weather observation represents nighttime.
 * Prefers the OpenWeatherMap icon suffix ('n'), falling back to sunrise/sunset bounds.
 * @param {string | undefined} iconCode
 * @param {number | undefined} dt
 * @param {number | undefined} sunrise
 * @param {number | undefined} sunset
 * @returns {boolean}
 */
export function isNightObservation(iconCode, dt, sunrise, sunset) {
  if (typeof iconCode === 'string' && iconCode.length >= 3) {
    if (iconCode.endsWith('n')) return true;
    if (iconCode.endsWith('d')) return false;
  }
  if (Number.isFinite(dt) && Number.isFinite(sunrise) && Number.isFinite(sunset)) {
    return dt < sunrise || dt >= sunset;
  }
  return false;
}

/**
 * Maps an OpenWeatherMap condition ID and icon code to an ambient UI theme token.
 * @param {number | undefined} conditionId
 * @param {string | undefined} iconCode
 * @returns {'clear-day' | 'clear-night' | 'clouds-day' | 'clouds-night' | 'rain' | 'thunderstorm' | 'snow' | 'mist'}
 */
export function getWeatherTheme(conditionId, iconCode) {
  const id = Number(conditionId);
  const isNight = typeof iconCode === 'string' && iconCode.endsWith('n');

  if (id >= 200 && id < 300) return 'thunderstorm';
  if ((id >= 300 && id < 400) || (id >= 500 && id < 600)) return 'rain';
  if (id >= 600 && id < 700) return 'snow';
  if (id >= 700 && id < 800) return 'mist';
  if (id === 800) return isNight ? 'clear-night' : 'clear-day';
  if (id > 800 && id <= 804) return isNight ? 'clouds-night' : 'clouds-day';

  return isNight ? 'clear-night' : 'clear-day';
}

/**
 * Formats a Unix timestamp (seconds) in a city's local timezone using UTC projection
 * so the browser's own timezone never skews the target city's clock.
 * @param {number} unixSeconds
 * @param {number} timezoneOffsetSeconds
 * @param {Intl.DateTimeFormatOptions} [options]
 * @returns {string}
 */
export function formatCityLocalTime(unixSeconds, timezoneOffsetSeconds = 0, options = {}) {
  if (!Number.isFinite(unixSeconds)) return '--';
  const offset = Number.isFinite(timezoneOffsetSeconds) ? timezoneOffsetSeconds : 0;
  const shiftedDate = new Date((unixSeconds + offset) * 1000);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    ...options
  }).format(shiftedDate);
}

/**
 * Returns YYYY-MM-DD in the target city's local timezone.
 * @param {number} unixSeconds
 * @param {number} timezoneOffsetSeconds
 * @returns {string}
 */
export function getLocalDateKey(unixSeconds, timezoneOffsetSeconds = 0) {
  const offset = Number.isFinite(timezoneOffsetSeconds) ? timezoneOffsetSeconds : 0;
  const shifted = new Date((unixSeconds + offset) * 1000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns local hour (0..23) in the target city's timezone.
 * @param {number} unixSeconds
 * @param {number} timezoneOffsetSeconds
 * @returns {number}
 */
function getLocalHour(unixSeconds, timezoneOffsetSeconds = 0) {
  const offset = Number.isFinite(timezoneOffsetSeconds) ? timezoneOffsetSeconds : 0;
  return new Date((unixSeconds + offset) * 1000).getUTCHours();
}

/**
 * Aggregates OpenWeatherMap 3-hour forecast slots into 5 daily summary cards
 * aligned to the target city's local calendar dates.
 * @param {Array<object>} forecastList
 * @param {number} timezoneOffsetSeconds
 * @param {number} [referenceNowSeconds]
 * @returns {Array<object>}
 */
export function aggregateDailyForecast(forecastList = [], timezoneOffsetSeconds = 0, referenceNowSeconds) {
  if (!Array.isArray(forecastList) || forecastList.length === 0) return [];

  const todayKey = Number.isFinite(referenceNowSeconds)
    ? getLocalDateKey(referenceNowSeconds, timezoneOffsetSeconds)
    : getLocalDateKey(forecastList[0].dt, timezoneOffsetSeconds);

  const grouped = new Map();
  for (const item of forecastList) {
    if (!item || !Number.isFinite(item.dt) || !item.main) continue;
    const dateKey = getLocalDateKey(item.dt, timezoneOffsetSeconds);
    if (!grouped.has(dateKey)) {
      grouped.set(dateKey, []);
    }
    grouped.get(dateKey).push(item);
  }

  const allKeys = Array.from(grouped.keys()).sort();
  const futureKeys = allKeys.filter(key => key > todayKey);
  const selectedKeys = (futureKeys.length >= 5 ? futureKeys : allKeys).slice(0, 5);

  const rawDays = selectedKeys.map(dateKey => {
    const slots = grouped.get(dateKey);
    const tempsMin = slots.map(slot => slot.main.temp_min ?? slot.main.temp);
    const tempsMax = slots.map(slot => slot.main.temp_max ?? slot.main.temp);
    const minTemp = Math.min(...tempsMin);
    const maxTemp = Math.max(...tempsMax);

    // Choose representative slot closest to 12:00 local time for condition/icon
    const noonSlot = slots.reduce((best, candidate) => {
      const bestDist = Math.abs(getLocalHour(best.dt, timezoneOffsetSeconds) - 12);
      const candDist = Math.abs(getLocalHour(candidate.dt, timezoneOffsetSeconds) - 12);
      return candDist < bestDist ? candidate : best;
    }, slots[0]);

    const weather = noonSlot.weather?.[0] || {};
    const rawIcon = typeof weather.icon === 'string' ? weather.icon : '01d';
    const dayIcon = rawIcon.replace(/n$/, 'd');

    const maxPop = Math.round(
      Math.max(...slots.map(slot => (Number.isFinite(slot.pop) ? slot.pop : 0))) * 100
    );
    const avgHumidity = Math.round(
      slots.reduce((sum, slot) => sum + (slot.main.humidity ?? 0), 0) / slots.length
    );
    const maxWind = Math.max(...slots.map(slot => slot.wind?.speed ?? 0));

    return {
      dateKey,
      dt: noonSlot.dt,
      dayName: formatCityLocalTime(noonSlot.dt, timezoneOffsetSeconds, { weekday: 'short' }),
      dateLabel: formatCityLocalTime(noonSlot.dt, timezoneOffsetSeconds, { month: 'short', day: 'numeric' }),
      minTemp,
      maxTemp,
      conditionId: weather.id ?? 800,
      conditionMain: weather.main || 'Clear',
      description: weather.description || 'clear sky',
      iconCode: dayIcon,
      popPercent: maxPop,
      avgHumidity,
      maxWind
    };
  });

  if (rawDays.length === 0) return [];

  const overallMin = Math.min(...rawDays.map(d => d.minTemp));
  const overallMax = Math.max(...rawDays.map(d => d.maxTemp));
  const totalSpan = Math.max(overallMax - overallMin, 1);

  return rawDays.map(day => ({
    ...day,
    rangeStartPercent: Math.round(((day.minTemp - overallMin) / totalSpan) * 100),
    rangeWidthPercent: Math.max(12, Math.round(((day.maxTemp - day.minTemp) / totalSpan) * 100))
  }));
}

/**
 * Extracts upcoming 3-hour forecast intervals (default 8 slots = 24 hours).
 * @param {Array<object>} forecastList
 * @param {number} timezoneOffsetSeconds
 * @param {number} [limit]
 * @returns {Array<object>}
 */
export function extractHourlyForecast(forecastList = [], timezoneOffsetSeconds = 0, limit = 8) {
  if (!Array.isArray(forecastList)) return [];

  return forecastList.slice(0, limit).map(slot => {
    const weather = slot.weather?.[0] || {};
    return {
      dt: slot.dt,
      timeLabel: formatCityLocalTime(slot.dt, timezoneOffsetSeconds, {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      }),
      shortHourLabel: formatCityLocalTime(slot.dt, timezoneOffsetSeconds, {
        hour: 'numeric',
        hour12: true
      }),
      temp: slot.main?.temp ?? 0,
      feelsLike: slot.main?.feels_like ?? slot.main?.temp ?? 0,
      humidity: slot.main?.humidity ?? 0,
      windSpeed: slot.wind?.speed ?? 0,
      popPercent: Math.round((Number.isFinite(slot.pop) ? slot.pop : 0) * 100),
      conditionId: weather.id ?? 800,
      description: weather.description || 'clear sky',
      iconCode: weather.icon || '01d'
    };
  });
}

/**
 * Formats temperature value with unit symbol.
 * @param {number | undefined} value
 * @param {'metric' | 'imperial'} unit
 * @returns {string}
 */
export function formatTemperature(value, unit = 'metric') {
  if (!Number.isFinite(value)) return '--';
  const symbol = unit === 'imperial' ? '°F' : '°C';
  return `${Math.round(value)}${symbol}`;
}

/**
 * Formats wind speed consistently with OpenWeatherMap units.
 * @param {number | undefined} speed
 * @param {'metric' | 'imperial'} unit
 * @returns {{ primary: string, secondary: string }}
 */
export function formatWindSpeed(speed, unit = 'metric') {
  if (!Number.isFinite(speed)) return { primary: '--', secondary: '' };
  if (unit === 'imperial') {
    return {
      primary: `${speed.toFixed(1)} mph`,
      secondary: `${(speed * 1.60934).toFixed(0)} km/h`
    };
  }
  return {
    primary: `${speed.toFixed(1)} m/s`,
    secondary: `${(speed * 3.6).toFixed(0)} km/h`
  };
}

/**
 * Converts wind azimuth degrees into a cardinal compass label.
 * @param {number | undefined} deg
 * @returns {string}
 */
export function getWindDirectionLabel(deg) {
  if (!Number.isFinite(deg)) return 'N/A';
  const normalized = ((deg % 360) + 360) % 360;
  const index = Math.round(normalized / 45) % COMPASS_POINTS.length;
  return COMPASS_POINTS[index];
}

/**
 * Formats atmospheric visibility in kilometers (metric) or miles (imperial).
 * @param {number | undefined} meters
 * @param {'metric' | 'imperial'} unit
 * @returns {{ value: string, label: string }}
 */
export function formatVisibility(meters, unit = 'metric') {
  if (!Number.isFinite(meters)) return { value: '--', label: 'Unavailable' };
  const km = meters / 1000;
  const label = km >= 10 ? 'Crystal clear' : km >= 5 ? 'Good visibility' : km >= 2 ? 'Moderate haze' : 'Low visibility';
  if (unit === 'imperial') {
    return {
      value: `${(meters / 1609.34).toFixed(1)} mi`,
      label
    };
  }
  return {
    value: `${km.toFixed(1)} km`,
    label
  };
}

/**
 * Returns human-friendly barometric pressure assessment.
 * @param {number | undefined} hpa
 * @returns {string}
 */
export function getPressureInsight(hpa) {
  if (!Number.isFinite(hpa)) return 'Unavailable';
  if (hpa < 1005) return 'Low pressure system';
  if (hpa <= 1022) return 'Steady normal range';
  return 'High pressure ridge';
}

/**
 * Returns human-friendly relative humidity assessment.
 * @param {number | undefined} humidity
 * @returns {string}
 */
export function getHumidityInsight(humidity) {
  if (!Number.isFinite(humidity)) return 'Unavailable';
  if (humidity < 35) return 'Dry air';
  if (humidity <= 65) return 'Comfortable';
  return 'Humid air';
}

/**
 * Calculates daylight completion percentage between sunrise and sunset.
 * @param {number} nowUnix
 * @param {number} sunriseUnix
 * @param {number} sunsetUnix
 * @returns {{ percent: number, isDaylight: boolean }}
 */
export function getDaylightProgress(nowUnix, sunriseUnix, sunsetUnix) {
  if (!Number.isFinite(nowUnix) || !Number.isFinite(sunriseUnix) || !Number.isFinite(sunsetUnix) || sunsetUnix <= sunriseUnix) {
    return { percent: 0, isDaylight: false };
  }
  if (nowUnix <= sunriseUnix) return { percent: 0, isDaylight: false };
  if (nowUnix >= sunsetUnix) return { percent: 100, isDaylight: false };
  const percent = Math.round(((nowUnix - sunriseUnix) / (sunsetUnix - sunriseUnix)) * 100);
  return { percent, isDaylight: true };
}

/**
 * Capitalizes every word in a weather description string.
 * @param {string | undefined} text
 * @returns {string}
 */
export function titleCase(text) {
  if (typeof text !== 'string' || !text.trim()) return '';
  return text
    .trim()
    .split(/\s+/)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}
