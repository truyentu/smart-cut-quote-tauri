const invoke = window.__TAURI__?.core?.invoke;

const state = {
  config: { server_url: '', has_secret: false },
  activeTab: 'leads',
  leads: [],
  leadsSummary: {},
  leadQuery: '',
  leadFilter: 'all',
  licenses: [],
  query: '',
  filter: 'all',
  feedbackItems: [],
  feedbackSummary: { total: 0, new_count: 0, crash_count: 0, feature_count: 0, bug_count: 0 },
  fbQuery: '',
  fbKind: 'all',
  fbStatus: 'all',
  activeFeedbackId: null,
};

const els = {
  banner: document.querySelector('#connectionBanner'),
  tabLeadsBtn: document.querySelector('#tabLeadsBtn'),
  tabLicensesBtn: document.querySelector('#tabLicensesBtn'),
  tabFeedbackBtn: document.querySelector('#tabFeedbackBtn'),
  leadsAlertBadge: document.querySelector('#leadsAlertBadge'),
  feedbackNewBadge: document.querySelector('#feedbackNewBadge'),
  leadsView: document.querySelector('#leadsView'),
  licensesView: document.querySelector('#licensesView'),
  feedbackView: document.querySelector('#feedbackView'),
  crmStatPending: document.querySelector('#crmStatPending'),
  crmStatHot: document.querySelector('#crmStatHot'),
  crmStatExpiring: document.querySelector('#crmStatExpiring'),
  crmStatPaid: document.querySelector('#crmStatPaid'),
  leadSearchInput: document.querySelector('#leadSearchInput'),
  leadStatusFilter: document.querySelector('#leadStatusFilter'),
  exportLeadsCsvBtn: document.querySelector('#exportLeadsCsvBtn'),
  leadRows: document.querySelector('#leadRows'),
  resetCodeDialog: document.querySelector('#resetCodeDialog'),
  resetCodeWorkshop: document.querySelector('#resetCodeWorkshop'),
  resetCodeValue: document.querySelector('#resetCodeValue'),
  resetCodeMeta: document.querySelector('#resetCodeMeta'),
  resetCodeTemplate: document.querySelector('#resetCodeTemplate'),
  copyResetMsgBtn: document.querySelector('#copyResetMsgBtn'),
  openZaloResetLink: document.querySelector('#openZaloResetLink'),
  closeResetCodeBtn: document.querySelector('#closeResetCodeBtn'),
  createForm: document.querySelector('#createForm'),
  refreshBtn: document.querySelector('#refreshBtn'),
  testConnectionBtn: document.querySelector('#testConnectionBtn'),
  settingsBtn: document.querySelector('#settingsBtn'),
  settingsDialog: document.querySelector('#settingsDialog'),
  settingsForm: document.querySelector('#settingsForm'),
  closeSettingsBtn: document.querySelector('#closeSettingsBtn'),
  editLicenseDialog: document.querySelector('#editLicenseDialog'),
  editLicenseForm: document.querySelector('#editLicenseForm'),
  editDialogKeyTitle: document.querySelector('#editDialogKeyTitle'),
  closeEditDialogBtn: document.querySelector('#closeEditDialogBtn'),
  secretStatus: document.querySelector('#secretStatus'),
  searchInput: document.querySelector('#searchInput'),
  statusFilter: document.querySelector('#statusFilter'),
  rows: document.querySelector('#licenseRows'),
  toast: document.querySelector('#toast'),
  statTotal: document.querySelector('#statTotal'),
  statActive: document.querySelector('#statActive'),
  statExpiring: document.querySelector('#statExpiring'),
  statBlocked: document.querySelector('#statBlocked'),
  fbStatTotal: document.querySelector('#fbStatTotal'),
  fbStatNew: document.querySelector('#fbStatNew'),
  fbStatCrash: document.querySelector('#fbStatCrash'),
  fbStatFeature: document.querySelector('#fbStatFeature'),
  fbSearchInput: document.querySelector('#fbSearchInput'),
  fbKindFilter: document.querySelector('#fbKindFilter'),
  fbStatusFilter: document.querySelector('#fbStatusFilter'),
  feedbackRows: document.querySelector('#feedbackRows'),
  feedbackDetailDialog: document.querySelector('#feedbackDetailDialog'),
  closeFbDetailBtn: document.querySelector('#closeFbDetailBtn'),
  fbDetailEyebrow: document.querySelector('#fbDetailEyebrow'),
  fbDetailTitle: document.querySelector('#fbDetailTitle'),
  fbDetailMeta: document.querySelector('#fbDetailMeta'),
  fbDetailMessage: document.querySelector('#fbDetailMessage'),
  fbDetailAttachments: document.querySelector('#fbDetailAttachments'),
  fbDetailDiagWrap: document.querySelector('#fbDetailDiagWrap'),
  fbDetailDiagnostics: document.querySelector('#fbDetailDiagnostics'),
  fbDetailForm: document.querySelector('#fbDetailForm'),
};

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function formatDate(seconds) {
  if (!seconds) return '-';
  return new Intl.DateTimeFormat('vi-VN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(seconds * 1000),
  );
}

function daysLeft(seconds) {
  return Math.ceil((seconds - nowSeconds()) / 86400);
}

function licenseStatus(item) {
  if (Number(item.revoked) === 1) return { key: 'revoked', label: 'Đã revoke' };
  if (String(item.plan || '').toLowerCase() === 'trial_pending') {
    return { key: 'pending_zalo', label: 'Chờ duyệt Zalo' };
  }
  const expSec = Number(item.expires_at);
  if (expSec <= nowSeconds()) return { key: 'expired', label: 'Hết hạn' };
  const left = daysLeft(expSec);
  if (left <= 14) return { key: 'expiring', label: `Còn ${left} ngày` };
  return { key: 'active', label: 'Hoạt động' };
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('show');
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => els.toast.classList.remove('show'), 3000);
}

function setBanner(kind, message) {
  els.banner.className = `banner ${kind}`;
  els.banner.textContent = message;
}

async function call(command, args = {}) {
  if (!invoke) throw new Error('Tauri API chưa sẵn sàng. Hãy chạy bằng app desktop, không mở file HTML trực tiếp.');
  return invoke(command, args);
}

async function loadConfig() {
  state.config = await call('admin_get_config');
  els.settingsForm.elements.server_url.value = state.config.server_url;
  els.secretStatus.textContent = state.config.has_secret
    ? 'Đã có ADMIN_SECRET được lưu bằng Windows DPAPI. Để trống nếu không muốn đổi.'
    : 'Chưa có ADMIN_SECRET. Nhập secret từ license-server/.dev.vars lần đầu.';
  if (!state.config.has_secret) {
    setBanner('bad', 'Chưa cấu hình ADMIN_SECRET. Bấm Cài đặt để nhập secret.');
    els.settingsDialog.showModal();
  }
}

async function saveConfig(event) {
  event.preventDefault();
  const form = new FormData(els.settingsForm);
  try {
    state.config = await call('admin_save_config', {
      input: {
        server_url: String(form.get('server_url') || ''),
        admin_secret: String(form.get('admin_secret') || ''),
      },
    });
    els.settingsForm.elements.admin_secret.value = '';
    els.settingsDialog.close();
    showToast('Đã lưu cấu hình');
    await loadConfig();
    await testConnection();
    await Promise.all([loadLeads(), loadLicenses(), loadFeedback()]);
  } catch (err) {
    showToast(`Lưu cấu hình thất bại: ${err}`);
  }
}

async function testConnection() {
  setBanner('neutral', 'Đang kiểm tra license server...');
  try {
    const data = await call('admin_health');
    setBanner(data.ok ? 'ok' : 'bad', data.ok ? 'License server đang hoạt động.' : 'Server trả response không hợp lệ.');
  } catch (err) {
    setBanner('bad', `Không kết nối được server: ${err}`);
  }
}

async function loadLicenses() {
  els.refreshBtn.disabled = true;
  try {
    const data = await call('admin_list_licenses');
    state.licenses = Array.isArray(data.items) ? data.items : [];
    render();
  } catch (err) {
    els.rows.innerHTML = `<tr><td colspan="7" class="empty">Không tải được license: ${escapeHtml(err)}</td></tr>`;
    showToast(`Lỗi tải danh sách: ${err}`);
  } finally {
    els.refreshBtn.disabled = false;
  }
}

function updateStats() {
  const stats = state.licenses.reduce(
    (acc, item) => {
      const status = licenseStatus(item).key;
      acc.total += 1;
      if (status === 'active') acc.active += 1;
      if (status === 'expiring') acc.expiring += 1;
      if (status === 'expired' || status === 'revoked') acc.blocked += 1;
      return acc;
    },
    { total: 0, active: 0, expiring: 0, blocked: 0 },
  );
  els.statTotal.textContent = stats.total;
  els.statActive.textContent = stats.active;
  els.statExpiring.textContent = stats.expiring;
  els.statBlocked.textContent = stats.blocked;
}

function filteredLicenses() {
  const q = state.query.trim().toLowerCase();
  return state.licenses.filter((item) => {
    const status = licenseStatus(item).key;
    const haystack = [item.key, item.customer_email, item.customer_name, item.plan, item.notes]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return (state.filter === 'all' || state.filter === status) && (!q || haystack.includes(q));
  });
}

function render() {
  updateStats();
  const rows = filteredLicenses();
  if (!rows.length) {
    els.rows.innerHTML = '<tr><td colspan="7" class="empty">Không có license phù hợp.</td></tr>';
    return;
  }
  els.rows.innerHTML = rows.map(renderRow).join('');
  document.querySelectorAll('[data-copy-key]').forEach((btn) => btn.addEventListener('click', () => copyKey(btn.dataset.copyKey)));
  document
    .querySelectorAll('[data-edit-key]')
    .forEach((btn) => btn.addEventListener('click', () => openEditLicense(btn.dataset.editKey)));
  document
    .querySelectorAll('[data-revoke-key]')
    .forEach((btn) => btn.addEventListener('click', () => revokeKey(btn.dataset.revokeKey)));
}

function renderRow(item) {
  const status = licenseStatus(item);
  const left = daysLeft(Number(item.expires_at));
  const disabled = status.key === 'revoked' ? 'disabled' : '';
  const customer = `${escapeHtml(item.customer_name || '-')}<br><span class="muted">${escapeHtml(item.customer_email || '-')}</span>`;
  const note = item.notes ? `<br><span class="muted">${escapeHtml(item.notes)}</span>` : '';
  const expirySub =
    status.key === 'pending_zalo'
      ? 'chờ kích hoạt'
      : left >= 0
        ? `còn ${left} ngày`
        : `quá hạn ${Math.abs(left)} ngày`;
  return `
    <tr>
      <td><span class="status ${status.key}">${status.label}</span></td>
      <td><span class="key">${escapeHtml(item.key)}</span>${note}</td>
      <td>${customer}</td>
      <td>${escapeHtml(item.plan || '-')}</td>
      <td>${formatDate(Number(item.expires_at))}<br><span class="muted">${expirySub}</span></td>
      <td>${Number(item.max_machines || 0)}</td>
      <td>
        <div class="actions">
          <button class="ghost" data-copy-key="${escapeAttr(item.key)}">Copy</button>
          <button class="ghost" data-edit-key="${escapeAttr(item.key)}">Gia hạn / Sửa</button>
          <button class="danger" data-revoke-key="${escapeAttr(item.key)}" ${disabled}>Revoke</button>
        </div>
      </td>
    </tr>
  `;
}

function openEditLicense(key) {
  const item = state.licenses.find((i) => i.key === key);
  if (!item || !els.editLicenseDialog || !els.editLicenseForm) return;
  els.editLicenseForm.dataset.mode = 'edit';
  els.editDialogKeyTitle.textContent = key;
  els.editLicenseForm.elements.key.value = key;
  els.editLicenseForm.elements.plan.value = item.plan || 'subscription_1y';
  els.editLicenseForm.elements.days.value = '';
  els.editLicenseForm.elements.max_machines.value = String(item.max_machines || 1);
  els.editLicenseForm.elements.revoked.value = Number(item.revoked) === 1 ? '1' : '0';
  els.editLicenseForm.elements.notes.value = item.notes || '';
  els.editLicenseForm.elements.notes.placeholder = '';
  els.editLicenseDialog.showModal();
}

function openUpgradeLead(userId) {
  const lead = state.leads.find((i) => i.user_id === userId);
  if (!lead || !els.editLicenseDialog || !els.editLicenseForm) return;
  els.editLicenseForm.dataset.mode = 'upgrade';
  els.editDialogKeyTitle.textContent = `${lead.company_name || ''} (${lead.license_key})`;
  els.editLicenseForm.elements.key.value = lead.license_key;
  els.editLicenseForm.elements.plan.value = 'subscription_1y';
  els.editLicenseForm.elements.days.value = '365';
  els.editLicenseForm.elements.max_machines.value = String(lead.license_max_machines || 1);
  els.editLicenseForm.elements.revoked.value = '0';
  els.editLicenseForm.elements.notes.value = '';
  els.editLicenseForm.elements.notes.placeholder =
    'Để trống nếu giữ nguyên ghi chú gốc của license (SĐT/Zalo)...';
  els.editLicenseDialog.showModal();
}

async function openZaloExternal(url) {
  if (!url) return;
  try {
    await call('admin_open_zalo_url', { url });
  } catch (err) {
    window.open(url, '_blank', 'noopener,noreferrer');
    showToast(`Mở Zalo: ${err}`);
  }
}

async function saveEditLicense(event) {
  event.preventDefault();
  const form = new FormData(els.editLicenseForm);
  const key = String(form.get('key') || '').trim();
  if (!key) return;
  const mode = els.editLicenseForm.dataset.mode || 'edit';
  const daysRaw = String(form.get('days') || '').trim();
  const notesTrimmed = String(form.get('notes') || '').trim();
  const input = {
    key,
    plan: String(form.get('plan') || 'subscription_1y').trim(),
    days: daysRaw ? Number(daysRaw) : null,
    max_machines: Number(form.get('max_machines') || 1),
    revoked: String(form.get('revoked')) === '1',
    // Preserve existing license notes (phone/Zalo provenance) when upgrading a CRM lead without typing a new note
    notes: mode === 'upgrade' && !notesTrimmed ? null : notesTrimmed,
  };
  try {
    await call('admin_update_license', { input });
    els.editLicenseDialog.close();
    showToast(`Đã cập nhật ${key}`);
    await Promise.all([loadLicenses(), loadLeads()]);
  } catch (err) {
    showToast(`Cập nhật thất bại: ${err}`);
  }
}

async function copyKey(key) {
  try {
    await navigator.clipboard.writeText(key);
    showToast(`Đã copy ${key}`);
  } catch {
    window.prompt('Copy license key:', key);
  }
}

async function revokeKey(key) {
  if (!window.confirm(`Revoke license ${key}? User sẽ không verify được nữa.`)) return;
  try {
    await call('admin_revoke_license', { key });
    showToast(`Đã revoke ${key}`);
    await Promise.all([loadLicenses(), loadLeads()]);
  } catch (err) {
    showToast(`Revoke thất bại: ${err}`);
  }
}

async function createLicense(event) {
  event.preventDefault();
  const form = new FormData(els.createForm);
  const input = {
    email: String(form.get('email') || '').trim(),
    name: String(form.get('name') || '').trim() || null,
    plan: String(form.get('plan') || 'monthly'),
    days: Number(form.get('days') || 30),
    max_machines: Number(form.get('max_machines') || 1),
    notes: String(form.get('notes') || '').trim() || null,
  };
  const submit = els.createForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    const data = await call('admin_create_license', { input });
    showToast(`Đã tạo key ${data.key}`);
    await copyKey(data.key);
    els.createForm.reset();
    els.createForm.elements.days.value = '30';
    els.createForm.elements.max_machines.value = '1';
    await loadLicenses();
  } catch (err) {
    showToast(`Tạo key thất bại: ${err}`);
  } finally {
    submit.disabled = false;
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, '&#096;');
}

function formatDateTime(seconds) {
  if (!seconds) return '-';
  return new Intl.DateTimeFormat('vi-VN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(seconds * 1000));
}

function kindMeta(kind) {
  switch (kind) {
    case 'crash':
      return { cls: 'crash', label: '🚨 Auto Crash' };
    case 'bug':
      return { cls: 'bug', label: '🐛 Báo lỗi' };
    case 'feature':
      return { cls: 'feature', label: '💡 Tính năng mới' };
    default:
      return { cls: 'feedback', label: '💬 Góp ý' };
  }
}

function feedbackStatusMeta(status) {
  if (status === 'resolved') return { cls: 'active', label: 'Đã xong' };
  if (status === 'in_progress') return { cls: 'expiring', label: 'Đang xử lý' };
  return { cls: 'revoked', label: 'Mới' };
}

function leadStatusMeta(status) {
  switch (status) {
    case 'pending_zalo':
      return { cls: 'pending_zalo', label: '⏳ Chờ duyệt Zalo' };
    case 'hot_lead':
      return { cls: 'hot_lead', label: '🔥 HOT LEAD' };
    case 'trial_active':
      return { cls: 'trial_active', label: '🟢 Đang Trial' };
    case 'contacted':
      return { cls: 'contacted', label: '📞 Đã liên hệ' };
    case 'paid':
      return { cls: 'paid', label: '⭐ Đã trả phí' };
    case 'expired':
      return { cls: 'expired', label: '⛔ Hết hạn' };
    default:
      return { cls: 'trial_active', label: status || '-' };
  }
}

function switchTab(tab) {
  state.activeTab = tab;
  const isLeads = tab === 'leads';
  const isLic = tab === 'licenses';
  const isFb = tab === 'feedback';
  els.tabLeadsBtn?.classList.toggle('active', isLeads);
  els.tabLicensesBtn.classList.toggle('active', isLic);
  els.tabFeedbackBtn.classList.toggle('active', isFb);
  els.leadsView?.classList.toggle('hidden', !isLeads);
  els.licensesView.classList.toggle('hidden', !isLic);
  els.feedbackView.classList.toggle('hidden', !isFb);
  if (isLeads) {
    void loadLeads();
  } else if (isFb) {
    void loadFeedback();
  }
}

async function loadLeads() {
  if (!els.leadRows) return;
  try {
    const data = await call('admin_list_saas_leads', {
      filter: state.leadFilter === 'all' ? null : state.leadFilter,
      q: state.leadQuery.trim() || null,
    });
    state.leads = Array.isArray(data.items) ? data.items : [];
    state.leadsSummary = data.summary || {};
    renderLeads();
  } catch (err) {
    els.leadRows.innerHTML = `<tr><td colspan="8" class="empty">Không tải được CRM Leads: ${escapeHtml(err)}</td></tr>`;
  }
}

function renderLeads() {
  const s = state.leadsSummary;
  if (els.crmStatPending) els.crmStatPending.textContent = String(s.pending_zalo || 0);
  if (els.crmStatHot) els.crmStatHot.textContent = String(s.hot_lead || 0);
  if (els.crmStatExpiring) els.crmStatExpiring.textContent = String(s.expiring_soon || 0);
  if (els.crmStatPaid) els.crmStatPaid.textContent = String(s.paid || 0);
  const urgent = Number(s.pending_zalo || 0) + Number(s.hot_lead || 0);
  if (els.leadsAlertBadge) {
    els.leadsAlertBadge.textContent = String(urgent);
    els.leadsAlertBadge.classList.toggle('hidden', urgent <= 0);
  }

  if (!state.leads.length) {
    els.leadRows.innerHTML = '<tr><td colspan="8" class="empty">Không có khách dùng thử phù hợp.</td></tr>';
    return;
  }

  const statusSelectHtml = (item) => {
    const opts = ['pending_zalo', 'trial_active', 'hot_lead', 'contacted', 'paid', 'expired']
      .map(
        (v) =>
          `<option value="${v}"${item.lead_status === v ? ' selected' : ''}>${escapeHtml(leadStatusMeta(v).label)}</option>`,
      )
      .join('');
    return `<select class="lead-status-select" data-lead-status="${escapeAttr(item.user_id)}">${opts}</select>`;
  };

  els.leadRows.innerHTML = state.leads
    .map((item) => {
      const sm = leadStatusMeta(item.effective_status);
      const daysHtml = item.license_revoked
        ? '<span class="status revoked">Đã thu hồi</span>'
        : item.license_status === 'PendingZalo'
          ? '<span class="muted">Chờ duyệt Zalo</span>'
          : `<strong>${item.days_left} ngày</strong>${item.is_expiring_soon ? ' <span class="status hot_lead">Sắp hết</span>' : ''}`;
      const hitQ = !item.unlimited && item.today_quotes_used >= item.today_quotes_limit;
      const hitM = !item.unlimited && item.today_minicad_used >= item.today_minicad_limit;
      const todayHtml = item.unlimited
        ? `<span class="status paid">Không giới hạn</span><br><span class="muted">Nay: ${item.today_quotes_used} BG • ${item.today_minicad_used} CAD</span>`
        : `<span class="${hitQ ? 'usage-hit' : ''}">Báo giá ${item.today_quotes_used}/${item.today_quotes_limit}</span><br><span class="${hitM ? 'usage-hit' : ''}">MiniCAD ${item.today_minicad_used}/${item.today_minicad_limit}</span>`;
      const approveBtn =
        !item.is_verified && !item.license_revoked
          ? `<button type="button" class="ok" data-approve-lead="${escapeAttr(item.user_id)}">✅ Duyệt Trial 30 ngày</button>`
          : '';
      const zaloBtn = item.zalo_url
        ? `<button type="button" class="btn-link" data-open-zalo="${escapeAttr(item.zalo_url)}">💬 Mở Zalo</button>`
        : '';
      return `
        <tr>
          <td>
            <strong>${escapeHtml(item.company_name)}</strong>
            ${item.email ? `<br><span class="muted">${escapeHtml(item.email)}</span>` : ''}
            <br><span class="muted">ĐK: ${formatDateTime(item.created_at)}</span>
          </td>
          <td>
            <strong>${escapeHtml(item.phone_display || '-')}</strong>
            ${item.zalo_verify_code ? `<br><span class="key">${escapeHtml(item.zalo_verify_code)}</span>` : ''}
          </td>
          <td><span class="status ${sm.cls}">${sm.label}</span><br>${statusSelectHtml(item)}</td>
          <td>${daysHtml}<br><span class="muted">${escapeHtml(item.license_plan)}</span></td>
          <td>${todayHtml}</td>
          <td><strong>${item.total_quotes_created}</strong> báo giá<br><strong>${item.total_minicad_opens}</strong> MiniCAD</td>
          <td><textarea class="lead-note" rows="3" data-lead-note="${escapeAttr(item.user_id)}" placeholder="Ghi chú sale...">${escapeHtml(item.sales_notes)}</textarea></td>
          <td>
            <div class="actions">
              ${approveBtn}
              ${zaloBtn}
              <button type="button" class="purple" data-upgrade-lead="${escapeAttr(item.user_id)}">⭐ Nâng cấp Trả phí</button>
              <button type="button" class="ghost" data-reset-lead="${escapeAttr(item.user_id)}">🔑 Mã đặt lại MK</button>
              <button type="button" data-save-lead="${escapeAttr(item.user_id)}">💾 Lưu ghi chú</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  document.querySelectorAll('[data-approve-lead]').forEach((btn) =>
    btn.addEventListener('click', () => approveLead(btn.dataset.approveLead)),
  );
  document.querySelectorAll('[data-open-zalo]').forEach((btn) =>
    btn.addEventListener('click', () => openZaloExternal(btn.dataset.openZalo)),
  );
  document.querySelectorAll('[data-upgrade-lead]').forEach((btn) =>
    btn.addEventListener('click', () => openUpgradeLead(btn.dataset.upgradeLead)),
  );
  document.querySelectorAll('[data-reset-lead]').forEach((btn) =>
    btn.addEventListener('click', () => resetLeadPassword(btn.dataset.resetLead)),
  );
  document.querySelectorAll('[data-save-lead]').forEach((btn) =>
    btn.addEventListener('click', () => saveLeadNote(btn.dataset.saveLead)),
  );
}

async function approveLead(userId) {
  try {
    const res = await call('admin_approve_saas_trial', { userId });
    showToast(res.already_verified ? 'Xưởng này đã được duyệt trước đó.' : '✅ Đã duyệt Trial 30 ngày!');
    await Promise.all([loadLeads(), loadLicenses()]);
  } catch (err) {
    showToast(`Duyệt thất bại: ${err}`);
  }
}

async function saveLeadNote(userId) {
  const st = document.querySelector(`[data-lead-status="${CSS.escape(userId)}"]`);
  const nt = document.querySelector(`[data-lead-note="${CSS.escape(userId)}"]`);
  try {
    await call('admin_update_saas_lead', {
      input: {
        user_id: userId,
        lead_status: st ? st.value : null,
        sales_notes: nt ? nt.value : '',
      },
    });
    showToast('💾 Đã lưu ghi chú & trạng thái CRM');
    await loadLeads();
  } catch (err) {
    showToast(`Lưu ghi chú thất bại: ${err}`);
  }
}

async function resetLeadPassword(userId) {
  try {
    const res = await call('admin_reset_saas_password_code', { userId });
    els.resetCodeWorkshop.textContent = `${res.company_name || ''} ${res.phone_display ? `— ${res.phone_display}` : ''}`;
    els.resetCodeValue.textContent = res.reset_code;
    els.resetCodeMeta.textContent = `Hiệu lực 15 phút (hết hạn lúc ${formatDateTime(res.expires_at)}) • Dùng đúng 1 lần.`;
    els.resetCodeTemplate.value = res.zalo_template || res.reset_code;
    const zaloUrl =
      res.zalo_url ||
      (res.phone_display
        ? `https://zalo.me/${encodeURIComponent(String(res.phone_display).replace(/\D+/g, ''))}`
        : '');
    if (zaloUrl && /^https:\/\/zalo\.me\/\d{9,15}$/.test(zaloUrl)) {
      els.openZaloResetLink.href = zaloUrl;
      els.openZaloResetLink.dataset.zaloUrl = zaloUrl;
      els.openZaloResetLink.classList.remove('hidden');
    } else {
      els.openZaloResetLink.dataset.zaloUrl = '';
      els.openZaloResetLink.classList.add('hidden');
    }
    els.resetCodeDialog.showModal();
  } catch (err) {
    showToast(`Cấp mã đặt lại MK thất bại: ${err}`);
  }
}

async function exportLeadsCsv() {
  try {
    const csvText = await call('admin_export_saas_leads_csv', {
      filter: state.leadFilter === 'all' ? null : state.leadFilter,
      q: state.leadQuery.trim() || null,
    });
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'smartcut-crm-leads.csv';
    a.className = 'hidden';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    showToast('📥 Đã xuất Excel CSV (UTF-8 BOM)');
  } catch (err) {
    showToast(`Xuất CSV thất bại: ${err}`);
  }
}

async function loadFeedback() {
  try {
    const data = await call('admin_list_feedback', { kind: null, status: null });
    state.feedbackItems = Array.isArray(data.items) ? data.items : [];
    state.feedbackSummary = data.summary || { total: 0, new_count: 0, crash_count: 0, feature_count: 0, bug_count: 0 };
    renderFeedback();
  } catch (err) {
    els.feedbackRows.innerHTML = `<tr><td colspan="7" class="empty">Không tải được feedback: ${escapeHtml(err)}</td></tr>`;
  }
}

function renderFeedback() {
  const s = state.feedbackSummary;
  els.fbStatTotal.textContent = s.total || 0;
  els.fbStatNew.textContent = s.new_count || 0;
  els.fbStatCrash.textContent = s.crash_count || 0;
  els.fbStatFeature.textContent = s.feature_count || 0;
  els.feedbackNewBadge.textContent = String(s.new_count || 0);
  els.feedbackNewBadge.classList.toggle('hidden', !(s.new_count > 0));

  const q = state.fbQuery.trim().toLowerCase();
  const rows = state.feedbackItems.filter((item) => {
    if (state.fbKind !== 'all' && item.kind !== state.fbKind) return false;
    if (state.fbStatus !== 'all' && item.status !== state.fbStatus) return false;
    if (!q) return true;
    const hay = [item.id, item.title, item.message, item.customer_name, item.customer_email, item.license_key, item.contact, item.route]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });

  if (!rows.length) {
    els.feedbackRows.innerHTML = '<tr><td colspan="7" class="empty">Không có báo cáo phù hợp.</td></tr>';
    return;
  }

  els.feedbackRows.innerHTML = rows
    .map((item) => {
      const km = kindMeta(item.kind);
      const sm = feedbackStatusMeta(item.status);
      const occ = Number(item.occurrences || 1) > 1 ? ` <span class="muted">(×${item.occurrences})</span>` : '';
      const att = [item.has_screenshot ? '📸' : '', item.has_dxf ? '📐' : ''].filter(Boolean).join(' ');
      const customer = item.customer_name || item.license_key || 'Trial / Ẩn danh';
      const subContact = item.contact || item.customer_email || '';
      return `
        <tr>
          <td><span class="kind-pill ${km.cls}">${km.label}</span></td>
          <td><span class="status ${sm.cls}">${sm.label}</span></td>
          <td>
            <strong>${escapeHtml(item.title || '-')}</strong>${occ} ${att}
            <br><span class="muted">${escapeHtml((item.message || '').slice(0, 110))}</span>
          </td>
          <td>${escapeHtml(customer)}${subContact ? `<br><span class="muted">${escapeHtml(subContact)}</span>` : ''}</td>
          <td>${escapeHtml(item.app_version ? `v${item.app_version}` : '-')}<br><span class="muted">${escapeHtml(item.route || '-')}</span></td>
          <td>${formatDateTime(Number(item.updated_at || item.created_at))}</td>
          <td><button class="ghost" data-fb-open="${escapeAttr(item.id)}">Chi tiết</button></td>
        </tr>
      `;
    })
    .join('');

  document.querySelectorAll('[data-fb-open]').forEach((btn) =>
    btn.addEventListener('click', () => openFeedbackDetail(btn.dataset.fbOpen)),
  );
}

async function openFeedbackDetail(id) {
  try {
    const data = await call('admin_get_feedback', { id });
    const item = data.item;
    if (!item) return;
    state.activeFeedbackId = item.id;
    const km = kindMeta(item.kind);
    els.fbDetailEyebrow.textContent = `${km.label} · ${item.id}`;
    els.fbDetailTitle.textContent = item.title || '(Không tiêu đề)';

    const metaParts = [
      `Khách: ${item.customer_name || item.license_key || 'Trial'}`,
      item.customer_email ? `Email: ${item.customer_email}` : '',
      item.contact ? `Liên hệ: ${item.contact}` : '',
      item.app_version ? `Phiên bản: v${item.app_version}` : '',
      item.route ? `Trang: ${item.route}` : '',
      item.os_info ? `OS: ${item.os_info}` : '',
      Number(item.occurrences || 1) > 1 ? `Lặp lại: ${item.occurrences} lần` : '',
      `Telegram: ${item.telegram_sent ? 'Đã gửi' : 'Chưa cấu hình / Chờ'}`,
    ].filter(Boolean);
    els.fbDetailMeta.innerHTML = metaParts.map((m) => `<span>${escapeHtml(m)}</span>`).join('');
    els.fbDetailMessage.textContent = item.message || '';

    els.fbDetailAttachments.innerHTML = '';
    if (
      typeof item.screenshot_data === 'string' &&
      /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(item.screenshot_data.trim())
    ) {
      const img = document.createElement('img');
      img.src = item.screenshot_data.trim();
      img.alt = 'Ảnh chụp màn hình đính kèm';
      els.fbDetailAttachments.appendChild(img);
    }

    const sanitizeDxfDownloadName = (raw, fallbackId = 'attached') => {
      const safeFallback = `${String(fallbackId || 'attached').replace(/[^A-Za-z0-9_-]+/g, '_')}.dxf`;
      if (typeof raw !== 'string') return safeFallback;
      const basename = raw.trim().split(/[/\\]/).pop() || '';
      if (!basename) return safeFallback;
      const ascii = basename
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, (m) => (m === 'Đ' ? 'D' : 'd'));
      const withoutDxf = ascii.replace(/\.dxf$/i, '');
      let stem = withoutDxf
        .replace(/[^A-Za-z0-9_-]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^[._-]+|[._-]+$/g, '');
      if (!stem) return safeFallback;
      if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(_|$)/i.test(stem)) {
        stem = `part_${stem}`;
      }
      return `${stem.slice(0, 76)}.dxf`;
    };

    if (item.dxf_content) {
      const safeDxfName = sanitizeDxfDownloadName(item.dxf_name, item.id);
      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'ghost';
      dlBtn.textContent = `📐 Tải file DXF đính kèm (${safeDxfName})`;
      dlBtn.addEventListener('click', () => {
        const blob = new Blob([item.dxf_content], { type: 'application/dxf' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = safeDxfName;
        a.className = 'hidden';
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      });
      els.fbDetailAttachments.appendChild(dlBtn);
    }

    if (item.diagnostics_json) {
      let pretty = item.diagnostics_json;
      try {
        pretty = JSON.stringify(JSON.parse(item.diagnostics_json), null, 2);
      } catch {
        // raw string fallback
      }
      els.fbDetailDiagnostics.textContent = pretty;
      els.fbDetailDiagWrap.classList.remove('hidden');
    } else {
      els.fbDetailDiagWrap.classList.add('hidden');
    }

    els.fbDetailForm.elements.status.value = item.status || 'new';
    els.fbDetailForm.elements.admin_note.value = item.admin_note || '';
    els.feedbackDetailDialog.showModal();
  } catch (err) {
    showToast(`Không mở được chi tiết: ${err}`);
  }
}

async function saveFeedbackDetail(event) {
  event.preventDefault();
  if (!state.activeFeedbackId) return;
  const form = new FormData(els.fbDetailForm);
  try {
    await call('admin_update_feedback', {
      input: {
        id: state.activeFeedbackId,
        status: String(form.get('status') || 'new'),
        admin_note: String(form.get('admin_note') || '').trim(),
      },
    });
    els.feedbackDetailDialog.close();
    showToast('Đã cập nhật trạng thái báo cáo');
    await loadFeedback();
  } catch (err) {
    showToast(`Cập nhật thất bại: ${err}`);
  }
}

els.createForm.addEventListener('submit', createLicense);
els.editLicenseForm?.addEventListener('submit', saveEditLicense);
els.closeEditDialogBtn?.addEventListener('click', () => els.editLicenseDialog.close());
els.settingsForm.addEventListener('submit', saveConfig);
els.settingsBtn.addEventListener('click', () => els.settingsDialog.showModal());
els.closeSettingsBtn.addEventListener('click', () => els.settingsDialog.close());
els.refreshBtn.addEventListener('click', async () => {
  await Promise.all([loadLeads(), loadLicenses(), loadFeedback()]);
});
els.testConnectionBtn.addEventListener('click', testConnection);
els.tabLeadsBtn?.addEventListener('click', () => switchTab('leads'));
els.tabLicensesBtn.addEventListener('click', () => switchTab('licenses'));
els.tabFeedbackBtn.addEventListener('click', () => switchTab('feedback'));
els.closeResetCodeBtn?.addEventListener('click', () => els.resetCodeDialog.close());
els.openZaloResetLink?.addEventListener('click', (event) => {
  const url = els.openZaloResetLink?.dataset?.zaloUrl || els.openZaloResetLink?.href;
  if (url && /^https:\/\/zalo\.me\/\d{9,15}$/.test(url)) {
    event.preventDefault();
    void openZaloExternal(url);
  }
});
els.copyResetMsgBtn?.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(els.resetCodeTemplate.value);
    showToast('📋 Đã copy tin nhắn gửi Zalo');
  } catch {
    els.resetCodeTemplate.select();
    document.execCommand('copy');
  }
});
els.leadStatusFilter?.addEventListener('change', (e) => {
  state.leadFilter = e.target.value;
  void loadLeads();
});
let leadSearchTimer;
els.leadSearchInput?.addEventListener('input', (e) => {
  state.leadQuery = e.target.value;
  window.clearTimeout(leadSearchTimer);
  leadSearchTimer = window.setTimeout(() => void loadLeads(), 220);
});
document.querySelectorAll('[data-crm-quick]').forEach((card) =>
  card.addEventListener('click', () => {
    const next = card.dataset.crmQuick;
    state.leadFilter = state.leadFilter === next ? 'all' : next;
    if (els.leadStatusFilter) els.leadStatusFilter.value = state.leadFilter;
    void loadLeads();
  }),
);
els.exportLeadsCsvBtn?.addEventListener('click', exportLeadsCsv);
els.closeFbDetailBtn.addEventListener('click', () => els.feedbackDetailDialog.close());
els.fbDetailForm.addEventListener('submit', saveFeedbackDetail);
els.fbSearchInput.addEventListener('input', (event) => {
  state.fbQuery = event.target.value;
  renderFeedback();
});
els.fbKindFilter.addEventListener('change', (event) => {
  state.fbKind = event.target.value;
  renderFeedback();
});
els.fbStatusFilter.addEventListener('change', (event) => {
  state.fbStatus = event.target.value;
  renderFeedback();
});
els.searchInput.addEventListener('input', (event) => {
  state.query = event.target.value;
  render();
});
els.statusFilter.addEventListener('change', (event) => {
  state.filter = event.target.value;
  render();
});

try {
  await loadConfig();
  await testConnection();
  await Promise.all([loadLeads(), loadLicenses(), loadFeedback()]);
} catch (err) {
  setBanner('bad', `Lỗi khởi động: ${err}`);
}
