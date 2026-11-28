/**
 * ============================================================================
 * ADMIN DASHBOARD ORCHESTRATOR
 * ============================================================================
 * Coordinates route protection, sidebar navigation, overview analytics,
 * modal management, and all CMS content modules.
 * ============================================================================
 */

import { isSupabaseConfigured, getConfigIssues } from './supabase-client.js';
import {
  requireAdminAuth,
  monitorAuthState,
  checkIsAuthorizedAdmin,
  logoutAdmin
} from './auth.js';
import { el, clearElement, showToast, formatDateTime, formatDatabaseError } from './utils.js';

import { renderProfileSection } from './modules/profile.js';
import { renderProjectsSection } from './modules/projects.js';
import { renderSkillsSection } from './modules/skills.js';
import { renderExperiencesSection } from './modules/experiences.js';
import { renderAchievementsSection } from './modules/achievements.js';
import { renderSocialLinksSection } from './modules/social-links.js';
import { renderContactInfoSection } from './modules/contact-info.js';
import { renderMessagesSection } from './modules/messages.js';
import { renderStorageSection } from './modules/storage.js';

const SECTION_META = {
  overview: {
    title: 'Dashboard Overview',
    subtitle: 'Portfolio metrics, unread inquiries, and quick management links'
  },
  profile: {
    title: 'Profile & Site Settings',
    subtitle: 'Manage primary bio, public contact email, résumé, and feature toggles'
  },
  projects: {
    title: 'Projects Showcase',
    subtitle: 'Create, edit, publish, feature, and reorder portfolio projects'
  },
  skills: {
    title: 'Skills & Toolkit',
    subtitle: 'Organize technical skills into toolkit categories'
  },
  experiences: {
    title: 'Journey & Experiences',
    subtitle: 'Manage education, work, hackathons, and student organization milestones'
  },
  achievements: {
    title: 'Achievements & Certifications',
    subtitle: 'Showcase certificates, honors, and award credentials'
  },
  'social-links': {
    title: 'Social Links',
    subtitle: 'Configure GitHub, LinkedIn, and external developer profile links'
  },
  'contact-info': {
    title: 'Contact Information',
    subtitle: 'Manage public contact details shown on your website'
  },
  messages: {
    title: 'Contact Messages Inbox',
    subtitle: 'Read, track, and manage private inquiries submitted by visitors'
  },
  storage: {
    title: 'Storage Manager',
    subtitle: 'Upload and manage JPEG/PNG/WebP images and PDF résumé assets'
  }
};

const authGateEl = document.getElementById('auth-gate');
const authGateTextEl = document.getElementById('auth-gate-text');
const shellEl = document.getElementById('dashboard-shell');
const workspaceEl = document.getElementById('workspace');
const topbarTitleEl = document.getElementById('topbar-title');
const topbarSubtitleEl = document.getElementById('topbar-subtitle');
const emailDisplayEl = document.getElementById('admin-email-display');
const unreadBadgeEl = document.getElementById('unread-nav-badge');
const logoutBtn = document.getElementById('logout-btn');
const refreshBtn = document.getElementById('refresh-section-btn');

const sidebarEl = document.getElementById('sidebar');
const sidebarBackdropEl = document.getElementById('sidebar-backdrop');
const mobileMenuBtn = document.getElementById('mobile-menu-btn');
const sidebarCloseBtn = document.getElementById('sidebar-close');

const formDialog = document.getElementById('form-dialog');
const formDialogTitle = document.getElementById('form-dialog-title');
const formDialogBody = document.getElementById('form-dialog-body');
const formDialogCloseBtn = document.getElementById('form-dialog-close');

let currentSection = 'overview';
let authContext = null;

function openDialog(title, contentNode) {
  if (!formDialog) return;
  formDialogTitle.textContent = title;
  clearElement(formDialogBody);
  formDialogBody.appendChild(contentNode);
  formDialog.showModal();
}

function closeDialog() {
  if (!formDialog) return;
  if (formDialog.open) formDialog.close();
  clearElement(formDialogBody);
}

function updateUnreadBadge(count) {
  if (!unreadBadgeEl) return;
  if (count > 0) {
    unreadBadgeEl.textContent = String(count);
    unreadBadgeEl.classList.remove('hidden');
  } else {
    unreadBadgeEl.classList.add('hidden');
  }
}

function setSidebarOpen(isOpen) {
  sidebarEl?.classList.toggle('open', isOpen);
  sidebarBackdropEl?.classList.toggle('open', isOpen);
  mobileMenuBtn?.setAttribute('aria-expanded', String(isOpen));
}

async function renderOverviewSection(container, ctx) {
  clearElement(container);
  container.appendChild(
    el('div', { className: 'card', style: 'text-align:center; color: var(--muted);' }, 'Loading dashboard overview...')
  );

  const [projectsRes, skillsRes, achievementsRes, messagesRes] = await Promise.all([
    ctx.supabase.from('projects').select('id, title, status, featured, updated_at').order('display_order', { ascending: true }),
    ctx.supabase.from('skills').select('id, status', { count: 'exact' }),
    ctx.supabase.from('achievements').select('id, status', { count: 'exact' }),
    ctx.supabase.from('contact_messages').select('id, sender_name, sender_email, subject, is_read, created_at').order('created_at', { ascending: false })
  ]);

  clearElement(container);

  const errors = [projectsRes.error, skillsRes.error, achievementsRes.error, messagesRes.error].filter(Boolean);
  if (errors.length > 0) {
    container.appendChild(
      el('div', { className: 'alert alert-error' }, `Some overview metrics could not load: ${formatDatabaseError(errors[0])}`)
    );
  }

  const projects = projectsRes.data || [];
  const publishedProjects = projects.filter(p => p.status === 'published');
  const totalSkills = skillsRes.count ?? (skillsRes.data || []).length;
  const totalAchievements = achievementsRes.count ?? (achievementsRes.data || []).length;
  const messages = messagesRes.data || [];
  const unreadMessages = messages.filter(m => !m.is_read);

  ctx.updateUnreadBadge(unreadMessages.length);

  // Required Overview Stats Grid
  const statsGrid = el('div', { className: 'stats-grid' },
    createStatCard('Total Projects', projects.length, `${projects.length - publishedProjects.length} draft(s)`, () => ctx.navigateTo('projects')),
    createStatCard('Published Projects', publishedProjects.length, 'Live on public site', () => ctx.navigateTo('projects')),
    createStatCard('Total Skills', totalSkills, 'Categorized in toolkit', () => ctx.navigateTo('skills')),
    createStatCard('Total Achievements', totalAchievements, 'Certificates & honors', () => ctx.navigateTo('achievements')),
    createStatCard(
      'Contact Messages',
      messages.length,
      unreadMessages.length > 0 ? `${unreadMessages.length} unread` : 'All caught up',
      () => ctx.navigateTo('messages')
    )
  );

  // Recent Inquiries Panel
  const recentMsgCard = el('section', { className: 'card' },
    el('div', { className: 'card-header' },
      el('h2', { className: 'card-title' }, 'Recent Visitor Inquiries'),
      el('button', { type: 'button', className: 'btn btn-ghost btn-sm', onClick: () => ctx.navigateTo('messages') }, 'View Inbox →')
    )
  );

  if (messages.length === 0) {
    recentMsgCard.appendChild(el('p', { className: 'form-hint' }, 'No visitor messages received yet.'));
  } else {
    const list = el('div', { style: 'display:flex; flex-direction:column; gap:10px;' });
    messages.slice(0, 5).forEach(msg => {
      list.appendChild(
        el('div', {
          style: 'display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 12px; border:1px solid var(--line); border-radius:8px; background:var(--bg-soft);'
        },
          el('div', { style: 'min-width:0;' },
            el('div', { style: 'display:flex; align-items:center; gap:8px;' },
              !msg.is_read ? el('span', { className: 'badge badge-unread' }, 'New') : null,
              el('strong', { style: 'font-size:0.88rem;' }, msg.sender_name)
            ),
            el('div', { className: 'form-hint', style: 'overflow:hidden; text-overflow:ellipsis; white-space:nowrap;' },
              `${msg.subject || 'Inquiry'} · ${msg.sender_email}`
            )
          ),
          el('span', { className: 'form-hint', style: 'white-space:nowrap;' }, formatDateTime(msg.created_at))
        )
      );
    });
    recentMsgCard.appendChild(list);
  }

  // Quick Actions & Recent Projects Panel
  const quickCard = el('section', { className: 'card' },
    el('div', { className: 'card-header' },
      el('h2', { className: 'card-title' }, 'Quick Actions & Content'),
      el('a', { href: '../index.html', target: '_blank', rel: 'noopener noreferrer', className: 'btn btn-ghost btn-sm' }, 'Open Site ↗')
    ),
    el('div', { style: 'display:flex; flex-wrap:wrap; gap:10px; margin-bottom:20px;' },
      el('button', { type: 'button', className: 'btn btn-primary btn-sm', onClick: () => ctx.navigateTo('projects') }, '+ Manage Projects'),
      el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: () => ctx.navigateTo('profile') }, 'Edit Profile & Résumé'),
      el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: () => ctx.navigateTo('storage') }, 'Upload Media / PDF'),
      el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: () => ctx.navigateTo('social-links') }, 'Configure Social Links')
    ),
    el('div', { className: 'alert alert-info', style: 'margin-bottom:0;' },
      'Authorization active via public.admin_users & Row Level Security. Only published records and visible links appear on the public portfolio.'
    )
  );

  container.append(
    statsGrid,
    el('div', { className: 'overview-grid' }, recentMsgCard, quickCard)
  );
}

function createStatCard(label, value, meta, onClick) {
  return el('button', {
    type: 'button',
    className: 'stat-card',
    style: 'text-align:left; cursor:pointer;',
    onClick
  },
    el('span', { className: 'stat-label' }, label),
    el('span', { className: 'stat-value' }, String(value)),
    el('span', { className: 'stat-meta' }, meta)
  );
}

const SECTION_RENDERERS = {
  overview: renderOverviewSection,
  profile: renderProfileSection,
  projects: renderProjectsSection,
  skills: renderSkillsSection,
  experiences: renderExperiencesSection,
  achievements: renderAchievementsSection,
  'social-links': renderSocialLinksSection,
  'contact-info': renderContactInfoSection,
  messages: renderMessagesSection,
  storage: renderStorageSection
};

async function navigateTo(sectionName) {
  const target = SECTION_RENDERERS[sectionName] ? sectionName : 'overview';
  currentSection = target;

  if (window.location.hash !== `#${target}`) {
    history.replaceState(null, '', `#${target}`);
  }

  document.querySelectorAll('.nav-item[data-section]').forEach(btn => {
    const isActive = btn.dataset.section === target;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-current', isActive ? 'page' : 'false');
  });

  const meta = SECTION_META[target] || SECTION_META.overview;
  topbarTitleEl.textContent = meta.title;
  topbarSubtitleEl.textContent = meta.subtitle;

  setSidebarOpen(false);
  closeDialog();

  const ctx = {
    supabase: authContext.supabase,
    user: authContext.user,
    openDialog,
    closeDialog,
    navigateTo,
    updateUnreadBadge
  };

  try {
    await SECTION_RENDERERS[target](workspaceEl, ctx);
  } catch (err) {
    clearElement(workspaceEl);
    workspaceEl.appendChild(
      el('div', { className: 'alert alert-error' }, `Error rendering section: ${err?.message || 'Unknown error'}`)
    );
  }
}

async function initDashboard() {
  if (!isSupabaseConfigured()) {
    const issues = getConfigIssues();
    authGateTextEl.textContent = '';
    authGateEl.replaceChildren(
      el('div', { className: 'card', style: 'max-width: 520px; margin: 20px;' },
        el('h2', { style: 'margin-top:0; font-family:var(--display);' }, 'Supabase Configuration Required'),
        el('div', { className: 'alert alert-warning' }, issues.join(' ')),
        el('p', { className: 'form-hint', style: 'margin-bottom: 16px;' },
          'Edit js/supabase-config.js and add your Supabase Project URL and Publishable Key, then sign in.'
        ),
        el('a', { href: './index.html', className: 'btn btn-primary' }, 'Go to Admin Login')
      )
    );
    return;
  }

  try {
    const verified = await requireAdminAuth('./index.html');
    if (!verified) return; // Redirect already triggered

    authContext = verified;
    emailDisplayEl.textContent = verified.user.email || verified.user.id;

    // Reveal dashboard only AFTER admin check passes
    authGateEl.classList.add('hidden');
    shellEl.classList.remove('hidden');

    // Continuous auth state monitoring
    await monitorAuthState(async (event, session) => {
      if (event === 'SIGNED_OUT' || !session?.user) {
        window.location.replace('./index.html?reason=session_expired');
        return;
      }
      if (event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED') {
        const recheck = await checkIsAuthorizedAdmin(authContext.supabase, session.user.id);
        if (!recheck.authorized) {
          await logoutAdmin();
          window.location.replace('./index.html?reason=not_admin');
        }
      }
    });

    // Event bindings
    document.querySelectorAll('.nav-item[data-section]').forEach(btn => {
      btn.addEventListener('click', () => navigateTo(btn.dataset.section));
    });

    mobileMenuBtn?.addEventListener('click', () => {
      const open = sidebarEl?.classList.contains('open');
      setSidebarOpen(!open);
    });
    sidebarCloseBtn?.addEventListener('click', () => setSidebarOpen(false));
    sidebarBackdropEl?.addEventListener('click', () => setSidebarOpen(false));

    formDialogCloseBtn?.addEventListener('click', closeDialog);
    formDialog?.addEventListener('click', event => {
      if (event.target === formDialog) closeDialog();
    });

    refreshBtn?.addEventListener('click', async () => {
      await navigateTo(currentSection);
      showToast('Section refreshed.', 'info', 2000);
    });

    logoutBtn?.addEventListener('click', async () => {
      logoutBtn.disabled = true;
      logoutBtn.textContent = 'Signing out...';
      await logoutAdmin();
      window.location.replace('./index.html?reason=logged_out');
    });

    const initialHash = window.location.hash.replace(/^#/, '');
    await navigateTo(SECTION_RENDERERS[initialHash] ? initialHash : 'overview');
  } catch (error) {
    authGateTextEl.textContent = '';
    authGateEl.replaceChildren(
      el('div', { className: 'card', style: 'max-width: 520px; margin: 20px;' },
        el('h2', { style: 'margin-top:0; color: var(--danger);' }, 'Authentication Check Failed'),
        el('div', { className: 'alert alert-error' }, error?.message || 'Unable to verify session.'),
        el('a', { href: './index.html', className: 'btn btn-primary' }, 'Return to Login')
      )
    );
  }
}

initDashboard();
