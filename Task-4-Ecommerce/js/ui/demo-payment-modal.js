import { formatMinorCurrency } from '../utils.js';
import { setBackgroundShellLocked, trapDialogTabKey } from './dom.js';
import {
  assertNoSensitivePaymentFields,
  completeDemoPayment,
  formatCheckoutRpcError,
  formatOrderStatusLabel,
  formatPaymentStatusLabel,
  getPaymentMethodDisplay,
  SIMULATION_NOTICE,
} from '../services/demo-payment-service.js';

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

function addReceiptRow(container, labelText, valueNodeOrText) {
  const row = el('div', 'receipt-row');
  const label = el('span', '', labelText);
  const val =
    valueNodeOrText instanceof Node
      ? valueNodeOrText
      : el('strong', '', String(valueNodeOrText ?? '--'));
  row.append(label, val);
  container.appendChild(row);
}

/**
 * Safely render a simulated payment / order receipt into a target container via DOM APIs only.
 */
export function renderSimulatedReceiptCard(container, receiptData) {
  if (!container || !receiptData) return;
  assertNoSensitivePaymentFields(receiptData);

  const channelMeta = getPaymentMethodDisplay(receiptData.paymentChannel || receiptData.payment_channel);
  const card = el('div', 'order-receipt-card');

  const refEl = el('strong', 'mono-ref', receiptData.transactionRef || receiptData.transaction_ref || 'DEMO-PENDING');
  addReceiptRow(card, 'Demo Transaction Ref', refEl);
  addReceiptRow(card, 'Order Number', receiptData.orderNumber || receiptData.order_number || '--');
  addReceiptRow(card, 'Payment Method', channelMeta.name);
  addReceiptRow(
    card,
    'Amount',
    formatMinorCurrency(
      Number.isInteger(receiptData.amountMinor) ? receiptData.amountMinor : receiptData.amount_minor || 0,
      receiptData.currency || 'BDT'
    )
  );
  addReceiptRow(card, 'Currency', receiptData.currency || 'BDT');
  addReceiptRow(
    card,
    'Payment Status',
    formatPaymentStatusLabel(
      receiptData.paymentStatus || receiptData.payment_status,
      channelMeta.method,
      true
    )
  );
  addReceiptRow(
    card,
    'Order Status',
    formatOrderStatusLabel(receiptData.orderStatus || receiptData.order_status || receiptData.status)
  );

  const rawTs = receiptData.paidAt || receiptData.paid_at || receiptData.createdAt || receiptData.created_at;
  const formattedTs = rawTs ? new Date(rawTs).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : 'Recorded now';
  addReceiptRow(card, 'Timestamp', formattedTs);

  const noticeStrong = el('strong', '', SIMULATION_NOTICE);
  addReceiptRow(card, 'Simulation Notice', noticeStrong);

  container.replaceChildren(card);
}

/**
 * Interactive provider-inspired Demo Payment Simulator modal.
 * Never collects real card numbers, CVVs, expiries, or PINs.
 */
export function createDemoPaymentModalController() {
  const modal = document.getElementById('demo-payment-modal');
  const backdrop = document.getElementById('demo-payment-backdrop');
  const bannerEl = document.getElementById('demo-gateway-banner');
  const titleEl = document.getElementById('demo-gateway-title');
  const badgeEl = document.getElementById('demo-gateway-badge');
  const orderNumEl = document.getElementById('demo-gateway-order-number');
  const txRefEl = document.getElementById('demo-gateway-tx-ref');
  const amountEl = document.getElementById('demo-gateway-amount');
  const instructionsEl = document.getElementById('demo-gateway-instructions');
  const credentialBoxEl = document.getElementById('demo-gateway-credential-box');
  const testConfirmCheckbox = document.getElementById('demo-card-confirm-checkbox');
  const testConfirmLabel = document.getElementById('demo-card-confirm-label');
  const errorBoxEl = document.getElementById('demo-gateway-error');
  const btnSuccess = document.getElementById('demo-pay-success-btn');
  const btnFail = document.getElementById('demo-pay-fail-btn');
  const btnCancel = document.getElementById('demo-pay-cancel-btn');
  const btnClose = document.getElementById('demo-gateway-close-btn');

  const state = {
    isOpen: false,
    isSubmitting: false,
    session: null,
    client: null,
    onCompleted: null,
    lastFocused: null,
  };

  function setBusy(busy, label = '') {
    state.isSubmitting = busy;
    if (btnSuccess) {
      btnSuccess.disabled = busy;
      btnSuccess.textContent = busy && label === 'succeeded' ? 'Processing Simulation...' : 'Simulate Payment Success';
    }
    if (btnFail) {
      btnFail.disabled = busy;
      btnFail.textContent = busy && label === 'failed' ? 'Recording Failure...' : 'Simulate Payment Failure';
    }
    if (btnCancel) {
      btnCancel.disabled = busy;
      btnCancel.textContent = busy && label === 'cancelled' ? 'Cancelling...' : 'Cancel Payment';
    }
    if (btnClose) btnClose.disabled = busy;
  }

  function showError(msg) {
    if (!errorBoxEl) return;
    errorBoxEl.textContent = msg || '';
    errorBoxEl.hidden = !msg;
    if (msg) {
      errorBoxEl.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function closeModal() {
    if (!modal || !backdrop || !state.isOpen) return;
    state.isOpen = false;
    modal.classList.remove('is-open');
    backdrop.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    modal.hidden = true;
    backdrop.hidden = true;
    setBackgroundShellLocked(false);
    state.lastFocused?.focus?.();
  }

  async function resolveOutcome(outcome) {
    if (!state.isOpen || state.isSubmitting || !state.session || !state.client) {
      return;
    }

    const meta = getPaymentMethodDisplay(state.session.paymentChannel);
    if (outcome === 'succeeded' && meta.kind === 'card' && testConfirmCheckbox && !testConfirmCheckbox.checked) {
      showError('Please tick the simulated card test confirmation checkbox first.');
      testConfirmCheckbox.focus();
      return;
    }

    showError('');
    setBusy(true, outcome);

    try {
      const result = await completeDemoPayment({
        client: state.client,
        orderId: state.session.orderId,
        transactionRef: state.session.transactionRef,
        outcome,
        idempotencyKey: state.session.completeKey,
        note: `Simulated ${meta.shortName} ${outcome} from browser UI`,
      });
      setBusy(false);
      closeModal();
      if (typeof state.onCompleted === 'function') {
        state.onCompleted(result);
      }
    } catch (err) {
      console.error('[AromaByte DemoPaymentModal] resolveOutcome failed:', err);
      setBusy(false);
      showError(formatCheckoutRpcError(err, 'Unable to process simulated payment.'));
    }
  }

  function bindOnce() {
    if (!modal || modal.dataset.bound === 'true') return;
    modal.dataset.bound = 'true';

    btnSuccess?.addEventListener('click', () => resolveOutcome('succeeded'));
    btnFail?.addEventListener('click', () => resolveOutcome('failed'));
    btnCancel?.addEventListener('click', () => resolveOutcome('cancelled'));
    btnClose?.addEventListener('click', () => {
      if (!state.isSubmitting) resolveOutcome('cancelled');
    });
    backdrop?.addEventListener('click', () => {
      if (state.isOpen && !state.isSubmitting) resolveOutcome('cancelled');
    });
    document.addEventListener('keydown', (e) => {
      if (!state.isOpen) return;
      if (e.key === 'Escape' && !state.isSubmitting) {
        e.preventDefault();
        resolveOutcome('cancelled');
        return;
      }
      if (e.key === 'Tab') {
        trapDialogTabKey(e, modal);
      }
    });
  }

  function open({ client, session, onCompleted }) {
    bindOnce();
    if (!modal || !backdrop) return;

    const meta = getPaymentMethodDisplay(session.paymentChannel);
    state.client = client;
    state.session = session;
    state.onCompleted = onCompleted;
    state.lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (bannerEl) bannerEl.style.backgroundColor = meta.accent || '#18181B';
    if (titleEl) titleEl.textContent = meta.name;
    if (badgeEl) badgeEl.textContent = SIMULATION_NOTICE;
    if (orderNumEl) orderNumEl.textContent = session.orderNumber || '--';
    if (txRefEl) txRefEl.textContent = session.transactionRef || '--';
    if (amountEl) amountEl.textContent = formatMinorCurrency(session.amountMinor, session.currency);
    if (instructionsEl) instructionsEl.textContent = meta.fixtureHint || SIMULATION_NOTICE;

    if (credentialBoxEl) {
      if (meta.kind === 'card') {
        credentialBoxEl.hidden = false;
        if (testConfirmCheckbox) testConfirmCheckbox.checked = true;
        if (testConfirmLabel) {
          testConfirmLabel.textContent = `${meta.fixtureCardLabel} — Confirmed for test simulation only (no card number, CVV, or expiry sent).`;
        }
      } else {
        credentialBoxEl.hidden = true;
        if (instructionsEl) {
          instructionsEl.textContent = `${meta.fixtureWallet || ''} · ${meta.fixtureHint}`;
        }
      }
    }

    showError('');
    setBusy(false);

    state.isOpen = true;
    backdrop.hidden = false;
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    void modal.offsetWidth;
    backdrop.classList.add('is-open');
    modal.classList.add('is-open');
    setBackgroundShellLocked(true);
    requestAnimationFrame(() => btnSuccess?.focus());
  }

  return { open, close: closeModal };
}
