// Console panel for the relay. Runs inside the container (the `helpermcp` command starts it):
//   status   one screen: address, settings, state, sessions, queue
//   panel    the same, refreshed every 2 s (Ctrl+C to leave)
//   connect  the commands that connect an AI client, and the link for friends (`connect claude|codex|codex-win|other|prompt`: just one)
//   link     the link for friends
//   help     every `helpermcp` command
import https from 'node:https';
import http from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { basename } from 'node:path';

const KEY = process.env.OPERATOR_KEY || '';
const PORT = Number(process.env.PORT || 8444);
const TLS = !!(process.env.TLS_CERT && process.env.TLS_KEY);
const PUBLIC = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const RU = /^ru/i.test(process.env.HM_LANG || process.env.LANG || '');
const t = (r, e) => (RU ? r : e);

const c = (code, s) => `\x1b[${code}m${s}\x1b[0m`;
const G = (s) => c('1;38;5;47', s), M = (s) => c('38;5;108', s), O = (s) => c('1;38;5;208', s), R = (s) => c('1;31', s), D = (s) => c('2;38;5;108', s);

function get(path) {
  return new Promise((resolve, reject) => {
    const lib = TLS ? https : http;
    const req = lib.request({ host: '127.0.0.1', port: PORT, path, method: 'GET', headers: { authorization: 'Bearer ' + KEY }, rejectUnauthorized: false, timeout: 4000 }, (res) => {
      let b = ''; res.on('data', (d) => (b += d)); res.on('end', () => { try { resolve(JSON.parse(b)); } catch { reject(new Error('bad answer')); } });
    });
    req.on('error', reject); req.on('timeout', () => req.destroy(new Error('timeout'))); req.end();
  });
}

const dur = (s) => (s >= 86400 ? `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h` : s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
const pad = (s, n) => { s = String(s); return s.length >= n ? s.slice(0, n - 1) + '…' : s + ' '.repeat(n - s.length); };
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
const isIp = (h) => /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':');

function render(st) {
  const url = PUBLIC || st.public_url || `http${TLS ? 's' : ''}://localhost:${PORT}`;
  const host = hostOf(url);
  const L = [];
  L.push(G('┌ HelperMCP ' + '─'.repeat(52)));
  L.push(G('│ ') + (st ? G('● ' + t('работает', 'running')) + M(`   v${st.version}   ${t('аптайм', 'uptime')} ${dur(st.uptime_s)}`) : R('● ' + t('не отвечает', 'not answering'))));
  L.push(G('│'));
  L.push(G('│ ') + M(pad(t('адрес', 'address'), 12)) + url);
  L.push(G('│ ') + M(pad(isIp(host) ? 'ip' : t('домен', 'domain'), 12)) + host + (isIp(host) ? D('   ' + t('(нет домена: http без шифрования, лучше задать домен)', '(no domain: plain http, a domain is better)')) : ''));
  L.push(G('│ ') + M(pad(t('порт / TLS', 'port / TLS'), 12)) + `${process.env.RELAY_PORT || st.port}  ${st.tls || url.startsWith('https') ? G('TLS') : O(t('без TLS', 'no TLS'))}`);
  L.push(G('│ ') + M(pad(t('защита', 'protection'), 12)) + t('состояние и файлы шифруются, удаляются с сессией', 'state and files encrypted, deleted with the session'));
  L.push(G('│ ') + M(pad(t('приложения', 'apps'), 12)) + `android ${st.apk ? G('apk ✓') : D('—')}   ${t('набор курсоров', 'cursor pack')} ${st.cursor_pack ? G('✓') : D('—')}`);
  L.push(G('│'));
  const k = st.counts;
  L.push(G('│ ') + M(pad(t('сессии', 'sessions'), 12)) + `${G(k.online)} ${t('онлайн', 'online')} / ${k.sessions} ${t('всего', 'total')}   ${D(`${t('лимит', 'limit')} ${st.limits.max_sessions}, ${st.limits.per_ip} ${t('с одного ip', 'per ip')}`)}`);
  const run = st.sessions.reduce((a, x) => a + x.running, 0), q = st.sessions.reduce((a, x) => a + x.queued, 0);
  L.push(G('│ ') + M(pad(t('очередь', 'queue'), 12)) + `${run ? O(run) : 0} ${t('выполняется', 'running')}   ${q ? O(q) : 0} ${t('ждёт агента', 'waiting for an agent')}   ${D(`${k.files} ${t('файлов', 'files')}, ${k.viewers} ${t('ссылок просмотра', 'viewer links')}`)}`);
  L.push(G('└' + '─'.repeat(63)));
  L.push('');
  if (!st.sessions.length) L.push(M('  ' + t('Сейчас никто не подключён. Дайте другу ссылку: ', 'Nobody is connected. Give a friend the link: ')) + G(url + '/'));
  else {
    L.push(M('  ' + pad(t('код', 'code'), 11) + pad(t('статус', 'status'), 11) + pad(t('устройство', 'device'), 26) + pad(t('режим', 'mode'), 7) + pad(t('вып.', 'run'), 5) + pad(t('оч.', 'q'), 5) + t('активность', 'last seen')));
    for (const x of st.sessions) {
      const state = !x.online ? R(pad(t('офлайн', 'offline'), 11)) : x.running ? O(pad(t('работает', 'working'), 11)) : G(pad(t('ждёт', 'idle'), 11));
      L.push('  ' + G(pad(x.code, 11)) + state + pad(`${x.host || '?'} (${(x.os || '').split(/[ -]/)[0]})`, 26) + pad(x.mode, 7) + pad(x.running, 5) + pad(x.queued, 5) + D(x.last_seen_s == null ? t('неизвестно','unknown') : `${x.last_seen_s}${t('с назад', 's ago')}`));
    }
  }
  return L.join('\n');
}

const url = PUBLIC || `http${TLS ? 's' : ''}://<server>:${PORT}`;
// `helpermcp connect <target>` prints just this line, without colours, so it is easy to copy
const ONE = {
  claude: () => `claude mcp add --transport http helper ${url}/mcp --header "Authorization: Bearer ${KEY}"`,
  codex: () => `mkdir -p ~/.codex && printf '\\n[mcp_servers.helper]\\nurl = "${url}/mcp"\\nhttp_headers = { "Authorization" = "Bearer ${KEY}" }\\n' >> ~/.codex/config.toml`,
  'codex-win': () => `New-Item -ItemType Directory -Force "$env:USERPROFILE\\.codex" | Out-Null; Add-Content "$env:USERPROFILE\\.codex\\config.toml" "\`n[mcp_servers.helper]\`nurl = \`"${url}/mcp\`"\`nhttp_headers = { \`"Authorization\`" = \`"Bearer ${KEY}\`" }"`,
  other: () => `URL:    ${url}/mcp\nHeader: Authorization: Bearer ${KEY}`,
  prompt: () => aiPrompt(),
};

function helpText() {
  const row = (c, r, e) => '  ' + G(pad('helpermcp ' + c, 32)) + t(r, e);
  return [
    G('HelperMCP'),
    row('', 'состояние сервера и сессий', 'server and session status'),
    row('panel', 'то же, вживую (Ctrl+C — выход)', 'the same, live (Ctrl+C to leave)'),
    row('link', 'ссылка для друга', 'the link for a friend'),
    '  ' + G('node relay/cli.mjs send CODE FILE PATH') + t('  передать локальный файл', '  send a local file'),
    row('connect', 'все способы подключить ИИ', 'every way to connect your AI'),
    row('connect claude', 'команда для Claude Code', 'the Claude Code command'),
    row('connect codex', 'команда для Codex (Linux / macOS)', 'the Codex command (Linux / macOS)'),
    row('connect codex-win', 'команда для Codex (Windows)', 'the Codex command (Windows)'),
    row('connect other', 'URL и заголовок для любого клиента', 'URL and header for any client'),
    row('connect prompt', 'текст, чтобы ИИ подключился сам', 'a prompt so your AI connects itself'),
    row('admin', 'веб-панель администратора: ссылка, логин, пароль', 'the web admin panel: link, login, password'),
    row('admin reset', 'новый пароль администратора', 'a new admin password'),
    row('report [days]', 'журнал действий ИИ: ошибки, медленные вызовы, повторы, сбои сети', 'the AI action log: errors, slow calls, repeats, network failures'),
    row('domain <name>', 'задать домен, HTTPS включится сам', 'set a domain, HTTPS turns on by itself'),
    row('config', 'сменить домен / IP / порт по шагам', 'change domain / IP / port step by step'),
    row('key', 'новый ключ (старый перестанет работать)', 'new key (the old one stops working)'),
    row('update', 'обновить до последней версии', 'update to the latest version'),
    row('logs', 'журнал сервера', 'server log'),
    row('restart', 'перезапустить (также stop / start)', 'restart (also stop / start)'),
  ].join('\n');
}

function connectText() {
  return [
    G(t('Подключить ИИ (Claude Code), один раз:', 'Connect your AI (Claude Code), once:')),
    '  ' + ONE.claude(),
    '',
    G(t('Codex, один раз (Linux / macOS):', 'Codex, once (Linux / macOS):')),
    '  ' + ONE.codex(),
    G(t('Codex, один раз (Windows PowerShell):', 'Codex, once (Windows PowerShell):')),
    '  ' + ONE['codex-win'](),
    M(t('…или просто скажите Codex: «добавь MCP-сервер helper: streamable HTTP, URL ' + url + '/mcp, заголовок Authorization: Bearer <ключ>»', '…or just tell Codex: "add the MCP server helper: streamable HTTP, URL ' + url + '/mcp, header Authorization: Bearer <key>"')),
    '',
    G(t('Любой другой клиент MCP (streamable HTTP):', 'Any other MCP client (streamable HTTP):')),
    `  URL:    ${url}/mcp`,
    `  Header: Authorization: Bearer ${KEY}`,
    '',
    G(t('Ссылка для друга (на ней команда запуска для Windows, Linux и Android):', 'Link for a friend (it has the start command for Windows, Linux and Android):')),
    `  ${url}/`,
    '',
    M(t('Ключ оператора даёт полный доступ ко всем подключённым устройствам. Не публикуйте его.', 'The operator key gives full access to every connected device. Keep it secret.')),
    '',
    G(t('Проще всего: скопируйте текст ниже и отправьте своей нейросети (Codex, Claude Code, Cursor…), она подключится сама:', 'Easiest: copy the text below and send it to your AI (Codex, Claude Code, Cursor…), it connects itself:')),
    '',
    aiPrompt(),
  ].join('\n');
}

function aiPrompt() {
  return t(
    `Подключи себе MCP-сервер удалённой помощи HelperMCP. Тип: streamable HTTP. Имя: helper. URL: ${url}/mcp. Заголовок: Authorization: Bearer ${KEY}. Если ты Codex — допиши в ~/.codex/config.toml (на Windows %USERPROFILE%\\.codex\\config.toml) раздел [mcp_servers.helper] с url = "${url}/mcp" и http_headers = { "Authorization" = "Bearer ${KEY}" }. Если ты Claude Code — выполни: claude mcp add --transport http helper ${url}/mcp --header "Authorization: Bearer ${KEY}". Другой клиент — добавь сервер в его настройки MCP так же. Не публикуй ключ. Потом скажи мне, что нужно перезапустить сессию (если требуется), и проверь подключение инструментом list_sessions. Когда я дам код с экрана друга, работай по инструкциям сервера и сразу открой мне живой просмотр.`,
      `Connect the HelperMCP remote-help MCP server to yourself. Type: streamable HTTP. Name: helper. URL: ${url}/mcp. Header: Authorization: Bearer ${KEY}. If you are Codex, append to ~/.codex/config.toml (on Windows %USERPROFILE%\\.codex\\config.toml) a [mcp_servers.helper] table with url = "${url}/mcp" and http_headers = { "Authorization" = "Bearer ${KEY}" }. If you are Claude Code, run: claude mcp add --transport http helper ${url}/mcp --header "Authorization: Bearer ${KEY}". Any other client: add the server to its MCP settings the same way. Never publish the key. Then tell me if the session has to be restarted, and check the connection with the list_sessions tool. When I give you a code from a friend's screen, follow the server's instructions and open the live view for me right away.`);
}

const cmd = process.argv[2] || 'status';
if (cmd === 'help') { console.log(helpText()); process.exit(0); }
if (cmd === 'admin') {   // admin [reset|--install]: the login for the web panel is made here and shown once
  const { createAdmin, readAdmin } = await import('./admin.mjs'), nodePath = await import('node:path');
  const dir = process.env.ADMIN_DIR || (process.env.STATE_FILE ? nodePath.dirname(process.env.STATE_FILE) : '/data'), one = readAdmin(dir), arg = process.argv[3];
  let st = null; try { st = await get('/admin/status'); } catch { /* server not answering: print the path anyway */ }
  const base = (PUBLIC || (st && st.public_url) || `http${TLS ? 's' : ''}://localhost:${PORT}`).replace(/\/$/, '');
  const line = (k, v) => M(pad(k, 10)) + v;
  if (!one || arg === 'reset') {
    const c = createAdmin(dir, !!one && arg !== 'reset');
    console.log([G(t('Админ-панель', 'Admin panel')) + '   ' + base + '/admin', line(t('логин', 'login'), G(c.user)), line(t('пароль', 'password'), G(c.password)),
      O(t('Пароль показан один раз и нигде не хранится в открытом виде. Забыли: helpermcp admin reset', 'Shown once and never stored in clear. Lost it: helpermcp admin reset'))].join('\n'));
  } else if (arg !== '--install') console.log([G(t('Админ-панель', 'Admin panel')) + '   ' + base + '/admin', line(t('логин', 'login'), one.user), D(t('Пароль скрыт. Новый: helpermcp admin reset', 'The password is hidden. A new one: helpermcp admin reset'))].join('\n'));
  process.exit(0);
}
if (cmd === 'report') {
  const { load, report } = await import('./report.mjs'); const f = process.env.ACT_FILE || (process.env.STATE_FILE ? process.env.STATE_FILE.replace(/[^/\\]*$/, 'actions.jsonl') : '/data/actions.jsonl'), days = Number(process.argv[3] || 7), misses = [];
  try { for (const l of (await import('node:fs')).readFileSync(f.replace(/actions\.jsonl$/, 'misses.jsonl'), 'utf8').split('\n')) if (l) misses.push(JSON.parse(l)); } catch { /* none */ }
  const ev = load(f, days); console.log(ev.length ? report(ev, { misses }) : t('в журнале пока ничего нет за этот период', 'nothing in the log for that period yet')); process.exit(0);
}
if (cmd === 'link') { console.log(url + '/'); process.exit(0); }
if (cmd === 'connect') {
  const one = ONE[process.argv[3]];
  if (process.argv[3] && !one) { console.error(t('варианты: ', 'options: ') + Object.keys(ONE).join(', ')); process.exit(1); }
  console.log(one ? one() : connectText()); process.exit(0);
}
if (!KEY) { console.error(R('OPERATOR_KEY is not set')); process.exit(1); }
if (cmd === 'send') {
  const [session, file, destination] = process.argv.slice(3);
  try {
    if (!/^[a-z0-9-]{9}$/i.test(session || '') || !file || !destination) {
      throw new Error('Usage: node relay/cli.mjs send CODE FILE REMOTE_PATH');
    }
    const info = statSync(file);
    if (!info.isFile()) throw new Error('The local path must be a file.');
    const endpoint = new URL(`/s/${session.toUpperCase()}/upload`, PUBLIC || `http://127.0.0.1:${PORT}`);
    if (endpoint.protocol !== 'https:' && endpoint.hostname !== '127.0.0.1') throw new Error('Use an HTTPS relay.');
    endpoint.search = new URLSearchParams({ name: basename(file), path: destination });
    const source = createReadStream(file);
    try {
      const response = await fetch(endpoint, { method: 'POST', redirect: 'error', duplex: 'half',
        headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/octet-stream', 'content-length': String(info.size) },
        body: info.size ? source : undefined, signal: AbortSignal.timeout(3_900_000) });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) throw new Error(result?.error || `Upload failed (HTTP ${response.status})`);
      console.log(result.text || `Saved ${result.path} (${result.size} bytes)`);
    } finally { source.destroy(); }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  process.exit(0);
}
const draw = async (clear) => {
  try { const st = await get('/admin/status'); if (st.error) throw new Error(st.error); process.stdout.write((clear ? '\x1b[2J\x1b[H' : '') + render(st) + '\n'); }
  catch (e) { process.stdout.write((clear ? '\x1b[2J\x1b[H' : '') + R('● ' + t('сервер не отвечает: ', 'the relay is not answering: ') + e.message) + '\n'); }
};
if (cmd === 'panel') {
  process.stdout.write('\x1b[?25l'); process.on('SIGINT', () => { process.stdout.write('\x1b[?25h\n'); process.exit(0); });
  await draw(true); setInterval(() => draw(true), 2000);
} else { await draw(false); }
