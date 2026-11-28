/**
 * ============================================================================
 * CONTACT MESSAGES INBOX MODULE (public.contact_messages)
 * ============================================================================
 */

import {
  el,
  clearElement,
  showToast,
  confirmAction,
  formatDateTime,
  formatDatabaseError
} from '../utils.js';

/**
 * Renders the private Contact Messages inbox for authorized admins.
 * @param {HTMLElement} container
 * @param {object} ctx
 */
export async function renderMessagesSection(container, ctx) {
  let allMessages = [];
  let filterMode = 'all';

  const toolbar = el('div', { className: 'section-toolbar' });
  const filterSelect = el('select', { className: 'form-control', style: 'width: auto;' },
    el('option', { value: 'all' }, 'All Messages'),
    el('option', { value: 'unread' }, 'Unread Only'),
    el('option', { value: 'read' }, 'Read Only')
  );
  const countText = el('span', { className: 'form-hint' });

  filterSelect.addEventListener('change', () => {
    filterMode = filterSelect.value;
    renderTable();
  });

  toolbar.append(filterSelect, countText);
  const listWrap = el('div');

  clearElement(container);
  container.append(toolbar, listWrap);

  async function loadMessages() {
    clearElement(listWrap);
    listWrap.appendChild(el('div', { className: 'card', style: 'text-align:center; color: var(--muted);' }, 'Loading visitor inquiries...'));

    const { data, error } = await ctx.supabase
      .from('contact_messages')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      clearElement(listWrap);
      listWrap.appendChild(el('div', { className: 'alert alert-error' }, formatDatabaseError(error)));
      return;
    }

    allMessages = data || [];
    const unreadCount = allMessages.filter(m => !m.is_read).length;
    ctx.updateUnreadBadge(unreadCount);
    countText.textContent = `${allMessages.length} total (${unreadCount} unread)`;
    renderTable();
  }

  async function toggleReadStatus(msg, nextReadState, silent = false) {
    const { error } = await ctx.supabase
      .from('contact_messages')
      .update({ is_read: nextReadState })
      .eq('id', msg.id);

    if (error) {
      showToast(formatDatabaseError(error), 'error');
      return false;
    }

    msg.is_read = nextReadState;
    const unreadCount = allMessages.filter(m => !m.is_read).length;
    ctx.updateUnreadBadge(unreadCount);
    countText.textContent = `${allMessages.length} total (${unreadCount} unread)`;
    if (!silent) {
      showToast(`Message marked as ${nextReadState ? 'read' : 'unread'}.`, 'success');
    }
    renderTable();
    return true;
  }

  function openMessageDetail(msg) {
    const detailWrap = el('div');

    // Automatically mark unread message as read on open
    if (!msg.is_read) {
      toggleReadStatus(msg, true, true);
    }

    const meta = el('div', { className: 'message-detail-meta' },
      el('div', {}, el('strong', {}, 'From: '), `${msg.sender_name} <${msg.sender_email}>`),
      el('div', {}, el('strong', {}, 'Subject: '), msg.subject || '(No subject)'),
      el('div', {}, el('strong', {}, 'Received: '), formatDateTime(msg.created_at))
    );

    const body = el('div', { className: 'message-detail-body' }, msg.message);

    const replyMailto = `mailto:${encodeURIComponent(msg.sender_email)}?subject=${encodeURIComponent(
      msg.subject ? `Re: ${msg.subject}` : 'Re: SIH_MAHIN Contact'
    )}`;

    const toggleBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary',
      onClick: async () => {
        const next = !msg.is_read;
        const ok = await toggleReadStatus(msg, next);
        if (ok) {
          toggleBtn.textContent = next ? 'Mark as Unread' : 'Mark as Read';
        }
      }
    }, msg.is_read ? 'Mark as Unread' : 'Mark as Read');

    const deleteBtn = el('button', {
      type: 'button',
      className: 'btn btn-danger',
      onClick: async () => {
        const ok = await confirmAction({
          title: 'Delete Contact Message',
          message: `Permanently delete message from "${msg.sender_name}"?`,
          confirmLabel: 'Delete'
        });
        if (!ok) return;
        const { error } = await ctx.supabase.from('contact_messages').delete().eq('id', msg.id);
        if (error) {
          showToast(formatDatabaseError(error), 'error');
        } else {
          ctx.closeDialog();
          showToast('Message deleted.', 'success');
          await loadMessages();
        }
      }
    }, 'Delete');

    detailWrap.append(
      meta,
      body,
      el('div', { className: 'dialog-footer' },
        deleteBtn,
        toggleBtn,
        el('a', { href: replyMailto, className: 'btn btn-primary' }, 'Reply via Email ↗')
      )
    );

    ctx.openDialog('Visitor Inquiry', detailWrap);
  }

  function renderTable() {
    clearElement(listWrap);

    const filtered = allMessages.filter(msg => {
      if (filterMode === 'unread') return !msg.is_read;
      if (filterMode === 'read') return Boolean(msg.is_read);
      return true;
    });

    if (filtered.length === 0) {
      listWrap.appendChild(
        el('div', { className: 'empty-state' },
          el('h3', {}, 'No messages to display'),
          el('p', {}, allMessages.length === 0 ? 'Visitor inquiries submitted via your portfolio contact form will appear here.' : 'No messages match the current filter.')
        )
      );
      return;
    }

    const tbody = el('tbody');
    filtered.forEach(msg => {
      const preview = msg.message.length > 75 ? `${msg.message.slice(0, 75)}…` : msg.message;

      const row = el('tr', { className: msg.is_read ? '' : 'row-unread' },
        el('td', {},
          el('span', { className: `badge ${msg.is_read ? 'badge-muted' : 'badge-unread'}` }, msg.is_read ? 'Read' : 'Unread')
        ),
        el('td', {},
          el('strong', {}, msg.sender_name),
          el('div', { className: 'form-hint' }, msg.sender_email)
        ),
        el('td', {},
          el('strong', {}, msg.subject || '(No subject)'),
          el('div', { className: 'form-hint' }, preview)
        ),
        el('td', { style: 'white-space: nowrap;' }, formatDateTime(msg.created_at)),
        el('td', {},
          el('div', { className: 'row-actions' },
            el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              onClick: () => openMessageDetail(msg)
            }, 'View'),
            el('button', {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              onClick: () => toggleReadStatus(msg, !msg.is_read)
            }, msg.is_read ? 'Unread' : 'Mark Read'),
            el('button', {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              onClick: async () => {
                const ok = await confirmAction({
                  title: 'Delete Contact Message',
                  message: `Delete message from "${msg.sender_name}"?`,
                  confirmLabel: 'Delete'
                });
                if (!ok) return;
                const { error } = await ctx.supabase.from('contact_messages').delete().eq('id', msg.id);
                if (error) {
                  showToast(formatDatabaseError(error), 'error');
                } else {
                  showToast('Message deleted.', 'success');
                  await loadMessages();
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
              el('th', {}, 'Status'),
              el('th', {}, 'Sender'),
              el('th', {}, 'Subject & Preview'),
              el('th', {}, 'Received'),
              el('th', {}, 'Actions')
            )
          ),
          tbody
        )
      )
    );
  }

  await loadMessages();
}
