/**
 * Resolves an OpenWeatherMap condition ID & icon code into a specific vector glyph key.
 * @param {number | undefined} conditionId
 * @param {string | undefined} iconCode
 * @returns {string}
 */
export function resolveIconKey(conditionId, iconCode) {
  const id = Number(conditionId);
  const isNight = typeof iconCode === 'string' && iconCode.endsWith('n');

  if (id >= 200 && id < 300) return 'thunderstorm';
  if (id >= 300 && id < 400) return 'drizzle';
  if (id >= 500 && id < 600) return 'rain';
  if (id >= 600 && id < 700) return 'snow';
  if (id >= 700 && id < 800) return 'mist';
  if (id === 800) return isNight ? 'clear-night' : 'clear-day';
  if (id === 801 || id === 802) return isNight ? 'partly-cloudy-night' : 'partly-cloudy-day';
  if (id === 803 || id === 804) return 'cloudy';

  return isNight ? 'clear-night' : 'clear-day';
}

const SVG_ICONS = Object.freeze({
  'clear-day': `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <circle cx="32" cy="32" r="13" fill="#FBBF24" stroke="#F59E0B" stroke-width="2"/>
      <g stroke="#FBBF24" stroke-width="3" stroke-linecap="round">
        <line x1="32" y1="6" x2="32" y2="13"/>
        <line x1="32" y1="51" x2="32" y2="58"/>
        <line x1="6" y1="32" x2="13" y2="32"/>
        <line x1="51" y1="32" x2="58" y2="32"/>
        <line x1="13.6" y1="13.6" x2="18.6" y2="18.6"/>
        <line x1="45.4" y1="45.4" x2="50.4" y2="50.4"/>
        <line x1="50.4" y1="13.6" x2="45.4" y2="18.6"/>
        <line x1="18.6" y1="45.4" x2="13.6" y2="50.4"/>
      </g>
    </svg>
  `,
  'clear-night': `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M40.5 13.2A19 19 0 1 0 51.8 41.5 15.2 15.2 0 0 1 40.5 13.2Z" fill="#E2E8F0" stroke="#93C5FD" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="46" cy="18" r="2" fill="#FDE68A"/>
      <circle cx="52" cy="28" r="1.5" fill="#BFDBFE"/>
      <circle cx="20" cy="18" r="1.5" fill="#BFDBFE"/>
    </svg>
  `,
  'partly-cloudy-day': `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="10" fill="#FBBF24"/>
      <g stroke="#FBBF24" stroke-width="2.5" stroke-linecap="round">
        <line x1="24" y1="8" x2="24" y2="11"/>
        <line x1="8" y1="24" x2="11" y2="24"/>
        <line x1="12.7" y1="12.7" x2="15" y2="15"/>
        <line x1="35.3" y1="12.7" x2="33" y2="15"/>
      </g>
      <path d="M21 48h26.5a9.5 9.5 0 0 0 1.4-18.9A13.5 13.5 0 0 0 22.8 26 11 11 0 0 0 21 48Z" fill="#E2E8F0" stroke="#CBD5E1" stroke-width="2"/>
    </svg>
  `,
  'partly-cloudy-night': `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M27.8 11.4A12 12 0 1 0 36 28.8a9.8 9.8 0 0 1-8.2-17.4Z" fill="#CBD5E1"/>
      <circle cx="15" cy="15" r="1.4" fill="#FDE68A"/>
      <path d="M21 48h26.5a9.5 9.5 0 0 0 1.4-18.9A13.5 13.5 0 0 0 22.8 26 11 11 0 0 0 21 48Z" fill="#94A3B8" stroke="#CBD5E1" stroke-width="2"/>
    </svg>
  `,
  cloudy: `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M18 47h29a10 10 0 0 0 1.5-19.9A14 14 0 0 0 21.5 23 11.5 11.5 0 0 0 18 47Z" fill="#CBD5E1" stroke="#94A3B8" stroke-width="2"/>
      <path d="M13 49h24a8 8 0 0 0 1.1-15.9A11 11 0 0 0 17 30a9.5 9.5 0 0 0-4 19Z" fill="#E2E8F0" opacity="0.9"/>
    </svg>
  `,
  drizzle: `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M18 41h28a9.5 9.5 0 0 0 1.4-18.9A13.5 13.5 0 0 0 21.8 19 11 11 0 0 0 18 41Z" fill="#CBD5E1" stroke="#94A3B8" stroke-width="2"/>
      <g stroke="#60A5FA" stroke-width="2.5" stroke-linecap="round">
        <line x1="23" y1="47" x2="21" y2="52"/>
        <line x1="33" y1="47" x2="31" y2="52"/>
        <line x1="43" y1="47" x2="41" y2="52"/>
      </g>
    </svg>
  `,
  rain: `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M17 40h29.5a9.5 9.5 0 0 0 1.4-18.9A13.5 13.5 0 0 0 22 18a11 11 0 0 0-5 22Z" fill="#94A3B8" stroke="#CBD5E1" stroke-width="2"/>
      <g stroke="#38BDF8" stroke-width="2.8" stroke-linecap="round">
        <line x1="22" y1="46" x2="18.5" y2="55"/>
        <line x1="32" y1="46" x2="28.5" y2="55"/>
        <line x1="42" y1="46" x2="38.5" y2="55"/>
      </g>
    </svg>
  `,
  thunderstorm: `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M17 39h29.5a9.5 9.5 0 0 0 1.4-18.9A13.5 13.5 0 0 0 22 17a11 11 0 0 0-5 22Z" fill="#64748B" stroke="#94A3B8" stroke-width="2"/>
      <path d="M34 39l-6 10h6l-3 10 10-13h-6l4-7h-5Z" fill="#FACC15" stroke="#EAB308" stroke-width="1" stroke-linejoin="round"/>
      <line x1="20" y1="45" x2="17" y2="52" stroke="#38BDF8" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="45" y1="45" x2="42" y2="52" stroke="#38BDF8" stroke-width="2.5" stroke-linecap="round"/>
    </svg>
  `,
  snow: `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M18 40h28a9.5 9.5 0 0 0 1.4-18.9A13.5 13.5 0 0 0 21.8 18 11 11 0 0 0 18 40Z" fill="#E2E8F0" stroke="#CBD5E1" stroke-width="2"/>
      <g fill="#E0F2FE">
        <circle cx="23" cy="48" r="2.3"/>
        <circle cx="32" cy="53" r="2.3"/>
        <circle cx="41" cy="48" r="2.3"/>
        <circle cx="27" cy="56" r="1.7"/>
        <circle cx="37" cy="56" r="1.7"/>
      </g>
    </svg>
  `,
  mist: `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M18 35h28a8.5 8.5 0 0 0 1.2-16.9A12 12 0 0 0 23 15.5 9.5 9.5 0 0 0 18 35Z" fill="#CBD5E1" opacity="0.85"/>
      <g stroke="#94A3B8" stroke-width="3" stroke-linecap="round">
        <line x1="14" y1="42" x2="50" y2="42"/>
        <line x1="18" y1="49" x2="46" y2="49"/>
        <line x1="22" y1="56" x2="42" y2="56"/>
      </g>
    </svg>
  `
});

/**
 * Returns safe inline SVG markup for a weather condition.
 * @param {number | undefined} conditionId
 * @param {string | undefined} iconCode
 * @returns {string}
 */
export function getWeatherIconSvg(conditionId, iconCode) {
  const key = resolveIconKey(conditionId, iconCode);
  return SVG_ICONS[key] || SVG_ICONS['clear-day'];
}
