const state = {
  activeTab: 'leads',
  leads: [],
  leadsSummary: {},
  leadQuery: '',
  leadFilter: 'all',
  licenses: [],
  query: '',
  filter: 'all',
};

const els = {
  banner: document.querySelector('#connectionBanner'),
  tabLeadsBtn: document.querySelector('#tabLeadsBtn'),
  tabLicensesBtn: document.querySelector('#tabLicensesBtn'),
  leadsAlertBadge: document.querySelector('#leadsAlertBadge'),
  leadsView: document.querySelector('#leadsView'),
  licensesView: document.querySelector('#licensesView'),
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
  searchInput: document.querySelector('#searchInput'),
  statusFilter: document.querySelector('#statusFilter'),
  rows: document.querySelector('#licenseRows'),
  toast: document.querySelector('#toast'),
  statTotal: document.querySelector('#statTotal'),
  statActive: document.querySelector('#statActive'),
  statExpiring: document.querySelector('#statExpiring'),
  statBlocked: document.querySelector('#statBlocked'),
  editLicenseDialog: document.querySelector('#editLicenseDialog'),
  editLicenseForm: document.querySelector('#editLicenseForm'),
  editDialogKeyTitle: document.querySelector('#editDialogKeyTitle'),
  closeEditDialogBtn: document.querySelector('#closeEditDialogBtn'),
};

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function formatDate(seconds) {
  if (!seconds) return '-';
  return new Intl.DateTimeFormat('vi-VN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(seconds * 1000));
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
  showToast.timer = window.setTimeout(() => els.toast.classList.remove('show'), 2800);
}

function setBanner(kind, message) {
  els.banner.className = `banner ${kind}`;
  els.banner.textContent = message;
}

async function requestJson(path, options = {}) {
  const { headers: customHeaders, ...restOptions } = options;
  const res = await fetch(path, {
    ...restOptions,
    headers: {
      'content-type': 'application/json',
      'x-requested-with': 'SmartCutAdmin',
      ...(customHeaders || {}),
    },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

async function testConnection() {
  setBanner('neutral', 'Đang kiểm tra Cloudflare Worker...');
  try {
    const data = await requestJson('/api/health');
    setBanner(data.ok ? 'ok' : 'bad', data.ok ? 'Cloudflare Worker đang hoạt động.' : 'Worker trả response không hợp lệ.');
  } catch (err) {
    setBanner('bad', `Không kết nối được Worker: ${err.message}`);
  }
}

async function loadLicenses() {
  els.refreshBtn.disabled = true;
  try {
    const data = await requestJson('/api/licenses');
    state.licenses = Array.isArray(data.items) ? data.items : [];
    render();
  } catch (err) {
    els.rows.innerHTML = `<tr><td colspan="7" class="empty">Không tải được license: ${escapeHtml(err.message)}</td></tr>`;
    showToast(`Lỗi tải danh sách: ${err.message}`);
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
    const haystack = [
      item.key,
      item.customer_email,
      item.customer_name,
      item.plan,
      item.notes,
    ]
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
  document.querySelectorAll('[data-copy-key]').forEach((btn) => {
    btn.addEventListener('click', () => copyKey(btn.dataset.copyKey));
  });
  document.querySelectorAll('[data-edit-key]').forEach((btn) => {
    btn.addEventListener('click', () => openEditLicense(btn.dataset.editKey));
  });
  document.querySelectorAll('[data-revoke-key]').forEach((btn) => {
    btn.addEventListener('click', () => revokeKey(btn.dataset.revokeKey));
  });
}

function renderRow(item) {
  const status = licenseStatus(item);
  const left = daysLeft(Number(item.expires_at));
  const disabled = status.key === 'revoked' ? 'disabled' : '';
  const customer = `${escapeHtml(item.customer_name || '-') }<br><span class="muted">${escapeHtml(item.customer_email || '-')}</span>`;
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

async function saveEditLicense(event) {
  event.preventDefault();
  const form = new FormData(els.editLicenseForm);
  const key = String(form.get('key') || '').trim();
  if (!key) return;
  const mode = els.editLicenseForm.dataset.mode || 'edit';
  const daysRaw = String(form.get('days') || '').trim();
  const notesTrimmed = String(form.get('notes') || '').trim();
  const payload = {
    plan: String(form.get('plan') || 'subscription_1y').trim(),
    max_machines: Number(form.get('max_machines') || 1),
    revoked: String(form.get('revoked')) === '1',
    // Preserve existing license notes (phone/Zalo provenance) when upgrading a CRM lead without typing a new note
    ...(mode === 'upgrade' && !notesTrimmed ? {} : { notes: notesTrimmed }),
    ...(daysRaw ? { days: Number(daysRaw) } : {}),
  };
  try {
    await requestJson(`/api/licenses/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    els.editLicenseDialog.close();
    showToast(`Đã cập nhật ${key}`);
    await Promise.all([loadLicenses(), loadLeads()]);
  } catch (err) {
    showToast(`Cập nhật thất bại: ${err.message}`);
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
  const ok = window.confirm(`Revoke license ${key}? User sẽ không verify được nữa.`);
  if (!ok) return;
  try {
    await requestJson(`/api/licenses/${encodeURIComponent(key)}/revoke`, { method: 'POST' });
    showToast(`Đã revoke ${key}`);
    await Promise.all([loadLicenses(), loadLeads()]);
  } catch (err) {
    showToast(`Revoke thất bại: ${err.message}`);
  }
}

async function createLicense(event) {
  event.preventDefault();
  const form = new FormData(els.createForm);
  const payload = {
    email: String(form.get('email') || '').trim(),
    name: String(form.get('name') || '').trim() || undefined,
    plan: String(form.get('plan') || 'monthly'),
    days: Number(form.get('days') || 30),
    max_machines: Number(form.get('max_machines') || 1),
    notes: String(form.get('notes') || '').trim() || undefined,
  };

  const submit = els.createForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    const data = await requestJson('/api/licenses', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    showToast(`Đã tạo key ${data.key}`);
    await copyKey(data.key);
    els.createForm.reset();
    els.createForm.querySelector('[name="days"]').value = '30';
    els.createForm.querySelector('[name="max_machines"]').value = '1';
    await loadLicenses();
  } catch (err) {
    showToast(`Tạo key thất bại: ${err.message}`);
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
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(seconds * 1000));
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
  els.tabLeadsBtn?.classList.toggle('active', isLeads);
  els.tabLicensesBtn?.classList.toggle('active', !isLeads);
  els.leadsView?.classList.toggle('hidden', !isLeads);
  els.licensesView?.classList.toggle('hidden', isLeads);
}

async function loadLeads() {
  if (!els.leadRows) return;
  try {
    const params = new URLSearchParams();
    if (state.leadFilter && state.leadFilter !== 'all') params.set('filter', state.leadFilter);
    if (state.leadQuery.trim()) params.set('q', state.leadQuery.trim());
    const qs = params.toString() ? `?${params.toString()}` : '';
    const data = await requestJson(`/api/saas-leads${qs}`);
    state.leads = Array.isArray(data.items) ? data.items : [];
    state.leadsSummary = data.summary || {};
    renderLeads();
  } catch (err) {
    els.leadRows.innerHTML = `<tr><td colspan="8" class="empty">Không tải được CRM Leads: ${escapeHtml(err.message)}</td></tr>`;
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
      .map((v) => `<option value="${v}"${item.lead_status === v ? ' selected' : ''}>${escapeHtml(leadStatusMeta(v).label)}</option>`)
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
        ? `<a class="btn-link" href="${escapeAttr(item.zalo_url)}" target="_blank" rel="noopener noreferrer">💬 Mở Zalo</a>`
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
    const res = await requestJson(`/api/saas-leads/${encodeURIComponent(userId)}/approve-trial`, {
      method: 'POST',
    });
    showToast(res.already_verified ? 'Xưởng này đã được duyệt trước đó.' : '✅ Đã duyệt Trial 30 ngày!');
    await Promise.all([loadLeads(), loadLicenses()]);
  } catch (err) {
    showToast(`Duyệt thất bại: ${err.message}`);
  }
}

async function saveLeadNote(userId) {
  const st = document.querySelector(`[data-lead-status="${CSS.escape(userId)}"]`);
  const nt = document.querySelector(`[data-lead-note="${CSS.escape(userId)}"]`);
  try {
    await requestJson(`/api/saas-leads/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        lead_status: st ? st.value : undefined,
        sales_notes: nt ? nt.value : '',
      }),
    });
    showToast('💾 Đã lưu ghi chú & trạng thái CRM');
    await loadLeads();
  } catch (err) {
    showToast(`Lưu ghi chú thất bại: ${err.message}`);
  }
}

async function resetLeadPassword(userId) {
  try {
    const res = await requestJson(
      `/api/saas-leads/${encodeURIComponent(userId)}/reset-password-code`,
      { method: 'POST' },
    );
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
      els.openZaloResetLink.classList.remove('hidden');
    } else {
      els.openZaloResetLink.classList.add('hidden');
    }
    els.resetCodeDialog.showModal();
  } catch (err) {
    showToast(`Cấp mã đặt lại MK thất bại: ${err.message}`);
  }
}

async function exportLeadsCsv() {
  try {
    const params = new URLSearchParams();
    if (state.leadFilter && state.leadFilter !== 'all') params.set('filter', state.leadFilter);
    if (state.leadQuery.trim()) params.set('q', state.leadQuery.trim());
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await fetch(`/api/saas-leads/export.csv${qs}`, {
      headers: { 'x-requested-with': 'SmartCutAdmin' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'smartcut-crm-leads.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    showToast('📥 Đã xuất Excel CSV (UTF-8 BOM)');
  } catch (err) {
    showToast(`Xuất CSV thất bại: ${err.message}`);
  }
}

els.createForm.addEventListener('submit', createLicense);
els.editLicenseForm?.addEventListener('submit', saveEditLicense);
els.closeEditDialogBtn?.addEventListener('click', () => els.editLicenseDialog.close());
els.closeResetCodeBtn?.addEventListener('click', () => els.resetCodeDialog.close());
els.copyResetMsgBtn?.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(els.resetCodeTemplate.value);
    showToast('📋 Đã copy tin nhắn gửi Zalo');
  } catch {
    els.resetCodeTemplate.select();
    document.execCommand('copy');
  }
});
els.tabLeadsBtn?.addEventListener('click', () => switchTab('leads'));
els.tabLicensesBtn?.addEventListener('click', () => switchTab('licenses'));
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
els.refreshBtn.addEventListener('click', () => Promise.all([loadLeads(), loadLicenses()]));
els.testConnectionBtn.addEventListener('click', testConnection);
els.searchInput.addEventListener('input', (event) => {
  state.query = event.target.value;
  render();
});
els.statusFilter.addEventListener('change', (event) => {
  state.filter = event.target.value;
  render();
});

await testConnection();
await Promise.all([loadLeads(), loadLicenses()]);
