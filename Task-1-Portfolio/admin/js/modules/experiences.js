/**
 * ============================================================================
 * EXPERIENCES MANAGEMENT MODULE (public.experiences)
 * ============================================================================
 */

import {
  el,
  clearElement,
  showToast,
  confirmAction,
  formatDate,
  formatDatabaseError
} from '../utils.js';

const EXPERIENCE_TYPES = [
  { value: 'education', label: 'Education' },
  { value: 'work', label: 'Work' },
  { value: 'organization', label: 'Organization' },
  { value: 'hackathon', label: 'Hackathon' },
  { value: 'other', label: 'Other' }
];

function formatDuration(item) {
  if (!item.start_date && !item.end_date) {
    return item.currently_active ? 'Present' : 'No dates specified';
  }
  const start = item.start_date ? formatDate(item.start_date) : 'Start';
  const end = item.currently_active ? 'Present' : (item.end_date ? formatDate(item.end_date) : '—');
  return `${start} – ${end}`;
}

/**
 * Renders the Experiences CRUD interface.
 * @param {HTMLElement} container
 * @param {object} ctx
 */
export async function renderExperiencesSection(container, ctx) {
  let allExperiences = [];

  const toolbar = el('div', { className: 'section-toolbar' },
    el('span', { className: 'form-hint' }, 'Manage Education, Work, Hackathons, and Organization milestones.'),
    el('button', {
      type: 'button',
      className: 'btn btn-primary',
      onClick: () => openExperienceModal(null)
    }, '+ Add Experience')
  );

  const listWrap = el('div');
  clearElement(container);
  container.append(toolbar, listWrap);

  async function loadExperiences() {
    clearElement(listWrap);
    listWrap.appendChild(el('div', { className: 'card', style: 'text-align:center; color: var(--muted);' }, 'Loading experiences...'));

    const { data, error } = await ctx.supabase
      .from('experiences')
      .select('*')
      .order('display_order', { ascending: true })
      .order('start_date', { ascending: false, nullsFirst: false });

    if (error) {
      clearElement(listWrap);
      listWrap.appendChild(el('div', { className: 'alert alert-error' }, formatDatabaseError(error)));
      return;
    }

    allExperiences = data || [];
    renderList();
  }

  function renderList() {
    clearElement(listWrap);

    if (allExperiences.length === 0) {
      listWrap.appendChild(
        el('div', { className: 'empty-state' },
          el('h3', {}, 'No experiences yet'),
          el('p', {}, 'Add your degree, hackathons, internships, or club roles.'),
          el('button', { type: 'button', className: 'btn btn-primary btn-sm', onClick: () => openExperienceModal(null) }, '+ Add Experience')
        )
      );
      return;
    }

    const tbody = el('tbody');
    allExperiences.forEach(exp => {
      const row = el('tr', {},
        el('td', {}, String(exp.display_order ?? 0)),
        el('td', {},
          el('strong', {}, exp.title),
          el('div', { className: 'form-hint' }, exp.organization)
        ),
        el('td', {}, el('span', { className: 'tag-chip' }, exp.experience_type)),
        el('td', {}, formatDuration(exp)),
        el('td', {}, el('span', { className: `badge badge-${exp.status}` }, exp.status)),
        el('td', {},
          el('div', { className: 'row-actions' },
            el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              onClick: () => openExperienceModal(exp)
            }, 'Edit'),
            el('button', {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              onClick: async () => {
                const ok = await confirmAction({
                  title: 'Delete Experience',
                  message: `Delete "${exp.title}" at "${exp.organization}"?`,
                  confirmLabel: 'Delete'
                });
                if (!ok) return;
                const { error } = await ctx.supabase.from('experiences').delete().eq('id', exp.id);
                if (error) {
                  showToast(formatDatabaseError(error), 'error');
                } else {
                  showToast('Experience deleted.', 'success');
                  await loadExperiences();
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
              el('th', {}, 'Role / Title'),
              el('th', {}, 'Type'),
              el('th', {}, 'Duration'),
              el('th', {}, 'Status'),
              el('th', {}, 'Actions')
            )
          ),
          tbody
        )
      )
    );
  }

  function openExperienceModal(existing) {
    const isEdit = Boolean(existing?.id);
    const form = el('form');

    const titleInput = el('input', {
      type: 'text',
      className: 'form-control',
      required: true,
      value: existing?.title || '',
      placeholder: 'e.g. Software Engineering Intern'
    });
    const orgInput = el('input', {
      type: 'text',
      className: 'form-control',
      required: true,
      value: existing?.organization || '',
      placeholder: 'e.g. Datheon / NITER'
    });
    const typeSelect = el('select', { className: 'form-control' },
      ...EXPERIENCE_TYPES.map(t =>
        el('option', { value: t.value, selected: (existing?.experience_type || 'work') === t.value }, t.label)
      )
    );
    const statusSelect = el('select', { className: 'form-control' },
      el('option', { value: 'published', selected: (existing?.status || 'published') === 'published' }, 'Published'),
      el('option', { value: 'draft', selected: existing?.status === 'draft' }, 'Draft')
    );
    const startInput = el('input', {
      type: 'date',
      className: 'form-control',
      value: existing?.start_date || ''
    });
    const endInput = el('input', {
      type: 'date',
      className: 'form-control',
      value: existing?.end_date || '',
      disabled: Boolean(existing?.currently_active)
    });
    const activeCheck = el('input', {
      type: 'checkbox',
      checked: Boolean(existing?.currently_active)
    });
    activeCheck.addEventListener('change', () => {
      endInput.disabled = activeCheck.checked;
      if (activeCheck.checked) endInput.value = '';
    });

    const orderInput = el('input', {
      type: 'number',
      className: 'form-control',
      value: String(existing?.display_order ?? allExperiences.length + 1)
    });
    const descInput = el('textarea', {
      className: 'form-control',
      rows: '3',
      placeholder: 'Key responsibilities, achievements, or coursework...'
    }, existing?.description || '');

    const modalAlert = el('div', { className: 'alert alert-error hidden', role: 'alert' });
    const submitBtn = el('button', { type: 'submit', className: 'btn btn-primary' }, isEdit ? 'Save Changes' : 'Add Experience');

    form.append(
      modalAlert,
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Title / Role *'), titleInput),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Organization *'), orgInput)
      ),
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Type'), typeSelect),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Status'), statusSelect)
      ),
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Start Date'), startInput),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'End Date'), endInput)
      ),
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group', style: 'justify-content: center;' },
          el('label', { className: 'checkbox-label' }, activeCheck, el('span', {}, 'Currently Active / Ongoing'))
        ),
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
      const org = orgInput.value.trim();
      const startDate = startInput.value || null;
      const endDate = activeCheck.checked ? null : (endInput.value || null);

      if (!title || !org) {
        modalAlert.textContent = 'Title and organization are required.';
        modalAlert.classList.remove('hidden');
        return;
      }
      if (startDate && endDate && endDate < startDate) {
        modalAlert.textContent = 'End date cannot be earlier than start date.';
        modalAlert.classList.remove('hidden');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';

      const payload = {
        title,
        organization: org,
        experience_type: typeSelect.value,
        description: descInput.value.trim() || null,
        start_date: startDate,
        end_date: endDate,
        currently_active: Boolean(activeCheck.checked),
        display_order: Number.parseInt(orderInput.value, 10) || 0,
        status: statusSelect.value
      };

      try {
        const res = isEdit
          ? await ctx.supabase.from('experiences').update(payload).eq('id', existing.id)
          : await ctx.supabase.from('experiences').insert(payload);
        if (res.error) throw res.error;

        ctx.closeDialog();
        showToast(isEdit ? 'Experience updated.' : 'Experience added.', 'success');
        await loadExperiences();
      } catch (err) {
        modalAlert.textContent = formatDatabaseError(err);
        modalAlert.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = isEdit ? 'Save Changes' : 'Add Experience';
      }
    });

    ctx.openDialog(isEdit ? `Edit Experience: ${existing.title}` : 'Add New Experience', form);
  }

  await loadExperiences();
}
