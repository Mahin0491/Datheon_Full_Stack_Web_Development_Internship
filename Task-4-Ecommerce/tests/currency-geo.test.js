import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyBasisPoints,
  calculateEstimatedCartTotals,
  convertBasePoishaToMinor,
  convertUsdCentsToBdtPoisha,
  parseExchangeRateScaled10k,
} from '../js/services/currency-service.js';
import {
  CURRENCY_PREF_STORAGE_KEY,
  detectVisitorContext,
  mapCountryToDefaultCurrency,
  saveManualCurrencyPreference,
} from '../js/services/geo-service.js';
import { formatMinorCurrency, parseProductIdentifier, parseValidUuid } from '../js/utils.js';

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}

test('convertBasePoishaToMinor uses exact integer/BigInt conversion matching PostgreSQL', () => {
  assert.equal(parseExchangeRateScaled10k('120.0000'), 1200000n);
  assert.equal(convertBasePoishaToMinor(485000, 'BDT', '120.0000'), 485000);
  // 485000 / 120.0000 = 4041.666... -> 4042 USD cents
  assert.equal(convertBasePoishaToMinor(485000, 'USD', '120.0000'), 4042);
  // 115000 / 119.5000 = 962.343... -> 962 USD cents
  assert.equal(convertBasePoishaToMinor(115000, 'USD', '119.5000'), 962);
  // Explicit USD override respected when configured
  assert.equal(convertBasePoishaToMinor(485000, 'USD', '120.0000', 3999), 3999);
  assert.equal(convertUsdCentsToBdtPoisha(100, '120.0000'), 12000);
  assert.equal(applyBasisPoints(100000, 500), 5000);
});

test('formatMinorCurrency formats BDT (৳) and USD ($) cleanly without floats', () => {
  assert.equal(formatMinorCurrency(485000, 'BDT'), '৳4,850.00');
  assert.equal(formatMinorCurrency(6000, 'BDT'), '৳60.00');
  assert.equal(formatMinorCurrency(4042, 'USD'), '$40.42');
  assert.equal(formatMinorCurrency(0, 'BDT'), '৳0.00');
});

test('calculateEstimatedCartTotals distinguishes BD domestic vs International Air shipping', () => {
  const sampleItems = [
    {
      id: '00000000-0000-4000-8000-000000000102',
      title: 'T-Shirt',
      basePricePoisha: 115000, // ৳1,150.00 (< ৳2,500 threshold)
      weightGrams: 260,
      isOversized: false,
      qty: 1,
    },
  ];

  // Bangladesh domestic visitor: BDT, 5% VAT (5750), ৳60 delivery (6000)
  const bdTotals = calculateEstimatedCartTotals(sampleItems, {
    currency: 'BDT',
    visitorCountryCode: 'BD',
  });
  assert.equal(bdTotals.isDomestic, true);
  assert.equal(bdTotals.subtotalMinor, 115000);
  assert.equal(bdTotals.taxMinor, 5750);
  assert.equal(bdTotals.shippingMinor, 6000);
  assert.equal(bdTotals.totalMinor, 115000 + 5750 + 6000);
  assert.equal(bdTotals.formattedSubtotal, '৳1,150.00');

  // International visitor (US): USD, 0% export tax, $32.00 standard air base+handling
  const usTotals = calculateEstimatedCartTotals(sampleItems, {
    currency: 'USD',
    visitorCountryCode: 'US',
  });
  assert.equal(usTotals.isDomestic, false);
  assert.equal(usTotals.subtotalMinor, 958); // round(115000 / 120)
  assert.equal(usTotals.taxMinor, 0);
  assert.equal(usTotals.shippingMinor, 3200); // $28.00 + $4.00 handling
  assert.equal(usTotals.totalMinor, 958 + 3200);
  assert.ok(usTotals.shippingMinor > 2500); // Significantly higher than BD domestic

  // Oversized international parcel adds extra weight steps + $25.00 oversized surcharge
  const oversizedMonitor = [
    {
      id: '00000000-0000-4000-8000-000000000113',
      title: 'Monitor',
      basePricePoisha: 1650000,
      weightGrams: 3800,
      isOversized: true,
      qty: 1,
    },
  ];
  const intlHeavy = calculateEstimatedCartTotals(oversizedMonitor, {
    currency: 'USD',
    visitorCountryCode: 'GB',
  });
  // 3800g -> 500g included + 3300g excess -> 7 steps * $8.50 ($59.50) + $28 + $4 + $25 = $116.50
  assert.equal(intlHeavy.shippingMinor, 11650);
});

test('geo-service selects BDT for BD, USD for international, and honors manual override', async () => {
  assert.equal(mapCountryToDefaultCurrency('BD'), 'BDT');
  assert.equal(mapCountryToDefaultCurrency('US'), 'USD');
  assert.equal(mapCountryToDefaultCurrency('GB'), 'USD');

  const storage = createMemoryStorage();
  const bdCtx = await detectVisitorContext({
    geoEndpoint: 'https://edge.example/geo',
    fetchImpl: async () => ({ ok: true, json: async () => ({ countryCode: 'BD' }) }),
    storage,
  });
  assert.equal(bdCtx.countryCode, 'BD');
  assert.equal(bdCtx.currency, 'BDT');
  assert.equal(bdCtx.trusted, true);

  const usCtx = await detectVisitorContext({
    geoEndpoint: 'https://edge.example/geo',
    fetchImpl: async () => ({ ok: true, json: async () => ({ countryCode: 'US' }) }),
    storage,
  });
  assert.equal(usCtx.countryCode, 'US');
  assert.equal(usCtx.currency, 'USD');

  // Locale fallback when geo endpoint is offline/unconfigured
  const fallbackIntl = await detectVisitorContext({
    geoEndpoint: null,
    storage,
    timeZone: 'America/New_York',
    language: 'en-US',
  });
  assert.equal(fallbackIntl.currency, 'USD');
  assert.equal(fallbackIntl.trusted, false);

  // Manual override takes precedence
  saveManualCurrencyPreference('BDT', storage);
  assert.equal(storage.getItem(CURRENCY_PREF_STORAGE_KEY), 'BDT');
  const overridden = await detectVisitorContext({
    geoEndpoint: 'https://edge.example/geo',
    fetchImpl: async () => ({ ok: true, json: async () => ({ countryCode: 'US' }) }),
    storage,
  });
  assert.equal(overridden.countryCode, 'US');
  assert.equal(overridden.currency, 'BDT');
  assert.equal(overridden.manualOverride, true);
});

test('UUID validation never accepts legacy numeric IDs while identifier helper supports both', () => {
  const validUuid = '00000000-0000-4000-8000-000000000101';
  assert.equal(parseValidUuid(validUuid), validUuid);
  assert.equal(parseValidUuid('1'), null);
  assert.equal(parseValidUuid(1), null);
  assert.equal(parseValidUuid('not-a-uuid'), null);

  assert.equal(parseProductIdentifier(validUuid), validUuid);
  assert.equal(parseProductIdentifier('12'), 12);
  assert.equal(parseProductIdentifier(-5), null);
});
