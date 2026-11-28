/**
 * ============================================================================
 * SOCIAL LINKS MANAGEMENT MODULE (public.social_links)
 * ============================================================================
 */

import { isSafeUrl } from '../supabase-client.js';
import {
  el,
  clearElement,
  showToast,
  confirmAction,
  formatDatabaseError
} from '../utils.js';

/**
 * Renders the Social Links CRUD interface.
 * @param {HTMLElement} container
 * @param {object} ctx
 */
export async function renderSocialLinksSection(container, ctx) {
  let allLinks = [];

  const toolbar = el('div', { className: 'section-toolbar' },
    el('span', { className: 'form-hint' }, 'Links with "Visible" enabled appear in your public Hero and Contact sections.'),
    el('button', {
      type: 'button',
      className: 'btn btn-primary',
      onClick: () => openSocialModal(null)
    }, '+ Add Social Link')
  );

  const listWrap = el('div');
  clearElement(container);
  container.append(toolbar, listWrap);

  async function loadLinks() {
    clearElement(listWrap);
    listWrap.appendChild(el('div', { className: 'card', style: 'text-align:center; color: var(--muted);' }, 'Loading social links...'));

    const { data, error } = await ctx.supabase
      .from('social_links')
      .select('*')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: true });

    if (error) {
      clearElement(listWrap);
      listWrap.appendChild(el('div', { className: 'alert alert-error' }, formatDatabaseError(error)));
      return;
    }

    allLinks = data || [];
    renderList();
  }

  function renderList() {
    clearElement(listWrap);

    if (allLinks.length === 0) {
      listWrap.appendChild(
        el('div', { className: 'empty-state' },
          el('h3', {}, 'No social links yet'),
          el('p', {}, 'Add GitHub, LinkedIn, X, or email links.'),
          el('button', { type: 'button', className: 'btn btn-primary btn-sm', onClick: () => openSocialModal(null) }, '+ Add Social Link')
        )
      );
      return;
    }

    const tbody = el('tbody');
    allLinks.forEach(item => {
      const safeUrl = isSafeUrl(item.url, { allowMailto: true }) ? item.url : null;

      const row = el('tr', {},
        el('td', {}, String(item.display_order ?? 0)),
        el('td', {}, el('strong', {}, item.platform)),
        el('td', {},
          safeUrl
            ? el('a', { href: safeUrl, target: '_blank', rel: 'noopener noreferrer', style: 'color: var(--accent); word-break: break-all;' }, item.url)
            : el('span', { className: 'form-hint' }, item.url || '(URL not configured yet)')
        ),
        el('td', {},
          el('span', { className: `badge ${item.is_visible ? 'badge-visible' : 'badge-hidden'}` }, item.is_visible ? 'Visible' : 'Hidden')
        ),
        el('td', {},
          el('div', { className: 'row-actions' },
            el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              onClick: () => openSocialModal(item)
            }, 'Edit'),
            el('button', {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              onClick: async () => {
                if (!item.is_visible && !isSafeUrl(item.url, { allowMailto: true })) {
                  showToast('Configure a valid http(s) or mailto URL before making this link visible.', 'warning');
                  openSocialModal(item);
                  return;
                }
                const { error } = await ctx.supabase
                  .from('social_links')
                  .update({ is_visible: !item.is_visible })
                  .eq('id', item.id);
                if (error) {
                  showToast(formatDatabaseError(error), 'error');
                } else {
                  showToast(`Social link ${item.is_visible ? 'hidden' : 'shown'}.`, 'success');
                  await loadLinks();
                }
              }
            }, item.is_visible ? 'Hide' : 'Show'),
            el('button', {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              onClick: async () => {
                const ok = await confirmAction({
                  title: 'Delete Social Link',
                  message: `Delete "${item.platform}" social link?`,
                  confirmLabel: 'Delete'
                });
                if (!ok) return;
                const { error } = await ctx.supabase.from('social_links').delete().eq('id', item.id);
                if (error) {
                  showToast(formatDatabaseError(error), 'error');
                } else {
                  showToast('Social link deleted.', 'success');
                  await loadLinks();
                }
              }
            }, 'Delete')
          )
        )
      );
      tbody.appendChild(row);
    });

    listWrap.appendChild(
      el('div', { className: 'data-table-wrap' },
        el('table', { className: 'data-table' },
          el('thead', {},
            el('tr', {},
              el('th', {}, 'Order'),
              el('th', {}, 'Platform'),
              el('th', {}, 'URL'),
              el('th', {}, 'Visibility'),
              el('th', {}, 'Actions')
            )
          ),
          tbody
        )
      )
    );
  }

  function openSocialModal(existing) {
    const isEdit = Boolean(existing?.id);
    const form = el('form');

    const platformInput = el('input', {
      type: 'text',
      className: 'form-control',
      required: true,
      value: existing?.platform || '',
      placeholder: 'e.g. GitHub, LinkedIn, Email'
    });
    const urlInput = el('input', {
      type: 'text',
      className: 'form-control',
      value: existing?.url || '',
      placeholder: 'https://github.com/username or mailto:you@domain.com'
    });
    const orderInput = el('input', {
      type: 'number',
      className: 'form-control',
      value: String(existing?.display_order ?? allLinks.length + 1)
    });
    const visibleCheck = el('input', {
      type: 'checkbox',
      checked: existing ? Boolean(existing.is_visible) : true
    });

    const modalAlert = el('div', { className: 'alert alert-error hidden', role: 'alert' });
    const submitBtn = el('button', { type: 'submit', className: 'btn btn-primary' }, isEdit ? 'Save Changes' : 'Add Social Link');

    form.append(
      modalAlert,
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Platform Name *'), platformInput),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Display Order'), orderInput)
      ),
      el('div', { className: 'form-group' },
        el('label', { className: 'form-label' }, 'Profile URL'),
        urlInput,
        el('p', { className: 'form-hint' }, 'Allowed schemes: https://, http://, or mailto:')
      ),
      el('div', { className: 'form-group' },
        el('label', { className: 'checkbox-label' }, visibleCheck, el('span', {}, 'Visible on public portfolio'))
      ),
      el('div', { className: 'dialog-footer' },
        el('button', { type: 'button', className: 'btn btn-secondary', onClick: () => ctx.closeDialog() }, 'Cancel'),
        submitBtn
      )
    );

    form.addEventListener('submit', async event => {
      event.preventDefault();
      modalAlert.classList.add('hidden');

      const platform = platformInput.value.trim();
      const url = urlInput.value.trim();
      const isVisible = Boolean(visibleCheck.checked);

      if (!platform) {
        modalAlert.textContent = 'Platform name is required.';
        modalAlert.classList.remove('hidden');
        return;
      }
      if (isVisible && !url) {
        modalAlert.textContent = 'A URL is required when the social link is set to Visible.';
        modalAlert.classList.remove('hidden');
        return;
      }
      if (url && !isSafeUrl(url, { allowMailto: true })) {
        modalAlert.textContent = 'URL must start with https://, http://, or mailto:.';
        modalAlert.classList.remove('hidden');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';

      const payload = {
        platform,
        url,
        display_order: Number.parseInt(orderInput.value, 10) || 0,
        is_visible: isVisible
      };

      try {
        const res = isEdit
          ? await ctx.supabase.from('social_links').update(payload).eq('id', existing.id)
          : await ctx.supabase.from('social_links').insert(payload);
        if (res.error) throw res.error;

        ctx.closeDialog();
        showToast(isEdit ? 'Social link updated.' : 'Social link added.', 'success');
        await loadLinks();
      } catch (err) {
        modalAlert.textContent = formatDatabaseError(err);
        modalAlert.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = isEdit ? 'Save Changes' : 'Add Social Link';
      }
    });

    ctx.openDialog(isEdit ? `Edit Social Link: ${existing.platform}` : 'Add Social Link', form);
  }

  await loadLinks();
}
