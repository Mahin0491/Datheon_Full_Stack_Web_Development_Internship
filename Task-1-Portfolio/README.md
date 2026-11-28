# Mahin — Developer Portfolio & CMS

A mobile-first personal developer portfolio built with semantic HTML5, CSS3, vanilla JavaScript, and a **Supabase (PostgreSQL)** backend with an upcoming Admin Content Management System (CMS).

---

## Project Architecture

```text
Task-1-Portfolio/
├── index.html                   # Semantic portfolio markup & layout
├── style.css                    # Design tokens, responsive grid & mobile styles
├── script.js                    # Mobile nav, theme persistence & scroll animations
├── assets/                      # Local images, SVG placeholders & assets
├── supabase/                    # Supabase backend foundation
│   ├── migrations/
│   │   └── 001_initial_schema.sql  # Complete PostgreSQL schema, RLS policies & seed data
│   ├── README.md                # Database schema & security model guide
│   └── SETUP_GUIDE.md           # Step-by-step Supabase console & admin setup guide
├── .gitignore                   # Git ignore rules for environments and temporary files
└── README.md                    # Project documentation
```

---

## Run Locally

1. Extract or clone the project folder.
2. Open `index.html` directly in any web browser, or serve it using the VS Code **Live Server** extension.
3. No build step or package installation (`npm`) is required.

---

## Backend & Database Setup (Supabase)

The portfolio's backend data model, Row Level Security (RLS) policies, and storage bucket definitions are documented under the [`supabase/`](supabase/) directory:

- Read [supabase/README.md](supabase/README.md) for the database schema overview and RLS permissions model.
- Follow [supabase/SETUP_GUIDE.md](supabase/SETUP_GUIDE.md) for step-by-step instructions on creating your Supabase project, executing the database migration, and provisioning the initial administrator account.

---

## Features

- **Public Portfolio:** Responsive mobile navigation, dark/light theme persistence (`localStorage`), smooth scroll reveals, native `<dialog>` project modals, and WCAG AA accessibility.
- **PostgreSQL Database:** 10 normalized tables covering profiles, projects, skills, timeline milestones, achievements, social links, contact info, and contact messages.
- **Row Level Security (RLS):** Database-level security policies enforcing public read-only access for published content and private admin privileges.
- **Supabase Storage:** Configured storage buckets for media assets (`portfolio-media`) and résumé files (`portfolio-resume`).
- **No Dependencies:** 100% vanilla JavaScript, CSS, and HTML with zero external framework dependencies.

---

## Pre-Publishing Checklist

- Follow [supabase/SETUP_GUIDE.md](supabase/SETUP_GUIDE.md) to set up your Supabase project and authorize your administrator user ID.
- Replace `assets/profile-placeholder.svg` with your personal photo.
- Add your résumé PDF to `assets/resume.pdf` or upload it to the `portfolio-resume` Supabase Storage bucket.
- Update your contact email and profile URLs (GitHub, LinkedIn).
