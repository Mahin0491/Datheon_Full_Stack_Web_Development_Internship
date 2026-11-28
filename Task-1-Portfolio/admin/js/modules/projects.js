/**
 * ============================================================================
 * PROJECTS MANAGEMENT MODULE (public.projects)
 * ============================================================================
 */

import { STORAGE_BUCKETS, isSafeUrl, resolveStorageUrl } from '../supabase-client.js';
import { uploadValidatedFile } from './storage.js';
import {
  el,
  clearElement,
  showToast,
  confirmAction,
  slugify,
  parseTechTags,
  formatDatabaseError
} from '../utils.js';

/**
 * Renders the Projects CRUD interface.
 * @param {HTMLElement} container
 * @param {object} ctx
 */
export async function renderProjectsSection(container, ctx) {
  let allProjects = [];
  let statusFilter = 'all';
  let searchTerm = '';

  const toolbar = el('div', { className: 'section-toolbar' });
  const filterSelect = el('select', { className: 'form-control', style: 'width: auto;' },
    el('option', { value: 'all' }, 'All Statuses'),
    el('option', { value: 'published' }, 'Published Only'),
    el('option', { value: 'draft' }, 'Drafts Only')
  );
  const searchInput = el('input', {
    type: 'search',
    className: 'form-control',
    placeholder: 'Search title or tech...',
    style: 'width: min(240px, 100%);'
  });
  const addBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    onClick: () => openProjectModal(null)
  }, '+ Add Project');

  filterSelect.addEventListener('change', () => {
    statusFilter = filterSelect.value;
    renderList();
  });
  searchInput.addEventListener('input', () => {
    searchTerm = searchInput.value.trim().toLowerCase();
    renderList();
  });

  toolbar.append(
    el('div', { className: 'section-toolbar-filters' }, filterSelect, searchInput),
    addBtn
  );

  const listWrap = el('div');
  clearElement(container);
  container.append(toolbar, listWrap);

  async function loadProjects() {
    clearElement(listWrap);
    listWrap.appendChild(el('div', { className: 'card', style: 'text-align:center; color: var(--muted);' }, 'Loading projects...'));

    const { data, error } = await ctx.supabase
      .from('projects')
      .select('*')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: false });

    if (error) {
      clearElement(listWrap);
      listWrap.appendChild(el('div', { className: 'alert alert-error' }, formatDatabaseError(error)));
      return;
    }

    allProjects = data || [];
    renderList();
  }

  function renderList() {
    clearElement(listWrap);

    const filtered = allProjects.filter(project => {
      if (statusFilter !== 'all' && project.status !== statusFilter) return false;
      if (searchTerm) {
        const hay = `${project.title} ${project.slug} ${(project.technologies || []).join(' ')}`.toLowerCase();
        if (!hay.includes(searchTerm)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      listWrap.appendChild(
        el('div', { className: 'empty-state' },
          el('h3', {}, 'No matching projects found'),
          el('p', {}, allProjects.length === 0 ? 'Add your first portfolio project.' : 'Try clearing the search or filter.'),
          el('button', { type: 'button', className: 'btn btn-primary btn-sm', onClick: () => openProjectModal(null) }, '+ Add Project')
        )
      );
      return;
    }

    const tbody = el('tbody');
    filtered.forEach(project => {
      const imgUrl = resolveStorageUrl(STORAGE_BUCKETS.MEDIA, project.project_image_path);

      const titleCell = el('div', { style: 'display: flex; align-items: center; gap: 12px;' },
        imgUrl
          ? el('img', { src: imgUrl, alt: project.title, className: 'thumb-preview', style: 'width:46px; height:46px;' })
          : null,
        el('div', {},
          el('strong', {}, project.title),
          el('div', { className: 'form-hint' }, `/${project.slug}`)
        )
      );

      const tagsCell = el('div', { className: 'tag-list' },
        ...(project.technologies || []).slice(0, 4).map(t => el('span', { className: 'tag-chip' }, t)),
        (project.technologies || []).length > 4
          ? el('span', { className: 'tag-chip' }, `+${project.technologies.length - 4}`)
          : null
      );

      const statusCell = el('div', { style: 'display: flex; gap: 6px; flex-wrap: wrap;' },
        el('span', { className: `badge badge-${project.status}` }, project.status),
        project.featured ? el('span', { className: 'badge badge-featured' }, 'Featured') : null
      );

      const toggleBtn = el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        onClick: async () => {
          const nextStatus = project.status === 'published' ? 'draft' : 'published';
          const { error } = await ctx.supabase
            .from('projects')
            .update({ status: nextStatus })
            .eq('id', project.id);
          if (error) {
            showToast(formatDatabaseError(error), 'error');
          } else {
            showToast(`Project marked as ${nextStatus}.`, 'success');
            await loadProjects();
          }
        }
      }, project.status === 'published' ? 'Unpublish' : 'Publish');

      const row = el('tr', {},
        el('td', {}, String(project.display_order ?? 0)),
        el('td', {}, titleCell),
        el('td', {}, tagsCell),
        el('td', {}, statusCell),
        el('td', {},
          el('div', { className: 'row-actions' },
            el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              onClick: () => openProjectModal(project)
            }, 'Edit'),
            toggleBtn,
            el('button', {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              onClick: async () => {
                const ok = await confirmAction({
                  title: 'Delete Project',
                  message: `Delete "${project.title}" permanently? Consider setting status to "draft" if this is a seeded record.`,
                  confirmLabel: 'Delete'
                });
                if (!ok) return;
                const { error } = await ctx.supabase.from('projects').delete().eq('id', project.id);
                if (error) {
                  showToast(formatDatabaseError(error), 'error');
                } else {
                  showToast('Project deleted.', 'success');
                  await loadProjects();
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
              el('th', {}, 'Project'),
              el('th', {}, 'Technologies'),
              el('th', {}, 'Status'),
              el('th', {}, 'Actions')
            )
          ),
          tbody
        )
      )
    );
  }

  function openProjectModal(existing) {
    const isEdit = Boolean(existing?.id);
    let slugTouched = isEdit;

    const form = el('form');
    const titleInput = el('input', {
      type: 'text',
      className: 'form-control',
      required: true,
      value: existing?.title || '',
      placeholder: 'e.g. BuildWise'
    });
    const slugInput = el('input', {
      type: 'text',
      className: 'form-control',
      required: true,
      value: existing?.slug || '',
      placeholder: 'e.g. buildwise'
    });
    titleInput.addEventListener('input', () => {
      if (!slugTouched) {
        slugInput.value = slugify(titleInput.value);
      }
    });
    slugInput.addEventListener('input', () => {
      slugTouched = true;
    });

    const shortDescInput = el('textarea', {
      className: 'form-control',
      rows: '2',
      required: true,
      placeholder: 'Concise summary for portfolio card...'
    }, existing?.short_description || '');

    const fullDescInput = el('textarea', {
      className: 'form-control',
      rows: '4',
      placeholder: 'Full description displayed inside the project details modal...'
    }, existing?.full_description || '');

    const techInput = el('input', {
      type: 'text',
      className: 'form-control',
      value: (existing?.technologies || []).join(', '),
      placeholder: 'React, Django REST, MySQL'
    });

    const imagePathInput = el('input', {
      type: 'text',
      className: 'form-control',
      value: existing?.project_image_path || '',
      placeholder: 'projects/screenshot.webp or URL'
    });
    const fileInput = el('input', {
      type: 'file',
      accept: 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp',
      className: 'hidden'
    });
    const uploadImgBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-sm',
      onClick: () => fileInput.click()
    }, 'Upload Image');

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      uploadImgBtn.disabled = true;
      uploadImgBtn.textContent = 'Uploading...';
      try {
        const res = await uploadValidatedFile(ctx.supabase, STORAGE_BUCKETS.MEDIA, file, 'projects');
        imagePathInput.value = res.path;
        showToast('Project image uploaded.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        fileInput.value = '';
        uploadImgBtn.disabled = false;
        uploadImgBtn.textContent = 'Upload Image';
      }
    });

    const githubInput = el('input', {
      type: 'url',
      className: 'form-control',
      value: existing?.github_url || '',
      placeholder: 'https://github.com/username/repo'
    });
    const demoInput = el('input', {
      type: 'url',
      className: 'form-control',
      value: existing?.live_demo_url || '',
      placeholder: 'https://demo.example.com'
    });
    const orderInput = el('input', {
      type: 'number',
      className: 'form-control',
      value: String(existing?.display_order ?? allProjects.length + 1)
    });
    const statusSelect = el('select', { className: 'form-control' },
      el('option', { value: 'published', selected: (existing?.status || 'draft') === 'published' }, 'Published'),
      el('option', { value: 'draft', selected: (existing?.status || 'draft') === 'draft' }, 'Draft')
    );
    const featuredCheck = el('input', {
      type: 'checkbox',
      checked: Boolean(existing?.featured)
    });

    const modalAlert = el('div', { className: 'alert alert-error hidden', role: 'alert' });
    const submitBtn = el('button', { type: 'submit', className: 'btn btn-primary' }, isEdit ? 'Save Changes' : 'Create Project');

    form.append(
      modalAlert,
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Title *'), titleInput),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Slug *'), slugInput)
      ),
      el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Short Description *'), shortDescInput),
      el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Full Description'), fullDescInput),
      el('div', { className: 'form-group' },
        el('label', { className: 'form-label' }, 'Technologies (comma-separated)'),
        techInput
      ),
      el('div', { className: 'form-group' },
        el('label', { className: 'form-label' }, 'Project Image Path / URL'),
        el('div', { style: 'display: flex; gap: 8px; align-items: center;' }, imagePathInput, uploadImgBtn, fileInput)
      ),
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'GitHub URL'), githubInput),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Live Demo URL'), demoInput)
      ),
      el('div', { className: 'form-row' },
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Status'), statusSelect),
        el('div', { className: 'form-group' }, el('label', { className: 'form-label' }, 'Display Order'), orderInput)
      ),
      el('div', { className: 'form-group' },
        el('label', { className: 'checkbox-label' }, featuredCheck, el('span', {}, 'Feature this project at top of portfolio'))
      ),
      el('div', { className: 'dialog-footer' },
        el('button', { type: 'button', className: 'btn btn-secondary', onClick: () => ctx.closeDialog() }, 'Cancel'),
        submitBtn
      )
    );

    form.addEventListener('submit', async event => {
      event.preventDefault();
      modalAlert.classList.add('hidden');

      const title = titleInput.value.trim();
      const slug = slugify(slugInput.value);
      const shortDesc = shortDescInput.value.trim();
      const githubUrl = githubInput.value.trim();
      const demoUrl = demoInput.value.trim();

      if (!title || !slug || !shortDesc) {
        modalAlert.textContent = 'Title, slug, and short description are required.';
        modalAlert.classList.remove('hidden');
        return;
      }
      if (githubUrl && !isSafeUrl(githubUrl)) {
        modalAlert.textContent = 'GitHub URL must begin with http:// or https://.';
        modalAlert.classList.remove('hidden');
        return;
      }
      if (demoUrl && !isSafeUrl(demoUrl)) {
        modalAlert.textContent = 'Live Demo URL must begin with http:// or https://.';
        modalAlert.classList.remove('hidden');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';

      const payload = {
        title,
        slug,
        short_description: shortDesc,
        full_description: fullDescInput.value.trim() || null,
        technologies: parseTechTags(techInput.value),
        project_image_path: imagePathInput.value.trim() || null,
        github_url: githubUrl || null,
        live_demo_url: demoUrl || null,
        featured: Boolean(featuredCheck.checked),
        display_order: Number.parseInt(orderInput.value, 10) || 0,
        status: statusSelect.value
      };

      try {
        const res = isEdit
          ? await ctx.supabase.from('projects').update(payload).eq('id', existing.id)
          : await ctx.supabase.from('projects').insert(payload);

        if (res.error) throw res.error;

        ctx.closeDialog();
        showToast(isEdit ? 'Project updated.' : 'Project created.', 'success');
        await loadProjects();
      } catch (err) {
        modalAlert.textContent = formatDatabaseError(err);
        modalAlert.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = isEdit ? 'Save Changes' : 'Create Project';
      }
    });

    ctx.openDialog(isEdit ? `Edit Project: ${existing.title}` : 'Add New Project', form);
  }

  await loadProjects();
}
