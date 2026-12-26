// ═══════════════════════════════════════════════════════════════
//  Autobot by Noble — server panel
//  Sengaja TANPA dependency npm (http, fs, child_process bawaan Node saja),
//  supaya langsung jalan di VPS/Termux manapun tanpa perlu "npm install" dulu.
//  Butuh binary `zip` di sistem (Termux: pkg install zip | Debian/Ubuntu: apt install zip).
// ═══════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

// ── konfigurasi panel ──
const BOT_SRC = process.env.BOT_SRC || path.join(__dirname, '..', 'bot-source'); // folder source bot asli (read-only)
const BOTS_DIR = path.join(__dirname, 'bots');
const DATA_DIR = path.join(__dirname, 'data');
const MAX_RUNNING = Number(process.env.MAX_RUNNING || 5); // batas bot nyala bersamaan di server ini
const PAIR_MAX_TRY = 3;
const PAIR_LOCK_MS = 24 * 60 * 60 * 1000; // 24 jam
const PORT = Number(process.env.PORT || 3000);

fs.mkdirSync(BOTS_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

const dbFile = path.join(DATA_DIR, 'db.json');
let db = { attempts: {}, instances: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(dbFile, 'utf8')) }; } catch {}
const saveDb = () => fs.writeFileSync(dbFile, JSON.stringify(db, null, 2));

// ═══════════ Fitur ASLI dibaca dari lib/menus.js milik bot, bukan daftar karangan ═══════════
function loadFeatures() {
  const file = path.join(BOT_SRC, 'lib', 'menus.js');
  if (!fs.existsSync(file)) return [];
  const src = fs.readFileSync(file, 'utf8');
  const blocks = [...src.matchAll(/cats(?:\.(\w+)|\[['"](\w+)['"]\])\s*=\s*\{([\s\S]*?)\n\};/g)];
  const out = [];
  for (const b of blocks) {
    const key = b[1] || b[2];
    const nameM = b[3].match(/name:\s*'([^']*)'/);
    const descM = b[3].match(/desc:\s*'([^']*)'/);
    const cmds = [...b[3].matchAll(/\[\s*'([a-zA-Z0-9_]+)'\s*,\s*'([^']*)'\s*\]/g)].map((m) => ({ cmd: m[1], desc: m[2] }));
    if (!cmds.length) continue;
    out.push({ key, name: nameM?.[1] || key, desc: descM?.[1] || '', cmds });
  }
  return out;
}
let FEATURES = [];
try { FEATURES = loadFeatures(); } catch (e) { console.error('Gagal baca fitur dari lib/menus.js:', e.message); }

// ═══════════ anti-spam pairing: 3x percobaan / nomor / 24 jam ═══════════
function checkSpam(num) {
  const a = db.attempts[num];
  if (!a) return { blocked: false };
  if (a.lockUntil && Date.now() < a.lockUntil) return { blocked: true, until: a.lockUntil };
  if (a.lockUntil && Date.now() >= a.lockUntil) { delete db.attempts[num]; saveDb(); }
  return { blocked: false };
}
function recordAttempt(num) {
  const a = (db.attempts[num] ??= { n: 0, lockUntil: 0 });
  a.n += 1;
  if (a.n >= PAIR_MAX_TRY) a.lockUntil = Date.now() + PAIR_LOCK_MS;
  saveDb();
}

// ═══════════ generate config.js per bot ═══════════
// PENTING: key API berbayar milik Azri (nexaKey/dinonicKey/kyzzKey) SENGAJA dikosongkan di tiap hasil
// generate, supaya tidak tersebar ke semua bot user. Kalau mau dipakai, proxy-kan lewat server panel sendiri.
function buildConfig({ botName, ownerName, ownerNumber }) {
  const base = fs.readFileSync(path.join(BOT_SRC, 'config.js'), 'utf8');
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  let out = base
    .replace(/botName:\s*'[^']*'/, `botName: '${esc(botName)}'`)
    .replace(/creator:\s*'[^']*'/, `creator: '${esc(ownerName)}'`)
    .replace(/devs:\s*\[[^\]]*\]/, `devs: ['${esc(ownerNumber)}']`);
  // kosongkan SEMUA field yang namanya mengandung "key" (nexaKey, kyzzKey, elevenApiKey, dst),
  // baik yang ditulis "xKey: '...'" di dalam objek maupun "module.exports.xKey = '...'".
  // Juga kosongkan kredensial panel Pterodactyl (plta/pltc) karena itu bukan punya tiap bot, tapi akses infra Azri.
  out = out.replace(/((?:module\.exports\.)?\b\w*[Kk]ey\w*\s*[:=]\s*)'[^']*'/g, "$1''");
  out = out.replace(/(\bplta\s*:\s*)'[^']*'/, "$1''").replace(/(\bpltc\s*:\s*)'[^']*'/, "$1''");
  return out;
}

function copyBotSource(dest) {
  fs.cpSync(BOT_SRC, dest, {
    recursive: true,
    filter: (p) => !/node_modules(\/|$)|[\\/]session(\/|$)|data\.json$|db\.json$|\.npmrc$|\.env$/.test(p),
  });
}

function countRunning() { return Object.values(db.instances).filter((i) => i.status === 'running' || i.status === 'pairing').length; }

const FULL_MESSAGE = (max) =>
  `Semua server penuh (${max}/${max} slot terpakai). Jika Anda memaksa membuat bot saat ini, risiko tinggi seperti lag, bot gagal konek, atau nomor WhatsApp berujung diblokir bisa terjadi karena beban server berlebih. Coba lagi beberapa saat lagi.\n\n— Azri & Team Noble`;

// ═══════════ util HTTP kecil (tanpa express) ═══════════
function send(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); }
function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 2_000_000) req.destroy(); });
    req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error('JSON tidak valid')); } });
    req.on('error', reject);
  });
}
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json' };
function serveStatic(req, res) {
  const file = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const full = path.join(__dirname, 'public', path.normalize(file));
  if (!full.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return false;
  res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
  return true;
}

// ═══════════ akun & sesi ═══════════
db.users ??= {};
db.sessions ??= {};
// setelah server dimulai ulang, proses bot sudah mati
for (const i of Object.values(db.instances)) if (i.status === 'running' || i.status === 'pairing') i.status = 'stopped';
saveDb();

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const fails = new Map(); // username -> { n, until }
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const hashPass = (pass, salt) => crypto.scryptSync(pass, salt, 32).toString('hex');
const tokenOf = (req) => (req.headers.cookie || '').match(/(?:^|;\s*)sid=([a-f0-9]{64})/)?.[1];
function userOf(req) {
  const t = tokenOf(req);
  const s = t && db.sessions[sha(t)];
  return s && s.exp > Date.now() && db.users[s.user] ? { name: s.user, ...db.users[s.user] } : null;
}
function setCookie(req, res, value, maxAge) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}
function startSession(req, res, name) {
  const t = crypto.randomBytes(32).toString('hex');
  db.sessions[sha(t)] = { user: name, exp: Date.now() + SESSION_MS };
  saveDb();
  setCookie(req, res, t, SESSION_MS / 1000);
  send(res, 200, { username: name, admin: !!db.users[name].admin });
}
const owns = (user, inst) => !!inst && (user.admin || inst.userId === user.name);
const PUBLIC = new Set(['POST /api/register', 'POST /api/login', 'POST /api/logout']);

// ═══════════ handlers ═══════════
const procs = new Map(); // id -> { child, code, status }

const routes = {
  'POST /api/register': async (req, res) => {
    const body = await readJson(req);
    const name = String(body.username || '').trim().toLowerCase();
    const pass = String(body.password || '');
    if (!/^[a-z0-9_]{3,20}$/.test(name)) return send(res, 400, { error: 'Username 3-20 karakter: huruf, angka, atau garis bawah.' });
    if (pass.length < 8 || pass.length > 100) return send(res, 400, { error: 'Password minimal 8 karakter.' });
    if (Object.hasOwn(db.users, name)) return send(res, 409, { error: 'Username sudah dipakai.' });
    const salt = crypto.randomBytes(16).toString('hex');
    db.users[name] = { salt, hash: hashPass(pass, salt), admin: Object.keys(db.users).length === 0 };
    startSession(req, res, name);
  },

  'POST /api/login': async (req, res) => {
    const body = await readJson(req);
    const name = String(body.username || '').trim().toLowerCase();
    const f = fails.get(name);
    if (f && f.n >= 5 && f.until > Date.now()) return send(res, 429, { error: 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.' });
    const u = Object.hasOwn(db.users, name) ? db.users[name] : null;
    if (!u || hashPass(String(body.password || '').slice(0, 100), u.salt) !== u.hash) {
      fails.set(name, { n: f && f.until > Date.now() ? f.n + 1 : 1, until: Date.now() + 15 * 60 * 1000 });
      return send(res, 401, { error: 'Username atau password salah.' });
    }
    fails.delete(name);
    startSession(req, res, name);
  },

  'POST /api/logout': (req, res) => {
    const t = tokenOf(req);
    if (t) delete db.sessions[sha(t)];
    saveDb();
    setCookie(req, res, '', 0);
    send(res, 200, { ok: true });
  },

  'GET /api/me': (req, res) => send(res, 200, { username: req.user.name, admin: !!req.user.admin }),

  'POST /api/instances/:id/delete': (req, res, params) => {
    const inst = db.instances[params.id];
    if (!owns(req.user, inst)) return send(res, 404, { error: 'Bot tidak ditemukan.' });
    const state = procs.get(params.id);
    if (state?.child) state.child.kill();
    procs.delete(params.id);
    delete db.instances[params.id];
    saveDb();
    fs.rmSync(path.join(BOTS_DIR, inst.id), { recursive: true, force: true });
    send(res, 200, { ok: true });
  },

  'GET /api/features': (_req, res) => send(res, 200, { features: FEATURES, maxRunning: MAX_RUNNING, running: countRunning() }),

  'GET /api/instances': (req, res) => send(res, 200, { instances: Object.values(db.instances).filter((i) => owns(req.user, i)), maxRunning: MAX_RUNNING, running: countRunning() }),

  'POST /api/deploy-zip': async (req, res) => {
    let body; try { body = await readJson(req); } catch { return send(res, 400, { error: 'JSON tidak valid' }); }
    const { botName, ownerName, ownerNumber, features } = body;
    if (!botName || !ownerName || !/^62\d{8,13}$/.test(ownerNumber || '')) return send(res, 400, { error: 'Lengkapi nama bot, nama owner, dan nomor owner (format 62xxx).' });
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nobledeploy-'));
    try {
      copyBotSource(tmp);
      fs.writeFileSync(path.join(tmp, 'config.js'), buildConfig({ botName, ownerName, ownerNumber }));
      const picked = (features || []).join(', ') || '(semua default aktif)';
      fs.writeFileSync(path.join(tmp, 'FITUR-DIPILIH.txt'),
        `Autobot by Noble — hasil generate\nNama bot : ${botName}\nOwner    : ${ownerName} (${ownerNumber})\n` +
        `Fitur dicentang saat generate:\n${picked}\n\n` +
        'Catatan: semua command tetap ada di source (banyak command saling bergantung satu sama lain).\n' +
        'Daftar di atas cuma catatan fitur yang kamu pilih waktu generate, bukan daftar command yang dihapus.\n' +
        'Key API berbayar milik Azri sengaja dikosongkan di config.js — isi sendiri kalau mau pakai fitur yang butuh key itu.\n');
      const zipPath = path.join(os.tmpdir(), `noble-${crypto.randomBytes(6).toString('hex')}.zip`);
      execFileSync('zip', ['-rq', zipPath, '.'], { cwd: tmp });
      const safeName = botName.replace(/[^a-z0-9]+/gi, '-') || 'bot';
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${safeName}-bot.zip"` });
      fs.createReadStream(zipPath).pipe(res).on('close', () => { fs.rm(zipPath, () => {}); });
    } catch (e) {
      send(res, 500, { error: 'Gagal membuat ZIP: ' + e.message });
    } finally {
      fs.rm(tmp, { recursive: true, force: true }, () => {});
    }
  },

  'POST /api/deploy-direct': async (req, res) => {
    let body; try { body = await readJson(req); } catch { return send(res, 400, { error: 'JSON tidak valid' }); }
    const { botName, ownerName, ownerNumber } = body;
    if (!botName || !ownerName || !/^62\d{8,13}$/.test(ownerNumber || '')) return send(res, 400, { error: 'Lengkapi nama bot, nama owner, dan nomor owner (format 62xxx).' });
    if (countRunning() >= MAX_RUNNING) return send(res, 503, { full: true, message: FULL_MESSAGE(MAX_RUNNING) });
    const id = 'bot_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const dir = path.join(BOTS_DIR, id);
    copyBotSource(dir);
    fs.writeFileSync(path.join(dir, 'config.js'), buildConfig({ botName, ownerName, ownerNumber }));
    db.instances[id] = { id, userId: req.user.name, botName, ownerName, ownerNumber, status: 'created', createdAt: Date.now() };
    saveDb();
    send(res, 200, { id });
  },

  'POST /api/pair/:id/start': async (req, res, params) => {
    const { id } = params;
    const inst = db.instances[id];
    if (!owns(req.user, inst)) return send(res, 404, { error: 'Bot tidak ditemukan.' });
    if (procs.get(id)?.child.exitCode === null) procs.get(id).child.kill();
    let body; try { body = await readJson(req); } catch { return send(res, 400, { error: 'JSON tidak valid' }); }
    const number = (body.number || '').replace(/\D/g, '');
    if (!/^62\d{8,13}$/.test(number)) return send(res, 400, { error: 'Format nomor salah. Contoh: 628123456789' });

    const spam = checkSpam(number);
    if (spam.blocked) {
      const sisa = Math.ceil((spam.until - Date.now()) / 60000);
      return send(res, 429, { error: `Maaf sepertinya anda sedang melakukan spam terhadap nomor ${number}. Saat ini anda sedang dibatasi, coba lagi nanti ya. (reset otomatis ±${sisa} menit lagi)` });
    }
    if (inst.status === 'created' && countRunning() >= MAX_RUNNING) return send(res, 503, { full: true, message: FULL_MESSAGE(MAX_RUNNING) });
    recordAttempt(number);

    const dir = path.join(BOTS_DIR, id);
    // node_modules tidak ikut disalin, jadi ditautkan ke punya bot-source
    const mods = path.join(dir, 'node_modules');
    if (!fs.existsSync(mods)) fs.symlinkSync(path.resolve(BOT_SRC, 'node_modules'), mods, 'dir');
    const child = spawn(process.execPath, ['index.js'], { cwd: dir, env: { ...process.env, PAIR_NUMBER: number, BOT_SUPERVISED: '1' } });
    const state = { child, code: null, status: 'pairing' };
    procs.set(id, state);
    inst.status = 'pairing'; inst.number = number; saveDb();

    const onLine = (line) => {
      if (/Masukkan nomor bot/.test(line)) child.stdin.write(number + "\n");
      console.log(`[${id}] ${line}`);
      const m = line.replace(/\x1b\[[0-9;]*m/g, '').match(/KODE PAIRING\s*:?\s*([A-Z0-9-]{8,})/);
      if (m) state.code = m[1];
      if (/Bot tersambung sebagai/.test(line)) { state.status = 'connected'; inst.status = 'running'; saveDb(); }
      if (/Koneksi putus/.test(line) && state.status !== 'connected') state.status = 'error';
    };
    child.stdout.on('data', (d) => String(d).split('\n').filter(Boolean).forEach(onLine));
    child.stderr.on('data', (d) => String(d).split('\n').filter(Boolean).forEach(onLine));
    child.on('exit', () => { if (state.status !== 'connected') { state.status = 'error'; inst.status = 'error'; saveDb(); } });

    send(res, 200, { ok: true });
  },

  'GET /api/pair/:id/status': (req, res, params) => {
    const state = procs.get(params.id);
    const inst = db.instances[params.id];
    if (!state || !owns(req.user, inst)) return send(res, 404, { error: 'Belum ada proses pairing untuk bot ini.' });
    send(res, 200, { status: state.status, code: state.code, botName: inst.botName, ownerName: inst.ownerName, ownerNumber: inst.ownerNumber });
  },

  'POST /api/instances/:id/stop': (req, res, params) => {
    const state = procs.get(params.id);
    const inst = db.instances[params.id];
    if (!owns(req.user, inst)) return send(res, 404, { error: 'Tidak ditemukan.' });
    if (state?.child && !state.child.killed) state.child.kill();
    inst.status = 'stopped'; saveDb();
    send(res, 200, { ok: true });
  },
};

function matchRoute(method, url) {
  for (const key of Object.keys(routes)) {
    const [m, pattern] = key.split(' ');
    if (m !== method) continue;
    const parts = pattern.split('/'), uparts = url.split('/');
    if (parts.length !== uparts.length) continue;
    const params = {}; let ok = true;
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].startsWith(':')) params[parts[i].slice(1)] = decodeURIComponent(uparts[i]);
      else if (parts[i] !== uparts[i]) { ok = false; break; }
    }
    if (ok) return { fn: routes[key], params };
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const match = matchRoute(req.method, url);
  if (url.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  if (match && !PUBLIC.has(`${req.method} ${url}`)) {
    req.user = userOf(req);
    if (!req.user) return send(res, 401, { error: 'Silakan masuk dulu.' });
  }
  if (match) { try { await match.fn(req, res, match.params); } catch (e) { send(res, 500, { error: e.message }); } return; }
  if (req.method === 'GET' && serveStatic(req, res)) return;
  send(res, 404, { error: 'Not found' });
});

server.listen(PORT, () => console.log(`Autobot by Noble — panel jalan di http://localhost:${PORT} (max ${MAX_RUNNING} bot bersamaan)`));
