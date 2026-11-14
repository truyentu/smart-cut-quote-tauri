# License Admin Desktop App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a separate Windows Tauri desktop app for SmartCut license administration.

**Architecture:** Create `license-admin-desktop/` as a standalone Tauri app with vanilla HTML/CSS/JS frontend and Rust backend commands. Frontend calls `window.__TAURI__.core.invoke`; Rust performs all Cloudflare admin API calls and stores `ADMIN_SECRET` encrypted with Windows DPAPI, so the secret is never embedded in UI files or exposed to browser JavaScript storage.

**Tech Stack:** Tauri v2, Rust, reqwest, Windows DPAPI via `windows-sys`, vanilla HTML/CSS/JS.

---

### Task 1: Scaffold standalone Tauri app

**Files:**
- Create: `license-admin-desktop/package.json`
- Create: `license-admin-desktop/scripts/build.mjs`
- Create: `license-admin-desktop/src-tauri/Cargo.toml`
- Create: `license-admin-desktop/src-tauri/build.rs`
- Create: `license-admin-desktop/src-tauri/tauri.conf.json`
- Copy icons into `license-admin-desktop/src-tauri/icons/`

### Task 2: Rust backend commands

**Files:**
- Create: `license-admin-desktop/src-tauri/src/main.rs`

Commands:
- `admin_get_config`
- `admin_save_config`
- `admin_health`
- `admin_list_licenses`
- `admin_create_license`
- `admin_revoke_license`

### Task 3: Desktop UI

**Files:**
- Create: `license-admin-desktop/src/index.html`
- Create: `license-admin-desktop/src/styles.css`
- Create: `license-admin-desktop/src/app.js`

UI:
- Setup/settings panel for Worker URL and Admin Secret.
- Dashboard stats.
- Create/list/search/filter/copy/revoke license.
- Clear Vietnamese status/error messages.

### Task 4: Verify and build

Commands:
- `cd license-admin-desktop; node scripts/build.mjs`
- `cd license-admin-desktop/src-tauri; cargo check`
- `cd license-admin-desktop; ..\smart-cut-quote\node_modules\.bin\tauri.cmd build`
