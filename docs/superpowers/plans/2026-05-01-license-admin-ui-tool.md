# License Admin UI Tool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local-only admin UI tool for creating, listing, copying, and revoking SmartCut license keys.

**Architecture:** Add a zero-dependency Node local server under `license-server/scripts/admin-ui.mjs` that serves static UI files and proxies admin API calls to the Cloudflare Worker. The browser never receives `ADMIN_SECRET`; the local server reads it from env or `license-server/.dev.vars` and injects the header server-side.

**Tech Stack:** Node.js built-in `http`, vanilla HTML/CSS/JS, existing Cloudflare Worker admin API.

---

### Task 1: Local Admin Server

**Files:**
- Create: `license-server/scripts/admin-ui.mjs`

- [ ] Serve `license-server/admin/index.html`, `styles.css`, and `app.js` on `http://127.0.0.1:8790`.
- [ ] Read `ADMIN_SECRET` from `process.env.ADMIN_SECRET` or `.dev.vars`.
- [ ] Read target API from `LICENSE_ADMIN_API_URL`, defaulting to `https://smartcut-license.truyentungoc.workers.dev`.
- [ ] Proxy `/api/health`, `/api/licenses`, and `/api/licenses/:key/revoke` to Worker admin endpoints.
- [ ] Never return `ADMIN_SECRET` to browser.

### Task 2: Admin UI

**Files:**
- Create: `license-server/admin/index.html`
- Create: `license-server/admin/styles.css`
- Create: `license-server/admin/app.js`

- [ ] Add dashboard cards for total, active, revoked, expired, and expiring soon licenses.
- [ ] Add create-license form: email, customer name, plan, days, max machines, notes.
- [ ] Add list table with status, customer, plan, expiry, machine limit, notes, copy key, revoke.
- [ ] Add search/filter and toast notifications.
- [ ] Add connection test status.

### Task 3: Scripts And Docs

**Files:**
- Modify: `license-server/package.json`
- Create: `license-server/admin/README.md`

- [ ] Add script `admin:ui`.
- [ ] Document how to start the tool and keep `.dev.vars` private.

### Task 4: Verification

**Files:**
- Use existing files only.

- [ ] Run `node license-server/scripts/admin-ui.mjs --check` to validate config.
- [ ] Run `cd license-server; npm run admin:ui -- --check`.
- [ ] Optionally open `http://127.0.0.1:8790` for manual UI test.
