import assert from 'node:assert/strict';
import test from 'node:test';
import {
  aggregateDailyForecast,
  extractHourlyForecast,
  formatCityLocalTime,
  formatTemperature,
  formatVisibility,
  formatWindSpeed,
  getDaylightProgress,
  getHumidityInsight,
  getLocalDateKey,
  getPressureInsight,
  getWeatherTheme,
  getWindDirectionLabel,
  isNightObservation,
  titleCase
} from '../public/js/weather-utils.js';

test('getWeatherTheme maps OpenWeatherMap condition IDs and day/night accurately', () => {
  assert.equal(getWeatherTheme(800, '01d'), 'clear-day');
  assert.equal(getWeatherTheme(800, '01n'), 'clear-night');
  assert.equal(getWeatherTheme(802, '03d'), 'clouds-day');
  assert.equal(getWeatherTheme(804, '04n'), 'clouds-night');
  assert.equal(getWeatherTheme(301, '09d'), 'rain');
  assert.equal(getWeatherTheme(501, '10n'), 'rain');
  assert.equal(getWeatherTheme(211, '11d'), 'thunderstorm');
  assert.equal(getWeatherTheme(601, '13d'), 'snow');
  assert.equal(getWeatherTheme(741, '50d'), 'mist');
});

test('isNightObservation checks icon suffix before sunrise/sunset fallback', () => {
  assert.equal(isNightObservation('01n', 1000, 900, 1800), true);
  assert.equal(isNightObservation('01d', 2000, 900, 1800), false);
  assert.equal(isNightObservation(undefined, 800, 900, 1800), true);
  assert.equal(isNightObservation(undefined, 1200, 900, 1800), false);
});

test('formatCityLocalTime and getLocalDateKey respect target city timezone offset', () => {
  // 2026-11-28T22:00:00Z -> Nov 29 04:00 in UTC+6 (Dhaka), Nov 28 17:00 in UTC-5 (New York)
  const utcUnix = Math.floor(Date.UTC(2026, 10, 28, 22, 0, 0) / 1000);
  assert.equal(getLocalDateKey(utcUnix, 6 * 3600), '2026-11-29');
  assert.equal(getLocalDateKey(utcUnix, -5 * 3600), '2026-11-28');
  assert.match(
    formatCityLocalTime(utcUnix, 6 * 3600, { hour: 'numeric', minute: '2-digit', hour12: true }),
    /4:00\s*AM/i
  );
  assert.match(
    formatCityLocalTime(utcUnix, -5 * 3600, { hour: 'numeric', minute: '2-digit', hour12: true }),
    /5:00\s*PM/i
  );
});

test('aggregateDailyForecast builds 5 local-date forecast summaries with min/max and noon icon', () => {
  const tzOffset = 6 * 3600; // UTC+6
  const refNow = Math.floor(Date.UTC(2026, 10, 28, 12, 0, 0) / 1000); // Nov 28 18:00 local

  const slots = [];
  // Remaining slot on Nov 28 (should be skipped because 5 future days exist)
  slots.push({
    dt: Math.floor(Date.UTC(2026, 10, 28, 15, 0, 0) / 1000),
    main: { temp: 22, temp_min: 21, temp_max: 23, humidity: 70 },
    weather: [{ id: 800, main: 'Clear', description: 'clear sky', icon: '01n' }],
    wind: { speed: 2.1 },
    pop: 0
  });

  // 5 future days: Nov 29..Dec 3, each with 03:00 local and 12:00 local slots
  for (let d = 1; d <= 5; d += 1) {
    const dayStartUtc = Date.UTC(2026, 10, 28 + d, 0, 0, 0) / 1000 - tzOffset;
    slots.push({
      dt: dayStartUtc + 3 * 3600, // 03:00 local
      main: { temp: 16 + d, temp_min: 15 + d, temp_max: 17 + d, humidity: 80 },
      weather: [{ id: 801, main: 'Clouds', description: 'few clouds', icon: '02n' }],
      wind: { speed: 3.0 },
      pop: 0.1
    });
    slots.push({
      dt: dayStartUtc + 12 * 3600, // 12:00 local
      main: { temp: 25 + d, temp_min: 24 + d, temp_max: 27 + d, humidity: 50 },
      weather: [{ id: d === 3 ? 500 : 800, main: d === 3 ? 'Rain' : 'Clear', description: d === 3 ? 'light rain' : 'clear sky', icon: d === 3 ? '10n' : '01d' }],
      wind: { speed: 4.5 },
      pop: d === 3 ? 0.65 : 0.05
    });
  }

  const days = aggregateDailyForecast(slots, tzOffset, refNow);
  assert.equal(days.length, 5);
  assert.equal(days[0].dateKey, '2026-11-29');
  assert.equal(days[0].minTemp, 16);
  assert.equal(days[0].maxTemp, 28);
  assert.equal(days[2].dateKey, '2026-12-01');
  assert.equal(days[2].description, 'light rain');
  assert.equal(days[2].iconCode, '10d'); // Normalized to daytime icon
  assert.equal(days[2].popPercent, 65);
  assert.equal(days[0].rangeStartPercent, 0);
  assert.ok(days[4].rangeStartPercent > 0);
});

test('extractHourlyForecast formats up to N upcoming slots', () => {
  const tzOffset = 0;
  const base = Math.floor(Date.UTC(2026, 10, 29, 0, 0, 0) / 1000);
  const list = Array.from({ length: 10 }, (_, idx) => ({
    dt: base + idx * 10800,
    main: { temp: 20 + idx, feels_like: 19 + idx, humidity: 60 },
    wind: { speed: 3.2 },
    pop: idx * 0.1,
    weather: [{ id: 800, description: 'clear sky', icon: '01d' }]
  }));

  const hourly = extractHourlyForecast(list, tzOffset, 8);
  assert.equal(hourly.length, 8);
  assert.equal(hourly[0].temp, 20);
  assert.equal(hourly[3].popPercent, 30);
});

test('formatting and telemetry helper functions produce accurate outputs', () => {
  assert.equal(formatTemperature(24.6, 'metric'), '25°C');
  assert.equal(formatTemperature(75.2, 'imperial'), '75°F');
  assert.equal(formatTemperature(undefined, 'metric'), '--');

  assert.deepEqual(formatWindSpeed(5, 'metric'), { primary: '5.0 m/s', secondary: '18 km/h' });
  assert.deepEqual(formatWindSpeed(10, 'imperial'), { primary: '10.0 mph', secondary: '16 km/h' });

  assert.equal(getWindDirectionLabel(0), 'N');
  assert.equal(getWindDirectionLabel(45), 'NE');
  assert.equal(getWindDirectionLabel(225), 'SW');
  assert.equal(getWindDirectionLabel(359), 'N');

  assert.deepEqual(formatVisibility(10000, 'metric'), { value: '10.0 km', label: 'Crystal clear' });
  assert.deepEqual(formatVisibility(1609.34, 'imperial'), { value: '1.0 mi', label: 'Low visibility' });

  assert.equal(getPressureInsight(1000), 'Low pressure system');
  assert.equal(getPressureInsight(1013), 'Steady normal range');
  assert.equal(getPressureInsight(1028), 'High pressure ridge');

  assert.equal(getHumidityInsight(25), 'Dry air');
  assert.equal(getHumidityInsight(50), 'Comfortable');
  assert.equal(getHumidityInsight(82), 'Humid air');

  assert.deepEqual(getDaylightProgress(1500, 1000, 2000), { percent: 50, isDaylight: true });
  assert.deepEqual(getDaylightProgress(900, 1000, 2000), { percent: 0, isDaylight: false });
  assert.deepEqual(getDaylightProgress(2200, 1000, 2000), { percent: 100, isDaylight: false });

  assert.equal(titleCase('scattered clouds'), 'Scattered Clouds');
});
