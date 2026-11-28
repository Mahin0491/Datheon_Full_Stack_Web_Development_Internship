/**
 * ============================================================================
 * SHARED SAFE DOM, FORMATTING & VALIDATION UTILITIES (Admin CMS)
 * ============================================================================
 * Strict XSS Protection: Uses createElement/textContent exclusively.
 * Never constructs untrusted HTML strings via innerHTML.
 * ============================================================================
 */

import { STORAGE_BUCKETS } from './supabase-client.js';

const MEDIA_ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MEDIA_ALLOWED_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp']);
const MEDIA_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

const RESUME_ALLOWED_TYPES = new Set(['application/pdf']);
const RESUME_ALLOWED_EXTS = new Set(['pdf']);
const RESUME_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Safely creates a DOM element without innerHTML.
 * @param {string} tag
 * @param {Record<string, any>} [attrs]
 * @param {...any} children
 * @returns {HTMLElement}
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);

  if (attrs && typeof attrs === 'object') {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;

      if (key === 'className' || key === 'class') {
        node.className = String(value);
      } else if (key === 'dataset' && typeof value === 'object') {
        for (const [dataKey, dataVal] of Object.entries(value)) {
          if (dataVal !== undefined && dataVal !== null) {
            node.dataset[dataKey] = String(dataVal);
          }
        }
      } else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key === 'checked' || key === 'disabled' || key === 'selected' || key === 'required' || key === 'readOnly' || key === 'open') {
        node[key] = Boolean(value);
      } else if (key === 'value' && ('value' in node)) {
        node.value = String(value);
      } else {
        node.setAttribute(key, value === true ? '' : String(value));
      }
    }
  }

  const appendChild = child => {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) {
      child.forEach(appendChild);
    } else if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  };

  children.forEach(appendChild);
  return node;
}

/**
 * Safely removes all children from a DOM container.
 * @param {HTMLElement | null} container
 */
export function clearElement(container) {
  if (!container) return;
  container.replaceChildren();
}

/**
 * Displays a non-blocking toast notification.
 * @param {string} message
 * @param {'success' | 'error' | 'info' | 'warning'} [type='info']
 * @param {number} [durationMs=4200]
 */
export function showToast(message, type = 'info', durationMs = 4200) {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = el('div', {
      id: 'toast-container',
      className: 'toast-container',
      'aria-live': 'polite',
      'aria-atomic': 'false'
    });
    document.body.appendChild(container);
  }

  const badgeMap = {
    success: '✓',
    error: '!',
    warning: '⚠',
    info: 'i'
  };

  const toast = el(
    'div',
    { className: `toast toast-${type}`, role: type === 'error' ? 'alert' : 'status' },
    el('span', { className: 'toast-icon', 'aria-hidden': 'true' }, badgeMap[type] || 'i'),
    el('span', { className: 'toast-message' }, message),
    el(
      'button',
      {
        type: 'button',
        className: 'toast-close',
        'aria-label': 'Dismiss notification',
        onClick: () => toast.remove()
      },
      '×'
    )
  );

  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('show'));

  if (durationMs > 0) {
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 220);
    }, durationMs);
  }
}

/**
 * Displays a confirmation dialog using native <dialog>.
 * @param {{ title?: string, message: string, confirmLabel?: string, cancelLabel?: string, danger?: boolean }} options
 * @returns {Promise<boolean>}
 */
export function confirmAction({
  title = 'Confirm Action',
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = true
}) {
  return new Promise(resolve => {
    const dialog = document.getElementById('confirm-dialog');
    if (!dialog || typeof dialog.showModal !== 'function') {
      resolve(window.confirm(message));
      return;
    }

    const titleEl = dialog.querySelector('#confirm-dialog-title');
    const msgEl = dialog.querySelector('#confirm-dialog-message');
    const okBtn = dialog.querySelector('#confirm-dialog-ok');
    const cancelBtn = dialog.querySelector('#confirm-dialog-cancel');
    const cancelXBtn = dialog.querySelector('#confirm-dialog-cancel-x');

    titleEl.textContent = title;
    msgEl.textContent = message;
    okBtn.textContent = confirmLabel;
    cancelBtn.textContent = cancelLabel;
    okBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';

    const cleanup = result => {
      okBtn.removeEventListener('click', onConfirm);
      cancelBtn.removeEventListener('click', onCancel);
      cancelXBtn?.removeEventListener('click', onCancel);
      dialog.removeEventListener('cancel', onCancel);
      if (dialog.open) dialog.close();
      resolve(result);
    };

    const onConfirm = () => cleanup(true);
    const onCancel = event => {
      if (event) event.preventDefault();
      cleanup(false);
    };

    okBtn.addEventListener('click', onConfirm);
    cancelBtn.addEventListener('click', onCancel);
    cancelXBtn?.addEventListener('click', onCancel);
    dialog.addEventListener('cancel', onCancel);
    dialog.showModal();
  });
}

/**
 * Formats an ISO date string nicely for display.
 * @param {string | null | undefined} dateStr
 * @returns {string}
 */
export function formatDate(dateStr) {
  if (!dateStr) return '—';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return String(dateStr);
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
}

/**
 * Formats an ISO timestamp with date and time.
 * @param {string | null | undefined} isoStr
 * @returns {string}
 */
export function formatDateTime(isoStr) {
  if (!isoStr) return '—';
  const parsed = new Date(isoStr);
  if (Number.isNaN(parsed.getTime())) return String(isoStr);
  return parsed.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/**
 * Formats file byte size into readable KB/MB string.
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Converts a project title into a URL-friendly slug.
 * @param {string} value
 * @returns {string}
 */
export function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/**
 * Converts comma-separated tags input into a clean unique string array.
 * @param {string} raw
 * @returns {string[]}
 */
export function parseTechTags(raw) {
  return String(raw || '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

/**
 * Sanitizes a filename for safe Supabase Storage upload (prevents traversal & invalid chars).
 * @param {string} originalName
 * @returns {string}
 */
export function sanitizeStorageFilename(originalName) {
  const parts = String(originalName || 'file').trim().split('.');
  const ext = parts.length > 1 ? parts.pop().toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  const base = parts
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'upload';

  const stamp = Date.now().toString(36);
  return ext ? `${base}-${stamp}.${ext}` : `${base}-${stamp}`;
}

/**
 * Inspects file header magic bytes to confirm actual binary signature matches allowed types.
 * Explicitly blocks disguised SVG/XML/HTML scripts.
 * @param {File} file
 * @param {string} bucket
 * @returns {Promise<{ valid: boolean, error?: string }>}
 */
export async function validateUploadFile(file, bucket) {
  if (!(file instanceof File)) {
    return { valid: false, error: 'Please select a valid file.' };
  }

  if (file.size === 0) {
    return { valid: false, error: 'Selected file is empty (0 bytes).' };
  }

  const fileName = (file.name || '').toLowerCase();
  const ext = fileName.includes('.') ? fileName.split('.').pop() : '';
  const mime = (file.type || '').toLowerCase();

  // Explicit SVG rejection (XSS defense)
  if (ext === 'svg' || ext === 'svgz' || mime.includes('svg')) {
    return {
      valid: false,
      error: 'SVG files are blocked for security reasons (XSS risk). Use JPEG, PNG, or WebP.'
    };
  }

  if (bucket === STORAGE_BUCKETS.MEDIA) {
    if (file.size > MEDIA_MAX_BYTES) {
      return {
        valid: false,
        error: `Image exceeds the 5 MB limit (${formatBytes(file.size)}).`
      };
    }
    if (!MEDIA_ALLOWED_EXTS.has(ext) || (mime && !MEDIA_ALLOWED_TYPES.has(mime))) {
      return {
        valid: false,
        error: 'Only JPEG (.jpg/.jpeg), PNG (.png), and WebP (.webp) images are allowed in portfolio-media.'
      };
    }

    try {
      const headerBuffer = await file.slice(0, 256).arrayBuffer();
      const bytes = new Uint8Array(headerBuffer);
      const headerText = new TextDecoder('utf-8', { fatal: false }).decode(bytes).toLowerCase();

      if (headerText.includes('<svg') || headerText.includes('<script') || headerText.includes('<!doctype')) {
        return { valid: false, error: 'Rejected: File contains XML/SVG or HTML markup.' };
      }

      const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      const isPng =
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a;
      const isWebp =
        bytes.length >= 12 &&
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;

      if (!isJpeg && !isPng && !isWebp) {
        return { valid: false, error: 'Invalid image file signature. File content must be real JPEG, PNG, or WebP.' };
      }
    } catch {
      return { valid: false, error: 'Could not read file header for security validation.' };
    }

    return { valid: true };
  }

  if (bucket === STORAGE_BUCKETS.RESUME) {
    if (file.size > RESUME_MAX_BYTES) {
      return {
        valid: false,
        error: `PDF exceeds the 10 MB limit (${formatBytes(file.size)}).`
      };
    }
    if (!RESUME_ALLOWED_EXTS.has(ext) || (mime && !RESUME_ALLOWED_TYPES.has(mime))) {
      return {
        valid: false,
        error: 'Only PDF (.pdf) documents are allowed in portfolio-resume.'
      };
    }

    try {
      const headerBuffer = await file.slice(0, 64).arrayBuffer();
      const bytes = new Uint8Array(headerBuffer);
      const headerStr = new TextDecoder('ascii', { fatal: false }).decode(bytes);
      if (!headerStr.includes('%PDF-')) {
        return { valid: false, error: 'Invalid PDF signature (%PDF- header missing).' };
      }
    } catch {
      return { valid: false, error: 'Could not verify PDF file signature.' };
    }

    return { valid: true };
  }

  return { valid: false, error: `Unsupported storage bucket: ${bucket}` };
}

/**
 * Translates PostgreSQL / Supabase error responses into clear admin feedback.
 * @param {any} error
 * @returns {string}
 */
export function formatDatabaseError(error) {
  if (!error) return 'Unknown error occurred.';
  const code = error.code || '';
  const msg = String(error.message || 'Database request failed.');

  if (code === '42501') {
    return 'Permission denied (SQLSTATE 42501). Ensure your account is authorized in public.admin_users.';
  }
  if (code === '23505') {
    return 'A record with this unique identifier (such as slug or setting key) already exists.';
  }
  if (code === '23514') {
    return `Validation constraint failed: ${msg}`;
  }
  if (code === 'PGRST116') {
    return 'Requested record was not found.';
  }
  return msg;
}
