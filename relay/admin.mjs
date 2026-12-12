// The admin panel: /admin. One administrator (login + generated password, stored as a scrypt hash in data/admin.json), cookie sessions, CSRF header,
// lockout after wrong passwords, a strict CSP (scripts only from the server itself), every admin action written to the action log.
// The panel lists the connected sessions and opens any of them in the live viewer; it never shows the operator key.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
const rnd = (n) => [...crypto.randomBytes(n)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), Buffer.from(salt, 'hex'), 64, SCRYPT).toString('hex');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export const adminFile = (dir) => path.join(dir, 'admin.json');
export function readAdmin(dir) { try { return JSON.parse(fs.readFileSync(adminFile(dir), 'utf8')); } catch { return null; } }
function writeAdmin(dir, user, pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(adminFile(dir), JSON.stringify({ user, salt, hash: hashPw(pw, salt), changed: new Date().toISOString() }), { mode: 0o600 });
}
/** a new login and password (about 130 bits): printed once by `helpermcp admin`, never stored in clear */
export function createAdmin(dir, keepUser = true) {
  const old = readAdmin(dir), user = keepUser && old ? old.user : 'admin-' + rnd(6).toLowerCase(), password = rnd(8) + '-' + rnd(8) + '-' + rnd(8);
  writeAdmin(dir, user, password); return { user, password };
}

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const IDLE_MS = 30 * 60_000, MAX_MS = 8 * 3600_000, LOCK_MS = 15 * 60_000, MAX_FAILS = 5;

export function makeAdminHandler(d) {   // d: { dir, here, sessions, makeViewer, drop, json, text, body, clientIp, baseUrl, status, report, audit, ONLINE_MS }
  const fails = new Map(), logins = new Map(), previews = new Map(); let recentFails = [];   // ip -> { n, until } ; sha(token) -> { csrf, exp, last, user } ; code -> { buf, t }
  const PREVIEW_TTL = 15_000;
  const sha = (x) => crypto.createHash('sha256').update(String(x)).digest('hex');
  const dummy = crypto.randomBytes(16).toString('hex');
  setInterval(() => { const now = Date.now(); for (const [k, v] of logins) if (v.exp < now || now - v.last > IDLE_MS) logins.delete(k); for (const [k, v] of fails) if (v.until < now && v.n < MAX_FAILS) fails.delete(k); for (const [k, v] of previews) if (now - v.t > 60_000 || !d.sessions.has(k)) previews.delete(k); recentFails = recentFails.filter((t) => now - t < 600_000); }, 60_000).unref();
  const cookieOf = (req) => (/(?:^|;\s*)hm_admin=([0-9a-f]{64})/.exec(req.headers.cookie || '') || [])[1];
  const secure = (req) => req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
  const sessionOf = (req) => { const t = cookieOf(req); if (!t) return null; const s = logins.get(sha(t)); if (!s) return null; const now = Date.now(); if (s.exp < now || now - s.last > IDLE_MS) { logins.delete(sha(t)); return null; } s.last = now; return s; };
  const send = (res, code, obj) => { res.setHeader('cache-control', 'no-store'); return d.json(res, code, obj); };
  const asset = (res, name, type) => { try { res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' }); res.end(fs.readFileSync(path.join(d.here, name))); } catch { d.text(res, 404, 'not found'); } };
  const assetVersion = (name) => crypto.createHash('sha256').update(fs.readFileSync(path.join(d.here, name))).digest('hex').slice(0, 12);
  const page = `<!doctype html><html lang=ru><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><meta name=color-scheme content=dark><meta name=robots content=noindex><link rel=icon type=image/svg+xml href=/logo.svg><title>HelperMCP admin</title><link rel=stylesheet href="/admin/assets/admin.css?v=${assetVersion('admin.css')}"><div id=app></div><script src="/admin/assets/admin.js?v=${assetVersion('admin.js')}"></script></html>`;

  return async function handle(req, res, url) {
    const p = url.pathname;
    if (!(p === '/admin' || p.startsWith('/admin/')) || p === '/admin/status') return false;
    res.setHeader('content-security-policy', CSP); res.setHeader('x-frame-options', 'DENY'); res.setHeader('cache-control', 'no-store');
    if (process.env.ADMIN_DISABLE === '1') { d.text(res, 404, 'not found'); return true; }
    if (p === '/admin' || p === '/admin/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(page); return true; }
    if (p === '/admin/assets/admin.js') { asset(res, 'admin.js', 'text/javascript; charset=utf-8'); return true; }
    if (p === '/admin/assets/admin.css') { asset(res, 'admin.css', 'text/css; charset=utf-8'); return true; }
    if (!p.startsWith('/admin/api/')) { d.text(res, 404, 'not found'); return true; }
    const remote = d.clientIp(req) || '', xff = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
    const api = p.slice(11), ip = xff && /^(::1|::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$|^fc|^fd/.test(remote.replace(/^::ffff:/, '')) ? xff : remote;   // behind our own reverse proxy: the address it saw (the last entry it added)
    if (req.method === 'POST') {   // CSRF, defence in depth: a browser always sends Origin on cross-site POSTs
      const o = req.headers.origin; if (o) { let h = ''; try { h = new URL(o).host; } catch { /* bad origin */ } if (h !== req.headers.host) { send(res, 403, { error: 'bad origin' }); return true; } }
    }
    if (api === 'login' && req.method === 'POST') {
      const f = fails.get(ip), now = Date.now();
      if (f && f.n >= MAX_FAILS && now < f.until) { send(res, 429, { error: 'too many attempts, try again later' }); return true; }
      const b = JSON.parse((await d.body(req, 2000)) || '{}'), adm = readAdmin(d.dir);
      if (!adm) { send(res, 503, { error: 'no admin account yet: run `helpermcp admin` on the server' }); return true; }
      if (recentFails.length > 40) await new Promise((r) => setTimeout(r, 2000));   // under attack: slow everyone down
      const okUser = same(String(b.user || ''), adm.user), h = hashPw(String(b.pass || '').slice(0, 200), okUser ? adm.salt : dummy), ok = okUser && same(h, adm.hash);   // the same work either way
      if (!ok) {
        const n = (f && now < f.until ? f.n : 0) + 1; fails.set(ip, { n, until: now + (n >= MAX_FAILS ? LOCK_MS : 600_000) }); recentFails.push(now); d.audit('admin_login_failed', { ip });
        await new Promise((r) => setTimeout(r, 500)); send(res, 401, { error: 'wrong login or password' }); return true;
      }
      fails.delete(ip); const tok = crypto.randomBytes(32).toString('hex'), csrf = crypto.randomBytes(16).toString('hex');
      logins.set(sha(tok), { csrf, exp: now + MAX_MS, last: now, user: adm.user }); d.audit('admin_login', { ip });
      res.setHeader('set-cookie', `hm_admin=${tok}; HttpOnly; SameSite=Strict; Path=/admin; Max-Age=${MAX_MS / 1000}${secure(req) ? '; Secure' : ''}`);
      send(res, 200, { user: adm.user, csrf, secure: secure(req) }); return true;
    }
    const ses = sessionOf(req);
    if (!ses) { send(res, 401, { error: 'not logged in' }); return true; }
    if (api === 'me') { send(res, 200, { user: ses.user, csrf: ses.csrf, secure: secure(req) }); return true; }
    if (req.method === 'POST' && !same(req.headers['x-csrf'] || '', ses.csrf)) { send(res, 403, { error: 'bad csrf token' }); return true; }
    const now = Date.now();
    if (api === 'logout' && req.method === 'POST') { logins.delete(sha(cookieOf(req))); res.setHeader('set-cookie', 'hm_admin=; HttpOnly; SameSite=Strict; Path=/admin; Max-Age=0'); send(res, 200, {}); return true; }
    if (api === 'status') { send(res, 200, d.status()); return true; }
    if (api === 'events') {
      send(res, 200, d.events(Math.min(60, Math.max(1, Number(url.searchParams.get('days')) || 7))));
      return true;
    }
    if (api === 'transfers') { send(res, 200, d.transfers()); return true; }
    if (api === 'sessions') {
      const rows = new Map([...d.endedDevices, ...d.sessions]);
      send(res, 200, [...rows].map(([code, s]) => ({
        code, user: s.info?.user || '', host: s.info?.host || '', os: s.info?.os || '', mode: s.mode, persist: !!s.persist, ended: !!s.ended,
        online: !s.ended && d.isOnline(s), access: s.ended ? 'required' : d.hasAccess(s) ? 'active' : s.accessRequest ? 'pending' : 'required', paused: !!s.paused, taken: !!(s.takeover && now - s.takeover < 300_000),
        launch_preferences: d.launchPreferences(s.info?.launch_preferences),
        last_seen_s: d.contactAge(s), created: s.created, ip: s.ip, running: s.pending?.size || 0, queued: s.queue?.length || 0, note: s.note || '', color: s.lookForce || s.lookColor || '', ...d.effLook(s),
        ...(!s.ended ? d.commandHealth(s) : {}),
        tasks: [...(s.pending || [])].map(([id,p]) => ({
          tool: p.tool, started: p.t0, queued: !p.dispatched,
          cancelId: !p.dispatched && ['run','push_file','fetch_file'].includes(p.tool) ? id : undefined
        })),
        recent: (s.log || []).slice(-6).map((l) => ({ ago_s: Math.round((now - l.t) / 1000), tool: l.tool, args: l.args })),
      })).sort((a, b) => Number(b.online) - Number(a.online) || (a.last_seen_s ?? Infinity) - (b.last_seen_s ?? Infinity))); return true;
    }
    if (api === 'report') { send(res, 200, { text: d.report(Math.min(60, Math.max(1, Number(url.searchParams.get('days')) || 7))) }); return true; }
    if (api === 'preview') {   // a small square screenshot for the sessions list; cached briefly so the list poll doesn't hammer the agent
      const code = String(url.searchParams.get('code') || '').toUpperCase(), s = d.sessions.get(code);
      if (!s) { res.writeHead(404); return res.end(); }
      if (!d.hasAccess(s)) { previews.delete(code); res.writeHead(403); return res.end(); }
      const cached = previews.get(code);
      const epoch = s.accessEpoch;
      if (cached && cached.session === s && cached.epoch === epoch && now - cached.t < PREVIEW_TTL) { res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' }); return res.end(cached.buf); }
      try {
        const r = await d.call(code, 'screenshot', { view: true, max_width: 220, quality: 45 }, 12_000, { human: true });
        if (!r.jpeg || !d.hasAccess(s) || s.accessEpoch !== epoch || d.sessions.get(code) !== s) { res.writeHead(204); return res.end(); }
        previews.set(code, { buf: r.jpeg, t: now, session: s, epoch }); res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' }); res.end(r.jpeg);
      } catch { res.writeHead(204); res.end(); } return true;
    }
    if (req.method !== 'POST') { send(res, 404, { error: 'unknown' }); return true; }
    const b = JSON.parse((await d.body(req, 5000)) || '{}');
    if (api === 'cancel-queued') {
      const code = String(b.code || '').toUpperCase();
      const session = d.sessions.get(code);
      const task = session?.pending.get(b.id);
      const index = session?.queue.findIndex(q => q.id === b.id);
      if (!task || task.dispatched || index < 0 || !['run','push_file','fetch_file'].includes(task.tool)) {
        send(res, 409, {error:'Задача уже отправлена или завершена.'});
        return true;
      }
      session.queue.splice(index, 1);
      session.pending.delete(b.id);
      clearTimeout(task.timer);
      task.reject(new Error('Cancelled by the administrator before dispatch.'));
      d.audit('admin_cancel_queued', {code, tool:task.tool});
      send(res, 200, {cancelled:true});
      return true;
    }
    if (api === 'open') {
      const code = String(b.code || '').toUpperCase(); if (!d.sessions.has(code)) { send(res, 404, { error: 'no such session' }); return true; }
      if (!d.hasAccess(d.sessions.get(code))) { send(res, 403, { error: 'Request access on the device first.' }); return true; }
      const l = d.makeViewer(code, d.baseUrl(req)); d.audit('admin_open', { code }); send(res, 200, { control: l.control, watch: l.watch }); return true;
    }
    if (api === 'request-access') {
      const code = String(b.code || '').toUpperCase();
      if (!d.sessions.has(code)) { send(res, 404, { error: 'no such session' }); return true; }
      try {
        await d.requestAccess(code);
        d.audit('admin_access_approved', { code });
        send(res, 200, { access: 'active' });
      } catch (e) { send(res, 409, { error: e.message }); }
      return true;
    }
    if (api === 'look') {
      const code = String(b.code || '').toUpperCase(); if (!d.sessions.has(code) && !d.endedDevices.has(code)) { send(res, 404, { error: 'no such device' }); return true; }
      try { d.audit('admin_look', { code }); send(res, 200, { text: await d.look(code, b) }); } catch (e) { send(res, 400, { error: e.message }); } return true;
    }
    if (api === 'settings') {   // global actions apply to existing devices AND defaults for new ones
      if (Object.keys(d.settings).some((key) => typeof b[key] === 'boolean')) {
        d.globalLook(b);
        d.audit('admin_settings', { scope: 'all_devices', ...d.settings });
      }
      send(res, 200, d.settings); return true;
    }
    if (api === 'launch-preferences') {
      const code = String(b.code || '').toUpperCase(), s = d.sessions.get(code);
      const prefs = d.launchPreferences(b.preferences);
      if (!prefs) { send(res, 400, { error: 'Invalid launch preferences.' }); return true; }
      if (!s?.info?.launch_preferences || !d.isOnline(s) || !d.hasAccess(s)) {
        send(res, 409, { error: 'Подключите актуальный Helper и получите доступ к устройству.' }); return true;
      }
      if (s.launchPreferencesPending) { send(res, 409, { error: 'Запрос настроек уже ожидает ответа на устройстве.' }); return true; }
      const epoch = s.accessEpoch;
      s.launchPreferencesPending = true;
      try {
        const reply = await d.call(code, 'set_launch_preferences', { ...prefs, deadline_ms: Date.now() + 40_000 }, 50_000, { human: true });
        const applied = d.launchPreferences(reply?.preferences);
        if (!applied || s.ending || d.sessions.get(code) !== s || s.accessEpoch !== epoch) {
          send(res, 409, { error: 'Устройство не подтвердило сохранение настроек.' }); return true;
        }
        s.info.launch_preferences = applied;
        d.save();
        d.audit('admin_launch_preferences', { code, ...applied });
        send(res, 200, { preferences: applied });
      } catch (e) { send(res, 409, { error: e.message }); }
      finally { s.launchPreferencesPending = false; }
      return true;
    }
    if (api === 'mode') {   // confirm / auto / unattended, pushed to the live agent; never reachable by the AI
      const code = String(b.code || '').toUpperCase(), mode = String(b.mode || '');
      if (!['confirm', 'auto', 'unattended'].includes(mode)) { send(res, 400, { error: 'unknown mode' }); return true; }
      const s = d.sessions.get(code);
      if (!s) { send(res, 404, { error: 'no such session' }); return true; }
      if (s.modeChangePending) { send(res, 409, { error: 'A mode change is already pending on this device.' }); return true; }
      const epoch = s.accessEpoch;
      s.modeChangePending = true;
      try {
        const r = await d.call(code, 'set_mode', { mode, deadline_ms: Date.now() + 40_000 }, 50_000, { human: true });
        if (d.sessions.get(code) !== s || s.ending || s.accessEpoch !== epoch) {
          send(res, 409, { error: 'The session changed before the mode change completed.' }); return true;
        }
        if (s.info?.access_request && s.mode === 'unattended' && mode !== 'unattended') d.clearAccess(code, s, 'Access mode changed on the device.');
        s.mode = mode;
        d.save();
        d.audit('admin_mode', { code, mode }); send(res, 200, { text: r?.text || mode });
      } catch (e) { send(res, 400, { error: e.message }); }
      finally { s.modeChangePending = false; }
      return true;
    }
    if (api === 'end') {
      const code = String(b.code || '').toUpperCase(); if (!d.sessions.has(code)) { send(res, 404, { error: 'no such session' }); return true; }
      await d.endSession(code);
      d.audit('admin_end', { code }); send(res, 200, {}); return true;
    }
    if (api === 'forget') {
      const code = String(b.code || '').toUpperCase();
      if (!await d.forgetDevice(code)) { send(res, 404, { error: 'no such device' }); return true; }
      previews.delete(code);
      d.audit('admin_forget', { code });
      send(res, 200, {});
      return true;
    }
    if (api === 'password') {
      const adm = readAdmin(d.dir), np = String(b.new || '');
      if (!adm || !same(hashPw(String(b.old || '').slice(0, 200), adm.salt), adm.hash)) { await new Promise((r) => setTimeout(r, 500)); send(res, 401, { error: 'the current password is wrong' }); return true; }
      if (np.length < 12) { send(res, 400, { error: 'the new password must be at least 12 characters' }); return true; }
      writeAdmin(d.dir, adm.user, np); logins.clear(); d.audit('admin_password_changed', {}); send(res, 200, {}); return true;   // every login is cancelled
    }
    send(res, 404, { error: 'unknown' }); return true;
  };
}
