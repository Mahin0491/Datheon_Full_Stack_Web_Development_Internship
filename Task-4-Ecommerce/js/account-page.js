import { addToCart, initCart } from './cart.js';
import {
  fetchCustomerNotifications,
  markNotificationRead,
  updateCustomerProfile,
} from './services/account-service.js';
import { syncCartItemMutation } from './services/cart-sync.js';
import {
  deleteCustomerAddress,
  fetchCustomerAddresses,
  saveCustomerAddress,
  SHIPPING_COUNTRIES,
  updateCustomerAddress,
} from './services/checkout-service.js';
import {
  fetchCustomerOrdersWithDetails,
  formatOrderStatusLabel,
  formatPaymentStatusLabel,
  getPaymentMethodDisplay,
} from './services/demo-payment-service.js';
import {
  initSessionManager,
  signOutSession,
  subscribeSession,
} from './services/session-manager.js';
import { getSupabaseRuntime } from './services/supabase-client.js';
import { fetchWishlistItems, removeWishlistItemById } from './services/wishlist-service.js';
import { attachImageFallback, createStockBadge, showToast } from './ui/dom.js';
import { buildStorePageHref, formatMinorCurrency } from './utils.js';

const state = {
  runtime: null,
  session: null,
  activeTab: 'profile',
  addresses: [],
  wishlist: [],
  orders: [],
  notifications: [],
  isBusy: false,
};

let dom = {};

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

function buildPageLink(pageFile, queryParams = '') {
  return buildStorePageHref(pageFile, queryParams);
}

function isLocalHostname() {
  const h = String(globalThis.location?.hostname || '').toLowerCase();
  return h === '127.0.0.1' || h === 'localhost';
}

function queryDom() {
  return {
    brandLink: document.getElementById('account-brand-link'),
    storeLink: document.getElementById('account-store-link'),
    ordersLink: document.getElementById('account-orders-link'),
    checkoutLink: document.getElementById('account-checkout-link'),
    adminLink: document.getElementById('account-admin-link'),
    quickAdminBtn: document.getElementById('account-quick-admin-btn'),
    quickOrdersBtn: document.getElementById('account-quick-orders-btn'),
    signinLink: document.getElementById('account-signin-link'),
    signoutBtn: document.getElementById('account-signout-btn'),
    roleBadge: document.getElementById('account-role-badge'),
    statusBox: document.getElementById('account-status-box'),
    feedback: document.getElementById('account-feedback'),
    workspace: document.getElementById('account-workspace'),
    tabsWrap: document.getElementById('account-tabs'),
    addrCountBadge: document.getElementById('account-addr-count'),
    wishCountBadge: document.getElementById('account-wish-count'),
    panels: {
      profile: document.getElementById('panel-account-profile'),
      addresses: document.getElementById('panel-account-addresses'),
      wishlist: document.getElementById('panel-account-wishlist'),
      orders: document.getElementById('panel-account-orders'),
    },
    profileForm: document.getElementById('account-profile-form'),
    profileEmail: document.getElementById('profile-email'),
    profileFullName: document.getElementById('profile-full-name'),
    profilePhone: document.getElementById('profile-phone'),
    profileSaveBtn: document.getElementById('profile-save-btn'),
    memberSince: document.getElementById('account-member-since'),
    overviewOrders: document.getElementById('overview-order-count'),
    overviewAddresses: document.getElementById('overview-addr-count'),
    overviewWishlist: document.getElementById('overview-wish-count'),
    overviewNotifications: document.getElementById('overview-notif-count'),
    addAddrToggle: document.getElementById('account-add-addr-toggle'),
    addrForm: document.getElementById('account-address-form'),
    accAddrId: document.getElementById('acc-addr-id'),
    accAddrLabel: document.getElementById('acc-addr-label'),
    accAddrRecipient: document.getElementById('acc-addr-recipient'),
    accAddrPhone: document.getElementById('acc-addr-phone'),
    accAddrCountry: document.getElementById('acc-addr-country'),
    accAddrLine1: document.getElementById('acc-addr-line1'),
    accAddrArea: document.getElementById('acc-addr-area'),
    accAddrCity: document.getElementById('acc-addr-city'),
    accAddrPostal: document.getElementById('acc-addr-postal'),
    accAddrDefault: document.getElementById('acc-addr-default'),
    accAddrSaveBtn: document.getElementById('acc-addr-save-btn'),
    accAddrCancelBtn: document.getElementById('acc-addr-cancel-btn'),
    addressesList: document.getElementById('account-addresses-list'),
    wishlistGrid: document.getElementById('account-wishlist-grid'),
    wishlistBrowseLink: document.getElementById('wishlist-browse-link'),
    recentOrdersFullLink: document.getElementById('recent-orders-full-link'),
    recentOrdersList: document.getElementById('account-recent-orders-list'),
    notificationsList: document.getElementById('account-notifications-list'),
    toastRegion: document.getElementById('toast-region'),
  };
}

function setBanner(message, variant = 'error') {
  if (!dom.feedback) return;
  dom.feedback.className = variant === 'success' ? 'auth-banner is-success' : 'auth-banner is-error';
  dom.feedback.textContent = message || '';
  dom.feedback.hidden = !message;
}

function showStatusCard(title, message, href, label, secondary = null) {
  if (!dom.statusBox) return;
  const h = el('h2', 'section-card-title', title);
  const p = el('p', 'page-subtitle', message);
  p.style.margin = '0.5rem 0 1rem';
  const controls = el('div', 'inline-controls');
  const a = el('a', 'btn btn-primary', label);
  a.href = href;
  controls.appendChild(a);
  if (secondary?.href && secondary?.label) {
    const s = el('a', 'btn btn-secondary', secondary.label);
    s.href = secondary.href;
    controls.appendChild(s);
  }
  dom.statusBox.replaceChildren(h, p, controls);
  dom.statusBox.hidden = false;
}

function switchTab(tabKey) {
  const valid = ['profile', 'addresses', 'wishlist', 'orders'].includes(tabKey) ? tabKey : 'profile';
  state.activeTab = valid;
  for (const [key, panel] of Object.entries(dom.panels)) {
    if (panel) panel.hidden = key !== valid;
  }
  for (const btn of dom.tabsWrap?.querySelectorAll('[data-account-tab]') || []) {
    const active = btn.dataset.accountTab === valid;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }
}

function populateCountryDropdown() {
  if (!dom.accAddrCountry) return;
  const frag = document.createDocumentFragment();
  for (const country of SHIPPING_COUNTRIES) {
    const opt = el('option', '', `${country.name} (${country.code})`);
    opt.value = country.code;
    frag.appendChild(opt);
  }
  dom.accAddrCountry.replaceChildren(frag);
}

function resetAddressForm() {
  if (!dom.addrForm) return;
  dom.addrForm.reset();
  if (dom.accAddrId) dom.accAddrId.value = '';
  if (dom.accAddrLabel) dom.accAddrLabel.value = 'Home';
  if (dom.accAddrDefault) dom.accAddrDefault.checked = state.addresses.length === 0;
  dom.addrForm.hidden = true;
}

function openAddressForEdit(addr) {
  if (!dom.addrForm || !addr) return;
  dom.accAddrId.value = addr.id;
  dom.accAddrLabel.value = addr.label || 'Home';
  dom.accAddrRecipient.value = addr.recipient_name || '';
  dom.accAddrPhone.value = addr.phone || '';
  dom.accAddrCountry.value = addr.country_code || 'BD';
  dom.accAddrLine1.value = addr.line1 || '';
  dom.accAddrArea.value = addr.area || '';
  dom.accAddrCity.value = addr.city || '';
  dom.accAddrPostal.value = addr.postal_code || '';
  dom.accAddrDefault.checked = Boolean(addr.is_default);
  dom.addrForm.hidden = false;
  dom.accAddrRecipient.focus();
}

function renderProfileAndOverview() {
  const snap = state.session;
  const profile = snap?.profile || {};
  const user = snap?.user || {};

  if (dom.profileEmail) dom.profileEmail.value = profile.email || user.email || '';
  if (dom.profileFullName) {
    dom.profileFullName.value = profile.full_name || user.user_metadata?.full_name || '';
  }
  if (dom.profilePhone) dom.profilePhone.value = profile.phone || '';
  if (dom.memberSince && profile.created_at) {
    dom.memberSince.textContent = `Joined ${new Date(profile.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`;
  }

  if (dom.overviewOrders) dom.overviewOrders.textContent = String(state.orders.length);
  if (dom.overviewAddresses) dom.overviewAddresses.textContent = String(state.addresses.length);
  if (dom.overviewWishlist) dom.overviewWishlist.textContent = String(state.wishlist.length);
  if (dom.overviewNotifications) {
    const unread = state.notifications.filter((n) => !n.is_read).length;
    dom.overviewNotifications.textContent = String(unread || state.notifications.length);
  }
  if (dom.addrCountBadge) dom.addrCountBadge.textContent = String(state.addresses.length);
  if (dom.wishCountBadge) dom.wishCountBadge.textContent = String(state.wishlist.length);
}

function renderAddresses() {
  if (!dom.addressesList) return;
  if (state.addresses.length === 0) {
    dom.addressesList.replaceChildren(
      el('p', 'choice-card-meta', 'No saved shipping addresses yet. Add your Bangladesh or international address above.')
    );
    return;
  }

  const frag = document.createDocumentFragment();
  for (const addr of state.addresses) {
    const card = el('article', addr.is_default ? 'choice-card is-selected' : 'choice-card');
    card.style.flexDirection = 'column';

    const top = el('div', 'choice-card-top');
    const title = el('strong', 'choice-card-title', `${addr.label} · ${addr.recipient_name}`);
    const badges = el('div', 'inline-controls');
    if (addr.is_default) {
      badges.appendChild(el('span', 'status-badge is-paid', 'Default'));
    }
    badges.appendChild(
      el('span', 'section-step-tag', `${addr.country_code} · ${addr.country_code === 'BD' ? 'BDT' : 'USD'}`)
    );
    top.append(title, badges);

    const line = el(
      'p',
      'choice-card-meta',
      `${addr.line1}${addr.area ? `, ${addr.area}` : ''}, ${addr.city} ${addr.postal_code} · ${addr.phone}`
    );
    line.style.margin = '0.2rem 0 0.65rem';

    const actions = el('div', 'inline-controls');
    const editBtn = el('button', 'btn btn-secondary', 'Edit');
    editBtn.type = 'button';
    editBtn.addEventListener('click', () => openAddressForEdit(addr));

    const delBtn = el('button', 'btn-danger-outline', 'Delete');
    delBtn.type = 'button';
    delBtn.addEventListener('click', async () => {
      setBanner('');
      delBtn.disabled = true;
      try {
        await deleteCustomerAddress({
          client: state.runtime.client,
          userId: state.session.user.id,
          addressId: addr.id,
        });
        await reloadAccountData();
        showToast(dom.toastRegion, 'Shipping address removed.');
      } catch (err) {
        setBanner(err?.message || 'Unable to delete address.');
      } finally {
        delBtn.disabled = false;
      }
    });

    actions.append(editBtn, delBtn);
    card.append(top, line, actions);
    frag.appendChild(card);
  }
  dom.addressesList.replaceChildren(frag);
}

function renderWishlist() {
  if (!dom.wishlistGrid) return;
  if (state.wishlist.length === 0) {
    dom.wishlistGrid.replaceChildren(
      el('p', 'choice-card-meta', 'Your wishlist is empty. Click the heart icon on any product card to save it here.')
    );
    return;
  }

  const frag = document.createDocumentFragment();
  for (const entry of state.wishlist) {
    const product = entry.product;
    const card = el('article', 'product-card');

    const mediaWrap = el('div', 'product-card-media');
    const linkImg = el('a', 'product-media-btn');
    linkImg.href = buildPageLink('product.html', `slug=${encodeURIComponent(product.slug)}`);
    const img = el('img', 'product-media-img');
    img.src = product.image;
    attachImageFallback(img, product.title);
    linkImg.appendChild(img);
    mediaWrap.appendChild(linkImg);

    const body = el('div', 'product-body');
    const meta = el('div', 'product-card-meta-row');
    meta.append(
      el('span', 'category-badge', product.categoryName),
      createStockBadge(product.stockQty, product.lowStockThreshold)
    );

    const titleLink = el('a', 'product-title-btn');
    titleLink.href = buildPageLink('product.html', `slug=${encodeURIComponent(product.slug)}`);
    titleLink.appendChild(el('h3', 'product-title', product.title));

    const footer = el('div', 'product-footer');
    const price = el('span', 'product-price', formatMinorCurrency(product.basePricePoisha, 'BDT'));

    const actions = el('div', 'inline-controls');
    const cartBtn = el('button', 'btn btn-primary', product.stockQty > 0 ? 'Move to Cart' : 'Out of Stock');
    cartBtn.type = 'button';
    cartBtn.disabled = product.stockQty <= 0;
    cartBtn.addEventListener('click', async () => {
      const updated = addToCart(product, 1);
      const qty = updated.find((i) => String(i.id) === String(product.id))?.qty || 1;
      try {
        await syncCartItemMutation({
          client: state.runtime.client,
          userId: state.session.user.id,
          productId: product.id,
          quantity: qty,
        });
      } catch {
        // Keep local cart intact
      }
      showToast(dom.toastRegion, `Added "${product.title.slice(0, 30)}" to cart.`);
    });

    const rmBtn = el('button', 'btn btn-secondary', 'Remove');
    rmBtn.type = 'button';
    rmBtn.addEventListener('click', async () => {
      rmBtn.disabled = true;
      try {
        await removeWishlistItemById({
          client: state.runtime.client,
          wishlistItemId: entry.wishlistItemId,
        });
        await reloadAccountData();
        showToast(dom.toastRegion, 'Removed from wishlist.');
      } catch (err) {
        setBanner(err?.message || 'Unable to remove wishlist item.');
      } finally {
        rmBtn.disabled = false;
      }
    });

    actions.append(cartBtn, rmBtn);
    footer.append(price, actions);
    body.append(meta, titleLink, footer);
    card.append(mediaWrap, body);
    frag.appendChild(card);
  }
  dom.wishlistGrid.replaceChildren(frag);
}

function renderRecentOrdersAndNotifications() {
  if (dom.recentOrdersList) {
    if (state.orders.length === 0) {
      dom.recentOrdersList.replaceChildren(
        el('p', 'choice-card-meta', 'You have not placed any demo orders yet.')
      );
    } else {
      const frag = document.createDocumentFragment();
      for (const order of state.orders.slice(0, 5)) {
        const card = el('div', 'order-summary-btn');
        const top = el('div', 'choice-card-top');
        const meta = getPaymentMethodDisplay(order.payment_channel);
        top.append(
          el('strong', 'mono-ref', order.order_number),
          el('span', 'status-badge is-neutral', formatOrderStatusLabel(order.status))
        );
        const sub = el('div', 'choice-card-top');
        sub.append(
          el('span', 'choice-card-meta', `${meta.shortName} · ${formatPaymentStatusLabel(order.payment_status, order.payment_method, order.is_demo !== false)}`),
          el('strong', '', formatMinorCurrency(order.total_minor, order.currency))
        );
        const link = el('a', 'btn-link', 'Inspect Order & Receipt ->');
        link.href = `${buildPageLink('orders.html')}#order/${encodeURIComponent(order.order_number)}`;
        card.append(top, sub, link);
        frag.appendChild(card);
      }
      dom.recentOrdersList.replaceChildren(frag);
    }
  }

  if (dom.notificationsList) {
    if (state.notifications.length === 0) {
      dom.notificationsList.replaceChildren(
        el('p', 'choice-card-meta', 'No order or shipment notifications yet.')
      );
    } else {
      const frag = document.createDocumentFragment();
      for (const notif of state.notifications) {
        const item = el('div', 'choice-card');
        item.style.flexDirection = 'column';
        const top = el('div', 'choice-card-top');
        top.append(
          el('strong', 'choice-card-title', notif.title),
          el('span', 'timeline-time', new Date(notif.created_at).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' }))
        );
        const msg = el('p', 'choice-card-meta', notif.message || '');
        msg.style.margin = '0.2rem 0 0.45rem';
        item.append(top, msg);

        if (notif.link_path) {
          const match = notif.link_path.match(/#(?:orders?|tracking)\/([A-Za-z0-9_-]+)/i);
          if (match) {
            const viewLink = el('a', 'btn-link', 'Open Order Details');
            viewLink.href = `${buildPageLink('orders.html')}#order/${encodeURIComponent(match[1])}`;
            viewLink.addEventListener('click', () => {
              if (!notif.is_read) {
                markNotificationRead({
                  client: state.runtime.client,
                  userId: state.session.user.id,
                  notificationId: notif.id,
                });
              }
            });
            item.appendChild(viewLink);
          }
        }
        frag.appendChild(item);
      }
      dom.notificationsList.replaceChildren(frag);
    }
  }
}

async function reloadAccountData() {
  if (!state.runtime?.client || !state.session?.user?.id) return;
  const userId = state.session.user.id;
  const client = state.runtime.client;
  const [addresses, wishlist, orders, notifications] = await Promise.all([
    fetchCustomerAddresses({ client, userId }),
    fetchWishlistItems({ client, userId }),
    fetchCustomerOrdersWithDetails({ client, userId }),
    fetchCustomerNotifications({ client, userId }),
  ]);

  state.addresses = addresses;
  state.wishlist = wishlist;
  state.orders = orders;
  state.notifications = notifications;

  renderProfileAndOverview();
  renderAddresses();
  renderWishlist();
  renderRecentOrdersAndNotifications();
}

function handleHashNavigation() {
  const hash = String(globalThis.location?.hash || '').trim();
  const trackMatch = hash.match(/#(?:orders?|tracking)\/([A-Za-z0-9_-]+)/i);
  if (trackMatch) {
    globalThis.location.replace(
      `${buildPageLink('orders.html')}#order/${encodeURIComponent(trackMatch[1].toUpperCase())}`
    );
    return true;
  }
  const lower = hash.toLowerCase();
  if (lower === '#addresses') switchTab('addresses');
  else if (lower === '#wishlist') switchTab('wishlist');
  else if (lower === '#orders') switchTab('orders');
  return false;
}

function bindEvents() {
  dom.tabsWrap?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-account-tab]');
    if (!btn) return;
    switchTab(btn.dataset.accountTab);
  });

  dom.profileForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.runtime?.client || !state.session?.user) return;
    setBanner('');
    dom.profileSaveBtn.disabled = true;
    try {
      const updated = await updateCustomerProfile({
        client: state.runtime.client,
        userId: state.session.user.id,
        fullName: dom.profileFullName.value,
        phone: dom.profilePhone.value,
      });
      state.session = { ...state.session, profile: updated };
      renderProfileAndOverview();
      setBanner('Profile updated successfully.', 'success');
      showToast(dom.toastRegion, 'Profile saved.');
    } catch (err) {
      setBanner(err?.message || 'Unable to update profile.', 'error');
    } finally {
      dom.profileSaveBtn.disabled = false;
    }
  });

  dom.addAddrToggle?.addEventListener('click', () => {
    if (dom.addrForm.hidden) {
      dom.accAddrId.value = '';
      dom.addrForm.reset();
      dom.accAddrLabel.value = 'Home';
      dom.accAddrRecipient.value = state.session?.profile?.full_name || '';
      dom.accAddrPhone.value = state.session?.profile?.phone || '';
      dom.accAddrDefault.checked = state.addresses.length === 0;
      dom.addrForm.hidden = false;
      dom.accAddrRecipient.focus();
    } else {
      resetAddressForm();
    }
  });

  dom.accAddrCancelBtn?.addEventListener('click', resetAddressForm);

  dom.addrForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.runtime?.client || !state.session?.user) return;
    setBanner('');
    dom.accAddrSaveBtn.disabled = true;
    const payload = {
      label: dom.accAddrLabel.value,
      recipientName: dom.accAddrRecipient.value,
      phone: dom.accAddrPhone.value,
      countryCode: dom.accAddrCountry.value,
      line1: dom.accAddrLine1.value,
      area: dom.accAddrArea.value,
      city: dom.accAddrCity.value,
      postalCode: dom.accAddrPostal.value,
    };
    const editId = dom.accAddrId.value.trim();
    const isDefault = Boolean(dom.accAddrDefault.checked);

    try {
      if (editId) {
        await updateCustomerAddress({
          client: state.runtime.client,
          userId: state.session.user.id,
          addressId: editId,
          input: payload,
          isDefault,
        });
        showToast(dom.toastRegion, 'Shipping address updated.');
      } else {
        await saveCustomerAddress({
          client: state.runtime.client,
          userId: state.session.user.id,
          input: payload,
          isDefault,
        });
        showToast(dom.toastRegion, 'New shipping address saved.');
      }
      resetAddressForm();
      await reloadAccountData();
    } catch (err) {
      setBanner(err?.message || 'Unable to save address.', 'error');
    } finally {
      dom.accAddrSaveBtn.disabled = false;
    }
  });

  dom.signoutBtn?.addEventListener('click', async () => {
    await signOutSession();
    globalThis.location.href = buildPageLink('index.html');
  });
}

async function initAccountPage() {
  if (handleHashNavigation()) return;
  dom = queryDom();
  initCart();
  populateCountryDropdown();
  bindEvents();

  if (dom.brandLink) dom.brandLink.href = buildPageLink('index.html');
  if (dom.storeLink) dom.storeLink.href = buildPageLink('index.html');
  if (dom.ordersLink) dom.ordersLink.href = buildPageLink('orders.html');
  if (dom.checkoutLink) dom.checkoutLink.href = buildPageLink('checkout.html');
  if (dom.adminLink) dom.adminLink.href = buildPageLink('admin.html');
  if (dom.quickAdminBtn) dom.quickAdminBtn.href = buildPageLink('admin.html');
  if (dom.quickOrdersBtn) dom.quickOrdersBtn.href = buildPageLink('orders.html');
  if (dom.wishlistBrowseLink) dom.wishlistBrowseLink.href = buildPageLink('index.html');
  if (dom.recentOrdersFullLink) dom.recentOrdersFullLink.href = buildPageLink('orders.html');

  state.runtime = await getSupabaseRuntime();
  if (!state.runtime.configured || !state.runtime.client) {
    showStatusCard(
      'Supabase Connection Required',
      'Customer account features require connecting your Supabase project (?local_config=1).',
      isLocalHostname() ? './account.html?local_config=1' : buildPageLink('index.html'),
      isLocalHostname() ? 'Connect Local Supabase (?local_config=1)' : 'Back to Storefront',
      isLocalHostname() ? { href: buildPageLink('index.html'), label: 'Back to Storefront' } : null
    );
    return;
  }

  let resolveFirstSession;
  const firstSessionReady = new Promise((res) => {
    resolveFirstSession = res;
  });

  subscribeSession((snap) => {
    state.session = snap;
    if (snap?.initialized) resolveFirstSession(snap);
  });

  const snap = await initSessionManager({ runtimeOverride: state.runtime });
  await firstSessionReady;

  if (snap.status !== 'authenticated' || !snap.user) {
    const authHref = `${buildPageLink('auth.html', `next=${encodeURIComponent(buildPageLink('account.html'))}`)}#login`;
    if (dom.signinLink) {
      dom.signinLink.hidden = false;
      dom.signinLink.href = authHref;
    }
    showStatusCard(
      'Sign In to View Your Account',
      'Manage your personal details, delivery addresses, wishlist items, and order updates after signing in.',
      authHref,
      'Sign In to Continue'
    );
    return;
  }

  if (dom.signoutBtn) dom.signoutBtn.hidden = false;
  const isAdmin = snap.profile?.role === 'admin' && snap.profile?.is_active !== false;
  if (dom.roleBadge) {
    dom.roleBadge.textContent = isAdmin ? 'Admin · Store Account' : 'Customer Account';
  }
  if (dom.adminLink) dom.adminLink.hidden = !isAdmin;
  if (dom.quickAdminBtn) dom.quickAdminBtn.hidden = !isAdmin;

  dom.statusBox.hidden = true;
  dom.workspace.hidden = false;
  await reloadAccountData();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAccountPage, { once: true });
  } else {
    initAccountPage();
  }
}
