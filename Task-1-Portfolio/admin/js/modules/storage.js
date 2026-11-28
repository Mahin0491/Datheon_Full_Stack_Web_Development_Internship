/**
 * ============================================================================
 * STORAGE MANAGER MODULE (portfolio-media & portfolio-resume)
 * ============================================================================
 * Handles listing, strict MIME/magic-bytes/size validation, uploading,
 * URL copying, and deletion for Supabase Storage buckets.
 * ============================================================================
 */

import { STORAGE_BUCKETS, resolveStorageUrl } from '../supabase-client.js';
import {
  el,
  clearElement,
  showToast,
  confirmAction,
  formatBytes,
  formatDateTime,
  sanitizeStorageFilename,
  validateUploadFile,
  formatDatabaseError
} from '../utils.js';

const MEDIA_FOLDERS = ['', 'profile', 'projects', 'achievements'];

/**
 * Validates and uploads a File to the selected Supabase Storage bucket.
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} bucket
 * @param {File} file
 * @param {string} [folder='']
 * @returns {Promise<{ path: string, publicUrl: string | null }>}
 */
export async function uploadValidatedFile(supabase, bucket, file, folder = '') {
  const check = await validateUploadFile(file, bucket);
  if (!check.valid) {
    throw new Error(check.error);
  }

  const safeName = sanitizeStorageFilename(file.name);
  const cleanFolder = folder.replace(/^\/+|\/+$/g, '');
  const objectPath = cleanFolder ? `${cleanFolder}/${safeName}` : safeName;

  const { error } = await supabase.storage.from(bucket).upload(objectPath, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type || (bucket === STORAGE_BUCKETS.RESUME ? 'application/pdf' : undefined)
  });

  if (error) {
    throw new Error(formatDatabaseError(error));
  }

  return {
    path: objectPath,
    publicUrl: resolveStorageUrl(bucket, objectPath)
  };
}

/**
 * Copies text safely to clipboard with fallback feedback.
 * @param {string} text
 * @param {string} label
 */
async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`${label} copied to clipboard.`, 'success');
  } catch {
    showToast(`Copy manually: ${text}`, 'info', 6000);
  }
}

/**
 * Renders the Storage Manager section.
 * @param {HTMLElement} container
 * @param {object} ctx
 */
export async function renderStorageSection(container, ctx) {
  let activeBucket = STORAGE_BUCKETS.MEDIA;
  let activeFolder = '';

  const toolbar = el('div', { className: 'section-toolbar' });
  const tabsWrap = el('div', { className: 'storage-tabs', role: 'tablist' });
  const mediaTabBtn = el('button', {
    type: 'button',
    className: 'storage-tab active',
    role: 'tab',
    'aria-selected': 'true',
    onClick: () => switchBucket(STORAGE_BUCKETS.MEDIA)
  }, 'portfolio-media (Images · 5 MB max)');
  const resumeTabBtn = el('button', {
    type: 'button',
    className: 'storage-tab',
    role: 'tab',
    'aria-selected': 'false',
    onClick: () => switchBucket(STORAGE_BUCKETS.RESUME)
  }, 'portfolio-resume (PDF · 10 MB max)');

  tabsWrap.append(mediaTabBtn, resumeTabBtn);

  const folderSelect = el('select', { className: 'form-control', style: 'width: auto; min-width: 170px;' },
    el('option', { value: '' }, 'Folder: / (Root)'),
    el('option', { value: 'profile' }, 'Folder: profile/'),
    el('option', { value: 'projects' }, 'Folder: projects/'),
    el('option', { value: 'achievements' }, 'Folder: achievements/')
  );
  folderSelect.addEventListener('change', () => {
    activeFolder = folderSelect.value;
    loadFiles();
  });

  toolbar.append(tabsWrap, folderSelect);

  // Upload card
  const uploadForm = el('form', { className: 'upload-zone' });
  const uploadInfo = el('p', { className: 'form-hint' });
  const fileInput = el('input', {
    type: 'file',
    className: 'form-control',
    required: true
  });
  const uploadBtn = el('button', { type: 'submit', className: 'btn btn-primary' }, 'Upload File');
  const uploadAlert = el('div', { className: 'alert hidden', role: 'alert' });

  const uploadControls = el(
    'div',
    { className: 'upload-zone-controls' },
    el('div', { className: 'form-group', style: 'flex: 1; min-width: 220px; margin: 0;' },
      el('label', { className: 'form-label' }, 'Select File to Upload'),
      fileInput
    ),
    uploadBtn
  );

  uploadForm.append(
    el('strong', {}, 'Upload Asset to Supabase Storage'),
    uploadInfo,
    uploadAlert,
    uploadControls
  );

  const filesGridWrap = el('div');

  clearElement(container);
  container.append(toolbar, uploadForm, filesGridWrap);

  function syncUploadConstraints() {
    const isMedia = activeBucket === STORAGE_BUCKETS.MEDIA;
    folderSelect.classList.toggle('hidden', !isMedia);
    fileInput.value = '';
    uploadAlert.classList.add('hidden');
    if (isMedia) {
      fileInput.setAttribute('accept', 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp');
      uploadInfo.textContent =
        'Allowed: JPEG, PNG, WebP images only (max 5 MB). SVG files are strictly rejected for XSS protection.';
    } else {
      fileInput.setAttribute('accept', 'application/pdf,.pdf');
      uploadInfo.textContent = 'Allowed: PDF (.pdf) documents only (max 10 MB).';
    }
  }

  function switchBucket(bucket) {
    activeBucket = bucket;
    activeFolder = '';
    folderSelect.value = '';
    mediaTabBtn.classList.toggle('active', bucket === STORAGE_BUCKETS.MEDIA);
    mediaTabBtn.setAttribute('aria-selected', String(bucket === STORAGE_BUCKETS.MEDIA));
    resumeTabBtn.classList.toggle('active', bucket === STORAGE_BUCKETS.RESUME);
    resumeTabBtn.setAttribute('aria-selected', String(bucket === STORAGE_BUCKETS.RESUME));
    syncUploadConstraints();
    loadFiles();
  }

  uploadForm.addEventListener('submit', async event => {
    event.preventDefault();
    uploadAlert.classList.add('hidden');
    const file = fileInput.files?.[0];
    if (!file) {
      uploadAlert.className = 'alert alert-error';
      uploadAlert.textContent = 'Please select a file before uploading.';
      uploadAlert.classList.remove('hidden');
      return;
    }

    uploadBtn.disabled = true;
    uploadBtn.textContent = 'Validating & Uploading...';

    try {
      const targetFolder = activeBucket === STORAGE_BUCKETS.MEDIA ? activeFolder : '';
      const result = await uploadValidatedFile(ctx.supabase, activeBucket, file, targetFolder);
      showToast(`Uploaded ${result.path} successfully.`, 'success');
      fileInput.value = '';
      await loadFiles();
    } catch (error) {
      uploadAlert.className = 'alert alert-error';
      uploadAlert.textContent = error.message || 'Upload failed.';
      uploadAlert.classList.remove('hidden');
    } finally {
      uploadBtn.disabled = false;
      uploadBtn.textContent = 'Upload File';
    }
  });

  async function loadFiles() {
    clearElement(filesGridWrap);
    filesGridWrap.appendChild(
      el('div', { className: 'card', style: 'text-align:center; color: var(--muted);' }, 'Loading bucket contents...')
    );

    const listPath = activeBucket === STORAGE_BUCKETS.MEDIA ? activeFolder : '';
    const { data, error } = await ctx.supabase.storage
      .from(activeBucket)
      .list(listPath, { limit: 100, sortBy: { column: 'updated_at', order: 'desc' } });

    clearElement(filesGridWrap);

    if (error) {
      filesGridWrap.appendChild(
        el('div', { className: 'alert alert-error' }, `Could not list files: ${formatDatabaseError(error)}`)
      );
      return;
    }

    // Filter out placeholder items and separate folders vs actual files
    const items = (data || []).filter(item => item.name && item.name !== '.emptyFolderPlaceholder');
    const folders = items.filter(item => item.id === null);
    const files = items.filter(item => item.id !== null);

    if (activeBucket === STORAGE_BUCKETS.MEDIA && listPath === '' && folders.length > 0) {
      const folderBar = el('div', { className: 'section-toolbar-filters', style: 'margin-bottom: 16px;' },
        el('span', { className: 'form-hint' }, 'Subfolders found:'),
        ...folders.map(f =>
          el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            onClick: () => {
              if (!MEDIA_FOLDERS.includes(f.name)) {
                folderSelect.appendChild(el('option', { value: f.name }, `Folder: ${f.name}/`));
              }
              activeFolder = f.name;
              folderSelect.value = f.name;
              loadFiles();
            }
          }, `📁 ${f.name}/`)
        )
      );
      filesGridWrap.appendChild(folderBar);
    }

    if (files.length === 0) {
      filesGridWrap.appendChild(
        el('div', { className: 'empty-state' },
          el('h3', {}, 'No files in this folder yet'),
          el('p', {}, `Upload a file above to store it in ${activeBucket}${listPath ? `/${listPath}` : ''}.`)
        )
      );
      return;
    }

    const grid = el('div', { className: 'media-grid' });
    files.forEach(item => {
      const fullPath = listPath ? `${listPath}/${item.name}` : item.name;
      const publicUrl = resolveStorageUrl(activeBucket, fullPath);
      const sizeBytes = item.metadata?.size;

      const thumb = activeBucket === STORAGE_BUCKETS.MEDIA && publicUrl
        ? el('div', { className: 'media-thumb' },
            el('img', { src: publicUrl, alt: item.name, loading: 'lazy' })
          )
        : el('div', { className: 'media-thumb' },
            el('span', { className: 'media-pdf-icon' }, 'PDF')
          );

      const quickAssignBtn = activeBucket === STORAGE_BUCKETS.RESUME
        ? el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            onClick: async () => {
              const { error: updateErr } = await ctx.supabase
                .from('site_profile')
                .update({ resume_file_path: fullPath })
                .eq('is_primary', true);
              if (updateErr) {
                showToast(formatDatabaseError(updateErr), 'error');
              } else {
                showToast('Active résumé updated on site profile.', 'success');
              }
            }
          }, 'Set as Résumé')
        : null;

      const card = el('article', { className: 'media-card' },
        thumb,
        el('div', { className: 'media-body' },
          el('div', { className: 'media-name' }, fullPath),
          el('div', { className: 'media-meta' },
            `${sizeBytes ? formatBytes(sizeBytes) : 'Unknown size'} · ${formatDateTime(item.updated_at || item.created_at)}`
          ),
          el('div', { className: 'media-actions' },
            el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              onClick: () => copyText(fullPath, 'Storage path')
            }, 'Copy Path'),
            publicUrl && el('button', {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              onClick: () => copyText(publicUrl, 'Public URL')
            }, 'Copy URL'),
            publicUrl && el('a', {
              href: publicUrl,
              target: '_blank',
              rel: 'noopener noreferrer',
              className: 'btn btn-ghost btn-sm'
            }, 'Open ↗'),
            quickAssignBtn,
            el('button', {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              onClick: async () => {
                const confirmed = await confirmAction({
                  title: 'Delete Storage File',
                  message: `Permanently delete "${fullPath}" from ${activeBucket}? Any portfolio entry pointing to it will break.`,
                  confirmLabel: 'Delete File'
                });
                if (!confirmed) return;

                const { error: rmErr } = await ctx.supabase.storage
                  .from(activeBucket)
                  .remove([fullPath]);

                if (rmErr) {
                  showToast(formatDatabaseError(rmErr), 'error');
                } else {
                  showToast(`Deleted "${fullPath}".`, 'success');
                  await loadFiles();
                }
              }
            }, 'Delete')
          )
        )
      );
      grid.appendChild(card);
    });

    filesGridWrap.appendChild(grid);
  }

  syncUploadConstraints();
  await loadFiles();
}
