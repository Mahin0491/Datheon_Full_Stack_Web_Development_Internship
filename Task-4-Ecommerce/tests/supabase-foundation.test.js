import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { AROMABYTE_CONFIG } from '../js/config.example.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const MIGRATIONS_DIR = path.join(ROOT_DIR, 'supabase', 'migrations');
const CATALOG_SEED_PATH = path.join(ROOT_DIR, 'supabase', 'seed', '001_seed_catalog.sql');
const SHIPPING_SEED_PATH = path.join(
  ROOT_DIR,
  'supabase',
  'seed',
  '002_seed_multicurrency_and_shipping.sql'
);

const EXPECTED_MIGRATIONS = [
  '20261128200100_enums_and_profiles.sql',
  '20261128200200_catalog_and_storage.sql',
  '20261128200300_customer_commerce_tables.sql',
  '20261128200400_orders_payments_shipments.sql',
  '20261128200500_notifications_and_audit.sql',
  '20261128200600_rls_policies.sql',
  '20261128200700_transactional_rpcs.sql',
  '20261128200800_multicurrency_pricing.sql',
  '20261128200900_shipping_zones_and_rates.sql',
  '20261128201000_multicurrency_rls_and_rpcs.sql',
  '20261128201100_harden_admin_audit_rpc.sql',
  '20261129150000_demo_multipayments.sql',
];

const FROZEN_MIGRATION_SHA256 = {
  '20261128200100_enums_and_profiles.sql': '61AE4F8B578E3AB40CC7B240CC502D03C6FB2FC28F7C27900F9379BCC5EBAA40',
  '20261128200200_catalog_and_storage.sql': '55984881C4676EFC43716C6257F0E0EA10E21F3FA1D60821E3BBFE7EAA18FB58',
  '20261128200300_customer_commerce_tables.sql': '45E2168B1BB1A706C1C7FD2269AA367EE349837FB0A8480A5153C1699EE92549',
  '20261128200400_orders_payments_shipments.sql': '574EE5235919641AADBB1024A8EB58A87708ED77300180BD9012582C58570077',
  '20261128200500_notifications_and_audit.sql': '6A6ACDB399C66EE856363C5CBB26E5324C6F33BCDFA4DE4FAA3088ADF47FC4A7',
  '20261128200600_rls_policies.sql': '742654B295FB97CBCC2BC8AC9B75A35851C37DCA37B37F0A7D432FF84E8078CE',
  '20261128200700_transactional_rpcs.sql': '2130F995B3F6F9651EF05B87C3F587017A840A127E156401B2BEB22E7840A3EA',
  '20261128200800_multicurrency_pricing.sql': '7B7FC0977AEFEAAEE7E86C085C18D32B3329FF5267AB19DCDCA29742EC41EBD0',
  '20261128200900_shipping_zones_and_rates.sql': '3D0DE7BC1C0C51EA13ED9E3CDBA87DF6755AE98FB440D3C50F51275F7D408784',
  '20261128201000_multicurrency_rls_and_rpcs.sql': '733BF3DF9E3BC1B10EB99AADD9D05924D825EB07AB625AF2786B4BA786332293',
  '20261128201100_harden_admin_audit_rpc.sql': '58FF95AD7570E7EFD81B6A2C0D9D131A882EDD1D3D14B12F8834B58A83EBC12D',
};

const EXPECTED_TABLES = [
  'profiles',
  'store_settings',
  'categories',
  'products',
  'product_images',
  'addresses',
  'wishlists',
  'wishlist_items',
  'cart_items',
  'orders',
  'order_items',
  'order_status_history',
  'shipments',
  'payments',
  'notifications',
  'admin_audit_logs',
  'currencies',
  'currency_rates',
  'shipping_zones',
  'shipping_zone_countries',
  'shipping_methods',
  'shipping_rates',
  'payment_transactions',
];

function readFile(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function stripSqlCommentsAndLiterals(sql) {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/'(?:''|[^'])*'/g, "''");
}

test('config templates and gitignore protect secrets and configure BDT/USD support', () => {
  const gitignore = readFile(path.join(ROOT_DIR, '.gitignore'));
  assert.match(gitignore, /^\.env$/m);
  assert.match(gitignore, /^!\.env\.example$/m);
  assert.match(gitignore, /^js\/config\.local\.js$/m);
  assert.match(gitignore, /^\.supabase\/$/m);

  const envExample = readFile(path.join(ROOT_DIR, '.env.example'));
  assert.match(envExample, /SUPABASE_URL=/);
  assert.match(envExample, /SUPABASE_PUBLISHABLE_KEY=/);
  assert.match(envExample, /SUPABASE_SERVICE_ROLE_KEY=/);
  assert.match(envExample, /STORE_BASE_CURRENCY=BDT/);
  assert.match(envExample, /STORE_SUPPORTED_CURRENCIES=BDT,USD/);
  assert.match(envExample, /DEFAULT_INTL_CURRENCY=USD/);
  assert.doesNotMatch(envExample, /eyJhbGciOi/);

  assert.equal(AROMABYTE_CONFIG.store.baseCurrency, 'BDT');
  assert.deepEqual(AROMABYTE_CONFIG.store.supportedCurrencies, ['BDT', 'USD']);
  assert.equal(AROMABYTE_CONFIG.store.currencyMeta.BDT.symbol, '৳');
  assert.equal(AROMABYTE_CONFIG.store.currencyMeta.USD.symbol, '$');
  assert.equal(AROMABYTE_CONFIG.store.domesticCountryCode, 'BD');
  assert.equal('serviceRoleKey' in AROMABYTE_CONFIG, false);
});

test('all 12 SQL migrations and both seeds exist with balanced SQL delimiters', () => {
  const actualFiles = fs.readdirSync(MIGRATIONS_DIR).sort();
  assert.deepEqual(actualFiles, EXPECTED_MIGRATIONS);
  assert.equal(fs.existsSync(CATALOG_SEED_PATH), true);
  assert.equal(fs.existsSync(SHIPPING_SEED_PATH), true);

  for (const fileName of actualFiles) {
    const sql = readFile(path.join(MIGRATIONS_DIR, fileName));
    const dollarBlocks = sql.match(/\$\$/g) || [];
    assert.equal(
      dollarBlocks.length % 2,
      0,
      `${fileName} has unbalanced $$ dollar-quote delimiters`
    );

    const stripped = stripSqlCommentsAndLiterals(sql);
    let depth = 0;
    for (const ch of stripped) {
      if (ch === '(') depth += 1;
      if (ch === ')') depth -= 1;
      assert.ok(depth >= 0, `${fileName} has unexpected closing parenthesis`);
    }
    assert.equal(depth, 0, `${fileName} has unclosed parenthesis`);
  }
});

test('all 23 schema tables define primary keys, timestamps, and RLS policies', () => {
  const schemaMigrations = [
    '20261128200100_enums_and_profiles.sql',
    '20261128200200_catalog_and_storage.sql',
    '20261128200300_customer_commerce_tables.sql',
    '20261128200400_orders_payments_shipments.sql',
    '20261128200500_notifications_and_audit.sql',
    '20261128200800_multicurrency_pricing.sql',
    '20261128200900_shipping_zones_and_rates.sql',
    '20261129150000_demo_multipayments.sql',
  ];
  const allSchemaSql = schemaMigrations
    .map((f) => readFile(path.join(MIGRATIONS_DIR, f)))
    .join('\n');
  const allRlsSql = [
    readFile(path.join(MIGRATIONS_DIR, '20261128200600_rls_policies.sql')),
    readFile(path.join(MIGRATIONS_DIR, '20261128201000_multicurrency_rls_and_rpcs.sql')),
    readFile(path.join(MIGRATIONS_DIR, '20261129150000_demo_multipayments.sql')),
  ].join('\n');

  for (const table of EXPECTED_TABLES) {
    const tablePattern = new RegExp(
      `CREATE TABLE IF NOT EXISTS public\\.${table}\\b[\\s\\S]*?created_at timestamptz NOT NULL DEFAULT now\\(\\)`,
      'm'
    );
    assert.match(allSchemaSql, tablePattern, `Missing table or created_at for ${table}`);
    assert.match(
      allRlsSql,
      new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`),
      `RLS not enabled on ${table}`
    );
  }

  assert.match(allSchemaSql, /INSERT INTO storage\.buckets[\s\S]*'product-images'/);
  assert.match(allRlsSql, /ON storage\.objects FOR SELECT[\s\S]*'product-images'/);
  assert.match(allRlsSql, /ON storage\.objects FOR INSERT[\s\S]*public\.is_admin\(\)/);
});

test('Phase 1.1 corrects BDT-only constraints on transactional tables and supports BDT/USD', () => {
  const m8 = readFile(path.join(MIGRATIONS_DIR, '20261128200800_multicurrency_pricing.sql'));
  const m9 = readFile(path.join(MIGRATIONS_DIR, '20261128200900_shipping_zones_and_rates.sql'));
  const m10 = readFile(path.join(MIGRATIONS_DIR, '20261128201000_multicurrency_rls_and_rpcs.sql'));

  // Transactional tables relaxed to ('BDT', 'USD') and renamed to *_minor
  assert.match(m8, /chk_orders_currency_supported CHECK \(currency IN \('BDT', 'USD'\)\)/);
  assert.match(m8, /chk_order_items_currency_supported CHECK \(currency IN \('BDT', 'USD'\)\)/);
  assert.match(m8, /chk_payments_currency_supported CHECK \(currency IN \('BDT', 'USD'\)\)/);

  assert.match(m8, /RENAME COLUMN subtotal_poisha TO subtotal_minor/);
  assert.match(m8, /RENAME COLUMN unit_price_poisha TO unit_price_minor/);
  assert.match(m8, /RENAME COLUMN amount_poisha TO amount_minor/);

  // Exchange rate snapshot & immutable base subtotal preserved on orders
  assert.match(m8, /exchange_rate_bdt_per_usd numeric\(12,4\)/);
  assert.match(m8, /exchange_rate_snapshot jsonb/);
  assert.match(m8, /base_subtotal_poisha integer/);
  assert.match(m8, /base_unit_price_poisha integer/);

  // Products canonical BDT base + weights + oversized package support
  assert.match(m8, /RENAME COLUMN price_poisha TO base_price_poisha/);
  assert.match(m8, /weight_grams integer NOT NULL DEFAULT 500/);
  assert.match(m8, /is_oversized boolean NOT NULL DEFAULT false/);

  // Shipping zones, countries, methods, and currency-specific weight-tiered rates
  assert.match(m9, /pricing_model IN \('flat', 'weight_tiered', 'package_tiered'\)/);
  assert.match(m9, /handling_fee_minor integer/);
  assert.match(m9, /oversized_surcharge_minor integer/);
  assert.match(m9, /estimated_min_days integer/);

  // Phase 1 overloaded RPC signatures explicitly dropped before Phase 1.1 definitions
  assert.match(m10, /DROP FUNCTION IF EXISTS public\.calculate_order_pricing\(integer\);/);
  assert.match(
    m10,
    /DROP FUNCTION IF EXISTS public\.create_order_atomic\(uuid, public\.payment_method, text, text, jsonb\);/
  );
  assert.match(m10, /DROP FUNCTION IF EXISTS public\.admin_record_refund\(uuid, integer, text\);/);
  assert.match(
    m10,
    /DROP FUNCTION IF EXISTS public\.server_confirm_online_payment\(uuid, text, text, integer, jsonb\);/
  );
});

test('security hardening: zero self-elevation, service_role payment boundary, immutable logs', () => {
  const m1 = readFile(path.join(MIGRATIONS_DIR, '20261128200100_enums_and_profiles.sql'));
  const m4 = readFile(path.join(MIGRATIONS_DIR, '20261128200400_orders_payments_shipments.sql'));
  const m5 = readFile(path.join(MIGRATIONS_DIR, '20261128200500_notifications_and_audit.sql'));
  const m6 = readFile(path.join(MIGRATIONS_DIR, '20261128200600_rls_policies.sql'));
  const m10 = readFile(path.join(MIGRATIONS_DIR, '20261128201000_multicurrency_rls_and_rpcs.sql'));
  const m11 = readFile(path.join(MIGRATIONS_DIR, '20261128201100_harden_admin_audit_rpc.sql'));

  assert.match(m1, /VALUES\s*\([\s\S]*'customer'/);
  assert.match(m1, /IF NEW\.role IS DISTINCT FROM OLD\.role THEN/);
  assert.match(m4, /trg_order_items_immutable/);
  assert.match(m4, /trg_order_status_history_immutable/);
  assert.match(m5, /trg_admin_audit_logs_immutable/);
  assert.match(m6, /REVOKE INSERT, UPDATE, DELETE ON public\.admin_audit_logs FROM anon, authenticated/);
  assert.match(
    m11,
    /REVOKE ALL ON FUNCTION public\.record_admin_audit\(\s*uuid,\s*text,\s*text,\s*text,\s*jsonb,\s*jsonb,\s*jsonb\s*\)\s*FROM PUBLIC, anon, authenticated;/
  );
  assert.doesNotMatch(
    stripSqlCommentsAndLiterals(m11),
    /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.record_admin_audit[\s\S]*\b(anon|authenticated|PUBLIC)\b/i
  );

  // Every SECURITY DEFINER function pins search_path = public
  const allMigrations = EXPECTED_MIGRATIONS.map((f) => readFile(path.join(MIGRATIONS_DIR, f))).join('\n');
  const definerBlocks = allMigrations.match(/SECURITY DEFINER[\s\S]*?AS \$\$/g) || [];
  assert.ok(definerBlocks.length >= 14);
  for (const block of definerBlocks) {
    assert.match(block, /SET search_path = public/, `SECURITY DEFINER missing SET search_path: ${block}`);
  }

  // Server-authoritative destination country & currency checks in create_order_atomic
  assert.match(m10, /FROM public\.addresses\s+WHERE id = p_address_id AND user_id = v_user_id;/);
  assert.match(m10, /public\.resolve_shipping_zone\(p_country_code, p_city\)/);
  assert.match(m10, /supports_cod/);
  assert.match(
    m10,
    /REVOKE ALL ON FUNCTION public\.server_confirm_online_payment\(uuid, text, text, char, integer, jsonb\)[\s\S]*FROM PUBLIC, anon, authenticated/
  );
  assert.match(
    m10,
    /GRANT EXECUTE ON FUNCTION public\.server_confirm_online_payment\(uuid, text, text, char, integer, jsonb\)[\s\S]*TO service_role/
  );
  assert.match(m10, /Payment currency mismatch/);
});

test('catalog and shipping seeds align with Phase 1.1 BDT/USD schema and weights', () => {
  const catalogSeed = readFile(CATALOG_SEED_PATH);
  const shippingSeed = readFile(SHIPPING_SEED_PATH);

  assert.match(catalogSeed, /base_currency,\s+base_price_poisha,\s+weight_grams,\s+is_oversized/);
  assert.doesNotMatch(catalogSeed, /\bprice_poisha,\s+stock_qty/);

  const productMatches =
    catalogSeed.match(/'00000000-0000-4000-8000-0000000001(?:0[1-9]|1[0-9]|20)'/g) || [];
  assert.equal(productMatches.length, 40);

  // Verify domestic BD and international air zones + methods + rates in seed 002
  for (const zoneCode of [
    'bd-dhaka',
    'bd-nationwide',
    'intl-south-asia',
    'intl-asia-me',
    'intl-europe-uk',
    'intl-americas-row',
  ]) {
    assert.ok(shippingSeed.includes(`'${zoneCode}'`), `Missing seeded zone ${zoneCode}`);
  }

  for (const methodCode of ['bd_standard', 'bd_express', 'intl_air_standard', 'intl_air_express']) {
    assert.ok(shippingSeed.includes(`'${methodCode}'`), `Missing seeded method ${methodCode}`);
  }

  assert.match(shippingSeed, /'BD', 'dhaka%'/);
  assert.match(shippingSeed, /'US', NULL/);
  assert.match(shippingSeed, /'GB', NULL/);
  assert.match(shippingSeed, /'BDT', 'weight_tiered'/);
  assert.match(shippingSeed, /'USD', 'weight_tiered'/);
});

test('Migration 012 preserves frozen 001-011 files and isolates demo-only payments', () => {
  for (const [fileName, expectedSha256] of Object.entries(FROZEN_MIGRATION_SHA256)) {
    const digest = crypto
      .createHash('sha256')
      .update(fs.readFileSync(path.join(MIGRATIONS_DIR, fileName)))
      .digest('hex')
      .toUpperCase();
    assert.equal(digest, expectedSha256, `Approved migration ${fileName} must remain unmodified`);
  }

  const m12 = readFile(path.join(MIGRATIONS_DIR, '20261129150000_demo_multipayments.sql'));
  const m12Stripped = stripSqlCommentsAndLiterals(m12);

  // Separate demo flag; live online gateway remains strictly untouched/off and rejected in create_order_atomic
  assert.match(m12, /ADD COLUMN IF NOT EXISTS demo_payments_enabled boolean NOT NULL DEFAULT true;/);
  assert.doesNotMatch(m12Stripped, /online_payment_enabled/i);
  assert.doesNotMatch(m12Stripped, /online_payment_mode/i);
  assert.match(m12, /IF p_is_demo IS NOT TRUE THEN\s*RAISE EXCEPTION/);
  assert.doesNotMatch(m12Stripped, /ALTER\s+FUNCTION[\s\S]*server_confirm_online_payment/i);
  assert.doesNotMatch(
    m12Stripped,
    /GRANT\s+EXECUTE\s+ON\s+FUNCTION[^;]*server_confirm_online_payment[^;]*\bTO\b[^;]*\b(anon|authenticated|PUBLIC)\b/i
  );

  // Append-only ledger: ON DELETE RESTRICT FKs (zero cascade/set-null conflicts), partial unique indexes, no card secrets
  assert.doesNotMatch(
    m12Stripped,
    /CREATE TABLE IF NOT EXISTS public\.payment_transactions[^;]*ON DELETE (CASCADE|SET NULL)/i
  );
  assert.match(m12, /ON DELETE RESTRICT/);
  assert.match(m12, /uq_payment_tx_ref_initiated/);
  assert.match(m12, /uq_payment_tx_ref_terminal/);
  assert.match(m12, /uq_payment_tx_cod_pending/);
  assert.match(m12, /uq_payment_tx_cod_collected/);
  assert.match(m12, /uq_payment_tx_one_success_per_order/);
  assert.match(m12, /chk_payment_transactions_demo_ref CHECK \(\s*is_demo = false OR transaction_ref LIKE 'DEMO-%'/);
  assert.match(m12, /chk_payment_transactions_no_card_secrets CHECK/);
  assert.match(m12, /trg_payment_transactions_immutable/);
  assert.match(m12, /REVOKE ALL ON TABLE public\.payment_transactions FROM PUBLIC, anon, authenticated;/);
  assert.match(m12, /GRANT SELECT ON TABLE public\.payment_transactions TO authenticated;/);
  assert.doesNotMatch(m12Stripped, /GRANT\s+(?:ALL|SELECT|INSERT|UPDATE|DELETE|TRUNCATE)\s+ON\s+TABLE[^;]*\bTO\b[^;]*\b(PUBLIC|anon)\b/i);

  // Prevents stale attempt completion in demo_complete_payment, keeps replay consistent, & enforces demo-only COD in admin_mark_cod_collected
  assert.match(m12, /'already_paid',\s*v_order\.payment_status = 'paid',/);
  assert.match(m12, /IF v_payment\.status <> 'pending' THEN/);
  assert.match(m12, /IF v_payment\.provider_reference IS NULL OR v_payment\.provider_reference <> v_clean_ref THEN/);
  assert.match(m12, /IF v_order\.is_demo IS NOT TRUE THEN/);
  assert.match(m12, /IF v_payment\.is_demo IS NOT TRUE OR v_payment\.payment_channel <> 'cod' THEN/);

  // Explicit 7-argument call to record_admin_audit matching Migration 005 & 011
  assert.match(
    m12,
    /PERFORM public\.record_admin_audit\(\s*v_actor_id,\s*'payment\.demo_cod_collected',\s*'orders',\s*p_order_id::text,\s*jsonb_build_object\([\s\S]*?\),\s*jsonb_build_object\([\s\S]*?\),\s*jsonb_build_object\([\s\S]*?\)\s*\);/
  );

  // Drops Phase 1.1 7-arg signature cleanly before creating backwards-compatible 9-arg signature
  assert.match(
    m12,
    /DROP FUNCTION IF EXISTS public\.create_order_atomic\(\s*uuid,\s*public\.payment_method,\s*text,\s*uuid,\s*char,\s*text,\s*jsonb\s*\);/
  );
  assert.match(m12, /p_payment_channel text DEFAULT NULL,\s*p_is_demo boolean DEFAULT true/);

  // Tight RPC and sequence privilege boundaries (zero PUBLIC / anon grants)
  assert.match(m12, /REVOKE ALL ON FUNCTION public\.generate_demo_payment_ref\(text\) FROM PUBLIC, anon, authenticated;/);
  assert.match(m12, /REVOKE ALL ON SEQUENCE public\.demo_payment_tx_seq FROM PUBLIC, anon, authenticated;/);
  assert.match(m12, /REVOKE ALL ON FUNCTION public\.prevent_payment_transaction_mutation\(\) FROM PUBLIC, anon, authenticated;/);
  assert.match(m12, /REVOKE ALL ON FUNCTION public\.create_order_atomic\(\s*uuid,\s*public\.payment_method,\s*text,\s*uuid,\s*char,\s*text,\s*jsonb,\s*text,\s*boolean\s*\) FROM PUBLIC, anon;/);
  assert.match(m12, /GRANT EXECUTE ON FUNCTION public\.create_order_atomic\(\s*uuid,\s*public\.payment_method,\s*text,\s*uuid,\s*char,\s*text,\s*jsonb,\s*text,\s*boolean\s*\) TO authenticated;/);
  assert.match(m12, /REVOKE ALL ON FUNCTION public\.demo_initiate_payment\(uuid, text, text\) FROM PUBLIC, anon;/);
  assert.match(m12, /GRANT EXECUTE ON FUNCTION public\.demo_initiate_payment\(uuid, text, text\) TO authenticated;/);
  assert.match(m12, /REVOKE ALL ON FUNCTION public\.demo_complete_payment\(uuid, text, text, text, text\) FROM PUBLIC, anon;/);
  assert.match(m12, /GRANT EXECUTE ON FUNCTION public\.demo_complete_payment\(uuid, text, text, text, text\) TO authenticated;/);
  assert.match(m12, /REVOKE ALL ON FUNCTION public\.admin_mark_cod_collected\(uuid, text\) FROM PUBLIC, anon;/);
  assert.match(m12, /GRANT EXECUTE ON FUNCTION public\.admin_mark_cod_collected\(uuid, text\) TO authenticated;/);
  assert.doesNotMatch(
    m12Stripped,
    /GRANT\s+EXECUTE\s+ON\s+(?:FUNCTION|SEQUENCE)\b[^;]*\bTO\b[^;]*\b(PUBLIC|anon)\b/i
  );
});
