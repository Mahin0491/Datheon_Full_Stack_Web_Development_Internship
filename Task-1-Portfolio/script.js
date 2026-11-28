// Progressive enhancement: mark document as JavaScript-capable
document.documentElement.classList.remove("no-js");
document.documentElement.classList.add("js");

const root = document.documentElement;
const themeToggle = document.querySelector(".theme-toggle");
const themeIcon = document.querySelector(".theme-icon");
const menuToggle = document.querySelector(".menu-toggle");
const navLinks = document.querySelector(".nav-links");

/* ==========================================================================
   Theme Management (Dark / Light Mode)
   ========================================================================== */
function setTheme(theme, persist = true) {
  root.dataset.theme = theme;
  const isLight = theme === "light";
  themeIcon.textContent = isLight ? "☾" : "☼";
  themeToggle.setAttribute("aria-label", `Switch to ${isLight ? "dark" : "light"} theme`);
  if (persist) {
    try {
      localStorage.setItem("mahin-portfolio-theme", theme);
    } catch (_) {
      // Gracefully handle restricted storage contexts
    }
  }
}

let explicitThemePref = null;
try {
  explicitThemePref = localStorage.getItem("mahin-portfolio-theme");
} catch (_) {
  // Fall back to dark theme if localStorage is disabled
}
setTheme(explicitThemePref || "dark", false);

themeToggle.addEventListener("click", () => {
  const nextTheme = root.dataset.theme === "dark" ? "light" : "dark";
  explicitThemePref = nextTheme;
  setTheme(nextTheme, true);
});

/* ==========================================================================
   Mobile Navigation Drawer
   ========================================================================== */
menuToggle.addEventListener("click", () => {
  const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!isOpen));
  menuToggle.setAttribute("aria-label", isOpen ? "Open navigation" : "Close navigation");
  navLinks.classList.toggle("open", !isOpen);
});

navLinks.querySelectorAll("a").forEach(link => {
  link.addEventListener("click", () => {
    navLinks.classList.remove("open");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Open navigation");
  });
});

/* ==========================================================================
   Dynamic Copyright Year
   ========================================================================== */
const yearElement = document.querySelector("#year");
if (yearElement) {
  yearElement.textContent = new Date().getFullYear();
}

/* ==========================================================================
   Project Details Modal (<dialog>)
   ========================================================================== */
const projectDetails = {
  buildwise: {
    type: "WEB PLATFORM",
    title: "BuildWise",
    description: "A three-tier construction marketplace and parametric cost estimation platform concept for Bangladesh. The planned ecosystem connects customers, developers, and construction services while helping users estimate project costs. Add verified feature details and your exact contribution before publishing.",
    tags: ["React", "Django REST Framework", "MySQL", "REST API"]
  },
  uniclubs: {
    type: "MANAGEMENT SYSTEM",
    title: "UniClubs",
    description: "A university club management system designed to support club operations, membership workflows, and role-based administration. Add screenshots, repository links, and a clear summary of the modules you personally implemented.",
    tags: ["Flutter", "Node.js", "Express", "MySQL", "JWT"]
  },
  orbitshift: {
    type: "HACKATHON PROJECT",
    title: "Orbit Shift: Deep Space Operator",
    description: "A browser-based deep-space mission simulator created with Team SpaceOut for NASA Space Apps Challenge. Players manage mission resources and make decisions during a simulated journey. Add the final demo and submission links.",
    tags: ["JavaScript", "Browser simulation", "Team collaboration"]
  }
};

const modal = document.querySelector("#project-modal");
function isSafeHttpUrl(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch (_) {
    return false;
  }
}

if (modal) {
  document.addEventListener("click", event => {
    const button = event.target.closest("[data-project]");
    if (!button) return;
    const project = projectDetails[button.dataset.project];
    if (!project) return;

    document.querySelector("#modal-type").textContent = project.type || "PROJECT DETAILS";
    document.querySelector("#modal-title").textContent = project.title || "";
    document.querySelector("#modal-description").textContent = project.description || "";

    const previewBox = document.querySelector("#modal-preview");
    if (previewBox) {
      previewBox.replaceChildren();
      if (isSafeHttpUrl(project.imageUrl)) {
        const img = document.createElement("img");
        img.src = project.imageUrl;
        img.alt = `${project.title || "Project"} preview`;
        previewBox.appendChild(img);
        previewBox.classList.remove("hidden");
      } else {
        previewBox.classList.add("hidden");
      }
    }

    const tags = document.querySelector("#modal-tags");
    tags.replaceChildren(...(project.tags || []).map(label => {
      const tag = document.createElement("span");
      tag.textContent = label;
      return tag;
    }));

    const linksBox = document.querySelector("#modal-links");
    const reminderEl = document.querySelector("#modal-reminder");
    const hasGithub = isSafeHttpUrl(project.githubUrl);
    const hasDemo = isSafeHttpUrl(project.liveDemoUrl);

    if (linksBox) {
      linksBox.replaceChildren();
      if (hasGithub) {
        const a = document.createElement("a");
        a.href = project.githubUrl;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.className = "btn btn-secondary";
        a.textContent = "GitHub Repo ↗";
        linksBox.appendChild(a);
      }
      if (hasDemo) {
        const a = document.createElement("a");
        a.href = project.liveDemoUrl;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.className = "btn btn-primary";
        a.textContent = "Live Demo ↗";
        linksBox.appendChild(a);
      }
      linksBox.classList.toggle("hidden", !hasGithub && !hasDemo);
    }

    if (reminderEl) {
      reminderEl.classList.toggle("hidden", hasGithub || hasDemo);
    }

    modal.showModal();
  });

  const modalClose = document.querySelector(".modal-close");
  if (modalClose) {
    modalClose.addEventListener("click", () => modal.close());
  }

  modal.addEventListener("click", event => {
    if (event.target === modal) {
      modal.close();
    }
  });
}

/* ==========================================================================
   Scroll Reveal with IntersectionObserver & Graceful Fallback
   ========================================================================== */
let revealObserver = null;

if (!("IntersectionObserver" in window)) {
  // If IntersectionObserver is unavailable, display all elements immediately
  document.querySelectorAll(".reveal").forEach(element => element.classList.add("visible"));
} else {
  revealObserver = new IntersectionObserver(
    entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add("visible");
          revealObserver.unobserve(entry.target);
        }
      });
    },
    {
      threshold: 0.05,
      rootMargin: "0px 0px 40px 0px"
    }
  );
}

function observeReveals(scope = document) {
  const nodes = scope.querySelectorAll ? scope.querySelectorAll(".reveal:not(.visible)") : [];
  if (!("IntersectionObserver" in window) || !revealObserver) {
    nodes.forEach(element => element.classList.add("visible"));
    return;
  }
  nodes.forEach(element => revealObserver.observe(element));
}

observeReveals(document);

/* ==========================================================================
   Public CMS Bridge (Used by js/public-cms.js when Supabase is configured)
   ========================================================================== */
window.__portfolioCMS = {
  updateProjects(projectMap) {
    if (!projectMap || typeof projectMap !== "object") return;
    Object.keys(projectDetails).forEach(key => delete projectDetails[key]);
    Object.assign(projectDetails, projectMap);
  },
  observeReveals,
  applyDefaultTheme(theme) {
    if (!explicitThemePref && (theme === "dark" || theme === "light")) {
      setTheme(theme, false);
    }
  }
};
