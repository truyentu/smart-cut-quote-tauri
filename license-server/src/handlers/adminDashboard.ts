import type { Context } from 'hono';

const ADMIN_DASHBOARD_HTML = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>SmartCut CRM &amp; License Admin</title>
  <style>
    :root {
      color-scheme: light;
      --ink: #101828;
      --muted: #667085;
      --line: #e4e7ec;
      --bg: #f5f7fa;
      --panel: #ffffff;
      --accent: #e87527;
      --accent-dark: #c95d16;
      --teal: #0f766e;
      --blue: #0068ff;
      --ok: #067647;
      --ok-bg: #ecfdf3;
      --warn: #b54708;
      --warn-bg: #fffaeb;
      --hot: #b42318;
      --hot-bg: #fef3f2;
      --purple: #6941c6;
      --purple-bg: #f4f3ff;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: var(--ink);
      background: linear-gradient(160deg, #fff8f0 0%, #f3f7fb 52%, #f8fafc 100%);
      min-height: 100vh;
    }
    button, input, select, textarea { font: inherit; }
    .hidden { display: none !important; }
    .shell { max-width: 1480px; margin: 0 auto; padding: 16px 14px 48px; }
    .card, .panel {
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: 16px;
      box-shadow: 0 8px 28px rgba(16, 24, 40, 0.06);
    }
    .gate-wrap {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    .gate-box { width: 100%; max-width: 420px; padding: 28px 24px; }
    .eyebrow {
      margin: 0 0 6px;
      font-size: 0.74rem;
      font-weight: 800;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--teal);
    }
    h1 { margin: 0; font-size: clamp(1.35rem, 3vw, 1.9rem); letter-spacing: -0.02em; }
    h2 { margin: 0; font-size: 1.15rem; }
    .muted { color: var(--muted); font-size: 0.88rem; }
    .hero {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 18px 20px;
      margin-bottom: 14px;
    }
    .hero-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      border: 1px solid transparent;
      border-radius: 10px;
      padding: 9px 13px;
      min-height: 38px;
      font-size: 0.86rem;
      font-weight: 700;
      cursor: pointer;
      text-decoration: none;
      color: #fff;
      background: var(--accent);
      white-space: nowrap;
    }
    .btn:hover { background: var(--accent-dark); }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn.ghost { color: var(--ink); background: #fff; border-color: var(--line); }
    .btn.ghost:hover { background: #f9fafb; }
    .btn.ok { background: #079455; }
    .btn.ok:hover { background: #067647; }
    .btn.zalo { background: var(--blue); }
    .btn.zalo:hover { background: #0052cc; }
    .btn.purple { background: var(--purple); }
    .btn.danger { background: #d92d20; }
    .btn.sm { padding: 6px 10px; min-height: 34px; font-size: 0.8rem; border-radius: 8px; }
    .tabs {
      display: flex;
      gap: 8px;
      overflow-x: auto;
      padding-bottom: 4px;
      margin-bottom: 14px;
    }
    .tab-btn {
      border: 1px solid var(--line);
      background: #fff;
      color: var(--ink);
      border-radius: 12px;
      padding: 10px 15px;
      font-weight: 700;
      font-size: 0.9rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      white-space: nowrap;
    }
    .tab-btn.active { background: var(--ink); color: #fff; border-color: var(--ink); }
    .badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 22px;
      height: 22px;
      padding: 0 7px;
      border-radius: 999px;
      background: #d92d20;
      color: #fff;
      font-size: 0.75rem;
      font-weight: 800;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
      gap: 10px;
      margin-bottom: 14px;
    }
    .stat { padding: 14px 16px; cursor: pointer; transition: border-color 140ms; }
    .stat:hover { border-color: var(--accent); }
    .stat span { display: block; font-size: 0.8rem; color: var(--muted); font-weight: 600; }
    .stat strong { display: block; margin-top: 6px; font-size: 1.65rem; }
    .stat.warn strong { color: var(--warn); }
    .stat.hot strong { color: var(--hot); }
    .stat.ok strong { color: var(--ok); }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: space-between;
      padding: 16px;
      border-bottom: 1px solid var(--line);
    }
    .toolbar-group { display: flex; flex-wrap: wrap; gap: 8px; flex: 1; min-width: 240px; }
    input, select, textarea {
      border: 1px solid var(--line);
      border-radius: 10px;
      padding: 9px 11px;
      background: #fff;
      color: var(--ink);
      outline: none;
      width: 100%;
    }
    input:focus, select:focus, textarea:focus { border-color: var(--accent); }
    .toolbar input[type="search"] { max-width: 320px; }
    .toolbar select { max-width: 230px; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; min-width: 1080px; }
    th, td {
      padding: 12px 13px;
      border-bottom: 1px solid var(--line);
      text-align: left;
      vertical-align: top;
      font-size: 0.88rem;
    }
    th {
      background: #f8fafc;
      color: #475467;
      font-size: 0.76rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      white-space: nowrap;
    }
    tr:last-child td { border-bottom: 0; }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 9px;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 800;
      white-space: nowrap;
    }
    .pill.pending_zalo { background: var(--warn-bg); color: var(--warn); border: 1px solid #fedf89; }
    .pill.hot_lead { background: var(--hot-bg); color: var(--hot); border: 1px solid #fecdca; }
    .pill.trial_active { background: #eff8ff; color: #175cd3; border: 1px solid #b2ddff; }
    .pill.contacted { background: var(--purple-bg); color: var(--purple); border: 1px solid #d9d6fe; }
    .pill.paid, .pill.active { background: var(--ok-bg); color: var(--ok); border: 1px solid #abefc6; }
    .pill.expired, .pill.revoked { background: #f2f4f7; color: #475467; border: 1px solid #d0d5dd; }
    .code-chip {
      display: inline-block;
      padding: 4px 8px;
      border-radius: 8px;
      background: #f2f4f7;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.84rem;
      font-weight: 800;
      letter-spacing: 0.04em;
    }
    .usage-hit { color: var(--hot); font-weight: 800; }
    .note-box { min-width: 190px; }
    .note-box textarea { font-size: 0.82rem; padding: 6px 8px; min-height: 54px; resize: vertical; }
    .actions-col { display: flex; flex-wrap: wrap; gap: 6px; max-width: 310px; }
    .mobile-cards { display: none; padding: 12px; gap: 12px; flex-direction: column; }
    .lead-card {
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 14px;
      background: #fff;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .lead-card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
    .lead-card-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      font-size: 0.84rem;
      background: #f9fafb;
      border-radius: 10px;
      padding: 10px;
    }
    .lead-card-grid small { display: block; color: var(--muted); font-size: 0.74rem; }
    .empty { padding: 32px 16px; text-align: center; color: var(--muted); }
    .form-grid { display: grid; gap: 12px; padding: 16px; }
    .form-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; }
    label.field { display: grid; gap: 5px; font-size: 0.84rem; font-weight: 700; color: #344054; }
    dialog {
      border: 0;
      border-radius: 18px;
      padding: 0;
      width: min(480px, calc(100vw - 24px));
      box-shadow: 0 24px 64px rgba(16, 24, 40, 0.25);
    }
    dialog::backdrop { background: rgba(16, 24, 40, 0.45); }
    .dlg-body { padding: 20px; display: grid; gap: 14px; }
    .dlg-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .reset-code-big {
      text-align: center;
      padding: 14px;
      border-radius: 12px;
      background: #fff8eb;
      border: 2px dashed var(--accent);
      font-family: ui-monospace, Consolas, monospace;
      font-size: 1.6rem;
      font-weight: 900;
      letter-spacing: 0.12em;
      color: var(--ink);
    }
    .toast {
      position: fixed;
      right: 16px;
      bottom: 16px;
      z-index: 9999;
      background: #101828;
      color: #fff;
      padding: 12px 16px;
      border-radius: 12px;
      font-size: 0.88rem;
      font-weight: 600;
      opacity: 0;
      transform: translateY(10px);
      transition: all 180ms ease;
      pointer-events: none;
      max-width: calc(100vw - 32px);
    }
    .toast.show { opacity: 1; transform: translateY(0); }
    @media (max-width: 900px) {
      .leads-desktop-table { display: none; }
      .mobile-cards { display: flex; }
      .toolbar input[type="search"], .toolbar select { max-width: 100%; }
    }
  </style>
</head>
<body>
  <div id="authGate" class="gate-wrap">
    <form id="authForm" class="card gate-box">
      <p class="eyebrow">KamiraIndustries • SmartCut SaaS</p>
      <h1 style="margin-bottom:6px">Đăng nhập Quản trị</h1>
      <p class="muted" style="margin:0 0 18px">Nhập ADMIN_SECRET để duyệt khách dùng thử Zalo 0377.472.967 &amp; quản lý bản quyền.</p>
      <label class="field" style="margin-bottom:12px">
        ADMIN_SECRET
        <input id="secretInput" type="password" autocomplete="current-password" placeholder="Nhập admin secret..." required />
      </label>
      <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;margin-bottom:16px;cursor:pointer">
        <input id="rememberSecret" type="checkbox" style="width:auto" checked />
        Ghi nhớ trên thiết bị này
      </label>
      <div id="authError" class="muted" style="color:#d92d20;margin-bottom:12px;font-weight:700"></div>
      <button id="authSubmitBtn" type="submit" class="btn" style="width:100%">Mở bảng điều khiển /admin</button>
    </form>
  </div>

  <main id="appShell" class="shell hidden">
    <section class="panel hero">
      <div>
        <p class="eyebrow">SmartCut Web SaaS • Zalo 0377.472.967</p>
        <h1>Quản trị CRM Leads &amp; Bản quyền</h1>
      </div>
      <div class="hero-actions">
        <button id="refreshAllBtn" type="button" class="btn">↻ Tải lại</button>
        <button id="logoutBtn" type="button" class="btn ghost">Khóa / Đăng xuất</button>
      </div>
    </section>

    <nav class="tabs" aria-label="Khu vực quản trị">
      <button id="tabLeadsBtn" type="button" class="tab-btn active">
        👥 Khách Trải Nghiệm Sớm (CRM) <span id="leadsAlertBadge" class="badge hidden">0</span>
      </button>
      <button id="tabNotifsBtn" type="button" class="tab-btn">
        📣 Thông báo &amp; Offer <span id="notifsCountBadge" class="badge hidden" style="background:var(--purple)">0</span>
      </button>
      <button id="tabLicensesBtn" type="button" class="tab-btn">🔑 Quản lý License</button>
      <button id="tabFeedbackBtn" type="button" class="tab-btn">
        💬 Feedback &amp; Crash <span id="fbBadge" class="badge hidden">0</span>
      </button>
    </nav>

    <!-- TAB 1: CRM LEADS -->
    <section id="viewLeads">
      <div class="stats">
        <article class="card stat warn" data-quick-filter="pending_zalo">
          <span>Chờ duyệt Zalo</span>
          <strong id="crmStatPending">0</strong>
        </article>
        <article class="card stat hot" data-quick-filter="hot_lead">
          <span>🔥 Hot Lead (Dùng nhiều)</span>
          <strong id="crmStatHot">0</strong>
        </article>
        <article class="card stat warn" data-quick-filter="expiring_soon">
          <span>Sắp hết hạn (≤ 5 ngày)</span>
          <strong id="crmStatExpiring">0</strong>
        </article>
        <article class="card stat" data-quick-filter="trial_active">
          <span>Đang Trải nghiệm sớm</span>
          <strong id="crmStatTrial">0</strong>
        </article>
        <article class="card stat ok" data-quick-filter="paid">
          <span>Đã chốt Trả phí</span>
          <strong id="crmStatPaid">0</strong>
        </article>
      </div>

      <section class="panel">
        <div class="toolbar">
          <div class="toolbar-group">
            <input id="leadSearchInput" type="search" placeholder="Tìm SĐT, tên xưởng, mã SC-XXXX, email..." />
            <select id="leadFilterSelect">
              <option value="all">Tất cả xưởng đã đăng ký</option>
              <option value="pending_zalo">⏳ Chờ duyệt Zalo</option>
              <option value="hot_lead">🔥 HOT LEAD (Đang dùng nhiều)</option>
              <option value="expiring_soon">⏰ Sắp hết hạn (≤ 5 ngày)</option>
              <option value="trial_active">🟢 Đang Trải nghiệm sớm</option>
              <option value="contacted">📞 Đã gửi Offer / Liên hệ</option>
              <option value="paid">⭐ Đã trả phí</option>
              <option value="expired">⛔ Hết hạn</option>
            </select>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button id="openBroadcastNotifBtn" type="button" class="btn purple">📣 Gửi Offer toàn bộ</button>
            <button id="exportCsvBtn" type="button" class="btn ok">📥 Xuất Excel (CSV)</button>
          </div>
        </div>

        <div class="table-wrap leads-desktop-table">
          <table>
            <thead>
              <tr>
                <th>Tên xưởng</th>
                <th>SĐT / Mã SC</th>
                <th>Trạng thái</th>
                <th>Gói / Hạn</th>
                <th>Hôm nay (VN)</th>
                <th>Tổng đã dùng</th>
                <th>Ghi chú sale</th>
                <th>Thao tác 1 chạm</th>
              </tr>
            </thead>
            <tbody id="leadsTableBody">
              <tr><td colspan="8" class="empty">Đang tải danh sách khách hàng...</td></tr>
            </tbody>
          </table>
        </div>

        <div id="leadsMobileCards" class="mobile-cards">
          <div class="empty">Đang tải...</div>
        </div>
      </section>
    </section>

    <!-- TAB 1.5: IN-ACCOUNT NOTIFICATIONS & OFFERS -->
    <section id="viewNotifs" class="hidden">
      <div class="panel" style="margin-bottom:14px">
        <form id="createNotifForm" class="form-grid">
          <div class="dlg-head">
            <div>
              <p class="eyebrow">Gửi trực tiếp vào tài khoản Web App &amp; Desktop</p>
              <h2>Tạo Thông báo / Offer mới</h2>
            </div>
            <button type="submit" class="btn purple">📣 Phát thông báo ngay</button>
          </div>
          <div class="form-row">
            <label class="field">Đối tượng nhận
              <select name="target_user_id" id="notifTargetSelect">
                <option value="">🌐 Toàn bộ xưởng đã duyệt Zalo (Broadcast)</option>
              </select>
            </label>
            <label class="field">Loại hiển thị
              <select name="severity">
                <option value="offer">🎁 Ưu đãi / Offer riêng (Nổi bật)</option>
                <option value="info">ℹ️ Thông báo tính năng mới</option>
                <option value="warning">⚠️ Thông báo chuyển đổi / Gia hạn</option>
              </select>
            </label>
            <label class="field">Tự ẩn sau (ngày, bỏ trống = không hạn)
              <input name="expires_in_days" type="number" min="1" max="365" placeholder="VD: 14" />
            </label>
          </div>
          <label class="field">Tiêu đề thông báo
            <input name="title" required maxlength="160" placeholder="VD: Ưu đãi riêng cho Xưởng Tiên Phong SmartCut" />
          </label>
          <label class="field">Nội dung chi tiết
            <textarea name="body" required rows="3" maxlength="2000" placeholder="VD: Cảm ơn xưởng đã đồng hành cùng SmartCut trong giai đoạn trải nghiệm sớm. Nhắn Zalo 0377.472.967 để nhận ưu đãi riêng cho xưởng mình nhé!"></textarea>
          </label>
          <div class="form-row">
            <label class="field">Chữ trên nút hành động (tùy chọn)
              <input name="cta_label" maxlength="80" value="Nhận ưu đãi qua Zalo" placeholder="VD: Nhận ưu đãi qua Zalo" />
            </label>
            <label class="field">Đích khi bấm nút (https://... hoặc action:open_account)
              <input name="cta_url" maxlength="512" value="https://zalo.me/0377472967" placeholder="https://zalo.me/0377472967" />
            </label>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;cursor:pointer">
            <input name="dismissible" type="checkbox" style="width:auto" checked />
            Cho phép khách bấm đóng (X) banner sau khi đọc
          </label>
        </form>
      </div>
      <section class="panel">
        <div class="toolbar">
          <h2>Lịch sử Thông báo &amp; Offer đã phát</h2>
          <button id="refreshNotifsBtn" type="button" class="btn ghost sm">↻ Làm mới</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Trạng thái</th>
                <th>Đối tượng</th>
                <th>Tiêu đề &amp; Nội dung</th>
                <th>Thống kê tương tác</th>
                <th>Thời gian</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody id="notifsTableBody">
              <tr><td colspan="6" class="empty">Chưa có thông báo / Offer nào.</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </section>

    <!-- TAB 2: LICENSES -->
    <section id="viewLicenses" class="hidden">
      <div class="panel" style="margin-bottom:14px">
        <form id="createLicForm" class="form-grid">
          <div class="dlg-head">
            <h2>Cấp mã License mới</h2>
            <button type="submit" class="btn">Tạo key</button>
          </div>
          <div class="form-row">
            <label class="field">Email / SĐT khách <input name="email" required placeholder="khach@xuong.vn hoặc 0912345678" /></label>
            <label class="field">Tên xưởng <input name="name" placeholder="Xưởng Cơ Khí A" /></label>
            <label class="field">Gói
              <select name="plan">
                <option value="early_access">Miễn phí trải nghiệm sớm (Early Access)</option>
                <option value="subscription_1y">Subscription 1 năm (Web + Desktop)</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="yearly">Yearly</option>
              </select>
            </label>
            <label class="field">Số ngày <input name="days" type="number" min="1" max="3650" value="365" required /></label>
            <label class="field">Số máy <input name="max_machines" type="number" min="1" max="100" value="1" required /></label>
          </div>
          <label class="field">Ghi chú <input name="notes" placeholder="Thanh toán chuyển khoản..." /></label>
        </form>
      </div>
      <section class="panel">
        <div class="toolbar">
          <h2>Danh sách License Keys</h2>
          <input id="licSearchInput" type="search" placeholder="Tìm key, khách hàng, gói..." />
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Trạng thái</th>
                <th>License Key</th>
                <th>Khách hàng</th>
                <th>Gói</th>
                <th>Hạn dùng</th>
                <th>Máy</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody id="licTableBody">
              <tr><td colspan="7" class="empty">Đang tải...</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </section>

    <!-- TAB 3: FEEDBACK -->
    <section id="viewFeedback" class="hidden">
      <section class="panel">
        <div class="toolbar">
          <h2>Feedback &amp; Auto Crash</h2>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Loại</th>
                <th>Trạng thái</th>
                <th>Tiêu đề / Nội dung</th>
                <th>Khách hàng</th>
                <th>Phiên bản</th>
                <th>Cập nhật</th>
              </tr>
            </thead>
            <tbody id="fbTableBody">
              <tr><td colspan="6" class="empty">Đang tải...</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </section>
  </main>

  <!-- Upgrade License Dialog -->
  <dialog id="upgradeDialog">
    <form id="upgradeForm" class="dlg-body">
      <div class="dlg-head">
        <div>
          <p class="eyebrow">Nâng cấp gói Trả phí</p>
          <h2 id="upgradeTitle">Nâng cấp xưởng</h2>
        </div>
        <button id="closeUpgradeBtn" type="button" class="btn ghost sm">Đóng</button>
      </div>
      <input type="hidden" name="key" />
      <label class="field">Gói bản quyền / Trạng thái
        <select name="plan">
          <option value="subscription_1y">Subscription 1 năm — Trả phí</option>
          <option value="monthly">Gói Tháng — Trả phí</option>
          <option value="quarterly">Gói Quý — Trả phí</option>
          <option value="yearly">Gói Năm — Trả phí</option>
          <option value="early_access">Miễn phí trải nghiệm sớm (Điều chỉnh hạn)</option>
        </select>
      </label>
      <div class="form-row">
        <label class="field">Cộng thêm số ngày <input name="days" type="number" min="1" max="36500" value="365" required /></label>
        <label class="field">Số máy tối đa <input name="max_machines" type="number" min="1" max="100" value="1" required /></label>
      </div>
      <label class="field">Ghi chú nâng cấp <textarea name="notes" rows="2" placeholder="Để trống nếu giữ nguyên ghi chú gốc của license (SĐT/Zalo)..."></textarea></label>
      <button type="submit" class="btn ok">Xác nhận Nâng cấp ngay</button>
    </form>
  </dialog>

  <!-- Reset Password Code Dialog -->
  <dialog id="resetCodeDialog">
    <div class="dlg-body">
      <div class="dlg-head">
        <div>
          <p class="eyebrow">Cấp mã đặt lại mật khẩu 1 lần (15 phút)</p>
          <h2 id="resetCodeWorkshop">-</h2>
        </div>
        <button id="closeResetCodeBtn" type="button" class="btn ghost sm">Đóng</button>
      </div>
      <div id="resetCodeValue" class="reset-code-big">RS-XXXXXX</div>
      <p id="resetCodeMeta" class="muted" style="margin:0"></p>
      <textarea id="resetCodeTemplate" rows="3" readonly></textarea>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button id="copyResetMsgBtn" type="button" class="btn" style="flex:1">📋 Copy tin nhắn gửi khách</button>
        <a id="openZaloResetLink" href="https://zalo.me/" target="_blank" rel="noopener noreferrer" class="btn zalo">💬 Mở Zalo</a>
      </div>
    </div>
  </dialog>

  <div id="toast" class="toast" role="status" aria-live="polite"></div>

  <script>
    const SECRET_KEY = 'smartcut_worker_admin_secret_v1';
    const state = {
      secret: '',
      tab: 'leads',
      leads: [],
      leadsSummary: {},
      leadFilter: 'all',
      leadQuery: '',
      licenses: [],
      licQuery: '',
      feedback: [],
      notifications: [],
    };

    const $ = (s) => document.querySelector(s);

    function esc(v) {
      return String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    }

    function showToast(msg) {
      const el = $('#toast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(showToast._t);
      showToast._t = setTimeout(() => el.classList.remove('show'), 3200);
    }

    function fmtDate(sec) {
      if (!sec) return '-';
      return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(sec * 1000));
    }

    function fmtDateTime(sec) {
      if (!sec) return '-';
      return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(sec * 1000));
    }

    function statusMeta(st) {
      switch (st) {
        case 'pending_zalo': return { cls: 'pending_zalo', label: '⏳ Chờ duyệt Zalo' };
        case 'hot_lead': return { cls: 'hot_lead', label: '🔥 HOT LEAD' };
        case 'trial_active': return { cls: 'trial_active', label: '🟢 Trải nghiệm sớm' };
        case 'contacted': return { cls: 'contacted', label: '📞 Đã liên hệ' };
        case 'paid': return { cls: 'paid', label: '⭐ Đã trả phí' };
        case 'expired': return { cls: 'expired', label: '⛔ Hết hạn' };
        default: return { cls: 'trial_active', label: st || '-' };
      }
    }

    async function api(path, opts = {}) {
      const res = await fetch(path, {
        ...opts,
        headers: {
          'content-type': 'application/json',
          'x-admin-secret': state.secret,
          ...(opts.headers || {}),
        },
      });
      const text = await res.text();
      let data = {};
      try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text }; }
      if (!res.ok) {
        if (res.status === 401) {
          throw new Error('ADMIN_SECRET không đúng hoặc đã hết hiệu lực');
        }
        throw new Error(data.error || ('HTTP ' + res.status));
      }
      return data;
    }

    async function loadLeads() {
      const params = new URLSearchParams();
      if (state.leadFilter && state.leadFilter !== 'all') params.set('filter', state.leadFilter);
      if (state.leadQuery.trim()) params.set('q', state.leadQuery.trim());
      const qs = params.toString() ? ('?' + params.toString()) : '';
      const data = await api('/admin/saas-leads' + qs);
      state.leads = Array.isArray(data.items) ? data.items : [];
      state.leadsSummary = data.summary || {};
      renderLeads();
    }

    async function loadLicenses() {
      const data = await api('/admin/licenses');
      state.licenses = Array.isArray(data.items) ? data.items : [];
      renderLicenses();
    }

    async function loadFeedback() {
      const data = await api('/admin/feedback');
      state.feedback = Array.isArray(data.items) ? data.items : [];
      const newCnt = Number(data.summary?.new_count || 0);
      $('#fbBadge').textContent = String(newCnt);
      $('#fbBadge').classList.toggle('hidden', newCnt <= 0);
      renderFeedback();
    }

    async function loadNotifications() {
      const data = await api('/admin/notifications');
      state.notifications = Array.isArray(data.items) ? data.items : [];
      const activeCnt = state.notifications.filter((n) => n.active).length;
      $('#notifsCountBadge').textContent = String(activeCnt);
      $('#notifsCountBadge').classList.toggle('hidden', activeCnt <= 0);
      renderNotifications();
    }

    function syncNotifTargetOptions() {
      const sel = $('#notifTargetSelect');
      if (!sel) return;
      const prev = sel.value;
      const opts = ['<option value="">🌐 Toàn bộ xưởng đã duyệt Zalo (Broadcast)</option>'];
      state.leads.forEach((l) => {
        const label = (l.company_name || 'Xưởng') + (l.phone_display ? (' — ' + l.phone_display) : '');
        opts.push('<option value="' + esc(l.user_id) + '">🏭 ' + esc(label) + '</option>');
      });
      sel.innerHTML = opts.join('');
      if (prev && Array.from(sel.options).some((o) => o.value === prev)) {
        sel.value = prev;
      }
    }

    function openOfferForLead(userId) {
      switchTab('notifs');
      syncNotifTargetOptions();
      const sel = $('#notifTargetSelect');
      if (sel) sel.value = userId || '';
      const titleEl = $('#createNotifForm').elements.title;
      if (titleEl) titleEl.focus();
    }

    function renderNotifications() {
      if (!state.notifications.length) {
        $('#notifsTableBody').innerHTML = '<tr><td colspan="6" class="empty">Chưa có thông báo / Offer nào được phát.</td></tr>';
        return;
      }
      $('#notifsTableBody').innerHTML = state.notifications.map((n) => {
        const targetText = n.target_user_id
          ? '<strong>🏭 ' + esc(n.target_company_name || n.target_user_id) + '</strong>' + (n.target_phone_display ? '<br><span class="muted">' + esc(n.target_phone_display) + '</span>' : '')
          : '<span class="pill trial_active">🌐 Toàn bộ xưởng</span>';
        const stPill = n.active
          ? '<span class="pill active">Đang hiển thị</span>'
          : '<span class="pill expired">Đã tạm tắt</span>';
        return '<tr>' +
          '<td>' + stPill + '<br><span class="muted">' + esc(n.severity) + '</span></td>' +
          '<td>' + targetText + '</td>' +
          '<td><strong>' + esc(n.title) + '</strong><br><span class="muted">' + esc(n.body) + '</span>' +
            (n.cta_label ? '<br><span class="code-chip">' + esc(n.cta_label) + '</span>' : '') + '</td>' +
          '<td>👁 Đã xem: <strong>' + n.seen_count + '</strong><br>👆 Đã bấm: <strong>' + n.clicked_count + '</strong><br>✕ Đã đóng: ' + n.dismissed_count + '</td>' +
          '<td>Tạo: ' + fmtDateTime(n.created_at) + (n.expires_at ? '<br>Hết hạn: ' + fmtDate(n.expires_at) : '<br><span class="muted">Không giới hạn</span>') + '</td>' +
          '<td><button type="button" class="btn ' + (n.active ? 'ghost' : 'ok') + ' sm" data-toggle-notif="' + esc(n.id) + '" data-next-active="' + (n.active ? '0' : '1') + '">' + (n.active ? 'Tạm tắt' : 'Bật lại') + '</button></td>' +
        '</tr>';
      }).join('');
      document.querySelectorAll('[data-toggle-notif]').forEach((b) => b.addEventListener('click', async () => {
        const nextActive = b.dataset.nextActive === '1';
        try {
          await api('/admin/notifications/' + encodeURIComponent(b.dataset.toggleNotif), {
            method: 'PATCH',
            body: JSON.stringify({ active: nextActive }),
          });
          showToast(nextActive ? 'Đã bật lại thông báo' : 'Đã tạm tắt thông báo');
          await loadNotifications();
        } catch (err) {
          showToast('Lỗi cập nhật thông báo: ' + err.message);
        }
      }));
    }

    function renderLeads() {
      syncNotifTargetOptions();
      const s = state.leadsSummary;
      $('#crmStatPending').textContent = String(s.pending_zalo || 0);
      $('#crmStatHot').textContent = String(s.hot_lead || 0);
      $('#crmStatExpiring').textContent = String(s.expiring_soon || 0);
      $('#crmStatTrial').textContent = String(s.trial_active || 0);
      $('#crmStatPaid').textContent = String(s.paid || 0);
      const urgent = Number(s.pending_zalo || 0) + Number(s.hot_lead || 0);
      $('#leadsAlertBadge').textContent = String(urgent);
      $('#leadsAlertBadge').classList.toggle('hidden', urgent <= 0);

      if (!state.leads.length) {
        $('#leadsTableBody').innerHTML = '<tr><td colspan="8" class="empty">Không có khách dùng thử nào phù hợp bộ lọc.</td></tr>';
        $('#leadsMobileCards').innerHTML = '<div class="empty">Không có khách dùng thử nào phù hợp bộ lọc.</div>';
        return;
      }

      const statusOptions = (cur) => ['pending_zalo','trial_active','hot_lead','contacted','paid','expired']
        .map((v) => '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + esc(statusMeta(v).label) + '</option>')
        .join('');

      $('#leadsTableBody').innerHTML = state.leads.map((item) => {
        const sm = statusMeta(item.effective_status);
        const daysText = item.license_revoked
          ? '<span class="pill revoked">Đã thu hồi</span>'
          : item.license_status === 'PendingZalo'
            ? '<span class="muted">Chờ duyệt Zalo</span>'
            : (item.days_left > 0
                ? '<strong>' + item.days_left + ' ngày</strong>' + (item.is_expiring_soon ? ' <span class="pill hot_lead">Sắp hết</span>' : '')
                : '<span class="muted">0 ngày</span>');
        const hitQ = !item.unlimited && item.today_quotes_used >= item.today_quotes_limit;
        const hitM = !item.unlimited && item.today_minicad_used >= item.today_minicad_limit;
        const todayHtml = item.unlimited
          ? '<span class="pill paid">Không giới hạn</span><br><span class="muted">Nay: ' + item.today_quotes_used + ' BG • ' + item.today_minicad_used + ' CAD</span>'
          : '<span class="' + (hitQ ? 'usage-hit' : '') + '">Báo giá ' + item.today_quotes_used + '/' + item.today_quotes_limit + '</span><br>' +
            '<span class="' + (hitM ? 'usage-hit' : '') + '">MiniCAD ' + item.today_minicad_used + '/' + item.today_minicad_limit + '</span>';
        const approveBtn = (!item.is_verified && !item.license_revoked)
          ? '<button type="button" class="btn ok sm" data-approve="' + esc(item.user_id) + '">✅ Duyệt Trải nghiệm sớm</button>'
          : '';
        const offerBtn = item.is_verified
          ? '<button type="button" class="btn purple sm" data-offer-user="' + esc(item.user_id) + '">📣 Gửi Offer</button>'
          : '';
        const zaloBtn = item.zalo_url
          ? '<a class="btn zalo sm" href="' + esc(item.zalo_url) + '" target="_blank" rel="noopener noreferrer">💬 Mở Zalo</a>'
          : '';
        return '<tr>' +
          '<td><strong>' + esc(item.company_name) + '</strong>' + (item.email ? '<br><span class="muted">' + esc(item.email) + '</span>' : '') + '<br><span class="muted">ĐK: ' + fmtDateTime(item.created_at) + '</span></td>' +
          '<td><strong>' + esc(item.phone_display || '-') + '</strong>' + (item.zalo_verify_code ? '<br><span class="code-chip">' + esc(item.zalo_verify_code) + '</span>' : '') + '</td>' +
          '<td><span class="pill ' + sm.cls + '">' + sm.label + '</span><br><select style="margin-top:6px;padding:5px 7px;font-size:0.78rem" data-lead-status="' + esc(item.user_id) + '">' + statusOptions(item.lead_status) + '</select></td>' +
          '<td>' + daysText + '<br><span class="muted">' + esc(item.license_plan) + '</span></td>' +
          '<td>' + todayHtml + '</td>' +
          '<td><strong>' + item.total_quotes_created + '</strong> báo giá<br><strong>' + item.total_minicad_opens + '</strong> MiniCAD<br><strong>' + (item.total_step_imports || 0) + '</strong> STEP 3D</td>' +
          '<td class="note-box"><textarea data-lead-note="' + esc(item.user_id) + '" placeholder="Ghi chú tư vấn gửi Offer...">' + esc(item.sales_notes) + '</textarea></td>' +
          '<td><div class="actions-col">' +
            approveBtn +
            offerBtn +
            zaloBtn +
            '<button type="button" class="btn ghost sm" data-upgrade-key="' + esc(item.license_key) + '" data-upgrade-name="' + esc(item.company_name) + '">⭐ Gói / Hạn</button>' +
            '<button type="button" class="btn ghost sm" data-reset-pw="' + esc(item.user_id) + '">🔑 Mã đặt lại MK</button>' +
            '<button type="button" class="btn sm" data-save-lead="' + esc(item.user_id) + '">💾 Lưu ghi chú</button>' +
          '</div></td>' +
        '</tr>';
      }).join('');

      $('#leadsMobileCards').innerHTML = state.leads.map((item) => {
        const sm = statusMeta(item.effective_status);
        const daysLabel = item.license_revoked ? 'Đã thu hồi' : (item.license_status === 'PendingZalo' ? 'Chờ duyệt' : (item.days_left + ' ngày'));
        const todayLabel = item.unlimited
          ? 'Không giới hạn (' + item.today_quotes_used + ' BG • ' + item.today_minicad_used + ' CAD)'
          : 'Báo giá ' + item.today_quotes_used + '/' + item.today_quotes_limit + ' • MiniCAD ' + item.today_minicad_used + '/' + item.today_minicad_limit;
        const approveBtn = (!item.is_verified && !item.license_revoked)
          ? '<button type="button" class="btn ok sm" data-approve="' + esc(item.user_id) + '">✅ Duyệt Trải nghiệm sớm</button>'
          : '';
        const offerBtn = item.is_verified
          ? '<button type="button" class="btn purple sm" data-offer-user="' + esc(item.user_id) + '">📣 Gửi Offer</button>'
          : '';
        const zaloBtn = item.zalo_url
          ? '<a class="btn zalo sm" href="' + esc(item.zalo_url) + '" target="_blank" rel="noopener noreferrer">💬 Mở Zalo</a>'
          : '';
        return '<article class="lead-card">' +
          '<div class="lead-card-head">' +
            '<div><strong>' + esc(item.company_name) + '</strong><div class="muted">' + esc(item.phone_display || item.email || '-') + (item.zalo_verify_code ? ' • <span class="code-chip">' + esc(item.zalo_verify_code) + '</span>' : '') + '</div></div>' +
            '<span class="pill ' + sm.cls + '">' + sm.label + '</span>' +
          '</div>' +
          '<div class="lead-card-grid">' +
            '<div><small>Gói / Hạn</small><strong>' + esc(daysLabel) + '</strong></div>' +
            '<div><small>Tổng đã dùng</small><strong>' + item.total_quotes_created + ' BG • ' + item.total_minicad_opens + ' CAD • ' + (item.total_step_imports || 0) + ' STEP</strong></div>' +
            '<div style="grid-column:span 2"><small>Hôm nay (VN)</small><strong>' + esc(todayLabel) + '</strong></div>' +
          '</div>' +
          '<div style="display:grid;gap:6px">' +
            '<select data-mobile-status="' + esc(item.user_id) + '">' + statusOptions(item.lead_status) + '</select>' +
            '<textarea data-mobile-note="' + esc(item.user_id) + '" rows="2" placeholder="Ghi chú sale...">' + esc(item.sales_notes) + '</textarea>' +
          '</div>' +
          '<div class="actions-col" style="max-width:none">' +
            approveBtn +
            offerBtn +
            zaloBtn +
            '<button type="button" class="btn ghost sm" data-upgrade-key="' + esc(item.license_key) + '" data-upgrade-name="' + esc(item.company_name) + '">⭐ Gói / Hạn</button>' +
            '<button type="button" class="btn ghost sm" data-reset-pw="' + esc(item.user_id) + '">🔑 Mã MK</button>' +
            '<button type="button" class="btn sm" data-save-lead-mobile="' + esc(item.user_id) + '">💾 Lưu ghi chú</button>' +
          '</div>' +
        '</article>';
      }).join('');

      document.querySelectorAll('[data-approve]').forEach((b) => b.addEventListener('click', () => approveTrial(b.dataset.approve)));
      document.querySelectorAll('[data-offer-user]').forEach((b) => b.addEventListener('click', () => openOfferForLead(b.dataset.offerUser)));
      document.querySelectorAll('[data-upgrade-key]').forEach((b) => b.addEventListener('click', () => openUpgrade(b.dataset.upgradeKey, b.dataset.upgradeName)));
      document.querySelectorAll('[data-reset-pw]').forEach((b) => b.addEventListener('click', () => issueResetCode(b.dataset.resetPw)));
      document.querySelectorAll('[data-save-lead]').forEach((b) => b.addEventListener('click', () => saveLead(b.dataset.saveLead, false)));
      document.querySelectorAll('[data-save-lead-mobile]').forEach((b) => b.addEventListener('click', () => saveLead(b.dataset.saveLeadMobile, true)));
    }

    async function approveTrial(userId) {
      try {
        const res = await api('/admin/saas-leads/' + encodeURIComponent(userId) + '/approve-trial', { method: 'POST' });
        showToast(res.already_verified ? 'Xưởng này đã được duyệt trước đó.' : '✅ Đã duyệt Miễn phí trải nghiệm sớm (Full tính năng, 1 máy Windows)!');
        await Promise.all([loadLeads(), loadLicenses()]);
      } catch (err) {
        showToast('Lỗi duyệt Zalo: ' + err.message);
      }
    }

    async function saveLead(userId, isMobile) {
      const statusEl = document.querySelector(isMobile ? '[data-mobile-status="' + CSS.escape(userId) + '"]' : '[data-lead-status="' + CSS.escape(userId) + '"]');
      const noteEl = document.querySelector(isMobile ? '[data-mobile-note="' + CSS.escape(userId) + '"]' : '[data-lead-note="' + CSS.escape(userId) + '"]');
      try {
        await api('/admin/saas-leads/' + encodeURIComponent(userId), {
          method: 'PATCH',
          body: JSON.stringify({
            lead_status: statusEl ? statusEl.value : undefined,
            sales_notes: noteEl ? noteEl.value : '',
          }),
        });
        showToast('💾 Đã lưu trạng thái & ghi chú sale');
        await loadLeads();
      } catch (err) {
        showToast('Lưu thất bại: ' + err.message);
      }
    }

    function openUpgrade(key, name) {
      const form = $('#upgradeForm');
      const lead = state.leads.find((l) => l.license_key === key);
      const lic = state.licenses.find((l) => l.key === key);
      const currentMaxMachines = Number(lead?.license_max_machines ?? lic?.max_machines ?? 1) || 1;
      const existingPlan = String(lic?.plan ?? lead?.license_plan ?? '').trim();
      const planSelect = form.elements.plan;
      const canKeepPlan =
        existingPlan &&
        !existingPlan.toLowerCase().startsWith('trial') &&
        Array.from(planSelect.options).some((opt) => opt.value === existingPlan);

      $('#upgradeTitle').textContent = (name || '') + ' (' + key + ')';
      form.elements.key.value = key;
      planSelect.value = canKeepPlan ? existingPlan : 'subscription_1y';
      form.elements.days.value = '365';
      form.elements.max_machines.value = String(currentMaxMachines);
      form.elements.notes.value = '';
      $('#upgradeDialog').showModal();
    }

    async function submitUpgrade(e) {
      e.preventDefault();
      const fd = new FormData($('#upgradeForm'));
      const key = String(fd.get('key') || '');
      try {
        await api('/admin/licenses/' + encodeURIComponent(key), {
          method: 'PATCH',
          body: JSON.stringify({
            plan: String(fd.get('plan') || 'subscription_1y'),
            days: Number(fd.get('days') || 365),
            max_machines: Number(fd.get('max_machines') || 1),
            revoked: false,
            notes: String(fd.get('notes') || '').trim() || undefined,
          }),
        });
        $('#upgradeDialog').close();
        showToast('⭐ Đã nâng cấp gói Trả phí không giới hạn!');
        await Promise.all([loadLeads(), loadLicenses()]);
      } catch (err) {
        showToast('Nâng cấp thất bại: ' + err.message);
      }
    }

    async function issueResetCode(userId) {
      try {
        const res = await api('/admin/saas-leads/' + encodeURIComponent(userId) + '/reset-password-code', { method: 'POST' });
        $('#resetCodeWorkshop').textContent = (res.company_name || '') + (res.phone_display ? (' — ' + res.phone_display) : '');
        $('#resetCodeValue').textContent = res.reset_code;
        $('#resetCodeMeta').textContent = 'Hiệu lực 15 phút (hết hạn lúc ' + fmtDateTime(res.expires_at) + ') • Dùng đúng 1 lần.';
        $('#resetCodeTemplate').value = res.zalo_template || res.reset_code;
        const zaloLink = $('#openZaloResetLink');
        if (res.zalo_url) {
          zaloLink.href = res.zalo_url;
          zaloLink.classList.remove('hidden');
        } else if (res.phone_display) {
          const digits = String(res.phone_display).replace(/\D+/g, '');
          if (digits.length >= 9) {
            zaloLink.href = 'https://zalo.me/' + encodeURIComponent(digits);
            zaloLink.classList.remove('hidden');
          } else {
            zaloLink.classList.add('hidden');
          }
        } else {
          zaloLink.classList.add('hidden');
        }
        $('#resetCodeDialog').showModal();
      } catch (err) {
        showToast('Không tạo được mã đặt lại MK: ' + err.message);
      }
    }

    async function exportCsv() {
      try {
        const params = new URLSearchParams();
        if (state.leadFilter && state.leadFilter !== 'all') params.set('filter', state.leadFilter);
        if (state.leadQuery.trim()) params.set('q', state.leadQuery.trim());
        const qs = params.toString() ? ('?' + params.toString()) : '';
        const res = await fetch('/admin/saas-leads/export.csv' + qs, {
          headers: { 'x-admin-secret': state.secret },
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'smartcut-crm-leads.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        showToast('📥 Đã xuất file Excel CSV (UTF-8 BOM)');
      } catch (err) {
        showToast('Xuất CSV thất bại: ' + err.message);
      }
    }

    function renderLicenses() {
      const q = state.licQuery.trim().toLowerCase();
      const rows = state.licenses.filter((i) => {
        if (!q) return true;
        return [i.key, i.customer_email, i.customer_name, i.plan, i.notes].filter(Boolean).join(' ').toLowerCase().includes(q);
      });
      if (!rows.length) {
        $('#licTableBody').innerHTML = '<tr><td colspan="7" class="empty">Không có license phù hợp.</td></tr>';
        return;
      }
      const now = Math.floor(Date.now() / 1000);
      $('#licTableBody').innerHTML = rows.map((i) => {
        const revoked = Number(i.revoked) === 1;
        const expSec = Number(i.expires_at);
        const isPendingZalo = String(i.plan || '').toLowerCase() === 'trial_pending';
        const expired = expSec <= now;
        const left = Math.max(0, Math.ceil((expSec - now) / 86400));
        const stCls = revoked ? 'revoked' : isPendingZalo ? 'pending_zalo' : expired ? 'expired' : 'active';
        const stLbl = revoked ? 'Revoked' : isPendingZalo ? 'Chờ duyệt Zalo' : expired ? 'Hết hạn' : ('Còn ' + left + ' ngày');
        return '<tr>' +
          '<td><span class="pill ' + stCls + '">' + stLbl + '</span></td>' +
          '<td><span class="code-chip">' + esc(i.key) + '</span>' + (i.notes ? '<br><span class="muted">' + esc(i.notes) + '</span>' : '') + '</td>' +
          '<td><strong>' + esc(i.customer_name || '-') + '</strong><br><span class="muted">' + esc(i.customer_email || '-') + '</span></td>' +
          '<td>' + esc(i.plan) + '</td>' +
          '<td>' + fmtDate(Number(i.expires_at)) + '</td>' +
          '<td>' + Number(i.max_machines || 1) + '</td>' +
          '<td><div class="actions-col">' +
            '<button type="button" class="btn ghost sm" data-lic-copy="' + esc(i.key) + '">Copy</button>' +
            '<button type="button" class="btn purple sm" data-lic-upgrade="' + esc(i.key) + '" data-lic-name="' + esc(i.customer_name || i.customer_email || '') + '">Gia hạn</button>' +
            '<button type="button" class="btn danger sm" data-lic-revoke="' + esc(i.key) + '"' + (revoked ? ' disabled' : '') + '>Revoke</button>' +
          '</div></td>' +
        '</tr>';
      }).join('');
      document.querySelectorAll('[data-lic-copy]').forEach((b) => b.addEventListener('click', () => {
        navigator.clipboard?.writeText(b.dataset.licCopy);
        showToast('Đã copy ' + b.dataset.licCopy);
      }));
      document.querySelectorAll('[data-lic-upgrade]').forEach((b) => b.addEventListener('click', () => openUpgrade(b.dataset.licUpgrade, b.dataset.licName)));
      document.querySelectorAll('[data-lic-revoke]').forEach((b) => b.addEventListener('click', async () => {
        if (!confirm('Thu hồi license ' + b.dataset.licRevoke + '?')) return;
        try {
          await api('/admin/licenses/' + encodeURIComponent(b.dataset.licRevoke) + '/revoke', { method: 'POST' });
          showToast('Đã thu hồi ' + b.dataset.licRevoke);
          await Promise.all([loadLicenses(), loadLeads()]);
        } catch (err) {
          showToast('Lỗi: ' + err.message);
        }
      }));
    }

    function renderFeedback() {
      if (!state.feedback.length) {
        $('#fbTableBody').innerHTML = '<tr><td colspan="6" class="empty">Chưa có góp ý / crash nào.</td></tr>';
        return;
      }
      $('#fbTableBody').innerHTML = state.feedback.map((i) => '<tr>' +
        '<td><strong>' + esc(i.kind) + '</strong></td>' +
        '<td>' + esc(i.status) + '</td>' +
        '<td><strong>' + esc(i.title) + '</strong><br><span class="muted">' + esc((i.message || '').slice(0, 120)) + '</span></td>' +
        '<td>' + esc(i.customer_name || i.license_key || 'Trial') + '<br><span class="muted">' + esc(i.contact || i.customer_email || '') + '</span></td>' +
        '<td>' + esc(i.app_version || '-') + '</td>' +
        '<td>' + fmtDateTime(Number(i.updated_at || i.created_at)) + '</td>' +
      '</tr>').join('');
    }

    function switchTab(tab) {
      state.tab = tab;
      $('#tabLeadsBtn').classList.toggle('active', tab === 'leads');
      $('#tabNotifsBtn').classList.toggle('active', tab === 'notifs');
      $('#tabLicensesBtn').classList.toggle('active', tab === 'licenses');
      $('#tabFeedbackBtn').classList.toggle('active', tab === 'feedback');
      $('#viewLeads').classList.toggle('hidden', tab !== 'leads');
      $('#viewNotifs').classList.toggle('hidden', tab !== 'notifs');
      $('#viewLicenses').classList.toggle('hidden', tab !== 'licenses');
      $('#viewFeedback').classList.toggle('hidden', tab !== 'feedback');
    }

    async function unlockWithSecret(secret, persist) {
      state.secret = secret.trim();
      if (!state.secret) return;
      $('#authError').textContent = '';
      $('#authSubmitBtn').disabled = true;
      try {
        await Promise.all([loadLeads(), loadLicenses(), loadFeedback(), loadNotifications()]);
        if (persist) {
          try { localStorage.setItem(SECRET_KEY, state.secret); } catch {}
        }
        $('#authGate').classList.add('hidden');
        $('#appShell').classList.remove('hidden');
      } catch (err) {
        state.secret = '';
        $('#authError').textContent = err.message || 'Không thể đăng nhập';
      } finally {
        $('#authSubmitBtn').disabled = false;
      }
    }

    $('#authForm').addEventListener('submit', (e) => {
      e.preventDefault();
      unlockWithSecret($('#secretInput').value, $('#rememberSecret').checked);
    });
    $('#logoutBtn').addEventListener('click', () => {
      state.secret = '';
      try { localStorage.removeItem(SECRET_KEY); } catch {}
      $('#secretInput').value = '';
      $('#appShell').classList.add('hidden');
      $('#authGate').classList.remove('hidden');
    });
    $('#refreshAllBtn').addEventListener('click', () => Promise.all([loadLeads(), loadLicenses(), loadFeedback(), loadNotifications()]).then(() => showToast('Đã làm mới dữ liệu')));
    $('#tabLeadsBtn').addEventListener('click', () => switchTab('leads'));
    $('#tabNotifsBtn').addEventListener('click', () => switchTab('notifs'));
    $('#tabLicensesBtn').addEventListener('click', () => switchTab('licenses'));
    $('#tabFeedbackBtn').addEventListener('click', () => switchTab('feedback'));
    $('#openBroadcastNotifBtn').addEventListener('click', () => openOfferForLead(''));
    $('#refreshNotifsBtn').addEventListener('click', () => loadNotifications().then(() => showToast('Đã làm mới thông báo')));
    $('#createNotifForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const expRaw = String(fd.get('expires_in_days') || '').trim();
      try {
        await api('/admin/notifications', {
          method: 'POST',
          body: JSON.stringify({
            target_user_id: String(fd.get('target_user_id') || '').trim() || null,
            severity: String(fd.get('severity') || 'offer'),
            title: String(fd.get('title') || '').trim(),
            body: String(fd.get('body') || '').trim(),
            cta_label: String(fd.get('cta_label') || '').trim() || null,
            cta_url: String(fd.get('cta_url') || '').trim() || null,
            dismissible: fd.get('dismissible') === 'on',
            expires_in_days: expRaw ? Number(expRaw) : null,
          }),
        });
        showToast('📣 Đã phát Thông báo / Offer vào tài khoản khách!');
        e.target.elements.title.value = '';
        e.target.elements.body.value = '';
        await loadNotifications();
      } catch (err) {
        showToast('Gửi thông báo thất bại: ' + err.message);
      }
    });
    $('#leadFilterSelect').addEventListener('change', (e) => { state.leadFilter = e.target.value; loadLeads(); });
    let leadSearchTimer;
    $('#leadSearchInput').addEventListener('input', (e) => {
      state.leadQuery = e.target.value;
      clearTimeout(leadSearchTimer);
      leadSearchTimer = setTimeout(() => loadLeads(), 220);
    });
    document.querySelectorAll('[data-quick-filter]').forEach((el) => el.addEventListener('click', () => {
      const next = el.dataset.quickFilter;
      state.leadFilter = state.leadFilter === next ? 'all' : next;
      $('#leadFilterSelect').value = state.leadFilter;
      loadLeads();
    }));
    $('#exportCsvBtn').addEventListener('click', exportCsv);
    $('#upgradeForm').addEventListener('submit', submitUpgrade);
    $('#closeUpgradeBtn').addEventListener('click', () => $('#upgradeDialog').close());
    $('#closeResetCodeBtn').addEventListener('click', () => $('#resetCodeDialog').close());
    $('#copyResetMsgBtn').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText($('#resetCodeTemplate').value);
        showToast('📋 Đã copy tin nhắn mã đặt lại mật khẩu!');
      } catch {
        $('#resetCodeTemplate').select();
        document.execCommand('copy');
        showToast('Đã copy tin nhắn!');
      }
    });
    $('#licSearchInput').addEventListener('input', (e) => { state.licQuery = e.target.value; renderLicenses(); });
    $('#createLicForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await api('/admin/licenses', {
          method: 'POST',
          body: JSON.stringify({
            email: String(fd.get('email') || '').trim(),
            name: String(fd.get('name') || '').trim() || undefined,
            plan: String(fd.get('plan') || 'subscription_1y'),
            days: Number(fd.get('days') || 365),
            max_machines: Number(fd.get('max_machines') || 1),
            notes: String(fd.get('notes') || '').trim() || undefined,
          }),
        });
        navigator.clipboard?.writeText(res.key);
        showToast('Đã tạo & copy key ' + res.key);
        e.target.reset();
        await loadLicenses();
      } catch (err) {
        showToast('Tạo key thất bại: ' + err.message);
      }
    });

    try {
      const saved = localStorage.getItem(SECRET_KEY);
      if (saved) {
        $('#secretInput').value = saved;
        unlockWithSecret(saved, true);
      }
    } catch {}
  </script>
</body>
</html>`;

export function serveAdminDashboard(c: Context) {
  return new Response(ADMIN_DASHBOARD_HTML, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}
