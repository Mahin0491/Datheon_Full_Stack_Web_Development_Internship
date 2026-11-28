/**
 * ============================================================================
 * PROFILE & SITE SETTINGS MODULE (site_profile & site_settings)
 * ============================================================================
 */

import { STORAGE_BUCKETS, resolveStorageUrl } from '../supabase-client.js';
import { uploadValidatedFile } from './storage.js';
import {
  el,
  clearElement,
  showToast,
  formatDatabaseError,
  formatDateTime
} from '../utils.js';

/**
 * Renders the Profile & Site Settings editor.
 * @param {HTMLElement} container
 * @param {object} ctx
 */
export async function renderProfileSection(container, ctx) {
  clearElement(container);
  container.appendChild(
    el('div', { className: 'card', style: 'text-align:center; color: var(--muted);' }, 'Loading profile & site settings...')
  );

  const [profileRes, settingsRes] = await Promise.all([
    ctx.supabase.from('site_profile').select('*').eq('is_primary', true).maybeSingle(),
    ctx.supabase.from('site_settings').select('*').order('setting_key', { ascending: true })
  ]);

  clearElement(container);

  if (profileRes.error) {
    container.appendChild(
      el('div', { className: 'alert alert-error' }, `Failed to load profile: ${formatDatabaseError(profileRes.error)}`)
    );
    return;
  }

  const profile = profileRes.data || {};
  const settingsMap = new Map((settingsRes.data || []).map(row => [row.setting_key, row]));

  // ---------------- Profile Form Card ----------------
  const profileCard = el('section', { className: 'card' });
  const profileForm = el('form');
  const fullNameInput = el('input', {
    type: 'text',
    className: 'form-control',
    required: true,
    value: profile.full_name || '',
    placeholder: 'e.g. Syed Ifrat Hasan Mahin'
  });
  const titleInput = el('input', {
    type: 'text',
    className: 'form-control',
    required: true,
    value: profile.professional_title || '',
    placeholder: 'e.g. Computer Science Student & Aspiring Software Developer'
  });
  const locationInput = el('input', {
    type: 'text',
    className: 'form-control',
    value: profile.location || '',
    placeholder: 'e.g. Bangladesh'
  });
  const emailInput = el('input', {
    type: 'email',
    className: 'form-control',
    value: profile.email || '',
    placeholder: 'Public contact email (never use private recovery email)'
  });
  const shortBioInput = el('textarea', {
    className: 'form-control',
    rows: '3',
    placeholder: 'Hero introduction shown below your headline...'
  }, profile.short_bio || '');
  const aboutInput = el('textarea', {
    className: 'form-control',
    rows: '5',
    placeholder: 'Detailed About section narrative...'
  }, profile.about_description || '');

  const imagePathInput = el('input', {
    type: 'text',
    className: 'form-control',
    value: profile.profile_image_path || '',
    placeholder: 'Storage path (e.g. profile/avatar.webp) or URL'
  });
  const imageUploadInput = el('input', {
    type: 'file',
    accept: 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp',
    className: 'hidden'
  });
  const imageUploadBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
    onClick: () => imageUploadInput.click()
  }, 'Upload Photo');

  const previewImg = el('img', {
    className: 'thumb-preview',
    alt: 'Profile preview'
  });

  function syncImagePreview() {
    const url = resolveStorageUrl(STORAGE_BUCKETS.MEDIA, imagePathInput.value);
    if (url) {
      previewImg.src = url;
      previewImg.classList.remove('hidden');
    } else {
      previewImg.removeAttribute('src');
      previewImg.classList.add('hidden');
    }
  }
  imagePathInput.addEventListener('input', syncImagePreview);
  syncImagePreview();

  imageUploadInput.addEventListener('change', async () => {
    const file = imageUploadInput.files?.[0];
    if (!file) return;
    imageUploadBtn.disabled = true;
    imageUploadBtn.textContent = 'Uploading...';
    try {
      const res = await uploadValidatedFile(ctx.supabase, STORAGE_BUCKETS.MEDIA, file, 'profile');
      imagePathInput.value = res.path;
      syncImagePreview();
      showToast('Profile image uploaded. Click "Save Profile" to apply.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      imageUploadInput.value = '';
      imageUploadBtn.disabled = false;
      imageUploadBtn.textContent = 'Upload Photo';
    }
  });

  const resumePathInput = el('input', {
    type: 'text',
    className: 'form-control',
    value: profile.resume_file_path || '',
    placeholder: 'Storage path in portfolio-resume (e.g. resume-xxx.pdf)'
  });
  const resumeUploadInput = el('input', {
    type: 'file',
    accept: 'application/pdf,.pdf',
    className: 'hidden'
  });
  const resumeUploadBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
    onClick: () => resumeUploadInput.click()
  }, 'Upload PDF Résumé');
  const resumeOpenLink = el('a', {
    className: 'btn btn-ghost btn-sm hidden',
    target: '_blank',
    rel: 'noopener noreferrer'
  }, 'Preview PDF ↗');

  function syncResumeLink() {
    const url = resolveStorageUrl(STORAGE_BUCKETS.RESUME, resumePathInput.value);
    if (url) {
      resumeOpenLink.href = url;
      resumeOpenLink.classList.remove('hidden');
    } else {
      resumeOpenLink.classList.add('hidden');
    }
  }
  resumePathInput.addEventListener('input', syncResumeLink);
  syncResumeLink();

  resumeUploadInput.addEventListener('change', async () => {
    const file = resumeUploadInput.files?.[0];
    if (!file) return;
    resumeUploadBtn.disabled = true;
    resumeUploadBtn.textContent = 'Uploading PDF...';
    try {
      const res = await uploadValidatedFile(ctx.supabase, STORAGE_BUCKETS.RESUME, file, '');
      resumePathInput.value = res.path;
      syncResumeLink();
      showToast('Résumé PDF uploaded. Click "Save Profile" to apply.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      resumeUploadInput.value = '';
      resumeUploadBtn.disabled = false;
      resumeUploadBtn.textContent = 'Upload PDF Résumé';
    }
  });

  const saveProfileBtn = el('button', { type: 'submit', className: 'btn btn-primary' }, 'Save Profile');

  profileForm.append(
    el('div', { className: 'form-row' },
      el('div', { className: 'form-group' },
        el('label', { className: 'form-label' }, 'Full Name *'),
        fullNameInput
      ),
      el('div', { className: 'form-group' },
        el('label', { className: 'form-label' }, 'Professional Title *'),
        titleInput
      )
    ),
    el('div', { className: 'form-row' },
      el('div', { className: 'form-group' },
        el('label', { className: 'form-label' }, 'Location'),
        locationInput
      ),
      el('div', { className: 'form-group' },
        el('label', { className: 'form-label' }, 'Public Contact Email'),
        emailInput,
        el('p', { className: 'form-hint' }, 'Publicly visible on portfolio. Do not store private recovery email.')
      )
    ),
    el('div', { className: 'form-group' },
      el('label', { className: 'form-label' }, 'Hero Short Bio'),
      shortBioInput
    ),
    el('div', { className: 'form-group' },
      el('label', { className: 'form-label' }, 'About Description'),
      aboutInput
    ),
    el('div', { className: 'form-row' },
      el('div', { className: 'form-group' },
        el('label', { className: 'form-label' }, 'Profile Image Path'),
        el('div', { style: 'display: flex; gap: 10px; align-items: center;' },
          previewImg,
          el('div', { style: 'flex: 1; display: flex; flex-direction: column; gap: 8px;' },
            imagePathInput,
            el('div', { style: 'display: flex; gap: 8px; flex-wrap: wrap;' }, imageUploadBtn, imageUploadInput)
          )
        )
      ),
      el('div', { className: 'form-group' },
        el('label', { className: 'form-label' }, 'Résumé PDF Path'),
        resumePathInput,
        el('div', { style: 'display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px;' },
          resumeUploadBtn,
          resumeOpenLink,
          resumeUploadInput
        )
      )
    ),
    el('div', { style: 'display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; margin-top: 8px;' },
      el('span', { className: 'form-hint' },
        profile.updated_at ? `Last updated: ${formatDateTime(profile.updated_at)}` : 'Singleton primary profile'
      ),
      saveProfileBtn
    )
  );

  profileForm.addEventListener('submit', async event => {
    event.preventDefault();
    const fullName = fullNameInput.value.trim();
    const profTitle = titleInput.value.trim();
    if (!fullName || !profTitle) {
      showToast('Full Name and Professional Title are required.', 'error');
      return;
    }

    saveProfileBtn.disabled = true;
    saveProfileBtn.textContent = 'Saving...';

    const payload = {
      is_primary: true,
      full_name: fullName,
      professional_title: profTitle,
      short_bio: shortBioInput.value.trim() || null,
      about_description: aboutInput.value.trim() || null,
      location: locationInput.value.trim() || null,
      email: emailInput.value.trim() || null,
      profile_image_path: imagePathInput.value.trim() || null,
      resume_file_path: resumePathInput.value.trim() || null
    };

    try {
      let query;
      if (profile.id) {
        query = ctx.supabase.from('site_profile').update(payload).eq('id', profile.id).select().single();
      } else {
        query = ctx.supabase.from('site_profile').insert(payload).select().single();
      }
      const { error: saveErr } = await query;
      if (saveErr) throw saveErr;
      showToast('Profile saved successfully.', 'success');
      await renderProfileSection(container, ctx);
    } catch (err) {
      showToast(formatDatabaseError(err), 'error');
      saveProfileBtn.disabled = false;
      saveProfileBtn.textContent = 'Save Profile';
    }
  });

  profileCard.append(
    el('div', { className: 'card-header' },
      el('h2', { className: 'card-title' }, 'Personal Profile (site_profile)')
    ),
    profileForm
  );

  // ---------------- Site Settings Card ----------------
  const settingsCard = el('section', { className: 'card' });
  const settingsForm = el('form');

  const themeSetting = settingsMap.get('theme_default')?.setting_value ?? 'dark';
  const openOppSetting = settingsMap.get('open_to_opportunities')?.setting_value ?? true;
  const contactEnabledSetting = settingsMap.get('contact_form_enabled')?.setting_value ?? true;

  const themeSelect = el('select', { className: 'form-control' },
    el('option', { value: 'dark', selected: themeSetting === 'dark' }, 'Dark Mode (Default)'),
    el('option', { value: 'light', selected: themeSetting === 'light' }, 'Light Mode')
  );
  const openOppCheck = el('input', { type: 'checkbox', checked: Boolean(openOppSetting) });
  const contactFormCheck = el('input', { type: 'checkbox', checked: Boolean(contactEnabledSetting) });
  const saveSettingsBtn = el('button', { type: 'submit', className: 'btn btn-secondary' }, 'Save Site Settings');

  settingsForm.append(
    el('div', { className: 'form-row' },
      el('div', { className: 'form-group' },
        el('label', { className: 'form-label' }, 'Default Public Theme (theme_default)'),
        themeSelect
      ),
      el('div', { className: 'form-group', style: 'justify-content: center; gap: 12px;' },
        el('label', { className: 'checkbox-label' },
          openOppCheck,
          el('span', {}, 'Show "Open to learning & opportunities" badge')
        ),
        el('label', { className: 'checkbox-label' },
          contactFormCheck,
          el('span', {}, 'Enable public contact form submission')
        )
      )
    ),
    el('div', { style: 'display: flex; justify-content: flex-end;' }, saveSettingsBtn)
  );

  settingsForm.addEventListener('submit', async event => {
    event.preventDefault();
    saveSettingsBtn.disabled = true;
    saveSettingsBtn.textContent = 'Saving...';

    const updates = [
      { setting_key: 'theme_default', setting_value: themeSelect.value, is_public: true },
      { setting_key: 'open_to_opportunities', setting_value: Boolean(openOppCheck.checked), is_public: true },
      { setting_key: 'contact_form_enabled', setting_value: Boolean(contactFormCheck.checked), is_public: true }
    ];

    try {
      const { error: setErr } = await ctx.supabase
        .from('site_settings')
        .upsert(updates, { onConflict: 'setting_key' });
      if (setErr) throw setErr;
      showToast('Site settings updated.', 'success');
    } catch (err) {
      showToast(formatDatabaseError(err), 'error');
    } finally {
      saveSettingsBtn.disabled = false;
      saveSettingsBtn.textContent = 'Save Site Settings';
    }
  });

  settingsCard.append(
    el('div', { className: 'card-header' },
      el('h2', { className: 'card-title' }, 'Global Site Settings (site_settings)')
    ),
    settingsForm
  );

  container.append(profileCard, settingsCard);
}
