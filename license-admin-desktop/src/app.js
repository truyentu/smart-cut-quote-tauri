const invoke = window.__TAURI__?.core?.invoke;

const state = {
  config: { server_url: '', has_secret: false },
  licenses: [],
  query: '',
  filter: 'all',
};

const els = {
  banner: document.querySelector('#connectionBanner'),
  createForm: document.querySelector('#createForm'),
  refreshBtn: document.querySelector('#refreshBtn'),
  testConnectionBtn: document.querySelector('#testConnectionBtn'),
  settingsBtn: document.querySelector('#settingsBtn'),
  settingsDialog: document.querySelector('#settingsDialog'),
  settingsForm: document.querySelector('#settingsForm'),
  closeSettingsBtn: document.querySelector('#closeSettingsBtn'),
  secretStatus: document.querySelector('#secretStatus'),
  searchInput: document.querySelector('#searchInput'),
  statusFilter: document.querySelector('#statusFilter'),
  rows: document.querySelector('#licenseRows'),
  toast: document.querySelector('#toast'),
  statTotal: document.querySelector('#statTotal'),
  statActive: document.querySelector('#statActive'),
  statExpiring: document.querySelector('#statExpiring'),
  statBlocked: document.querySelector('#statBlocked'),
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
  const left = daysLeft(Number(item.expires_at));
  if (left < 0) return { key: 'expired', label: 'Hết hạn' };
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
    await loadLicenses();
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
    .querySelectorAll('[data-revoke-key]')
    .forEach((btn) => btn.addEventListener('click', () => revokeKey(btn.dataset.revokeKey)));
}

function renderRow(item) {
  const status = licenseStatus(item);
  const left = daysLeft(Number(item.expires_at));
  const disabled = status.key === 'revoked' ? 'disabled' : '';
  const customer = `${escapeHtml(item.customer_name || '-')}<br><span class="muted">${escapeHtml(item.customer_email || '-')}</span>`;
  const note = item.notes ? `<br><span class="muted">${escapeHtml(item.notes)}</span>` : '';
  return `
    <tr>
      <td><span class="status ${status.key}">${status.label}</span></td>
      <td><span class="key">${escapeHtml(item.key)}</span>${note}</td>
      <td>${customer}</td>
      <td>${escapeHtml(item.plan || '-')}</td>
      <td>${formatDate(Number(item.expires_at))}<br><span class="muted">${left >= 0 ? `còn ${left} ngày` : `quá hạn ${Math.abs(left)} ngày`}</span></td>
      <td>${Number(item.max_machines || 0)}</td>
      <td>
        <div class="actions">
          <button class="ghost" data-copy-key="${escapeAttr(item.key)}">Copy</button>
          <button class="danger" data-revoke-key="${escapeAttr(item.key)}" ${disabled}>Revoke</button>
        </div>
      </td>
    </tr>
  `;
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
    await loadLicenses();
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

els.createForm.addEventListener('submit', createLicense);
els.settingsForm.addEventListener('submit', saveConfig);
els.settingsBtn.addEventListener('click', () => els.settingsDialog.showModal());
els.closeSettingsBtn.addEventListener('click', () => els.settingsDialog.close());
els.refreshBtn.addEventListener('click', loadLicenses);
els.testConnectionBtn.addEventListener('click', testConnection);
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
  await loadLicenses();
} catch (err) {
  setBanner('bad', `Lỗi khởi động: ${err}`);
}
