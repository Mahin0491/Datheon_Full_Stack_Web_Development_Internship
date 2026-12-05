/**
 * AromaByte Local Client Configuration Template.
 *
 * Setup for local Supabase integration:
 *   1. Copy this file to `js/config.local.js` (gitignored).
 *   2. Populate `supabaseUrl` and `supabasePublishableKey` from your Supabase
 *      Project Settings -> API.
 *   3. NEVER put `service_role` keys or payment gateway secrets in this file.
 *   4. Authoritative prices, BDT/USD exchange rates, and shipping charges are
 *      computed strictly server-side in PostgreSQL.
 */

export const AROMABYTE_CONFIG = Object.freeze({
  supabaseUrl: 'https://your-project-ref.supabase.co',
  supabasePublishableKey: 'your-supabase-publishable-or-anon-key',
  store: Object.freeze({
    brandName: 'AromaByte',
    baseCurrency: 'BDT',
    supportedCurrencies: Object.freeze(['BDT', 'USD']),
    currencyMeta: Object.freeze({
      BDT: Object.freeze({ symbol: '৳', locale: 'en-BD', minorUnit: 'poisha' }),
      USD: Object.freeze({ symbol: '$', locale: 'en-US', minorUnit: 'cents' }),
    }),
    domesticCountryCode: 'BD',
  }),
  features: Object.freeze({
    enableSupabase: false,
    onlinePaymentMode: 'sandbox',
  }),
});
