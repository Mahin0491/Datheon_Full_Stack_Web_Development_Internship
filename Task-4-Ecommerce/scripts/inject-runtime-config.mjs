import fs from 'node:fs';
import path from 'node:path';

const url = process.env.PUBLIC_SUPABASE_URL;
const key = process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error('Missing PUBLIC_SUPABASE_URL or PUBLIC_SUPABASE_PUBLISHABLE_KEY');

const config = {
  supabaseUrl: url,
  supabasePublishableKey: key,
  store: {
    brandName: 'AromaByte',
    baseCurrency: 'BDT',
    supportedCurrencies: ['BDT', 'USD'],
    currencyMeta: {
      BDT: { symbol: '৳', locale: 'en-BD', minorUnit: 'poisha' },
      USD: { symbol: '$', locale: 'en-US', minorUnit: 'cents' }
    },
    domesticCountryCode: 'BD'
  },
  features: { enableSupabase: true, onlinePaymentMode: 'sandbox' }
};

const injection = '<script>globalThis.__AROMABYTE_CONFIG__ = ' +
  JSON.stringify(config) + ';</script>';
const pages = fs.readdirSync(process.cwd()).filter(file => file.endsWith('.html'));
if (pages.length === 0) throw new Error('No HTML entry points found');

for (const page of pages) {
  const filePath = path.join(process.cwd(), page);
  let html = fs.readFileSync(filePath, 'utf8');
  if (!html.includes('globalThis.__AROMABYTE_CONFIG__')) {
    if (!html.includes('</head>')) throw new Error('Missing </head> in ' + page);
    html = html.replace('</head>', injection + '\n</head>');
    fs.writeFileSync(filePath, html);
  }
}
console.log('Injected production Supabase runtime config into ' + pages.length + ' HTML pages.');
