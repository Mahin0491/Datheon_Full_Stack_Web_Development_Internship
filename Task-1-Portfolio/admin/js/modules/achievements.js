/**
 * ============================================================================
 * ACHIEVEMENTS MANAGEMENT MODULE (public.achievements)
 * ============================================================================
 */

import { STORAGE_BUCKETS, isSafeUrl, resolveStorageUrl } from '../supabase-client.js';
import { uploadValidatedFile } from './storage.js';
import {
  el,
  clearElement,
  showToast,
  confirmAction,
  formatDate,
  formatDatabaseError
} from '../utils.js';

/**
 * Renders the Achievements CRUD interface.
 * @param {HTMLElement} container
 * @param {object} ctx
 */
export async function renderAchievementsSection(container, ctx) {
  let allAchievements = [];

  const toolbar = el('div', { className: 'section-toolbar' },
    el('span', { className: 'form-hint' }, 'Certificates, honors, scholarships, and competition awards.'),
    el('button', {
      type: 'button',
      className: 'btn btn-primary',
      onClick: () => openAchievementModal(null)
    }, '+ Add Achievement')
  );

  const listWrap = el('div');
  clearElement(container);
  container.append(toolbar, listWrap);

  async function loadAchievements() {
    clearElement(listWrap);
    listWrap.appendChild(el('div', { className: 'card', style: 'text-align:center; color: var(--muted);' }, 'Loading achievements...'));

    const { data, error } = await ctx.supabase
      .from('achievements')
      .select('*')
      .order('display_order', { ascending: true })
      .order('issue_date', { ascending: false, nullsFirst: false });

    if (error) {
      clearElement(listWrap);
      listWrap.appendChild(el('div', { className: 'alert alert-error' }, formatDatabaseError(error)));
      return;
    }

    allAchievements = data || [];
    renderList();
  }

  function renderList() {
    clearElement(listWrap);

    if (allAchievements.length === 0) {
      listWrap.appendChild(
        el('div', { className: 'empty-state' },
          el('h3', {}, 'No achievements recorded yet'),
          el('p', {}, 'Add certificates, honors, or awards. Published achievements appear automatically on your portfolio.'),
          el('button', { type: 'button', className: 'btn btn-primary btn-sm', onClick: () => openAchievementModal(null) }, '+ Add Achievement')
        )
      );
      return;
    }

    const tbody = el('tbody');
    allAchievements.forEach(item => {
      const thumbUrl = resolveStorageUrl(STORAGE_BUCKETS.MEDIA, item.image_path);
      const safeCredUrl = isSafeUrl(item.credential_url) ? item.credential_url : null;

      const row = el('tr', {},
        el('td', {}, String(item.display_order ?? 0)),
        el('td', {},
          el('div', { style: 'display:flex; align-items:center; gap:10px;' },
            thumbUrl ? el('img', { src: thumbUrl, alt: item.title, className: 'thumb-preview', style: 'width:42px; height:42px;' }) : null,
            el('div', {},
              el('strong', {}, item.title),
              el('div', { className: 'form-hint' }, item.issuing_organization)
            )
          )
        ),
        el('td', {}, formatDate(item.issue_date)),
        el('td', {},
          safeCredUrl
            ? el('a', { href: safeCredUrl, target: '_blank', rel: 'noopener noreferrer', className: 'btn btn-ghost btn-sm' }, 'Verify ↗')
            : '—'
        ),
        el('td', {}, el('span', { className: `badge badge-${item.status}` }, item.status)),
        el('td', {},
          el('div', { className: 'row-actions' },
            el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              onClick: () => openAchievementModal(item)
            }, 'Edit'),
            el('button', {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              onClick: async () => {
                const ok = await confirmAction({
                  title: 'Delete Achievement',
                  message: `Delete "${item.title}"?`,
                  confirmLabel: 'Delete'
                });
                if (!ok) return;
                const { error } = await ctx.supabase.from('achievements').delete().eq('id', item.id);
                if (error) {
                  showToast(formatDatabaseError(error), 'error');
                } else {
                  showToast('Achievement deleted.', 'success');
                  await loadAchievements();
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
              el('th', {}, 'Title & Issuer'),
              el('th', {}, 'Issue Date'),
              el('th', {}, 'Credential'),
              el('th', {}, 'Status'),
              el('th', {}, 'Actions')
            )
          ),
          tbody
        )
      )
    );
  }

  function openAchievementModal(existing) {
    const isEdit = Boolean(existing?.id);
    const form = el('form');

    const titleInput = el('input', {
      type: 'text',
      className: 'form-control',
      required: true,
      value: existing?.title || '',
      placeholder: 'e.g. NASA Space Apps Global Nominee'
    });
    const issuerInput = el('input', {
      type: 'text',
      className: 'form-control',
      required: true,
      value: existing?.issuing_organization || '',
      placeholder: 'e.g. NASA / Coursera / University'
    });
    const issueDateInput = el('input', {
      type: 'date',
      className: 'form-control',
      value: existing?.issue_date || ''
    });
    const credUrlInput = el('input', {
      type: 'url',
      className: 'form-control',
      value: existing?.credential_url || '',
      placeholder: 'https://credentials.example.com/verify/...'
    });
    const imagePathInput = el('input', {
      type: 'text',
      className: 'form-control',
      value: existing?.image_path || '',
      placeholder: 'achievements/badge.webp or URL'
    });
    const fileInput = el('input', {
      type: 'file',
      accept: 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp',
      className: 'hidden'
    });
    const uploadBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-sm',
      onClick: () => fileInput.click()
    }, 'Upload Image');

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      uploadBtn.disabled = true;
      uploadBtn.textContent = 'Uploading...';
      try {
        const res = await uploadValidatedFile(ctx.supabase, STORAGE_BUCKETS.MEDIA, file, 'achievements');
        imagePathInput.value = res.path;
        showToast('Badge/certificate image uploaded.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        fileInput.value = '';
        uploadBtn.disabled = false;
        uploadBtn.textContent = 'Upload Image';
      }
    });

    const orderInput = el('input', {
      type: 'number',
      className: 'form-control',
      value: String(existing?.display_order ?? allAchievements.length + 1)
    });
    const statusSelect = el('select', { className: 'form-control' },
      el('option', { value: 'published', selected: (existing?.status || 'published') === 'published' }, 'Published'),
      el('option', { value: 'draft', selected: existing?.status === 'draft' }, 'Draft')
    );
    const descInput = el('textarea', {
      className: 'form-control',
      rows: '3',
      placeholder: 'Summary of the achievement or certification...'
    }, existing?.description || '');

    const modalAlert = el('div', { className: 'alert alert-error hidden', role: 'alert' });
    const submitBtn = el('button', { type: 'submit', className: 'btn btn-primary' }, isEdit ? 'Save Changes' : 'Add Achievement');

    form.append(
      modalAlert,
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Title *'), titleInput),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Issuing Organization *'), issuerInput)
      ),
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Issue Date'), issueDateInput),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Credential URL'), credUrlInput)
      ),
      el('div', { className: 'form-group' },
        el('label', { className: 'form-label' }, 'Certificate / Badge Image'),
        el('div', { style: 'display: flex; gap: 8px; align-items: center;' }, imagePathInput, uploadBtn, fileInput)
      ),
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Status'), statusSelect),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Display Order'), orderInput)
      ),
      el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Description'), descInput),
      el('div', { className: 'dialog-footer' },
        el('button', { type: 'button', className: 'btn btn-secondary', onClick: () => ctx.closeDialog() }, 'Cancel'),
        submitBtn
      )
    );

    form.addEventListener('submit', async event => {
      event.preventDefault();
      modalAlert.classList.add('hidden');

      const title = titleInput.value.trim();
      const issuer = issuerInput.value.trim();
      const credUrl = credUrlInput.value.trim();

      if (!title || !issuer) {
        modalAlert.textContent = 'Title and issuing organization are required.';
        modalAlert.classList.remove('hidden');
        return;
      }
      if (credUrl && !isSafeUrl(credUrl)) {
        modalAlert.textContent = 'Credential URL must begin with http:// or https://.';
        modalAlert.classList.remove('hidden');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';

      const payload = {
        title,
        issuing_organization: issuer,
        description: descInput.value.trim() || null,
        issue_date: issueDateInput.value || null,
        credential_url: credUrl || null,
        image_path: imagePathInput.value.trim() || null,
        display_order: Number.parseInt(orderInput.value, 10) || 0,
        status: statusSelect.value
      };

      try {
        const res = isEdit
          ? await ctx.supabase.from('achievements').update(payload).eq('id', existing.id)
          : await ctx.supabase.from('achievements').insert(payload);
        if (res.error) throw res.error;

        ctx.closeDialog();
        showToast(isEdit ? 'Achievement updated.' : 'Achievement added.', 'success');
        await loadAchievements();
      } catch (err) {
        modalAlert.textContent = formatDatabaseError(err);
        modalAlert.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = isEdit ? 'Save Changes' : 'Add Achievement';
      }
    });

    ctx.openDialog(isEdit ? `Edit Achievement: ${existing.title}` : 'Add Achievement', form);
  }

  await loadAchievements();
}
