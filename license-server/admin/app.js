const state = {
  licenses: [],
  query: '',
  filter: 'all',
};

const els = {
  banner: document.querySelector('#connectionBanner'),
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
  const left = daysLeft(Number(item.expires_at));
  if (left < 0) return { key: 'expired', label: 'Hết hạn' };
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
  const res = await fetch(path, {
    headers: { 'content-type': 'application/json', ...(options.headers || {}) },
    ...options,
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
  const ok = window.confirm(`Revoke license ${key}? User sẽ không verify được nữa.`);
  if (!ok) return;
  try {
    await requestJson(`/api/licenses/${encodeURIComponent(key)}/revoke`, { method: 'POST' });
    showToast(`Đã revoke ${key}`);
    await loadLicenses();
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

els.createForm.addEventListener('submit', createLicense);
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

await testConnection();
await loadLicenses();
