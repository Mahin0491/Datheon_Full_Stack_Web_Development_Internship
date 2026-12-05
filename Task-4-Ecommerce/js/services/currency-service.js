import { formatMinorCurrency } from '../utils.js';

/**
 * Multi-currency conversion & pricing preview service for AromaByte.
 * Uses pure integer/BigInt arithmetic (poisha for BDT, cents for USD) — zero IEEE-754 floats.
 * Browser calculations are display/preview only; PostgreSQL enforces authoritative order totals.
 */

export const SUPPORTED_CURRENCIES = Object.freeze(['BDT', 'USD']);
export const DEFAULT_EXCHANGE_RATE_BDT_PER_USD = '120.0000';

export const DEFAULT_PRICING_RULES = Object.freeze({
  bdtPerUsd: DEFAULT_EXCHANGE_RATE_BDT_PER_USD,
  domesticTaxRateBps: 500, // 5.00% reviewable initial default
  internationalTaxRateBps: 0,
  domesticDhakaShippingPoisha: 6000, // BDT 60.00
  domesticFreeThresholdPoisha: 250000, // BDT 2,500.00
  intlAirBaseCents: 2800, // $28.00
  intlAirHandlingCents: 400, // $4.00
  intlAirIncludedGrams: 500,
  intlAirStepGrams: 500,
  intlAirPerStepCents: 850, // $8.50 per additional 500g
  intlAirOversizedCents: 2500, // $25.00 oversized air surcharge
});

/**
 * Normalize a currency code strictly to 'BDT' or 'USD'.
 */
export function normalizeCurrency(code, fallback = 'BDT') {
  const upper = typeof code === 'string' ? code.trim().toUpperCase() : '';
  if (SUPPORTED_CURRENCIES.includes(upper)) {
    return upper;
  }
  return SUPPORTED_CURRENCIES.includes(fallback) ? fallback : 'BDT';
}

/**
 * Parse a decimal exchange rate (e.g. "120.0000" or 119.5) into a BigInt scaled by 10,000
 * without floating-point arithmetic.
 */
export function parseExchangeRateScaled10k(rateInput) {
  const raw =
    typeof rateInput === 'number' && Number.isFinite(rateInput)
      ? rateInput.toFixed(4)
      : String(rateInput ?? '').trim();

  if (!/^\d+(?:\.\d+)?$/.test(raw)) {
    throw new Error('Exchange rate must be a positive decimal value.');
  }

  const [wholePart, fracPart = ''] = raw.split('.');
  const paddedFrac = (fracPart + '0000').slice(0, 4);
  const scaled = BigInt(wholePart) * 10000n + BigInt(paddedFrac);
  if (scaled <= 0n) {
    throw new Error('Exchange rate must be greater than zero.');
  }
  return scaled;
}

/**
 * Convert canonical BDT integer poisha into minor units of targetCurrency
 * ('BDT' poisha or 'USD' cents) using BigInt half-up rounding.
 */
export function convertBasePoishaToMinor(
  basePoisha,
  targetCurrency = 'BDT',
  bdtPerUsd = DEFAULT_EXCHANGE_RATE_BDT_PER_USD,
  usdOverrideCents = null
) {
  const safePoisha = Number.isInteger(basePoisha) && basePoisha >= 0 ? basePoisha : 0;
  const currency = normalizeCurrency(targetCurrency);

  if (currency === 'BDT') {
    return safePoisha;
  }

  if (Number.isInteger(usdOverrideCents) && usdOverrideCents >= 0) {
    return usdOverrideCents;
  }

  const rateScaled = parseExchangeRateScaled10k(bdtPerUsd);
  const converted = (BigInt(safePoisha) * 10000n + rateScaled / 2n) / rateScaled;
  return Number(converted);
}

/**
 * Convert USD cents to BDT poisha using pure BigInt rounding (for display preview parity).
 */
export function convertUsdCentsToBdtPoisha(
  usdCents,
  bdtPerUsd = DEFAULT_EXCHANGE_RATE_BDT_PER_USD
) {
  const safeCents = Number.isInteger(usdCents) && usdCents >= 0 ? usdCents : 0;
  const rateScaled = parseExchangeRateScaled10k(bdtPerUsd);
  const converted = (BigInt(safeCents) * rateScaled + 5000n) / 10000n;
  return Number(converted);
}

/**
 * Compute integer basis-point percentage with half-up rounding using BigInt.
 */
export function applyBasisPoints(amountMinor, bps) {
  const safeAmount = Number.isInteger(amountMinor) && amountMinor >= 0 ? amountMinor : 0;
  const safeBps = Number.isInteger(bps) && bps >= 0 ? bps : 0;
  const result = (BigInt(safeAmount) * BigInt(safeBps) + 5000n) / 10000n;
  return Number(result);
}

/**
 * Compute multi-currency preview totals for storefront & cart drawer.
 */
export function calculateEstimatedCartTotals(
  cartItems,
  {
    currency = 'BDT',
    visitorCountryCode = 'BD',
    pricingRules = DEFAULT_PRICING_RULES,
  } = {}
) {
  const rules = { ...DEFAULT_PRICING_RULES, ...(pricingRules || {}) };
  const targetCurrency = normalizeCurrency(currency);
  const isDomestic = String(visitorCountryCode || 'BD').toUpperCase() === 'BD';
  const safeItems = Array.isArray(cartItems) ? cartItems : [];

  let itemCount = 0;
  let totalWeightGrams = 0;
  let hasOversized = false;
  let baseSubtotalPoisha = 0;
  let subtotalMinor = 0;

  for (const item of safeItems) {
    const qty = Number.isInteger(item?.qty) && item.qty > 0 ? item.qty : 0;
    if (qty === 0) {
      continue;
    }

    const baseUnitPoisha = Number.isInteger(item.basePricePoisha)
      ? item.basePricePoisha
      : convertUsdCentsToBdtPoisha(item.priceCents ?? 0, rules.bdtPerUsd);
    const usdOverride = Number.isInteger(item.usdOverrideCents) ? item.usdOverrideCents : null;
    const unitMinor = convertBasePoishaToMinor(
      baseUnitPoisha,
      targetCurrency,
      rules.bdtPerUsd,
      usdOverride
    );

    const unitWeight =
      Number.isInteger(item.weightGrams) && item.weightGrams > 0 ? item.weightGrams : 500;

    itemCount += qty;
    totalWeightGrams += unitWeight * qty;
    hasOversized = hasOversized || Boolean(item.isOversized);
    baseSubtotalPoisha += baseUnitPoisha * qty;
    subtotalMinor += unitMinor * qty;
  }

  const taxRateBps = isDomestic ? rules.domesticTaxRateBps : rules.internationalTaxRateBps;
  const taxMinor = applyBasisPoints(subtotalMinor, taxRateBps);

  let shippingMinor = 0;
  let freeShippingThresholdMinor = null;
  let amountToFreeShippingMinor = 0;
  let qualifiesForFreeShipping = false;

  if (itemCount > 0) {
    if (isDomestic) {
      freeShippingThresholdMinor = convertBasePoishaToMinor(
        rules.domesticFreeThresholdPoisha,
        targetCurrency,
        rules.bdtPerUsd
      );
      if (subtotalMinor >= freeShippingThresholdMinor) {
        shippingMinor = 0;
        qualifiesForFreeShipping = true;
      } else {
        shippingMinor = convertBasePoishaToMinor(
          rules.domesticDhakaShippingPoisha,
          targetCurrency,
          rules.bdtPerUsd
        );
        amountToFreeShippingMinor = freeShippingThresholdMinor - subtotalMinor;
      }
    } else {
      const excessGrams = Math.max(0, totalWeightGrams - rules.intlAirIncludedGrams);
      const extraSteps =
        excessGrams === 0
          ? 0
          : Math.floor((excessGrams + rules.intlAirStepGrams - 1) / rules.intlAirStepGrams);
      const shippingUsdCents =
        rules.intlAirBaseCents +
        rules.intlAirHandlingCents +
        extraSteps * rules.intlAirPerStepCents +
        (hasOversized ? rules.intlAirOversizedCents : 0);

      shippingMinor =
        targetCurrency === 'USD'
          ? shippingUsdCents
          : convertUsdCentsToBdtPoisha(shippingUsdCents, rules.bdtPerUsd);
    }
  }

  const totalMinor = subtotalMinor + taxMinor + shippingMinor;

  return {
    currency: targetCurrency,
    isDomestic,
    shippingScope: isDomestic ? 'domestic' : 'international',
    itemCount,
    totalWeightGrams,
    hasOversized,
    baseSubtotalPoisha,
    subtotalMinor,
    taxRateBps,
    taxMinor,
    shippingMinor,
    totalMinor,
    freeShippingThresholdMinor,
    qualifiesForFreeShipping,
    amountToFreeShippingMinor,
    formattedSubtotal: formatMinorCurrency(subtotalMinor, targetCurrency),
    formattedTax: formatMinorCurrency(taxMinor, targetCurrency),
    formattedShipping:
      shippingMinor === 0 && itemCount > 0
        ? 'FREE'
        : formatMinorCurrency(shippingMinor, targetCurrency),
    formattedTotal: formatMinorCurrency(totalMinor, targetCurrency),
    isEstimated: true,
  };
}
