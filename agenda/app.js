/* Agenda — PWA collegata a Google Calendar.
 * Nessun dato personale in questo file: nome ed email della persona da invitare
 * e l'ID client si impostano dall'app e restano nel localStorage del telefono.
 * Il parser delle frasi è puro (nessun DOM) ed è esportato per i test con Node.
 */
'use strict';

/* ================= Costanti e utilità pure ================= */
const TZ = 'Europe/Rome';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const HI_PREFIX = '[ALTA]';
const HI_COLOR = '11';
const MAX_REM = 5;
const DEF_REM = [60, 120, 1440, 2880, 10080];
const REM = [{m:0,l:"All'ora"},{m:60,l:'1 ora'},{m:120,l:'2 ore'},{m:1440,l:'1 giorno'},{m:2880,l:'2 giorni'},{m:4320,l:'3 giorni'},{m:10080,l:'1 settimana'}];
const REP = [{v:'',l:'Una volta'},{v:'DAILY',l:'Ogni giorno'},{v:'WEEKLY',l:'Ogni settimana'},{v:'MONTHLY',l:'Ogni mese'},{v:'YEARLY',l:'Ogni anno'}];
const DUR = [{m:15,l:'15 min'},{m:30,l:'30 min'},{m:60,l:'1 ora'},{m:120,l:'2 ore'},{m:240,l:'4 ore'}];

const pad = n => String(n).padStart(2, '0');
const isoD = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const fmtLocal = d => isoD(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':00';
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const day0 = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const toMin = s => { const [a, b] = s.split(':').map(Number); return a * 60 + b; };
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/* ================= Interpretazione delle frasi (pura) ================= */
const B1 = '(?<![\\wÀ-ÿ])', B2 = '(?![\\wÀ-ÿ])';
const rx = s => new RegExp(B1 + '(?:' + s + ')' + B2, 'i');
const WDN = ['domenica','lunedi','martedi','mercoledi','giovedi','venerdi','sabato'];
const WDRE = 'luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica';
const MO = ['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
const noAcc = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function nextWd(name, allowToday, now) {
  const i = WDN.indexOf(noAcc(name)); const t = day0(now);
  let d = (i - t.getDay() + 7) % 7; if (d === 0 && !allowToday) d = 7;
  return addDays(t, d);
}
function fixYear(d, mi, y, now) {
  const t = day0(now);
  const yr = y ? (y.length === 2 ? 2000 + (+y) : +y) : t.getFullYear();
  let dt = new Date(yr, mi, d);
  if (mi < 0 || mi > 11 || dt.getMonth() !== mi) return null;
  if (!y && dt < t) dt = new Date(yr + 1, mi, d);
  return isoD(dt);
}
// Ore senza "pomeriggio/sera": 1–7 diventano 13–19 (nessuno fissa appuntamenti alle 3 di notte).
function hm(H, M, suf) {
  let x = +H; const m = M ? +M : 0;
  if (suf && /pomer|sera|notte/i.test(suf) && x < 12) x += 12;
  else if (!suf && x >= 1 && x <= 7) x += 12;
  if (x > 23 || m > 59) return null;
  return pad(x) + ':' + pad(m);
}

/**
 * Interpreta una frase italiana in un appuntamento.
 * opts.now: data di riferimento (per i test); opts.spouseName: nome della persona da invitare.
 */
function parsePhrase(text, opts = {}) {
  const now = opts.now ? new Date(opts.now) : new Date();
  let t = ' ' + String(text).replace(/\s+/g, ' ') + ' ';
  const o = {title:'', date:isoD(now), time:'', dur:60, place:'', repeat:'', prio:false, invite:false, notes:''};
  const cut = re => { const m = t.match(re); if (m) t = t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length); return m; };
  let m, dateSet = false;
  const SUF = '(?:\\s+(del pomeriggio|di pomeriggio|nel pomeriggio|del mattino|di mattina|della sera|di sera|di notte|pomeriggio|mattina|sera))?';

  // Ora
  if ((m = cut(rx('dalle\\s+(\\d{1,2})(?:[:.](\\d{2}))?\\s+alle\\s+(\\d{1,2})(?:[:.](\\d{2}))?' + SUF)))) {
    const a = hm(m[1], m[2], m[5]), b = hm(m[3], m[4], m[5] || (+m[3] < +m[1] ? 'pomeriggio' : null));
    if (a) { o.time = a; if (b) { const d = toMin(b) - toMin(a); if (d > 0) o.dur = d; } }
  } else if ((m = cut(rx('(?:alle ore|alle|ore|per le|verso le|entro le)\\s+(\\d{1,2})(?:[:.](\\d{2}))?' + SUF)))) {
    const a = hm(m[1], m[2], m[3]); if (a) o.time = a;
  } else if (cut(rx('a mezzogiorno|mezzogiorno'))) o.time = '12:00';
  else if ((m = cut(rx('(\\d{1,2}):(\\d{2})')))) { const a = hm(m[1], m[2], 'x'); if (a) o.time = a; }

  // Durata
  if ((m = cut(rx('per\\s+(\\d+)\\s+or[ae]')))) o.dur = +m[1] * 60;
  else if ((m = cut(rx('per\\s+(\\d+)\\s+minuti')))) o.dur = +m[1];
  else if (cut(rx("per\\s+mezz['’]?ora|mezz['’]?ora"))) o.dur = 30;
  else if (cut(rx("per\\s+un['’]?ora"))) o.dur = 60;

  // Ricorrenza
  if (cut(rx('ogni giorno|tutti i giorni|ogni mattina|ogni sera|quotidianamente'))) o.repeat = 'DAILY';
  else if ((m = cut(rx('(?:ogni|tutti i)\\s+(' + WDRE + ')')))) { o.repeat = 'WEEKLY'; o.date = isoD(nextWd(m[1], true, now)); dateSet = true; }
  else if (cut(rx('ogni settimana|settimanale|settimanalmente'))) o.repeat = 'WEEKLY';
  else if (cut(rx('ogni mese|mensile|mensilmente'))) o.repeat = 'MONTHLY';
  else if (cut(rx('ogni anno|annuale|annualmente'))) o.repeat = 'YEARLY';

  // Data
  if (!dateSet) {
    if (cut(rx('dopodomani'))) o.date = isoD(addDays(now, 2));
    else if (cut(rx('domani'))) o.date = isoD(addDays(now, 1));
    else if (cut(rx('oggi'))) { /* già oggi */ }
    else if ((m = cut(rx('(?:tra|fra)\\s+(\\d+)\\s+giorni')))) o.date = isoD(addDays(now, +m[1]));
    else if (cut(rx('(?:tra|fra) una settimana'))) o.date = isoD(addDays(now, 7));
    else if ((m = cut(rx("(?:il\\s+|l['’])?(\\d{1,2})\\s+(" + MO.join('|') + ")(?:\\s+(\\d{4}))?")))) { const r = fixYear(+m[1], MO.indexOf(m[2].toLowerCase()), m[3], now); if (r) o.date = r; }
    else if ((m = cut(rx('(?:il\\s+)?(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?')))) { const r = fixYear(+m[1], +m[2] - 1, m[3], now); if (r) o.date = r; }
    else if ((m = cut(rx('(?:(?:il|la)\\s+)?(?:prossim[oa]\\s+)?(' + WDRE + ')(?:\\s+prossim[oa])?')))) o.date = isoD(nextWd(m[1], false, now));
  }

  // Fascia del giorno senza ora precisa
  if (cut(rx('stamattina|in mattinata|di mattina|la mattina|mattina'))) { if (!o.time) o.time = '09:00'; }
  else if (cut(rx('nel pomeriggio|di pomeriggio|il pomeriggio|pomeriggio'))) { if (!o.time) o.time = '15:00'; }
  else if (cut(rx('stasera|in serata|di sera|la sera|sera'))) { if (!o.time) o.time = '20:00'; }

  // Priorità
  if (cut(rx('priorità alta|alta priorità|priorita alta|alta priorita|urgentissimo|urgente|importantissimo|importante'))) o.prio = true;

  // Invito: "mia moglie" oppure il nome impostato nell'app
  const who = ['mia moglie'];
  const sp = String(opts.spouseName || '').trim();
  if (sp) who.push(escRe(sp));
  const W = who.join('|');
  if (cut(rx('(?:con|invita|insieme a|avvisa)\\s+(?:' + W + ')'))) o.invite = true;
  else if (rx(W).test(t)) o.invite = true;

  // Luogo
  if ((m = cut(/\s(?:presso|al negozio)\s+([^,;]+?)(?=\s*(?:[,;]|$))/i))) o.place = m[1].trim();
  else if ((m = cut(/\s(?:in\s+)?((?:via|viale|piazza|piazzale|corso|largo)\s+[^,;]+?)(?=\s*(?:[,;]|$))/i))) o.place = m[1].trim();

  // Titolo: ciò che resta, ripulito
  let ti = t.replace(/\s+/g, ' ').trim().replace(/^(?:ricordami\s+(?:di\s+)?|ricorda\s+(?:di\s+)?|devo\s+|aggiungi\s+|segna\s+|metti\s+|crea\s+)/i, '');
  for (let i = 0; i < 3; i++) {
    ti = ti.replace(/^(?:il|la|lo|alle|e|di|per|con)\s+/i, '')
           .replace(/\s+(?:il|la|lo|alle|a|e|di|per|con|da)$/i, '')
           .replace(/^[,.;:\-–\s]+|[,.;:\-–\s]+$/g, '');
  }
  o.title = ti ? ti[0].toUpperCase() + ti.slice(1) : '';
  return o;
}

/**
 * Trasforma la scheda compilata nel corpo per Calendar API events.insert.
 * Restituisce {body, sendUpdates} oppure {error}.
 */
function buildEvent(c, s) {
  const title = String(c.title || '').trim();
  if (!title) return {error: 'Scrivi cosa devi fare'};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date || '')) return {error: 'Scegli una data'};
  const time = c.time || '09:00';
  const [y, mo, g] = c.date.split('-').map(Number), [hh, mm] = time.split(':').map(Number);
  const st = new Date(y, mo - 1, g, hh, mm);
  const en = new Date(st.getTime() + (c.time ? c.dur : 15) * 60000);
  const att = [];
  if (c.invite) {
    if (!s.spouseEmail) return {error: 'Imposta l\'email della persona da invitare in ⚙︎'};
    att.push({email: s.spouseEmail, displayName: s.spouseName || undefined});
  }
  if (c.other) { if (EMAIL_RE.test(c.other)) att.push({email: c.other}); else return {error: 'Email invitato non valida'}; }
  const rem = [...new Set(c.rem || [])].sort((a, b) => a - b).slice(0, MAX_REM);
  const body = {
    summary: (c.prio ? HI_PREFIX + ' ' : '') + title,
    start: {dateTime: fmtLocal(st), timeZone: TZ},
    end: {dateTime: fmtLocal(en), timeZone: TZ},
    reminders: {useDefault: false, overrides: rem.map(m => ({method: 'popup', minutes: m}))}
  };
  if (c.prio) body.colorId = HI_COLOR;
  if (c.place) body.location = c.place;
  if (c.notes) body.description = c.notes;
  if (c.repeat) body.recurrence = ['RRULE:FREQ=' + c.repeat];
  if (att.length) body.attendees = att;
  return {body, sendUpdates: att.length ? 'all' : 'none'};
}

/** Alta priorità in lettura: solo il prefisso [ALTA] nel titolo (il colore rosso da solo non basta). */
const isHigh = summary => /^\s*\[ALTA\]/i.test(String(summary || ''));

/** File .iCalendar dalle richieste in coda (orari locali Europe/Rome). */
function buildIcs(items, stampDate) {
  const f = s => s.replace(/[-:]/g, '').slice(0, 15);
  const esc = s => (s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const stamp = (stampDate || new Date()).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Agenda//IT', 'CALSCALE:GREGORIAN'];
  items.forEach((it, i) => {
    const r = it.body;
    L.push('BEGIN:VEVENT', 'UID:agenda-' + (it.id || i) + '@agenda.local', 'DTSTAMP:' + stamp,
      'DTSTART;TZID=' + TZ + ':' + f(r.start.dateTime), 'DTEND;TZID=' + TZ + ':' + f(r.end.dateTime), 'SUMMARY:' + esc(r.summary));
    if (r.location) L.push('LOCATION:' + esc(r.location));
    if (r.description) L.push('DESCRIPTION:' + esc(r.description));
    if (r.recurrence) L.push(...r.recurrence);
    (r.attendees || []).forEach(a => L.push('ATTENDEE;RSVP=TRUE:mailto:' + a.email));
    ((r.reminders && r.reminders.overrides) || []).forEach(a =>
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(r.summary), 'TRIGGER:-PT' + a.minutes + 'M', 'END:VALARM'));
    L.push('END:VEVENT');
  });
  L.push('END:VCALENDAR');
  return L.join('\r\n');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {parsePhrase, buildEvent, buildIcs, isHigh, DEF_REM, HI_PREFIX, HI_COLOR};
}

/* ================= Da qui in giù: solo browser ================= */
if (typeof document !== 'undefined') (function () {

const $ = id => document.getElementById(id);
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
const romeKey = d => new Intl.DateTimeFormat('sv-SE', {timeZone: TZ}).format(d);
const romeTime = d => new Intl.DateTimeFormat('it-IT', {timeZone: TZ, hour: '2-digit', minute: '2-digit'}).format(d);
function h(tag, a, ...kids) {
  const e = document.createElement(tag);
  if (a) for (const k in a) {
    const v = a[k]; if (v == null || v === false) continue;
    if (k.startsWith('on')) e[k] = v; else if (k === 'cls') e.className = v;
    else if (['checked', 'value', 'disabled'].includes(k)) e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(String(c))); }
  return e;
}
let tt;
function toast(m, ms = 2800) { const t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), ms); }

/* ---------- Stato ---------- */
const settings = Object.assign({spouseName: '', spouseEmail: '', clientId: ''}, LS.get('ag.settings', {}));
const clientId = () => (window.AGENDA_CONFIG && window.AGENDA_CONFIG.clientId) || settings.clientId || '';
let templates = LS.get('ag.tpl', []), queue = LS.get('ag.queue', []);
let events = [], filter = 'all', loading = false, lastSync = null;
const spouseLabel = () => settings.spouseName || 'la persona impostata';

/* ---------- Accesso Google (Google Identity Services, token model) ---------- */
let token = LS.get('ag.token', null), tokenClient = null, pendingAfterLogin = null;
const hasToken = () => !!(token && token.t && token.exp > Date.now() + 60000);
function initGis() {
  if (tokenClient || !clientId()) return !!tokenClient;
  const o2 = window.google && google.accounts && google.accounts.oauth2;
  if (!o2) return false;
  tokenClient = o2.initTokenClient({
    client_id: clientId(),
    scope: SCOPE,
    callback: resp => {
      if (!resp || resp.error || !resp.access_token) { toast('Accesso non riuscito' + (resp && resp.error ? ' (' + resp.error + ')' : '')); return; }
      token = {t: resp.access_token, exp: Date.now() + (+resp.expires_in || 3600) * 1000};
      LS.set('ag.token', token);
      toast('Collegato a Google Calendar');
      render(); load();
      if (queue.length) retryQueue(true);
      const next = pendingAfterLogin; pendingAfterLogin = null; if (next) next();
    },
    error_callback: err => { toast(err && err.type === 'popup_closed' ? 'Accesso annullato' : 'Il popup di Google non si è aperto: riprova'); }
  });
  return true;
}
// Va chiamata direttamente da un tocco, altrimenti il browser blocca il popup.
function login(after) {
  if (!clientId()) { openSettings(); toast('Prima inserisci l\'ID client OAuth'); return; }
  if (!initGis()) { toast('Google non ancora caricato: riprova tra un attimo'); return; }
  pendingAfterLogin = after || null;
  tokenClient.requestAccessToken({prompt: ''});
}
function logout() {
  if (token && token.t && window.google && google.accounts && google.accounts.oauth2) {
    try { google.accounts.oauth2.revoke(token.t, () => {}); } catch (e) {}
  }
  token = null; LS.del('ag.token'); events = []; lastSync = null; LS.del('ag.cache');
  render(); toast('Disconnesso');
}
(function waitGis(n) { if (initGis() || n > 60 || !clientId()) { render(); return; } setTimeout(() => waitGis(n + 1), 250); })(0);

/* ---------- Calendar API ---------- */
async function gapi(path, opts = {}) {
  if (!hasToken()) { const e = new Error('auth'); e.auth = true; throw e; }
  const r = await fetch(API + path, Object.assign({}, opts, {headers: {Authorization: 'Bearer ' + token.t, 'Content-Type': 'application/json'}}));
  if (r.status === 401) { token = null; LS.del('ag.token'); const e = new Error('auth'); e.auth = true; throw e; }
  if (!r.ok) {
    let msg = ''; try { msg = (await r.json()).error.message; } catch (e) {}
    const e = new Error(msg || ('HTTP ' + r.status)); e.status = r.status; throw e;
  }
  return r.status === 204 ? null : r.json();
}
const isNetErr = e => e instanceof TypeError || (e && e.status >= 500) || (e && e.status === 429);

function norm(e) {
  const s = e.start || {}; let key, time = '', start;
  if (s.dateTime) { start = new Date(s.dateTime); if (isNaN(start)) return null; key = romeKey(start); time = romeTime(start); }
  else if (s.date) { key = s.date; start = new Date(s.date + 'T00:00:00'); } else return null;
  const sum = String(e.summary || '(senza titolo)');
  const hi = isHigh(sum);
  const link = typeof e.htmlLink === 'string' && e.htmlLink.startsWith('https://') ? e.htmlLink : '';
  return {id: e.id, seriesId: e.recurringEventId || '', key, time, start, title: sum.replace(/^\s*\[ALTA\]\s*/i, ''), hi,
    place: e.location ? String(e.location) : '', rec: !!(e.recurringEventId || e.recurrence), link};
}
async function load() {
  if (loading || !hasToken()) { render(); return; }
  loading = true; $('refresh').classList.add('spinning'); renderFresh();
  try {
    const st = day0(new Date()), en = addDays(st, 31);
    let items = [], pageToken = '';
    do {
      const q = new URLSearchParams({timeMin: st.toISOString(), timeMax: en.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250', timeZone: TZ});
      if (pageToken) q.set('pageToken', pageToken);
      const r = await gapi('?' + q);
      items = items.concat(r.items || []); pageToken = r.nextPageToken || '';
    } while (pageToken && items.length < 1000);
    events = items.filter(e => e.status !== 'cancelled').map(norm).filter(Boolean).sort((a, b) => a.start - b.start);
    lastSync = new Date(); banner('');
    LS.set('ag.cache', {t: Date.now(), events: events.map(e => Object.assign({}, e, {start: e.start.toISOString()}))});
  } catch (err) {
    if (err.auth) banner('');
    else if (isNetErr(err) && !navigator.onLine) banner('Sei offline: vedi l\'ultima copia salvata.');
    else banner('Non riesco a leggere il calendario (' + err.message + '). Tocca ⟳ per riprovare.');
  }
  loading = false; $('refresh').classList.remove('spinning'); render();
}
function banner(m) { $('banner').replaceChildren(...(m ? [h('div', {cls: 'banner'}, m)] : [])); }

/* ---------- Vista ---------- */
function dayLabel(key) {
  const t = isoD(new Date()), tm = isoD(addDays(new Date(), 1));
  const [y, m, g] = key.split('-').map(Number);
  const s = new Date(y, m - 1, g).toLocaleDateString('it-IT', {weekday: 'long', day: 'numeric', month: 'long'});
  return key === t ? 'Oggi · ' + s : key === tm ? 'Domani · ' + s : s;
}
function visible() {
  const tk = isoD(new Date()), wk = isoD(addDays(new Date(), 7));
  return events.filter(e => e.key >= tk && (filter === 'all' || (filter === 'today' && e.key === tk) || (filter === 'week' && e.key < wk) || (filter === 'hi' && e.hi)));
}
function renderConnect() {
  const box = $('connectBox');
  if (hasToken()) { box.replaceChildren(); return; }
  if (!clientId()) {
    box.replaceChildren(h('div', {cls: 'connect'},
      h('h2', {}, 'Collega Google Calendar'),
      h('div', {cls: 'small'}, 'Serve una volta sola: incolla l\'ID client OAuth creato su Google Cloud Console (termina con .apps.googleusercontent.com).'),
      h('button', {cls: 'save', onclick: openSettings}, 'Inserisci ID client')));
    return;
  }
  box.replaceChildren(h('div', {cls: 'connect'},
    h('h2', {}, token ? 'Sessione scaduta' : 'Collega Google Calendar'),
    h('div', {cls: 'small'}, token ? 'Google fa scadere l\'accesso dopo circa un\'ora: un tocco e riparti.' : 'Accedi con il tuo account Google per leggere e scrivere gli appuntamenti.'),
    h('button', {cls: 'save', onclick: () => login()}, 'Accedi con Google')));
}
function render() {
  $('today').textContent = new Date().toLocaleDateString('it-IT', {weekday: 'long', day: 'numeric', month: 'long'});
  renderConnect();
  const tk = isoD(new Date()), wk = isoD(addDays(new Date(), 7)), fut = events.filter(e => e.key >= tk);
  const has = lastSync != null;
  const st = (k, n, l, cls) => h('button', {cls: 'stat' + (cls ? ' ' + cls : '') + (filter === k ? ' on' : ''), onclick: () => { filter = filter === k ? 'all' : k; render(); }}, h('b', {}, has ? n : '–'), h('span', {}, l));
  $('stats').replaceChildren(
    st('today', fut.filter(e => e.key === tk).length, 'Oggi'),
    st('week', fut.filter(e => e.key < wk).length, '7 giorni'),
    st('hi', fut.filter(e => e.hi).length, '🔴 Priorità', 'hot'));
  renderQueue(); renderTpl();
  const list = visible(); const out = [];
  if (!has && !list.length) {
    out.push(h('div', {cls: 'empty'}, hasToken() ? [h('span', {cls: 'spin'}), ' Carico il calendario…'] : 'Accedi per vedere i prossimi 30 giorni.'));
  } else if (!list.length) {
    out.push(h('div', {cls: 'empty'}, filter === 'all' ? 'Nessun impegno nei prossimi 30 giorni. Aggiungine uno qui sotto.' : 'Niente da mostrare con questo filtro.'));
  } else {
    let cur = '';
    for (const e of list) { if (e.key !== cur) { cur = e.key; out.push(h('div', {cls: 'dayh'}, dayLabel(cur))); } out.push(evRow(e)); }
  }
  if (filter !== 'all') out.unshift(h('div', {cls: 'chips', style: 'margin:4px 0'}, h('button', {cls: 'chip on', onclick: () => { filter = 'all'; render(); }}, '✕ ' + ({today: 'Solo oggi', week: 'Prossimi 7 giorni', hi: 'Solo alta priorità'})[filter])));
  $('list').replaceChildren(...out); renderFresh();
}
function evRow(e) {
  const wrap = h('div', {cls: 'ev' + (e.hi ? ' hi' : '')});
  const del = h('button', {cls: 'del', title: 'Elimina', 'aria-label': 'Elimina'}, '🗑');
  const actions = h('div', {style: 'display:flex;flex-direction:column;gap:6px;align-items:flex-end'}, del);
  let armed = null;
  const disarm = () => { clearTimeout(armed); armed = null; actions.replaceChildren(del); };
  async function doDelete(id, label) {
    actions.replaceChildren(h('span', {cls: 'spin'}));
    try {
      await gapi('/' + encodeURIComponent(id) + '?sendUpdates=all', {method: 'DELETE'});
      events = events.filter(x => id === e.seriesId ? x.seriesId !== id : x !== e);
      toast(label); render();
    } catch (err) {
      if (err.auth) { toast('Accedi di nuovo, poi riprova'); render(); }
      else if (err.status === 410) { events = events.filter(x => x !== e); render(); }
      else { toast('Eliminazione non riuscita' + (navigator.onLine ? '' : ': sei offline')); disarm(); }
    }
  }
  // Primo tocco: arma. Secondo tocco (entro 5 s): conferma.
  del.onclick = () => {
    if (!hasToken()) { toast('Accedi per eliminare'); return; }
    const btns = [h('button', {cls: 'del arm', onclick: () => doDelete(e.id, 'Eliminato dal calendario')}, e.rec ? 'Solo questa' : 'Elimina?')];
    if (e.rec && e.seriesId) btns.push(h('button', {cls: 'del arm', onclick: () => doDelete(e.seriesId, 'Serie eliminata')}, 'Tutta la serie'));
    btns.push(h('button', {cls: 'del', onclick: disarm}, '✕'));
    actions.replaceChildren(...btns);
    armed = setTimeout(disarm, 5000);
  };
  const title = h('div', {cls: 'ti'}, e.hi ? h('span', {cls: 'badge'}, 'ALTA') : null, e.title);
  const meta = [e.place ? '📍 ' + e.place : '', e.rec ? '↻ ricorrente' : ''].filter(Boolean).join(' · ');
  const bodyKids = [title, meta ? h('div', {cls: 'me'}, meta) : null];
  wrap.append(h('div', {cls: 't'}, e.time || 'Tutto il giorno'),
    e.link ? h('a', {href: e.link, target: '_blank', rel: 'noopener', cls: 'b'}, ...bodyKids) : h('div', {cls: 'b'}, ...bodyKids),
    actions);
  return wrap;
}
function renderFresh() { $('fresh').textContent = loading ? 'Aggiornamento…' : lastSync ? 'Aggiornato alle ' + romeTime(lastSync) + ' · prossimi 30 giorni' : ''; }
function renderTpl() {
  if (!templates.length) { $('tplBox').replaceChildren(); return; }
  $('tplBox').replaceChildren(h('span', {cls: 'lbl'}, 'Rifai al volo'),
    h('div', {cls: 'hscroll'}, templates.slice(0, 8).map(t => h('button', {cls: 'chip', onclick: () => openSheet(Object.assign(blank(), t, {date: isoD(new Date())}))}, (t.prio ? '🔴 ' : '') + t.title + (t.repeat ? ' ↻' : '')))));
}
function renderQueue() {
  if (!queue.length) { $('queueBox').replaceChildren(); return; }
  const when = s => s.slice(8, 10) + '/' + s.slice(5, 7) + ' ' + s.slice(11, 16);
  $('queueBox').replaceChildren(h('div', {cls: 'queue'},
    h('b', {}, '⚠️ ' + queue.length + ' da sincronizzare'),
    h('div', {cls: 'small'}, queue.map(q => q.body.summary + ' · ' + when(q.body.start.dateTime)).join(' — ')),
    h('div', {cls: 'chips'},
      h('button', {cls: 'chip on', onclick: () => hasToken() ? retryQueue() : login(() => retryQueue())}, 'Riprova ora'),
      h('button', {cls: 'chip', onclick: () => downloadIcs(queue)}, '⬇ Scarica .ics'),
      h('button', {cls: 'chip', onclick: clearQueue}, 'Svuota'))));
}
let clearArmed = 0;
function clearQueue() {
  if (Date.now() - clearArmed > 4000) { clearArmed = Date.now(); toast('Tocca di nuovo "Svuota" per cancellare la coda'); return; }
  queue = []; LS.set('ag.queue', queue); render(); toast('Coda svuotata');
}
async function retryQueue(silent) {
  if (!queue.length) return;
  if (!hasToken()) { if (!silent) toast('Accedi prima'); return; }
  const left = []; let ok = 0;
  for (const q of queue) {
    try { await gapi('?sendUpdates=' + q.sendUpdates, {method: 'POST', body: JSON.stringify(q.body)}); ok++; }
    catch (e) { left.push(q); if (e.auth) break; }
  }
  if (left.length && ok + left.length < queue.length) left.push(...queue.slice(ok + left.length));
  queue = left; LS.set('ag.queue', queue);
  if (!silent || ok) toast(ok ? ok + ' sincronizzati' : 'Nessuno sincronizzato');
  render(); if (ok) load();
}
function downloadIcs(items) {
  const blob = new Blob([buildIcs(items)], {type: 'text/calendar'});
  const url = URL.createObjectURL(blob);
  const a = h('a', {href: url, download: 'appuntamenti.ics'}); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('File pronto: aprilo per importarlo in Google Calendar', 3500);
}

/* ---------- Inserimento rapido ---------- */
function quick() {
  const text = $('q').value.trim();
  if (!text) { openSheet(blank()); return; }
  const d = Object.assign(blank(), parsePhrase(text, {spouseName: settings.spouseName}));
  if (!d.title) d.title = text.slice(0, 80);
  openSheet(d);
}

/* ---------- Scheda di conferma ---------- */
let cur = null, mode = 'new';
const blank = () => ({title: '', date: isoD(new Date()), time: '', dur: 60, place: '', repeat: '', prio: false, invite: false, notes: '', other: '', rem: DEF_REM.slice()});
function openSheet(d) { mode = 'new'; cur = Object.assign(blank(), d); if (!cur.rem) cur.rem = DEF_REM.slice(); renderSheet(); show(true); }
function show(on) { $('sheet').classList.toggle('open', on); $('scrim').classList.toggle('open', on); if (!on) stopMic(); }
function endT(c) { const t = toMin(c.time || '09:00') + c.dur; return pad(Math.floor(t / 60) % 24) + ':' + pad(t % 60); }
function sumLine(c) {
  const [y, m, g] = c.date.split('-').map(Number);
  let s = new Date(y, m - 1, g).toLocaleDateString('it-IT', {weekday: 'short', day: 'numeric', month: 'short'});
  s += c.time ? ' · ' + c.time + '–' + endT(c) : ' · senza orario (alle 9:00, 15 min)';
  if (c.repeat) s += ' · ↻ ' + REP.find(r => r.v === c.repeat).l.toLowerCase();
  if (c.invite) s += ' · 👥 ' + spouseLabel();
  return s;
}
function updSum() {
  const a = document.querySelector('.sum .s1'), b = document.querySelector('.sum .s2');
  if (a) a.textContent = (cur.prio ? '🔴 ' : '') + (cur.title || 'Cosa devi fare?');
  if (b) b.textContent = sumLine(cur);
}
function chipRow(opts, isOn, pick) { return h('div', {cls: 'chips'}, opts.map(o => h('button', {type: 'button', cls: 'chip' + (isOn(o) ? ' on' : ''), onclick: () => { pick(o); rerender(); }}, o.l))); }
function rerender() { const sc = $('sheet').scrollTop; renderSheet(); $('sheet').scrollTop = sc; }
function renderSheet() {
  if (mode === 'settings') return renderSettings();
  const c = cur, td = new Date();
  const ti = h('input', {cls: 'in', value: c.title, placeholder: 'Cosa devi fare?', 'aria-label': 'Titolo'}); ti.oninput = () => { c.title = ti.value; updSum(); };
  const mic2 = h('button', {cls: 'mic', type: 'button', 'aria-label': 'Detta titolo'}, '🎤'); mic2.onclick = () => micClick(mic2, ti, false);
  const di = h('input', {cls: 'in', type: 'date', value: c.date, 'aria-label': 'Data'}); di.onchange = () => { if (di.value) { c.date = di.value; rerender(); } };
  const tm = h('input', {cls: 'in', type: 'time', value: c.time, 'aria-label': 'Ora'}); tm.onchange = () => { c.time = tm.value; rerender(); };
  const pl = h('input', {cls: 'in', value: c.place, placeholder: 'Indirizzo o negozio (facoltativo)', 'aria-label': 'Luogo'}); pl.oninput = () => c.place = pl.value;
  const no = h('textarea', {cls: 'in', rows: '2', placeholder: 'Note (facoltativo)', 'aria-label': 'Note'}, c.notes); no.oninput = () => c.notes = no.value;
  const ot = h('input', {cls: 'in', type: 'email', value: c.other, placeholder: 'Altro invitato: nome@gmail.com', style: 'margin-top:8px', 'aria-label': 'Altro invitato'}); ot.oninput = () => c.other = ot.value.trim();
  const pr = h('input', {type: 'checkbox', checked: c.prio}); pr.onchange = () => { c.prio = pr.checked; updSum(); };
  const iv = h('input', {type: 'checkbox', checked: c.invite}); iv.onchange = () => { c.invite = iv.checked; updSum(); };
  const quickDates = [{l: 'Oggi', d: td}, {l: 'Domani', d: addDays(td, 1)}, {l: 'Dopodomani', d: addDays(td, 2)}, {l: 'Tra 1 settimana', d: addDays(td, 7)}].map(x => ({l: x.l, v: isoD(x.d)}));
  const quickTimes = [{l: 'Senza orario', v: ''}, {l: '9:00', v: '09:00'}, {l: '12:00', v: '12:00'}, {l: '15:00', v: '15:00'}, {l: '18:00', v: '18:00'}];
  const saveBtn = h('button', {cls: 'save', onclick: () => save(saveBtn)}, '✓ Salva in Google Calendar');
  const inviteLbl = settings.spouseEmail ? '👥 Invita ' + (settings.spouseName || settings.spouseEmail) : '👥 Invita (imposta nome ed email in ⚙︎)';
  $('sheetin').replaceChildren(
    h('div', {cls: 'grab'}),
    h('div', {cls: 'sum'}, h('div', {cls: 's1'}), h('div', {cls: 's2'})),
    h('span', {cls: 'lbl'}, '1 · Cosa'), h('div', {cls: 'inrow'}, ti, mic2),
    h('span', {cls: 'lbl'}, '2 · Quando'), chipRow(quickDates, o => o.v === c.date, o => c.date = o.v),
    h('div', {cls: 'row', style: 'margin-top:8px'}, di, tm),
    h('div', {style: 'margin-top:8px'}, chipRow(quickTimes, o => o.v === c.time, o => c.time = o.v)),
    c.time ? h('div', {}, h('span', {cls: 'lbl'}, 'Durata'), chipRow(DUR, o => o.m === c.dur, o => c.dur = o.m)) : null,
    h('span', {cls: 'lbl'}, '3 · Si ripete?'), chipRow(REP, o => o.v === c.repeat, o => c.repeat = o.v),
    h('span', {cls: 'lbl'}, '4 · Promemoria (' + c.rem.length + '/' + MAX_REM + ')'),
    chipRow(REM, o => c.rem.includes(o.m), o => {
      if (c.rem.includes(o.m)) c.rem = c.rem.filter(x => x !== o.m);
      else if (c.rem.length >= MAX_REM) toast('Google Calendar accetta al massimo 5 promemoria');
      else c.rem = [...c.rem, o.m];
    }),
    h('span', {cls: 'lbl'}, '5 · Priorità e inviti'),
    h('label', {cls: 'sw'}, h('span', {}, '🔴 Alta priorità'), pr),
    h('label', {cls: 'sw'}, h('span', {}, inviteLbl), iv),
    ot,
    h('span', {cls: 'lbl'}, 'Dove e note'), pl, h('div', {style: 'margin-top:8px'}, no),
    saveBtn, h('button', {cls: 'ghost', onclick: () => show(false)}, 'Annulla'));
  updSum();
}
function remember(c) {
  const t = {title: c.title.trim(), repeat: c.repeat, prio: c.prio, time: c.time, dur: c.dur, place: c.place, invite: c.invite, rem: c.rem.slice()};
  templates = [t, ...templates.filter(x => x.title.toLowerCase() !== t.title.toLowerCase())].slice(0, 8);
  LS.set('ag.tpl', templates);
}
function enqueue(ev) {
  queue.push(Object.assign({id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6)}, ev));
  LS.set('ag.queue', queue);
}
async function save(btn) {
  const ev = buildEvent(cur, settings);
  if (ev.error) { toast(ev.error); return; }
  remember(cur);
  const done = msg => { show(false); $('q').value = ''; toast(msg, 3800); render(); };
  if (!hasToken() || !navigator.onLine) {
    enqueue(ev);
    done(navigator.onLine ? 'Salvato sul telefono: accedi e tocca "Riprova ora"' : 'Sei offline: salvato in "Da sincronizzare"');
    return;
  }
  btn.disabled = true; btn.replaceChildren(h('span', {cls: 'spin'}), ' Salvo…');
  try {
    await gapi('?sendUpdates=' + ev.sendUpdates, {method: 'POST', body: JSON.stringify(ev.body)});
    done('✅ In calendario' + (ev.body.attendees ? ' · invito inviato' : ''));
    load();
  } catch (err) {
    if (err.auth || isNetErr(err)) { enqueue(ev); done(err.auth ? 'Accesso scaduto: salvato in "Da sincronizzare"' : 'Rete assente: salvato in "Da sincronizzare"'); }
    else { btn.disabled = false; btn.textContent = '✓ Salva in Google Calendar'; toast('Google ha rifiutato l\'evento: ' + err.message, 5000); }
  }
}

/* ---------- Impostazioni ---------- */
function openSettings() { mode = 'settings'; renderSettings(); show(true); }
function renderSettings() {
  const n = h('input', {cls: 'in', value: settings.spouseName, placeholder: 'Nome (es. come lo diresti a voce)', 'aria-label': 'Nome'});
  const e = h('input', {cls: 'in', type: 'email', value: settings.spouseEmail, placeholder: 'email@gmail.com', style: 'margin-top:8px', 'aria-label': 'Email'});
  const fromConfig = !!(window.AGENDA_CONFIG && window.AGENDA_CONFIG.clientId);
  const cid = h('input', {cls: 'in', value: clientId(), placeholder: '1234-abc.apps.googleusercontent.com', disabled: fromConfig, 'aria-label': 'ID client OAuth'});
  const saveBtn = h('button', {cls: 'save', onclick: () => {
    const em = e.value.trim(), id = cid.value.trim();
    if (em && !EMAIL_RE.test(em)) return toast('Email non valida');
    if (!fromConfig && id && !/\.apps\.googleusercontent\.com$/.test(id)) return toast('L\'ID client deve finire con .apps.googleusercontent.com');
    const changedId = !fromConfig && id !== settings.clientId;
    settings.spouseName = n.value.trim(); settings.spouseEmail = em;
    if (!fromConfig) settings.clientId = id;
    LS.set('ag.settings', settings);
    if (changedId) { tokenClient = null; token = null; LS.del('ag.token'); initGis(); }
    show(false); render(); toast('Impostazioni salvate');
  }}, 'Salva');
  $('sheetin').replaceChildren(h('div', {cls: 'grab'}), h('h2', {}, 'Impostazioni'),
    h('span', {cls: 'lbl'}, 'Persona da invitare con un tocco'), n, e,
    h('div', {cls: 'small'}, 'Scrivendo o dicendo «con <nome>» oppure «con mia moglie» l\'invito si attiva da solo. Restano solo su questo telefono.'),
    h('span', {cls: 'lbl'}, 'ID client OAuth di Google'), cid,
    h('div', {cls: 'small'}, fromConfig ? 'Impostato in config.js.' : 'Si salva solo su questo telefono.'),
    saveBtn,
    hasToken() ? h('button', {cls: 'ghost', onclick: () => { logout(); show(false); }}, 'Disconnetti Google') : h('button', {cls: 'ghost', onclick: () => { show(false); login(); }}, 'Accedi con Google'),
    h('div', {cls: 'info'}, '📧 ', h('b', {}, 'Recap: '), 'ogni mattina alle 7:30 ricevi per email gli impegni di oggi e dei prossimi giorni, con l\'alta priorità in cima.'),
    h('div', {cls: 'info'}, '🔴 ', h('b', {}, 'Priorità: '), 'gli eventi ad alta priorità hanno «[ALTA]» nel titolo e il colore rosso in Google Calendar.'),
    h('div', {cls: 'info'}, '📱 ', h('b', {}, 'Installa: '), 'Android/Chrome: pulsante «Installa» in alto o menu ⋮ → «Aggiungi a schermata Home». iPhone/Safari: Condividi → «Aggiungi alla schermata Home».'),
    h('div', {cls: 'info'}, '🎤 ', h('b', {}, 'Voce: '), 'se il microfono verde non funziona, tocca il campo e usa il microfono della tastiera.'),
    h('button', {cls: 'ghost', onclick: () => show(false)}, 'Chiudi'));
}

/* ---------- Voce (Web Speech API, it-IT) ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, micTarget = null, micBtn = null, micBase = '', autoGo = false, heard = '';
function stopMic() { if (rec) { try { rec.stop(); } catch (e) {} } }
function micClick(btn, input, auto) {
  if (!SR) { toast('Dettatura non disponibile in questo browser: usa il 🎤 della tastiera', 4000); input.focus(); return; }
  if (rec) { stopMic(); return; }
  micTarget = input; micBtn = btn; micBase = input.value.trim(); autoGo = !!auto; heard = '';
  rec = new SR(); rec.lang = 'it-IT'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
  rec.onresult = ev => {
    let fin = '', tmp = '';
    for (let i = 0; i < ev.results.length; i++) { const r = ev.results[i]; if (r.isFinal) fin += r[0].transcript; else tmp += r[0].transcript; }
    heard = (fin + ' ' + tmp).trim();
    micTarget.value = (micBase ? micBase + ' ' : '') + heard;
    micTarget.dispatchEvent(new Event('input'));
  };
  rec.onerror = ev => {
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') toast('Permesso microfono negato: usa la tastiera', 4000);
    else if (ev.error === 'no-speech') toast('Non ho sentito nulla, riprova');
    else if (ev.error !== 'aborted') toast('Dettatura interrotta (' + ev.error + ')');
  };
  rec.onend = () => {
    btn.classList.remove('on'); rec = null;
    if (autoGo && heard && micTarget === $('q')) { autoGo = false; quick(); }
  };
  try { rec.start(); btn.classList.add('on'); }
  catch (e) { rec = null; toast('Dettatura non partita: tocca di nuovo il 🎤'); }
}

/* ---------- Installazione e service worker ---------- */
// Il pulsante è sempre visibile finché l'app non gira installata. Se il browser offre
// l'installazione diretta (beforeinstallprompt, solo Chrome/Edge) la usa, altrimenti spiega i passi.
let deferredPrompt = null;
const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
$('installBtn').hidden = isStandalone();
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; });
window.addEventListener('appinstalled', () => { deferredPrompt = null; $('installBtn').hidden = true; toast('App installata'); });
function installHelp() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const steps = ios
    ? (/CriOS|FxiOS|EdgiOS/i.test(ua)
        ? ['Tocca il pulsante Condividi (il quadrato con la freccia), nella barra degli indirizzi.', 'Scegli «Aggiungi alla schermata Home».', 'Se non c\'è, apri questa pagina in Safari e ripeti.']
        : ['Tocca il pulsante Condividi (il quadrato con la freccia in su) in basso.', 'Scorri e scegli «Aggiungi alla schermata Home».', 'Tocca «Aggiungi» in alto a destra.'])
    : ['Tocca il menu ⋮ in alto a destra di Chrome.', 'Scegli «Installa app» oppure «Aggiungi a schermata Home».', 'Conferma con «Installa».', 'Se non vedi la voce, ricarica la pagina e riprova tra qualche secondo.'];
  mode = 'help';
  $('sheetin').replaceChildren(h('div', {cls: 'grab'}), h('h2', {}, '📲 Installa Agenda'),
    h('ol', {cls: 'info', style: 'padding-left:28px'}, steps.map(s => h('li', {style: 'margin:6px 0'}, s))),
    h('div', {cls: 'small'}, 'Dopo l\'installazione trovi l\'icona Agenda sulla schermata Home e l\'app si apre a schermo intero.'),
    h('button', {cls: 'ghost', onclick: () => show(false)}, 'Chiudi'));
  show(true);
}
$('installBtn').onclick = async () => {
  if (!deferredPrompt) { installHelp(); return; }
  deferredPrompt.prompt();
  try { const c = await deferredPrompt.userChoice; if (c && c.outcome === 'accepted') $('installBtn').hidden = true; } catch (e) {}
  deferredPrompt = null;
};
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

/* ---------- Avvio ---------- */
$('scrim').onclick = () => show(false);
$('setBtn').onclick = openSettings;
$('mic').onclick = () => micClick($('mic'), $('q'), true);
$('go').onclick = quick;
$('q').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); quick(); } });
$('refresh').onclick = () => hasToken() ? load() : login();
window.addEventListener('online', () => { banner(''); if (hasToken()) { retryQueue(true); load(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && hasToken() && (!lastSync || Date.now() - lastSync > 60000)) load(); });

const cache = LS.get('ag.cache', null);
if (cache && Array.isArray(cache.events)) { events = cache.events.map(e => Object.assign({}, e, {start: new Date(e.start)})); lastSync = new Date(cache.t); }
render();
if (hasToken()) { load(); if (queue.length && navigator.onLine) retryQueue(true); }

const params = new URLSearchParams(location.search);
if (params.has('new')) openSheet(blank());
if (params.has('voice')) setTimeout(() => micClick($('mic'), $('q'), true), 400);
if (params.has('new') || params.has('voice')) history.replaceState(null, '', location.pathname);

})();
