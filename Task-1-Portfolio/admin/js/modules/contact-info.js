/**
 * ============================================================================
 * CONTACT INFORMATION MANAGEMENT MODULE (public.contact_info)
 * ============================================================================
 */

import {
  el,
  clearElement,
  showToast,
  confirmAction,
  formatDatabaseError
} from '../utils.js';

const CONTACT_TYPES = ['email', 'location', 'phone', 'availability', 'website', 'other'];

/**
 * Renders the Contact Information CRUD interface.
 * @param {HTMLElement} container
 * @param {object} ctx
 */
export async function renderContactInfoSection(container, ctx) {
  let allContacts = [];

  const toolbar = el('div', { className: 'section-toolbar' },
    el('span', { className: 'form-hint' }, 'Public contact items displayed in your portfolio Contact section.'),
    el('button', {
      type: 'button',
      className: 'btn btn-primary',
      onClick: () => openContactModal(null)
    }, '+ Add Contact Item')
  );

  const listWrap = el('div');
  clearElement(container);
  container.append(toolbar, listWrap);

  async function loadContacts() {
    clearElement(listWrap);
    listWrap.appendChild(el('div', { className: 'card', style: 'text-align:center; color: var(--muted);' }, 'Loading contact info...'));

    const { data, error } = await ctx.supabase
      .from('contact_info')
      .select('*')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: true });

    if (error) {
      clearElement(listWrap);
      listWrap.appendChild(el('div', { className: 'alert alert-error' }, formatDatabaseError(error)));
      return;
    }

    allContacts = data || [];
    renderList();
  }

  function renderList() {
    clearElement(listWrap);

    if (allContacts.length === 0) {
      listWrap.appendChild(
        el('div', { className: 'empty-state' },
          el('h3', {}, 'No contact items yet'),
          el('p', {}, 'Add your public email, location, or availability info.'),
          el('button', { type: 'button', className: 'btn btn-primary btn-sm', onClick: () => openContactModal(null) }, '+ Add Contact Item')
        )
      );
      return;
    }

    const tbody = el('tbody');
    allContacts.forEach(item => {
      const row = el('tr', {},
        el('td', {}, String(item.display_order ?? 0)),
        el('td', {}, el('span', { className: 'tag-chip' }, item.contact_type)),
        el('td', {}, el('strong', {}, item.label)),
        el('td', {}, item.value || el('span', { className: 'form-hint' }, '(Not configured)')),
        el('td', {},
          el('span', { className: `badge ${item.is_visible ? 'badge-visible' : 'badge-hidden'}` }, item.is_visible ? 'Visible' : 'Hidden')
        ),
        el('td', {},
          el('div', { className: 'row-actions' },
            el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              onClick: () => openContactModal(item)
            }, 'Edit'),
            el('button', {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              onClick: async () => {
                if (!item.is_visible && !item.value?.trim()) {
                  showToast('Enter a value before making this contact item visible.', 'warning');
                  openContactModal(item);
                  return;
                }
                const { error } = await ctx.supabase
                  .from('contact_info')
                  .update({ is_visible: !item.is_visible })
                  .eq('id', item.id);
                if (error) {
                  showToast(formatDatabaseError(error), 'error');
                } else {
                  showToast(`Contact item ${item.is_visible ? 'hidden' : 'shown'}.`, 'success');
                  await loadContacts();
                }
              }
            }, item.is_visible ? 'Hide' : 'Show'),
            el('button', {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              onClick: async () => {
                const ok = await confirmAction({
                  title: 'Delete Contact Item',
                  message: `Delete "${item.label}"?`,
                  confirmLabel: 'Delete'
                });
                if (!ok) return;
                const { error } = await ctx.supabase.from('contact_info').delete().eq('id', item.id);
                if (error) {
                  showToast(formatDatabaseError(error), 'error');
                } else {
                  showToast('Contact item deleted.', 'success');
                  await loadContacts();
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
              el('th', {}, 'Type'),
              el('th', {}, 'Label'),
              el('th', {}, 'Value'),
              el('th', {}, 'Visibility'),
              el('th', {}, 'Actions')
            )
          ),
          tbody
        )
      )
    );
  }

  function openContactModal(existing) {
    const isEdit = Boolean(existing?.id);
    const form = el('form');

    const typeSelect = el('select', { className: 'form-control' },
      ...CONTACT_TYPES.map(t =>
        el('option', { value: t, selected: (existing?.contact_type || 'email') === t }, t)
      )
    );
    const labelInput = el('input', {
      type: 'text',
      className: 'form-control',
      required: true,
      value: existing?.label || '',
      placeholder: 'e.g. Email, Location'
    });
    const valueInput = el('input', {
      type: 'text',
      className: 'form-control',
      value: existing?.value || '',
      placeholder: 'e.g. contact@yourdomain.com or Dhaka, Bangladesh'
    });
    const orderInput = el('input', {
      type: 'number',
      className: 'form-control',
      value: String(existing?.display_order ?? allContacts.length + 1)
    });
    const visibleCheck = el('input', {
      type: 'checkbox',
      checked: existing ? Boolean(existing.is_visible) : true
    });

    const modalAlert = el('div', { className: 'alert alert-error hidden', role: 'alert' });
    const submitBtn = el('button', { type: 'submit', className: 'btn btn-primary' }, isEdit ? 'Save Changes' : 'Add Contact Info');

    form.append(
      modalAlert,
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Contact Type *'), typeSelect),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Label *'), labelInput)
      ),
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Value'), valueInput),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Display Order'), orderInput)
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

      const label = labelInput.value.trim();
      const value = valueInput.value.trim();
      const isVisible = Boolean(visibleCheck.checked);

      if (!label) {
        modalAlert.textContent = 'Label is required.';
        modalAlert.classList.remove('hidden');
        return;
      }
      if (isVisible && !value) {
        modalAlert.textContent = 'A value is required when set to Visible.';
        modalAlert.classList.remove('hidden');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';

      const payload = {
        contact_type: typeSelect.value,
        label,
        value,
        display_order: Number.parseInt(orderInput.value, 10) || 0,
        is_visible: isVisible
      };

      try {
        const res = isEdit
          ? await ctx.supabase.from('contact_info').update(payload).eq('id', existing.id)
          : await ctx.supabase.from('contact_info').insert(payload);
        if (res.error) throw res.error;

        ctx.closeDialog();
        showToast(isEdit ? 'Contact item updated.' : 'Contact item added.', 'success');
        await loadContacts();
      } catch (err) {
        modalAlert.textContent = formatDatabaseError(err);
        modalAlert.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = isEdit ? 'Save Changes' : 'Add Contact Info';
      }
    });

    ctx.openDialog(isEdit ? `Edit Contact Item: ${existing.label}` : 'Add Contact Info', form);
  }

  await loadContacts();
}
