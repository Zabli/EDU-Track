# EduTrack Design System (`design.md`)

This document defines the active visual rules for EduTrack across all public, admin, principal, teacher, and student screens.

---

## 1. Visual Rules (Phase 1 Baseline)

- **Corners:** `6px–8px` radius (`rounded-md` / `rounded-lg`) on cards, inputs, buttons, and dialogs. **No pill-shaped (`rounded-full`) buttons or action links.** (`rounded-full` is reserved strictly for tiny status dots or circular avatars.)
- **Borders:** `1px solid`, subtle grey (`#e3e8ee` / `border-slate-200` / `border-stripe-hairline`), or the academy's theme colour (`border-brand-primary` / `border-brand-primary-soft`) where a highlight is needed.
- **Shadows:** No heavy drop shadows on cards, tables, buttons, or inputs. At most a very light shadow (`shadow-sm`) on dialogs/modals only.
- **Focus:** Every input, select, textarea, link, and button shows a clear coloured outline when selected via keyboard or tap (`focus-visible:outline` / `focus:ring-2`).
- **Colours:** Tenant workspaces (Principal, Teacher, Student) use the academy's saved primary and secondary theme colours (`--brand-primary`, `--brand-secondary`). Public pages and Platform Admin pages use the default Stripe/blue palette.
- **Cards:** Flat, thin `1px` border, optional very light background tint (`bg-slate-50`, `bg-brand-primary-subtle`, or `bg-stripe-canvas-soft`).
- **Login page form:** Sits directly on the page background — no floating card box.
- **Dialogs / pop-ups (create, edit, confirm):** `rounded-lg` corners, thin `1px` border (`border-slate-200`), light overlay behind (`bg-slate-900/35`), optional very light shadow (`shadow-sm`), uniform style everywhere.
- **Tables & mobile stacking:** No drop shadows on table containers; inline bordered buttons in rows/headers (no floating round action buttons); at phone width (`375px`), tables stack into one card per row.

---

## 2. Stripe Colour Palette

### Brand & Accent Tokens
- **Stripe Primary:** `#533afd` (`stripe-primary`)
- **Stripe Primary Deep (Hover):** `#4434d4` (`stripe-primary-deep`)
- **Stripe Primary Press (Active):** `#2e2b8c` (`stripe-primary-press`)
- **Stripe Primary Soft:** `#665efd` (`stripe-primary-soft`)
- **Stripe Primary Subdued:** `#b9b9f9` (`stripe-primary-subdued`)
- **Stripe Primary Tint:** `#f0efff` (`stripe-primary-tint`)
- **Stripe Dark Navy (Sidebar / Brand Panel):** `#1c1e54` (`stripe-dark-900`)
- **Ruby Accent:** `#ea2261` (`stripe-ruby`)
- **Magenta Accent:** `#f96bee` (`stripe-magenta`)
- **Warm Lemon / Amber:** `#9b6829` (`stripe-lemon`)

### Neutrals, Text & Surfaces
- **Ink (Primary Text):** `#0d253d` (`stripe-ink`)
- **Ink Secondary:** `#273951` (`stripe-ink-secondary`)
- **Ink Muted:** `#64748d` (`stripe-ink-mute`)
- **Ink Muted 2:** `#61718a` (`stripe-ink-mute-2`)
- **Canvas:** `#ffffff` (`stripe-canvas`)
- **Canvas Soft:** `#f6f9fc` (`stripe-canvas-soft`)
- **Canvas Cream:** `#f5e9d4` (`stripe-canvas-cream`)
- **Hairline Border:** `#e3e8ee` (`stripe-hairline`)
- **Hairline Input Border:** `#a8c3de` (`stripe-hairline-input`)

### Dynamic Academy Theme Variables
Defined in `src/styles/globals.css` and injected per academy by `AcademyThemeProvider`:
- `--brand-primary`: defaults to `#1d4ed8`
- `--brand-secondary`: defaults to `#00838F`
- `--brand-accent`: defaults to `#ea2261`
