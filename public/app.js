// ═══════════ Autobot by Noble — frontend ═══════════
const $ = (s) => document.querySelector(s);
let currentBotId = null;
let pairTimer = null;

async function api(url, opts) {
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== '/api/login') showApp(false);
  if (!res.ok) { const err = new Error(data.error || 'Server bot belum tersambung. Coba lagi nanti.'); err.data = data; err.status = res.status; throw err; }
  return data;
}

function showWarn(message) { $('#warnText').textContent = message; $('#warnPopup').classList.remove('hidden'); }
document.addEventListener('click', (e) => { if (e.target.matches('[data-close-warn]')) $('#warnPopup').classList.add('hidden'); });

// ── slot & daftar instance ──
async function refreshSlots() {
  try {
    const d = await api('/api/instances');
    $('#slots').textContent = `${d.running}/${d.maxRunning} bot aktif`;
    const list = $('#instanceList');
    list.innerHTML = d.instances.map((i) => `
      <div class="inst-card">
        <div><b>${esc(i.botName)}</b><span class="meta">${esc(i.ownerName)} • ${esc(i.number || i.ownerNumber)}</span></div>
        <div class="inst-side">
          <span class="badge ${i.status}">${labelStatus(i.status)}</span>
          <button class="del" data-del="${esc(i.id)}" data-name="${esc(i.botName)}">Hapus</button>
        </div>
      </div>`).join('') || '<p style="color:var(--muted)">Belum ada bot yang dibuat.</p>';
  } catch { $('#slots').textContent = 'gagal memuat slot'; }
}
function labelStatus(s) { return { created: 'Menunggu Pairing', pairing: 'Pairing...', running: 'Aktif', stopped: 'Berhenti', error: 'Error' }[s] || s; }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ── modal builder ──
$('#fab').onclick = () => { $('#modal').classList.remove('hidden'); loadFeatures(); };
document.addEventListener('click', (e) => { if (e.target.matches('[data-close]')) $('#modal').classList.add('hidden'); });

async function loadFeatures() {
  const box = $('#features');
  try {
    const d = await api('/api/features');
    box.innerHTML = d.features.map((cat) => `
      <details class="feat-group">
        <summary>${esc(cat.name)} <span style="font-weight:400;color:var(--muted)">(${cat.cmds.length})</span></summary>
        ${cat.cmds.map((c) => `
          <label class="feat-cmd">
            <input type="checkbox" value="${esc(c.cmd)}" checked />
            <code>.${esc(c.cmd)}</code> — ${esc(c.desc)}
          </label>`).join('')}
      </details>`).join('') || '<p>Tidak ada fitur terbaca dari source.</p>';
  } catch (e) { box.textContent = 'Gagal memuat fitur: ' + e.message; }
}

function readForm() {
  const botName = $('#f-botname').value.trim();
  const ownerNumber = $('#f-ownernum').value.trim().replace(/\D/g, '');
  const ownerName = $('#f-ownername').value.trim();
  const features = [...document.querySelectorAll('#features input:checked')].map((i) => i.value);
  return { botName, ownerNumber, ownerName, features };
}
function validate({ botName, ownerNumber, ownerName }) {
  if (!botName) return 'Isi nama bot dulu.';
  if (!ownerName) return 'Isi nama owner dulu.';
  if (!/^62\d{8,13}$/.test(ownerNumber)) return 'Nomor owner harus format 62xxx (contoh 628123456789).';
  return null;
}

$('#btnZip').onclick = async () => {
  const form = readForm();
  const errMsg = validate(form);
  if (errMsg) return alert(errMsg);
  const res = await fetch('/api/deploy-zip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
  if (!res.ok) { const d = await res.json().catch(() => ({})); return alert(d.error || 'Gagal membuat ZIP.'); }
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${form.botName.replace(/[^a-z0-9]+/gi, '-')}-bot.zip`;
  a.click();
};

$('#btnDirect').onclick = async () => {
  const form = readForm();
  const errMsg = validate(form);
  if (errMsg) return alert(errMsg);
  try {
    const d = await api('/api/deploy-direct', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
    currentBotId = d.id;
    $('#modal').classList.add('hidden');
    $('#pairResult').innerHTML = '';
    $('#p-number').value = form.ownerNumber;
    $('#pairModal').classList.remove('hidden');
    refreshSlots();
  } catch (e) {
    if (e.data?.full) showWarn(e.data.message); else alert(e.message);
  }
};

// ── modal pairing ──
document.addEventListener('click', (e) => { if (e.target.matches('[data-close-pair]')) { $('#pairModal').classList.add('hidden'); clearInterval(pairTimer); } });

$('#btnPair').onclick = async () => {
  const number = $('#p-number').value.trim().replace(/\D/g, '');
  const result = $('#pairResult');
  if (!/^62\d{8,13}$/.test(number)) { result.innerHTML = '<p style="color:var(--danger)">Format nomor salah. Contoh: 628123456789</p>'; return; }
  result.innerHTML = '<p>Meminta kode pairing…</p>';
  try {
    await api(`/api/pair/${currentBotId}/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ number }) });
    pollPairing();
  } catch (e) {
    if (e.data?.full) { showWarn(e.data.message); result.innerHTML = ''; }
    else result.innerHTML = `<p style="color:var(--danger)">${esc(e.message)}</p>`;
  }
};

function pollPairing() {
  clearInterval(pairTimer);
  pairTimer = setInterval(async () => {
    try {
      const d = await api(`/api/pair/${currentBotId}/status`);
      const result = $('#pairResult');
      if (d.code && d.status !== 'connected') {
        result.innerHTML = `<p>Masukkan kode ini di <b>WhatsApp &gt; Perangkat tertaut &gt; Tautkan dengan nomor telepon</b>:</p><div class="code">${esc(d.code)}</div><p>Menunggu konfirmasi dari HP kamu…</p>`;
      } else if (d.status === 'connected') {
        result.innerHTML = `<p style="color:var(--ok)">Bot baru terhubung dengan nomor ${esc(d.ownerNumber)}, nama owner ${esc(d.ownerName)}!</p>`;
        clearInterval(pairTimer); refreshSlots();
      } else if (d.status === 'error') {
        result.innerHTML = '<p style="color:var(--danger)">Gagal konek. Coba pairing ulang.</p>';
        clearInterval(pairTimer);
      } else {
        result.innerHTML = '<p>Menyiapkan kode pairing…</p>';
      }
    } catch { /* belum ada status, coba lagi */ }
  }, 2000);
}

// ── hapus bot ──
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-del]');
  if (!btn || !confirm(`Hapus bot "${btn.dataset.name}"? Sesi dan datanya ikut terhapus.`)) return;
  try { await api(`/api/instances/${btn.dataset.del}/delete`, { method: 'POST' }); refreshSlots(); }
  catch (err) { alert(err.message); }
});

// ── login ──
let slotTimer = null;
function showApp(loggedIn) {
  $('#auth').classList.toggle('hidden', loggedIn);
  for (const s of ['main', '#fab', '#btnLogout']) $(s).classList.toggle('hidden', !loggedIn);
  clearInterval(slotTimer);
  if (loggedIn) { refreshSlots(); slotTimer = setInterval(refreshSlots, 8000); }
  else {
    clearInterval(pairTimer);
    for (const s of ['#modal', '#pairModal']) $(s).classList.add('hidden');
    $('#slots').textContent = '';
    $('#instanceList').innerHTML = '';
  }
}
async function enter(url) {
  $('#a-error').textContent = '';
  try {
    await api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: $('#a-user').value, password: $('#a-pass').value }) });
    $('#a-pass').value = '';
    showApp(true);
  } catch (e) { $('#a-error').textContent = e.message; }
}
$('#btnLogin').onclick = () => enter('/api/login');
$('#btnRegister').onclick = () => enter('/api/register');
$('#a-pass').onkeydown = (e) => { if (e.key === 'Enter') enter('/api/login'); };
$('#btnLogout').onclick = async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); showApp(false); };

api('/api/me').then(() => showApp(true)).catch((e) => { showApp(false); if (e.status !== 401) $('#a-error').textContent = e.message; });
