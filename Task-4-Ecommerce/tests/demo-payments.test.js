import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SIMULATION_NOTICE,
  SUPPORTED_PAYMENT_CHANNELS,
  DEMO_PAYMENT_METHODS,
  assertNoSensitivePaymentFields,
  isValidDemoTransactionRef,
  getEligiblePaymentMethods,
  isMethodEligibleForContext,
  formatPaymentStatusLabel,
  formatOrderStatusLabel,
  createOrderWithDemoPayment,
  initiateDemoPayment,
  completeDemoPayment,
  cancelCustomerOrder,
  adminSimulateCodCollection,
} from '../js/services/demo-payment-service.js';

import {
  resolveOrderCurrencyForCountry,
  validateShippingAddressInput,
  summarizeCartForServerQuote,
  fetchServerOrderPricingQuote,
} from '../js/services/checkout-service.js';

const ADDR_UUID = '11111111-1111-4111-8111-111111111111';
const SHIP_UUID = '22222222-2222-4222-8222-222222222222';
const ORDER_UUID = '33333333-3333-4333-8333-333333333333';
const PROD_UUID = '00000000-0000-4000-8000-000000000101';

test('demo-payment-service exposes approved channels and exact simulation notice', () => {
  assert.equal(SIMULATION_NOTICE, 'Simulation Mode — No Real Money Transferred.');
  assert.deepEqual(SUPPORTED_PAYMENT_CHANNELS, [
    'cod',
    'bkash',
    'nagad',
    'rocket',
    'visa',
    'mastercard',
  ]);
  for (const ch of SUPPORTED_PAYMENT_CHANNELS) {
    assert.ok(DEMO_PAYMENT_METHODS[ch], `Missing metadata for ${ch}`);
  }
});

test('Bangladesh vs International payment method eligibility rules are strictly enforced', () => {
  const bdMethods = getEligiblePaymentMethods({
    countryCode: 'bd',
    currency: 'bdt',
    supportsCod: true,
  });
  assert.deepEqual(
    bdMethods.map((m) => m.channel),
    ['cod', 'bkash', 'nagad', 'rocket', 'visa', 'mastercard']
  );

  const bdExpressNoCod = getEligiblePaymentMethods({
    countryCode: 'BD',
    currency: 'BDT',
    supportsCod: false,
  });
  assert.deepEqual(
    bdExpressNoCod.map((m) => m.channel),
    ['bkash', 'nagad', 'rocket', 'visa', 'mastercard']
  );

  const intlMethods = getEligiblePaymentMethods({
    countryCode: 'US',
    currency: 'USD',
    supportsCod: true,
  });
  assert.deepEqual(
    intlMethods.map((m) => m.channel),
    ['visa', 'mastercard']
  );
  assert.equal(isMethodEligibleForContext('cod', { countryCode: 'US', currency: 'USD', supportsCod: true }), false);
  assert.equal(isMethodEligibleForContext('bkash', { countryCode: 'US', currency: 'USD', supportsCod: true }), false);
  assert.equal(isMethodEligibleForContext('nagad', { countryCode: 'GB', currency: 'USD', supportsCod: false }), false);
  assert.equal(isMethodEligibleForContext('rocket', { countryCode: 'AE', currency: 'USD', supportsCod: false }), false);
  assert.equal(isMethodEligibleForContext('visa', { countryCode: 'US', currency: 'USD', supportsCod: false }), true);
  assert.equal(isMethodEligibleForContext('mastercard', { countryCode: 'US', currency: 'USD', supportsCod: false }), true);

  // Even BD destination switched to non-BDT restricts local wallets/COD
  assert.deepEqual(
    getEligiblePaymentMethods({ countryCode: 'BD', currency: 'USD', supportsCod: true }).map((m) => m.channel),
    ['visa', 'mastercard']
  );
});

test('assertNoSensitivePaymentFields rejects real card/PIN/CVV keys even when nested', () => {
  assert.doesNotThrow(() =>
    assertNoSensitivePaymentFields({ orderId: ORDER_UUID, note: 'Deliver after 5 PM', meta: { ref: 'DEMO-OK' } })
  );

  for (const key of ['card_number', 'cardNumber', 'pan', 'cvv', 'cvc', 'expiry', 'exp_month', 'exp_year', 'pin', 'mpin']) {
    assert.throws(
      () => assertNoSensitivePaymentFields({ wrapper: { [key]: '1234' } }),
      /SECURITY BLOCKED/
    );
  }
});

test('isValidDemoTransactionRef accepts server DEMO-* refs and rejects unsafe formats', () => {
  assert.equal(isValidDemoTransactionRef('DEMO-BKASH-20261129-000001'), true);
  assert.equal(isValidDemoTransactionRef('DEMO-CODCOL-20261129-000042'), true);
  assert.equal(isValidDemoTransactionRef('DEMO-VISA-20261129-0009'), true);

  assert.equal(isValidDemoTransactionRef('LIVE-VISA-20261129-000001'), false);
  assert.equal(isValidDemoTransactionRef('BKASH-20261129-000001'), false);
  assert.equal(isValidDemoTransactionRef('DEMO-1-20261129-1'), false);
  assert.equal(isValidDemoTransactionRef(''), false);
  assert.equal(isValidDemoTransactionRef(null), false);
});

test('createOrderWithDemoPayment invokes create_order_atomic with 9 demo-aware parameters', async () => {
  const calls = [];
  const mockClient = {
    async rpc(fnName, params) {
      calls.push({ fnName, params });
      return {
        data: {
          order_id: ORDER_UUID,
          order_number: 'AB-20261129-0001',
          payment_method: params.p_payment_method,
          payment_channel: params.p_payment_channel,
          payment_status: params.p_payment_method === 'cod' ? 'unpaid' : 'pending',
          is_demo: true,
          simulation_notice: SIMULATION_NOTICE,
        },
        error: null,
      };
    },
  };

  await assert.rejects(
    () => createOrderWithDemoPayment({ client: mockClient, addressId: 'bad-id', paymentChannel: 'bkash' }),
    /valid shipping address/
  );
  await assert.rejects(
    () => createOrderWithDemoPayment({ client: mockClient, addressId: ADDR_UUID, paymentChannel: 'paypal' }),
    /supported demo payment method/
  );
  await assert.rejects(
    () =>
      createOrderWithDemoPayment({
        client: mockClient,
        addressId: ADDR_UUID,
        paymentChannel: 'visa',
        items: [{ product_id: PROD_UUID, quantity: 1, cvv: '999' }],
      }),
    /SECURITY BLOCKED/
  );

  const res = await createOrderWithDemoPayment({
    client: mockClient,
    addressId: ADDR_UUID,
    shippingMethodId: SHIP_UUID,
    paymentChannel: 'nagad',
    requestedCurrency: 'BDT',
    customerNote: '  Leave at reception  ',
    items: [{ product_id: PROD_UUID, quantity: 2 }],
    idempotencyKey: 'order-test-12345',
  });

  assert.equal(res.payment_channel, 'nagad');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].fnName, 'create_order_atomic');
  assert.deepEqual(calls[0].params, {
    p_address_id: ADDR_UUID,
    p_payment_method: 'online',
    p_idempotency_key: 'order-test-12345',
    p_shipping_method_id: SHIP_UUID,
    p_requested_currency: 'BDT',
    p_customer_note: 'Leave at reception',
    p_items: [{ product_id: PROD_UUID, quantity: 2 }],
    p_payment_channel: 'nagad',
    p_is_demo: true,
  });
});

test('initiateDemoPayment & completeDemoPayment handle success, failure, cancellation, and replays', async () => {
  const rpcCalls = [];
  const mockClient = {
    async rpc(fnName, params) {
      rpcCalls.push({ fnName, params });
      if (fnName === 'demo_initiate_payment') {
        return {
          data: {
            idempotent_replay: false,
            order_id: params.p_order_id,
            transaction_ref: 'DEMO-ROCKET-20261129-000011',
            payment_channel: params.p_payment_channel,
            amount_minor: 185000,
            currency: 'BDT',
            simulation_notice: SIMULATION_NOTICE,
          },
          error: null,
        };
      }
      if (fnName === 'demo_complete_payment') {
        return {
          data: {
            idempotent_replay: params.p_idempotency_key === 'done-replay-key',
            order_id: params.p_order_id,
            transaction_ref: params.p_transaction_ref,
            payment_status: params.p_outcome === 'succeeded' ? 'paid' : params.p_outcome,
            order_status: params.p_outcome === 'succeeded' ? 'confirmed' : 'pending_payment',
            simulation_notice: SIMULATION_NOTICE,
          },
          error: null,
        };
      }
      throw new Error(`Unexpected RPC ${fnName}`);
    },
  };

  const session = await initiateDemoPayment({
    client: mockClient,
    orderId: ORDER_UUID,
    paymentChannel: 'rocket',
    idempotencyKey: 'init-key-123456',
  });
  assert.equal(session.transaction_ref, 'DEMO-ROCKET-20261129-000011');

  await assert.rejects(
    () =>
      completeDemoPayment({
        client: mockClient,
        orderId: ORDER_UUID,
        transactionRef: 'LIVE-BAD-REF',
        outcome: 'succeeded',
      }),
    /Invalid DEMO transaction reference/
  );
  await assert.rejects(
    () =>
      completeDemoPayment({
        client: mockClient,
        orderId: ORDER_UUID,
        transactionRef: session.transaction_ref,
        outcome: 'approved',
      }),
    /Invalid simulated payment outcome/
  );

  const failed = await completeDemoPayment({
    client: mockClient,
    orderId: ORDER_UUID,
    transactionRef: session.transaction_ref,
    outcome: 'failed',
    idempotencyKey: 'done-fail-1234',
    note: 'Simulated insufficient demo balance',
  });
  assert.equal(failed.payment_status, 'failed');
  assert.equal(failed.order_status, 'pending_payment');

  const cancelled = await completeDemoPayment({
    client: mockClient,
    orderId: ORDER_UUID,
    transactionRef: session.transaction_ref,
    outcome: 'cancelled',
    idempotencyKey: 'done-cancel-1234',
  });
  assert.equal(cancelled.payment_status, 'cancelled');

  const succeeded = await completeDemoPayment({
    client: mockClient,
    orderId: ORDER_UUID,
    transactionRef: session.transaction_ref,
    outcome: 'succeeded',
    idempotencyKey: 'done-replay-key',
  });
  assert.equal(succeeded.idempotent_replay, true);
  assert.equal(succeeded.payment_status, 'paid');
  assert.equal(succeeded.order_status, 'confirmed');
  assert.equal(rpcCalls.length, 4);
});

test('cancelCustomerOrder and adminSimulateCodCollection wrap RPCs and format status labels', async () => {
  const seen = [];
  const mockClient = {
    async rpc(fnName, params) {
      seen.push({ fnName, params });
      return {
        data: {
          order_id: params.p_order_id,
          transaction_ref: 'DEMO-CODCOL-20261129-000008',
          payment_status: 'paid',
          simulation_notice: SIMULATION_NOTICE,
        },
        error: null,
      };
    },
  };

  await cancelCustomerOrder({ client: mockClient, orderId: ORDER_UUID, reason: 'Changed item' });
  const cod = await adminSimulateCodCollection({
    client: mockClient,
    orderId: ORDER_UUID,
    note: 'Courier cash verified',
  });

  assert.equal(seen[0].fnName, 'cancel_customer_order');
  assert.equal(seen[1].fnName, 'admin_mark_cod_collected');
  assert.equal(cod.transaction_ref, 'DEMO-CODCOL-20261129-000008');

  assert.equal(formatPaymentStatusLabel('unpaid', 'cod', true), 'Pending / Uncollected (Demo COD)');
  assert.equal(formatPaymentStatusLabel('paid', 'cod', true), 'COD Collected (Demo — No Real Money)');
  assert.equal(formatPaymentStatusLabel('paid', 'online', true), 'Paid (Demo — No Real Money)');
  assert.equal(formatOrderStatusLabel('pending_payment'), 'Awaiting Demo Payment');
});

test('checkout-service currency routing, address validation, and cart summarization behave deterministically', async () => {
  assert.equal(resolveOrderCurrencyForCountry('BD'), 'BDT');
  assert.equal(resolveOrderCurrencyForCountry('us'), 'USD');

  const badAddr = validateShippingAddressInput({ recipientName: 'A', phone: '123', line1: 'x', city: 'y', postalCode: '1', countryCode: 'BD' });
  assert.equal(badAddr.valid, false);

  const okAddr = validateShippingAddressInput({
    label: 'Office',
    recipientName: 'Tariqul Islam',
    phone: '+8801711000000',
    line1: 'House 12, Road 4, Banani',
    area: 'Banani',
    city: 'Dhaka',
    postalCode: '1213',
    countryCode: 'bd',
  });
  assert.equal(okAddr.valid, true);
  assert.equal(okAddr.value.country_code, 'BD');

  const summaryBdt = summarizeCartForServerQuote(
    [
      { id: PROD_UUID, qty: 2, basePricePoisha: 95000, weightGrams: 600, isOversized: false },
      { id: 'not-a-uuid', qty: 1, basePricePoisha: 10000, weightGrams: 100, isOversized: true },
      { id: PROD_UUID, qty: 0, basePricePoisha: 50000 },
    ],
    'BDT'
  );
  assert.equal(summaryBdt.subtotalMinor, 200000);
  assert.equal(summaryBdt.totalWeightGrams, 1300);
  assert.equal(summaryBdt.hasOversized, true);
  assert.equal(summaryBdt.itemCount, 3);
  assert.deepEqual(summaryBdt.orderItemsPayload, [{ product_id: PROD_UUID, quantity: 2 }]);

  let quotedArgs = null;
  await fetchServerOrderPricingQuote({
    client: {
      async rpc(name, args) {
        assert.equal(name, 'calculate_order_pricing');
        quotedArgs = args;
        return { data: { currency: 'USD', total_minor: 2450 }, error: null };
      },
    },
    subtotalMinor: 1950,
    currency: 'USD',
    countryCode: 'us',
    city: 'Austin',
    shippingMethodId: SHIP_UUID,
    totalWeightGrams: 800,
    hasOversized: false,
  });
  assert.equal(quotedArgs.p_country_code, 'US');
  assert.equal(quotedArgs.p_shipping_method_id, SHIP_UUID);
});
