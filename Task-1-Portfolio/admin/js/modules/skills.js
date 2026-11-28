/**
 * ============================================================================
 * SKILLS MANAGEMENT MODULE (public.skills)
 * ============================================================================
 */

import {
  el,
  clearElement,
  showToast,
  confirmAction,
  formatDatabaseError
} from '../utils.js';

const DEFAULT_CATEGORIES = ['Languages', 'Frontend', 'Backend & Database', 'Tools & Concepts'];

/**
 * Renders the Skills CRUD interface.
 * @param {HTMLElement} container
 * @param {object} ctx
 */
export async function renderSkillsSection(container, ctx) {
  let allSkills = [];
  let categoryFilter = 'all';

  const toolbar = el('div', { className: 'section-toolbar' });
  const categorySelect = el('select', { className: 'form-control', style: 'width: auto;' });
  const addBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    onClick: () => openSkillModal(null)
  }, '+ Add Skill');

  categorySelect.addEventListener('change', () => {
    categoryFilter = categorySelect.value;
    renderTable();
  });

  toolbar.append(
    el('div', { className: 'section-toolbar-filters' }, categorySelect),
    addBtn
  );

  const tableWrap = el('div');
  clearElement(container);
  container.append(toolbar, tableWrap);

  async function loadSkills() {
    clearElement(tableWrap);
    tableWrap.appendChild(el('div', { className: 'card', style: 'text-align:center; color: var(--muted);' }, 'Loading skills...'));

    const { data, error } = await ctx.supabase
      .from('skills')
      .select('*')
      .order('category', { ascending: true })
      .order('display_order', { ascending: true })
      .order('name', { ascending: true });

    if (error) {
      clearElement(tableWrap);
      tableWrap.appendChild(el('div', { className: 'alert alert-error' }, formatDatabaseError(error)));
      return;
    }

    allSkills = data || [];
    syncCategoryFilter();
    renderTable();
  }

  function syncCategoryFilter() {
    const categories = Array.from(new Set(allSkills.map(s => s.category).filter(Boolean))).sort();
    clearElement(categorySelect);
    categorySelect.appendChild(el('option', { value: 'all', selected: categoryFilter === 'all' }, 'All Categories'));
    categories.forEach(cat => {
      categorySelect.appendChild(el('option', { value: cat, selected: categoryFilter === cat }, cat));
    });
    if (categoryFilter !== 'all' && !categories.includes(categoryFilter)) {
      categoryFilter = 'all';
    }
  }

  function renderTable() {
    clearElement(tableWrap);
    const items = allSkills.filter(s => categoryFilter === 'all' || s.category === categoryFilter);

    if (items.length === 0) {
      tableWrap.appendChild(
        el('div', { className: 'empty-state' },
          el('h3', {}, 'No skills found'),
          el('p', {}, 'Add technical skills grouped by category (e.g. Languages, Frontend, Backend).'),
          el('button', { type: 'button', className: 'btn btn-primary btn-sm', onClick: () => openSkillModal(null) }, '+ Add Skill')
        )
      );
      return;
    }

    const tbody = el('tbody');
    items.forEach(skill => {
      const row = el('tr', {},
        el('td', {}, String(skill.display_order ?? 0)),
        el('td', {}, el('strong', {}, skill.name)),
        el('td', {}, el('span', { className: 'tag-chip' }, skill.category)),
        el('td', {}, skill.proficiency_level !== null && skill.proficiency_level !== undefined ? `${skill.proficiency_level}%` : '—'),
        el('td', {}, el('span', { className: `badge badge-${skill.status}` }, skill.status)),
        el('td', {},
          el('div', { className: 'row-actions' },
            el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              onClick: () => openSkillModal(skill)
            }, 'Edit'),
            el('button', {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              onClick: async () => {
                const ok = await confirmAction({
                  title: 'Delete Skill',
                  message: `Delete "${skill.name}" from ${skill.category}?`,
                  confirmLabel: 'Delete'
                });
                if (!ok) return;
                const { error } = await ctx.supabase.from('skills').delete().eq('id', skill.id);
                if (error) {
                  showToast(formatDatabaseError(error), 'error');
                } else {
                  showToast('Skill deleted.', 'success');
                  await loadSkills();
                }
              }
            }, 'Delete')
          )
        )
      );
      tbody.appendChild(row);
    });

    tableWrap.appendChild(
      el('div', { className: 'data-table-wrap' },
        el('table', { className: 'data-table' },
          el('thead', {},
            el('tr', {},
              el('th', {}, 'Order'),
              el('th', {}, 'Skill Name'),
              el('th', {}, 'Category'),
              el('th', {}, 'Proficiency'),
              el('th', {}, 'Status'),
              el('th', {}, 'Actions')
            )
          ),
          tbody
        )
      )
    );
  }

  function openSkillModal(existing) {
    const isEdit = Boolean(existing?.id);
    const categories = Array.from(new Set([...DEFAULT_CATEGORIES, ...allSkills.map(s => s.category)]));
    const datalist = el('datalist', { id: 'skill-category-suggestions' },
      ...categories.map(c => el('option', { value: c }))
    );

    const form = el('form');
    const nameInput = el('input', {
      type: 'text',
      className: 'form-control',
      required: true,
      value: existing?.name || '',
      placeholder: 'e.g. TypeScript'
    });
    const catInput = el('input', {
      type: 'text',
      className: 'form-control',
      required: true,
      list: 'skill-category-suggestions',
      value: existing?.category || 'Languages',
      placeholder: 'e.g. Frontend'
    });
    const profInput = el('input', {
      type: 'number',
      min: '0',
      max: '100',
      className: 'form-control',
      value: existing?.proficiency_level !== null && existing?.proficiency_level !== undefined ? String(existing.proficiency_level) : '',
      placeholder: 'Optional (0-100)'
    });
    const orderInput = el('input', {
      type: 'number',
      className: 'form-control',
      value: String(existing?.display_order ?? 1)
    });
    const statusSelect = el('select', { className: 'form-control' },
      el('option', { value: 'published', selected: (existing?.status || 'published') === 'published' }, 'Published'),
      el('option', { value: 'draft', selected: existing?.status === 'draft' }, 'Draft')
    );

    const modalAlert = el('div', { className: 'alert alert-error hidden', role: 'alert' });
    const submitBtn = el('button', { type: 'submit', className: 'btn btn-primary' }, isEdit ? 'Save Changes' : 'Add Skill');

    form.append(
      datalist,
      modalAlert,
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Skill Name *'), nameInput),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Category *'), catInput)
      ),
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Proficiency (0–100)'), profInput),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Display Order'), orderInput)
      ),
      el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Status'), statusSelect),
      el('div', { className: 'dialog-footer' },
        el('button', { type: 'button', className: 'btn btn-secondary', onClick: () => ctx.closeDialog() }, 'Cancel'),
        submitBtn
      )
    );

    form.addEventListener('submit', async event => {
      event.preventDefault();
      modalAlert.classList.add('hidden');

      const name = nameInput.value.trim();
      const category = catInput.value.trim();
      const profRaw = profInput.value.trim();
      let profVal = null;

      if (!name || !category) {
        modalAlert.textContent = 'Skill name and category are required.';
        modalAlert.classList.remove('hidden');
        return;
      }

      if (profRaw !== '') {
        profVal = Number.parseInt(profRaw, 10);
        if (Number.isNaN(profVal) || profVal < 0 || profVal > 100) {
          modalAlert.textContent = 'Proficiency level must be an integer between 0 and 100.';
          modalAlert.classList.remove('hidden');
          return;
        }
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';

      const payload = {
        name,
        category,
        proficiency_level: profVal,
        display_order: Number.parseInt(orderInput.value, 10) || 0,
        status: statusSelect.value
      };

      try {
        const res = isEdit
          ? await ctx.supabase.from('skills').update(payload).eq('id', existing.id)
          : await ctx.supabase.from('skills').insert(payload);
        if (res.error) throw res.error;

        ctx.closeDialog();
        showToast(isEdit ? 'Skill updated.' : 'Skill added.', 'success');
        await loadSkills();
      } catch (err) {
        modalAlert.textContent = formatDatabaseError(err);
        modalAlert.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = isEdit ? 'Save Changes' : 'Add Skill';
      }
    });

    ctx.openDialog(isEdit ? `Edit Skill: ${existing.name}` : 'Add New Skill', form);
  }

  await loadSkills();
}
