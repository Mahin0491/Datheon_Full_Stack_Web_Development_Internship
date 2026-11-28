/**
 * ============================================================================
 * PUBLIC PORTFOLIO SUPABASE HYDRATION MODULE
 * ============================================================================
 * Fetches published content & public settings anonymously from Supabase and
 * updates the DOM safely (zero innerHTML).
 * Preserves static HTML fallback if Supabase is unconfigured, offline, or empty.
 * ============================================================================
 */

import {
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  STORAGE_BUCKETS,
  isSupabaseConfigured
} from './supabase-config.js';

const SDK_CDNS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm',
  'https://esm.sh/@supabase/supabase-js@2'
];

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

const CATEGORY_SYMBOLS = {
  Languages: '</>',
  Frontend: '▧',
  'Backend & Database': '{ }',
  'Tools & Concepts': '⌘'
};

function isSafeUrl(value, { allowMailto = false } = {}) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return true;
    if (allowMailto && parsed.protocol === 'mailto:') return true;
    return false;
  } catch {
    return false;
  }
}

function resolvePublicStorageUrl(bucket, pathOrUrl) {
  if (typeof pathOrUrl !== 'string') return null;
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return isSafeUrl(trimmed) ? trimmed : null;
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return null;
  }

  if (trimmed.startsWith('assets/') || trimmed.startsWith('./assets/')) {
    return trimmed.replace(/^\.\//, '');
  }

  const cleanObjectPath = trimmed
    .replace(/^\/+/, '')
    .split('/')
    .filter(seg => seg && seg !== '.' && seg !== '..')
    .map(encodeURIComponent)
    .join('/');

  if (!cleanObjectPath) return null;
  const baseUrl = SUPABASE_URL.trim().replace(/\/+$/, '');
  return `${baseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${cleanObjectPath}`;
}

async function createPublicClient() {
  for (const url of SDK_CDNS) {
    try {
      const mod = await import(url);
      if (mod && typeof mod.createClient === 'function') {
        return mod.createClient(SUPABASE_URL.trim(), SUPABASE_PUBLISHABLE_KEY.trim(), {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false
          }
        });
      }
    } catch {
      // Try next CDN
    }
  }
  return null;
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs || {})) {
    if (val === null || val === undefined || val === false) continue;
    if (key === 'className') {
      node.className = String(val);
    } else {
      node.setAttribute(key, val === true ? '' : String(val));
    }
  }
  const add = child => {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) child.forEach(add);
    else if (child instanceof Node) node.appendChild(child);
    else node.appendChild(document.createTextNode(String(child)));
  };
  children.forEach(add);
  return node;
}

function hydrateProfile(profile) {
  if (!profile) return;

  // Name inside Hero <h1>: keep signature gradient highlight on final word
  const heroH1 = document.querySelector('.hero-copy h1');
  if (heroH1 && profile.full_name) {
    const words = profile.full_name.trim().split(/\s+/);
    const lastWord = words.pop() || '';
    const prefix = words.join(' ');
    heroH1.replaceChildren();
    if (prefix) {
      heroH1.appendChild(document.createTextNode(`${prefix} `));
    }
    heroH1.appendChild(el('span', { className: 'gradient-text' }, `${lastWord}.`));
  }

  // Professional title in Hero <h2>
  const heroH2 = document.querySelector('.hero-copy h2');
  if (heroH2 && profile.professional_title) {
    const parts = profile.professional_title.split('&').map(s => s.trim()).filter(Boolean);
    heroH2.replaceChildren();
    if (parts.length >= 2) {
      heroH2.appendChild(document.createTextNode(`${parts[0]} `));
      heroH2.appendChild(el('span', { className: 'muted' }, '&'));
      heroH2.appendChild(document.createElement('br'));
      heroH2.appendChild(el('span', { className: 'typed-role' }, parts.slice(1).join(' & ')));
    } else {
      heroH2.appendChild(el('span', { className: 'typed-role' }, profile.professional_title));
    }
  }

  const shortBioEl = document.querySelector('.hero-description');
  if (shortBioEl && profile.short_bio) {
    shortBioEl.textContent = profile.short_bio;
  }

  const locationCard = document.querySelector('.card-location');
  if (locationCard && profile.location) {
    locationCard.replaceChildren(el('span', {}, '⌖'), ` ${profile.location}`);
  }

  const photoEl = document.querySelector('.profile-photo');
  if (photoEl && profile.profile_image_path) {
    const resolved = resolvePublicStorageUrl(STORAGE_BUCKETS.MEDIA, profile.profile_image_path);
    if (resolved) {
      photoEl.addEventListener(
        'error',
        () => {
          photoEl.src = 'assets/profile-placeholder.svg';
        },
        { once: true }
      );
      photoEl.src = resolved;
      photoEl.alt = `${profile.full_name || 'Profile'} photo`;
    }
  }

  // Resume CTA button
  const resumeBtn = document.getElementById('hero-resume-btn') || document.querySelector('.hero-actions .btn-secondary');
  if (resumeBtn) {
    const resumeUrl = resolvePublicStorageUrl(STORAGE_BUCKETS.RESUME, profile.resume_file_path);
    if (resumeUrl) {
      resumeBtn.href = resumeUrl;
      resumeBtn.setAttribute('rel', 'noopener noreferrer');
      resumeBtn.classList.remove('hidden');
    } else {
      // Hide button cleanly when DB specifies no resume uploaded yet
      resumeBtn.classList.add('hidden');
    }
  }

  // About section
  if (profile.about_description) {
    const aboutTextEl = document.querySelector('#about .about-text');
    if (aboutTextEl) {
      let paragraphs = profile.about_description
        .split(/\n+/)
        .map(p => p.trim())
        .filter(Boolean);
      if (paragraphs.length === 1) {
        const sentences = paragraphs[0].match(/[^.!?]+[.!?]+(?:\s|$)/g);
        if (sentences && sentences.length > 1) {
          paragraphs = [sentences[0].trim(), sentences.slice(1).join(' ').trim()].filter(Boolean);
        }
      }
      if (paragraphs.length > 0) {
        const link = aboutTextEl.querySelector('.text-link');
        const nodes = paragraphs.map((txt, idx) =>
          el('p', idx === 0 ? { className: 'lead' } : {}, txt)
        );
        if (link) nodes.push(link);
        aboutTextEl.replaceChildren(...nodes);
      }
    }
  }

  // Email CTA in Contact panel
  const emailCta = document.getElementById('contact-email-cta');
  if (emailCta) {
    if (profile.email && EMAIL_REGEX.test(profile.email.trim())) {
      emailCta.href = `mailto:${profile.email.trim()}`;
      emailCta.classList.remove('hidden');
    } else {
      emailCta.classList.add('hidden');
    }
  }
}

function hydrateSettings(settingsRows) {
  const map = new Map((settingsRows || []).map(row => [row.setting_key, row.setting_value]));

  if (map.has('theme_default')) {
    window.__portfolioCMS?.applyDefaultTheme(map.get('theme_default'));
  }

  if (map.has('open_to_opportunities')) {
    const eyebrowEl = document.querySelector('.hero-copy .eyebrow');
    if (eyebrowEl) {
      const isOpen = Boolean(map.get('open_to_opportunities'));
      eyebrowEl.classList.toggle('hidden', !isOpen);
    }
  }

  return {
    contactFormEnabled: map.has('contact_form_enabled') ? Boolean(map.get('contact_form_enabled')) : true
  };
}

function hydrateSkills(skills) {
  if (!Array.isArray(skills) || skills.length === 0) return;

  const grid = document.querySelector('#skills .skills-grid');
  if (!grid) return;

  const grouped = new Map();
  skills.forEach(skill => {
    const cat = skill.category || 'Other';
    if (!grouped.has(cat)) grouped.set(cat, []);
    grouped.get(cat).push(skill);
  });

  const cards = [];
  grouped.forEach((items, category) => {
    const symbol = CATEGORY_SYMBOLS[category] || '◆';
    cards.push(
      el('article', { className: 'skill-card reveal' },
        el('span', { className: 'skill-symbol' }, symbol),
        el('h3', {}, category),
        el('div', { className: 'tags' },
          ...items.map(s => el('span', {}, s.name))
        )
      )
    );
  });

  grid.replaceChildren(...cards);
}

function buildProjectArtwork(project) {
  const imageUrl = resolvePublicStorageUrl(STORAGE_BUCKETS.MEDIA, project.project_image_path);
  if (imageUrl) {
    return el('div', { className: 'project-art' },
      el('img', {
        src: imageUrl,
        alt: `${project.title} preview`,
        className: 'project-art-img',
        loading: 'lazy'
      })
    );
  }

  const slug = (project.slug || '').toLowerCase();
  if (slug === 'buildwise') {
    return el('div', { className: 'project-art art-buildwise' },
      el('span', { className: 'art-orbit' }),
      el('span', { className: 'art-word' }, 'BUILD', el('span', {}, 'WISE')),
      el('span', { className: 'art-caption' }, 'PLAN · BUILD · GROW')
    );
  }
  if (slug === 'uniclubs') {
    return el('div', { className: 'project-art art-uniclubs' },
      el('span', { className: 'club-orb' }, 'U'),
      el('span', { className: 'art-caption' }, 'CONNECT · COLLABORATE · GROW')
    );
  }
  if (slug === 'orbitshift') {
    return el('div', { className: 'project-art art-orbitshift' },
      el('span', { className: 'planet' }),
      el('span', { className: 'art-word' }, 'ORBIT', el('br'), 'SHIFT'),
      el('span', { className: 'art-caption' }, 'DEEP SPACE OPERATOR')
    );
  }

  return el('div', { className: 'project-art art-dynamic' },
    el('span', { className: 'art-word', style: 'font-size:clamp(1.6rem, 3vw, 2.3rem);' }, project.title),
    el('span', { className: 'art-caption' }, (project.technologies || []).slice(0, 3).join(' · ') || 'PORTFOLIO PROJECT')
  );
}

function hydrateProjects(projects) {
  if (!Array.isArray(projects) || projects.length === 0) return;

  const grid = document.querySelector('#projects .projects-grid');
  if (!grid) return;

  const modalMap = {};
  const cards = projects.map((project, idx) => {
    const key = project.slug || project.id;
    const typeLabel = project.featured ? 'FEATURED PROJECT' : 'PROJECT SHOWCASE';
    const imageUrl = resolvePublicStorageUrl(STORAGE_BUCKETS.MEDIA, project.project_image_path);

    modalMap[key] = {
      type: typeLabel,
      title: project.title,
      description: project.full_description || project.short_description,
      tags: project.technologies || [],
      githubUrl: project.github_url || null,
      liveDemoUrl: project.live_demo_url || null,
      imageUrl
    };

    const isFeaturedCard = idx === 0 && Boolean(project.featured);
    const indexStr = String(idx + 1).padStart(2, '0');

    const topEl = el('div', { className: 'project-top' },
      el('span', { className: 'project-index' }, indexStr),
      el('span', { className: 'project-type' }, project.featured ? 'FEATURED' : 'PROJECT')
    );
    const artEl = buildProjectArtwork(project);
    const contentEl = el('div', { className: 'project-content' },
      el('h3', {}, project.title),
      el('p', {}, project.short_description),
      el('div', { className: 'tags' },
        ...(project.technologies || []).slice(0, 4).map(t => el('span', {}, t))
      ),
      el('button', {
        type: 'button',
        className: 'project-link',
        'data-project': key
      }, 'View project details ', el('span', {}, '↗'))
    );

    if (isFeaturedCard) {
      return el('article', { className: 'project-card project-featured reveal' },
        el('div', {}, topEl, artEl),
        contentEl
      );
    }

    return el('article', { className: 'project-card reveal' }, topEl, artEl, contentEl);
  });

  grid.replaceChildren(...cards);
  window.__portfolioCMS?.updateProjects(modalMap);

  const noteText = document.querySelector('#projects .note-text');
  if (noteText) {
    noteText.classList.add('hidden');
  }
}

function formatExperienceDateLabel(exp) {
  const formatYearMonth = dateStr => {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short' }).toUpperCase();
  };

  if (exp.start_date) {
    const start = formatYearMonth(exp.start_date);
    if (exp.currently_active) return `${start} – PRESENT`;
    if (exp.end_date) return `${start} – ${formatYearMonth(exp.end_date)}`;
    return start;
  }

  if (exp.currently_active) return 'PRESENT';
  return (exp.experience_type || 'MILESTONE').toUpperCase();
}

function hydrateExperiences(experiences) {
  if (!Array.isArray(experiences) || experiences.length === 0) return;

  const timeline = document.querySelector('#experience .timeline');
  if (!timeline) return;

  const items = experiences.map(exp =>
    el('div', { className: 'timeline-item reveal' },
      el('span', { className: 'timeline-dot' }),
      el('p', { className: 'timeline-date' }, formatExperienceDateLabel(exp)),
      el('div', {},
        el('h3', {}, exp.title),
        el('p', {}, exp.description ? `${exp.organization} — ${exp.description}` : exp.organization)
      )
    )
  );

  timeline.replaceChildren(...items);
}

function hydrateAchievements(achievements) {
  const section = document.getElementById('achievements');
  const grid = document.getElementById('achievements-grid');
  const navLink = document.getElementById('nav-achievements');
  if (!section || !grid) return;

  if (!Array.isArray(achievements) || achievements.length === 0) {
    section.classList.add('hidden');
    navLink?.classList.add('hidden');
    return;
  }

  const cards = achievements.map(item => {
    const imgUrl = resolvePublicStorageUrl(STORAGE_BUCKETS.MEDIA, item.image_path);
    const credUrl = isSafeUrl(item.credential_url) ? item.credential_url : null;
    const dateLabel = item.issue_date
      ? new Date(item.issue_date).toLocaleDateString('en-US', { year: 'numeric', month: 'short' })
      : '';

    return el('article', { className: 'achievement-card reveal' },
      imgUrl ? el('img', { src: imgUrl, alt: item.title, className: 'achievement-thumb', loading: 'lazy' }) : null,
      el('div', { className: 'achievement-meta' },
        el('span', {}, item.issuing_organization),
        dateLabel ? el('span', {}, dateLabel) : null
      ),
      el('h3', {}, item.title),
      item.description ? el('p', {}, item.description) : null,
      credUrl
        ? el('a', {
            href: credUrl,
            target: '_blank',
            rel: 'noopener noreferrer',
            className: 'text-link',
            style: 'margin-top:auto; font-size:0.86rem;'
          }, 'Verify credential ', el('span', {}, '↗'))
        : null
    );
  });

  grid.replaceChildren(...cards);
  section.classList.remove('hidden');
  navLink?.classList.remove('hidden');
}

function hydrateSocialLinks(links) {
  if (!Array.isArray(links)) return;
  const safeLinks = links.filter(link => isSafeUrl(link.url, { allowMailto: true }));

  const heroSocials = document.querySelector('.hero-copy .social-links');
  const contactSocials = document.querySelector('.contact-socials');

  if (heroSocials) {
    heroSocials.replaceChildren(
      ...safeLinks.map(link => {
        const isMailto = link.url.trim().startsWith('mailto:');
        return el('a', {
          href: link.url,
          target: isMailto ? null : '_blank',
          rel: isMailto ? null : 'noopener noreferrer'
        }, `${link.platform} `, el('span', {}, '↗'));
      })
    );
    heroSocials.classList.toggle('hidden', safeLinks.length === 0);
  }

  if (contactSocials) {
    contactSocials.replaceChildren(
      ...safeLinks.map(link => {
        const isMailto = link.url.trim().startsWith('mailto:');
        return el('a', {
          href: link.url,
          target: isMailto ? null : '_blank',
          rel: isMailto ? null : 'noopener noreferrer'
        }, `${link.platform} ↗`);
      })
    );
    contactSocials.classList.toggle('hidden', safeLinks.length === 0);
  }
}

function hydrateContactInfo(items) {
  const listEl = document.getElementById('contact-info-list');
  if (!listEl || !Array.isArray(items)) return;

  const validItems = items.filter(i => i.label && i.value && i.value.trim());
  if (validItems.length === 0) {
    listEl.classList.add('hidden');
    return;
  }

  listEl.replaceChildren(
    ...validItems.map(item =>
      el('div', { className: 'contact-info-chip' },
        el('strong', {}, `${item.label}:`),
        item.value
      )
    )
  );
  listEl.classList.remove('hidden');

  const emailCta = document.getElementById('contact-email-cta');
  if (emailCta && emailCta.classList.contains('hidden')) {
    const emailRow = validItems.find(
      item => item.contact_type === 'email' && EMAIL_REGEX.test(item.value.trim())
    );
    if (emailRow) {
      emailCta.href = `mailto:${emailRow.value.trim()}`;
      emailCta.classList.remove('hidden');
    }
  }
}

function wirePublicContactForm(supabase, enabled) {
  const form = document.getElementById('public-contact-form');
  if (!form || !enabled) return;

  form.classList.remove('hidden');

  const honeypot = document.getElementById('contact-website');
  const nameInput = document.getElementById('contact-name');
  const emailInput = document.getElementById('contact-email');
  const subjectInput = document.getElementById('contact-subject');
  const messageInput = document.getElementById('contact-message');
  const statusEl = document.getElementById('contact-form-status');
  const submitBtn = document.getElementById('contact-submit-btn');

  function showStatus(msg, type) {
    statusEl.textContent = msg;
    statusEl.className = `contact-form-status ${type}`;
    statusEl.classList.remove('hidden');
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    statusEl.classList.add('hidden');

    // Silent drop if honeypot is triggered by simple bots
    if (honeypot && honeypot.value.trim() !== '') {
      showStatus('Thank you! Your message has been received.', 'success');
      form.reset();
      return;
    }

    const senderName = nameInput.value.trim();
    const senderEmail = emailInput.value.trim();
    const subject = subjectInput.value.trim();
    const message = messageInput.value.trim();

    if (senderName.length < 2 || senderName.length > 100) {
      showStatus('Please enter your name (2–100 characters).', 'error');
      nameInput.focus();
      return;
    }
    if (!EMAIL_REGEX.test(senderEmail) || senderEmail.length > 255) {
      showStatus('Please enter a valid email address.', 'error');
      emailInput.focus();
      return;
    }
    if (message.length < 5 || message.length > 5000) {
      showStatus('Please write a message between 5 and 5,000 characters.', 'error');
      messageInput.focus();
      return;
    }

    submitBtn.disabled = true;
    const submitLabelEl = submitBtn.querySelector('.btn-label');
    const origText = submitLabelEl ? submitLabelEl.textContent : submitBtn.textContent;
    if (submitLabelEl) {
      submitLabelEl.textContent = 'Sending...';
    } else {
      submitBtn.textContent = 'Sending...';
    }

    try {
      // IMPORTANT: Do NOT chain .select() — anon has INSERT grant only (no SELECT)
      const { error } = await supabase.from('contact_messages').insert({
        sender_name: senderName,
        sender_email: senderEmail,
        subject: subject || null,
        message
      });

      if (error) {
        throw error;
      }

      showStatus('Message sent successfully! Thank you for reaching out.', 'success');
      form.reset();
    } catch {
      showStatus('Could not send your message right now. Please try again later or email directly.', 'error');
    } finally {
      submitBtn.disabled = false;
      if (submitLabelEl) {
        submitLabelEl.textContent = origText;
      } else {
        submitBtn.textContent = origText;
      }
    }
  });
}

async function initPublicPortfolio() {
  if (!isSupabaseConfigured()) {
    return; // Graceful fallback: keep existing static portfolio unchanged
  }

  const supabase = await createPublicClient();
  if (!supabase) return;

  const [
    profileRes,
    settingsRes,
    projectsRes,
    skillsRes,
    experiencesRes,
    achievementsRes,
    socialsRes,
    contactRes
  ] = await Promise.allSettled([
    supabase.from('site_profile').select('*').eq('is_primary', true).maybeSingle(),
    supabase.from('site_settings').select('setting_key, setting_value').eq('is_public', true),
    supabase.from('projects').select('*').eq('status', 'published').order('display_order', { ascending: true }),
    supabase.from('skills').select('*').eq('status', 'published').order('display_order', { ascending: true }),
    supabase.from('experiences').select('*').eq('status', 'published').order('display_order', { ascending: true }),
    supabase.from('achievements').select('*').eq('status', 'published').order('display_order', { ascending: true }),
    supabase.from('social_links').select('*').eq('is_visible', true).order('display_order', { ascending: true }),
    supabase.from('contact_info').select('*').eq('is_visible', true).order('display_order', { ascending: true })
  ]);

  if (profileRes.status === 'fulfilled' && !profileRes.value.error && profileRes.value.data) {
    hydrateProfile(profileRes.value.data);
  }

  let settingsState = { contactFormEnabled: true };
  if (settingsRes.status === 'fulfilled' && !settingsRes.value.error && settingsRes.value.data) {
    settingsState = hydrateSettings(settingsRes.value.data);
  }

  if (skillsRes.status === 'fulfilled' && !skillsRes.value.error && skillsRes.value.data) {
    hydrateSkills(skillsRes.value.data);
  }

  if (projectsRes.status === 'fulfilled' && !projectsRes.value.error && projectsRes.value.data) {
    hydrateProjects(projectsRes.value.data);
  }

  if (experiencesRes.status === 'fulfilled' && !experiencesRes.value.error && experiencesRes.value.data) {
    hydrateExperiences(experiencesRes.value.data);
  }

  if (achievementsRes.status === 'fulfilled' && !achievementsRes.value.error && achievementsRes.value.data) {
    hydrateAchievements(achievementsRes.value.data);
  }

  if (socialsRes.status === 'fulfilled' && !socialsRes.value.error && socialsRes.value.data) {
    hydrateSocialLinks(socialsRes.value.data);
  }

  if (contactRes.status === 'fulfilled' && !contactRes.value.error && contactRes.value.data) {
    hydrateContactInfo(contactRes.value.data);
  }

  wirePublicContactForm(supabase, settingsState.contactFormEnabled);
  window.__portfolioCMS?.observeReveals(document);
}

initPublicPortfolio();
