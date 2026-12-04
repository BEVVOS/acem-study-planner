// ACEM Study Planner – Home Assistant app server (no dependencies, Node 20+).
// - Serves the tracker UI from ./public behind HA ingress (relative URLs only).
// - Key/value document store in /data/docs (shared across all devices).
// - Fetches the user's public iCloud calendar links for the page (browsers can't reach icloud.com directly).
// - Mirrors planned study sessions into an iCloud calendar over CalDAV.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PORT = +(process.env.PORT || 8099);
const PUBLIC = path.join(__dirname, 'public');
const DOCS = path.join(DATA, 'docs');
fs.mkdirSync(DOCS, { recursive: true });

const log = (...a) => console.log(new Date().toISOString(), ...a);

function readJSON(f, dflt) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return dflt; } }
function writeJSON(f, v) { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v)); fs.renameSync(t, f); }
function options() {
  const o = readJSON(path.join(DATA, 'options.json'), {});
  return {
    appleId: (o.icloud_apple_id || process.env.ICLOUD_APPLE_ID || '').trim(),
    appPassword: (o.icloud_app_password || process.env.ICLOUD_APP_PASSWORD || '').trim(),
    calName: (o.study_calendar_name || 'ACEM Study').trim(),
      };
}

// ---------- document store ----------
// Doc keys are slash paths like "settings" or "tracker/sessions"; stored as URL-encoded file names.
const docFile = (key) => path.join(DOCS, encodeURIComponent(key) + '.json');
const validKey = (k) => typeof k === 'string' && k.length > 0 && k.length < 300 && !k.includes('\0');
function docGet(key) { return readJSON(docFile(key), null); }
function docPut(key, val) { writeJSON(docFile(key), val); }
function docDel(key) { try { fs.unlinkSync(docFile(key)); } catch {} }
function docList(prefix) {
  return fs.readdirSync(DOCS).filter((f) => f.endsWith('.json'))
    .map((f) => decodeURIComponent(f.slice(0, -5)))
    .filter((k) => k.startsWith(prefix || ''))
    .map((k) => ({ key: k, value: docGet(k) }));
}

// ---------- iCloud public calendar fetch (proxy for the page; browsers can't fetch icloud.com directly) ----------
async function fetchIcs(raw) {
  const url = String(raw || '').trim().replace(/^webcals?:\/\//i, 'https://');
  if (!(process.env.ALLOW_HTTP_ICS ? /^https?:\/\/\S+$/i : /^https:\/\/\S+$/i).test(url)) throw Object.assign(new Error('not an https calendar link'), { code: 400 });
  const r = await fetch(url, { headers: { 'User-Agent': 'acem-study-planner' }, signal: AbortSignal.timeout(45000) });
  if (!r.ok) throw Object.assign(new Error('calendar server answered HTTP ' + r.status), { code: 502 });
  const text = await r.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw Object.assign(new Error('that link did not return a calendar'), { code: 502 });
  return text;
}

// ---------- iCloud CalDAV writer ----------
// Only touches events whose UID ends with @acem-tracker, in one named calendar.
const CALDAV_ROOT = process.env.CALDAV_ROOT || 'https://caldav.icloud.com/';
const STATE_FILE = path.join(DATA, 'caldav-state.json');
let caldav = { calendarUrl: null, status: 'idle', lastSync: null, error: null, counts: null };
let state = readJSON(STATE_FILE, { calendarUrl: null, calName: null, uids: {} });

async function dav(method, url, { body, depth, headers = {} } = {}) {
  const o = options();
  const auth = 'Basic ' + Buffer.from(o.appleId + ':' + o.appPassword).toString('base64');
  for (let hop = 0; hop < 5; hop++) {
    const h = { Authorization: auth, 'User-Agent': 'acem-study-planner', ...headers };
    if (depth !== undefined) h.Depth = String(depth);
    if (body && !h['Content-Type']) h['Content-Type'] = 'application/xml; charset=utf-8';
    // Redirects are followed by hand: fetch drops Authorization on cross-host redirects,
    // and iCloud redirects caldav.icloud.com to a pNN-caldav host.
    const r = await fetch(url, { method, headers: h, body, redirect: 'manual' });
    if ([301, 302, 307, 308].includes(r.status) && r.headers.get('location')) {
      url = new URL(r.headers.get('location'), url).href; continue;
    }
    const text = await r.text();
    return { status: r.status, text, url };
  }
  throw new Error('too many redirects');
}
// Tiny namespace-agnostic XML helpers (enough for CalDAV multistatus replies).
const tag = (name) => new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'gi');
const all = (xml, name) => [...xml.matchAll(tag(name))].map((m) => m[1]);
const first = (xml, name) => all(xml, name)[0];
const unxml = (s) => (s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
const hrefIn = (xml) => unxml(first(xml || '', 'href'));

async function findCalendar() {
  const o = options();
  let r = await dav('PROPFIND', CALDAV_ROOT, { depth: 0, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>' });
  if (r.status === 401) throw new Error('iCloud rejected the Apple ID or app-specific password');
  if (r.status !== 207) throw new Error('principal lookup failed: HTTP ' + r.status);
  const principal = new URL(hrefIn(first(r.text, 'current-user-principal')), r.url).href;
  r = await dav('PROPFIND', principal, { depth: 0, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>' });
  if (r.status !== 207) throw new Error('calendar home lookup failed: HTTP ' + r.status);
  const home = new URL(hrefIn(first(r.text, 'calendar-home-set')), r.url).href;
  r = await dav('PROPFIND', home, { depth: 1, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/></d:prop></d:propfind>' });
  if (r.status !== 207) throw new Error('calendar list failed: HTTP ' + r.status);
  for (const resp of all(r.text, 'response')) {
    const isCal = /<(?:[\w-]+:)?calendar\b/i.test(first(resp, 'resourcetype') || '');
    if (isCal && unxml(first(resp, 'displayname')) === o.calName) return new URL(hrefIn(resp), r.url).href;
  }
  // Not found: create it.
  const url = home.replace(/\/?$/, '/') + crypto.randomUUID().toUpperCase() + '/';
  const esc = o.calName.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  r = await dav('MKCALENDAR', url, { body: `<?xml version="1.0"?><c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><d:set><d:prop><d:displayname>${esc}</d:displayname><a:calendar-color>#7C3AEDFF</a:calendar-color><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set></d:prop></d:set></c:mkcalendar>` });
  if (r.status !== 201) throw new Error(`calendar "${o.calName}" not found and could not be created (HTTP ${r.status}); create it in Apple Calendar`);
  log('created iCloud calendar', o.calName);
  return url;
}

// ---- iCalendar building ----
const icsEsc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line) { const out = []; while (line.length > 74) { out.push(line.slice(0, 74)); line = ' ' + line.slice(74); } out.push(line); return out.join('\r\n'); }
const ymd = (d) => d.replace(/-/g, '');
function nextDay(d) { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); }
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const VTZ = ['BEGIN:VTIMEZONE', 'TZID:Australia/Brisbane', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+1000', 'TZOFFSETTO:+1000', 'TZNAME:AEST', 'END:STANDARD', 'END:VTIMEZONE'];
function cleanUid(u) { u = String(u || '').replace(/[^\w.@-]/g, '-'); return u.endsWith('@acem-tracker') ? u : u + '@acem-tracker'; }

// Event shape from the UI: { uid, date:'YYYY-MM-DD', until?:'YYYY-MM-DD' (all-day, inclusive), start?:'HH:MM', end?:'HH:MM', title, description? }
function buildIcs(ev) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ACEM Study Planner//EN', 'CALSCALE:GREGORIAN'];
  const timed = ev.start && ev.end;
  if (timed) L.push(...VTZ);
  L.push('BEGIN:VEVENT', 'UID:' + ev.uid, 'DTSTAMP:' + stamp());
  if (timed) {
    const endDate = ev.end <= ev.start ? nextDay(ev.date) : ev.date;
    L.push(`DTSTART;TZID=Australia/Brisbane:${ymd(ev.date)}T${ev.start.replace(':', '')}00`);
    L.push(`DTEND;TZID=Australia/Brisbane:${ymd(endDate)}T${ev.end.replace(':', '')}00`);
  } else {
    const last = ev.until && ev.until >= ev.date ? ev.until : ev.date; // all-day, possibly several days
    L.push('DTSTART;VALUE=DATE:' + ymd(ev.date), 'DTEND;VALUE=DATE:' + ymd(nextDay(last)));
  }
  L.push('SUMMARY:' + icsEsc(ev.title || 'Study'));
  if (ev.description) L.push('DESCRIPTION:' + icsEsc(ev.description));
  L.push('TRANSP:' + (timed ? 'OPAQUE' : 'TRANSPARENT'), 'END:VEVENT', 'END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
function normalise(list) {
  const out = {};
  for (const e of Array.isArray(list) ? list : []) {
    if (!e || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) continue;
    if ((e.start && !/^\d{2}:\d{2}$/.test(e.start)) || (e.end && !/^\d{2}:\d{2}$/.test(e.end))) continue;
    const uid = cleanUid(e.uid || `study-${e.date}-${e.start || 'day'}`);
    out[uid] = { uid, date: e.date, until: /^\d{4}-\d{2}-\d{2}$/.test(e.until || '') ? e.until : null, start: e.start || null, end: e.end || null, title: String(e.title || 'Study').slice(0, 200), description: String(e.description || '').slice(0, 2000) };
  }
  return out;
}
const hashEv = (ev) => crypto.createHash('sha1').update(JSON.stringify(ev)).digest('hex');

let syncTimer = null, syncing = false, syncAgain = false;
function scheduleSync(ms = 5000) { clearTimeout(syncTimer); syncTimer = setTimeout(runSync, ms); }
async function runSync() {
  if (syncing) { syncAgain = true; return; }
  const o = options();
  if (!o.appleId || !o.appPassword) { caldav = { ...caldav, status: 'disabled', error: 'Apple ID / app-specific password not set in the app options' }; return; }
  syncing = true; caldav.status = 'syncing';
  try {
    if (!state.calendarUrl || state.calName !== o.calName) {
      state = { calendarUrl: await findCalendar(), calName: o.calName, uids: state.calName === o.calName ? state.uids : {} };
      writeJSON(STATE_FILE, state);
    }
    const want = normalise((docGet('study-events') || {}).events);
    let put = 0, del = 0, failed = 0;
    const jobs = [];
    for (const [uid, ev] of Object.entries(want)) {
      const h = hashEv(ev);
      if (state.uids[uid] === h) continue;
      jobs.push(async () => {
        const r = await dav('PUT', state.calendarUrl + encodeURIComponent(uid) + '.ics', { body: buildIcs(ev), headers: { 'Content-Type': 'text/calendar; charset=utf-8' } });
        if (r.status >= 200 && r.status < 300) { state.uids[uid] = h; put++; }
        else if (r.status === 404 || r.status === 403) { state.calendarUrl = null; throw new Error('study calendar disappeared; will look for it again'); }
        else { failed++; log('PUT failed', uid, r.status); }
      });
    }
    for (const uid of Object.keys(state.uids)) {
      if (want[uid]) continue;
      jobs.push(async () => {
        const r = await dav('DELETE', state.calendarUrl + encodeURIComponent(uid) + '.ics');
        if ((r.status >= 200 && r.status < 300) || r.status === 404) { delete state.uids[uid]; del++; }
        else { failed++; log('DELETE failed', uid, r.status); }
      });
    }
    // Run 4 at a time to stay polite with iCloud.
    for (let i = 0; i < jobs.length; i += 4) {
      await Promise.all(jobs.slice(i, i + 4).map((j) => j()));
      writeJSON(STATE_FILE, state);
    }
    caldav = { calendarUrl: state.calendarUrl, status: failed ? 'partial' : 'ok', lastSync: new Date().toISOString(), error: failed ? failed + ' events failed, will retry' : null, counts: { total: Object.keys(want).length, added_or_updated: put, removed: del } };
    log('caldav sync', JSON.stringify(caldav.counts), failed ? failed + ' failed' : '');
    if (failed) scheduleSync(10 * 60 * 1000);
  } catch (e) {
    writeJSON(STATE_FILE, state);
    caldav = { ...caldav, status: 'error', error: String(e.message || e) };
    log('caldav error', e.message);
    scheduleSync(15 * 60 * 1000);
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; scheduleSync(1000); }
  }
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req, limit = 5e6) {
  return new Promise((ok, fail) => {
    let n = 0; const parts = [];
    req.on('data', (c) => { n += c.length; if (n > limit) { fail(new Error('too large')); req.destroy(); } else parts.push(c); });
    req.on('end', () => { try { ok(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : null); } catch (e) { fail(e); } });
    req.on('error', fail);
  });
}
// Only the Supervisor's ingress proxy may connect (plus localhost for testing).
const ALLOWED = new Set(['172.30.32.2', '127.0.0.1', '::1', '::ffff:172.30.32.2', '::ffff:127.0.0.1']);

const server = http.createServer(async (req, res) => {
  if (!ALLOWED.has(req.socket.remoteAddress) && !process.env.ALLOW_ANY) return send(res, 403, { error: 'forbidden' });
  const u = new URL(req.url, 'http://x');
  const p = decodeURIComponent(u.pathname);
  try {
    if (p === '/api/doc') {
      const key = u.searchParams.get('key');
      if (!validKey(key)) return send(res, 400, { error: 'bad key' });
      if (req.method === 'GET') return send(res, 200, { key, value: docGet(key) });
      if (req.method === 'PUT') {
        const body = await readBody(req); docPut(key, body?.value ?? null);
        if (key === 'study-events') scheduleSync();
        return send(res, 200, { ok: true });
      }
      if (req.method === 'DELETE') { docDel(key); return send(res, 200, { ok: true }); }
    }
    if (p === '/api/docs' && req.method === 'GET') return send(res, 200, docList(u.searchParams.get('prefix') || ''));
    if (p === '/api/fetch-ics' && req.method === 'GET') {
      try { return send(res, 200, await fetchIcs(u.searchParams.get('url')), 'text/calendar; charset=utf-8'); }
      catch (e) { return send(res, e.code || 502, { error: String(e.message || e) }); }
    }
    if (p === '/api/study-sync' && req.method === 'GET') return send(res, 200, { ...caldav, configured: !!(options().appleId && options().appPassword), calendarName: options().calName });
    if (p === '/api/study-sync' && req.method === 'POST') { scheduleSync(100); return send(res, 202, { ok: true }); }
    if (p === '/api/whoami') return send(res, 200, { id: req.headers['x-remote-user-id'] || null, name: req.headers['x-remote-user-display-name'] || req.headers['x-remote-user-name'] || null });
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method' });
    // Static files
    const f = path.normalize(path.join(PUBLIC, p === '/' ? 'index.html' : p));
    if (!f.startsWith(PUBLIC)) return send(res, 403, { error: 'forbidden' });
    fs.readFile(f, (err, buf) => err ? send(res, 404, 'not found', 'text/plain') : send(res, 200, buf, MIME[path.extname(f)] || 'application/octet-stream'));
  } catch (e) {
    send(res, 500, { error: String(e.message || e) });
  }
});

server.listen(PORT, () => {
  log('ACEM Study Planner listening on', PORT, 'data in', DATA);
  scheduleSync(3000);
  setInterval(() => scheduleSync(100), 6 * 60 * 60 * 1000); // safety re-sync every 6 h
});
