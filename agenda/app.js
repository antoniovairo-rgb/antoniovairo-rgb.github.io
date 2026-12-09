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

/** Riassunto leggibile di un appuntamento interpretato (anteprima e scheda). */
const REP_L = {DAILY: 'ogni giorno', WEEKLY: 'ogni settimana', MONTHLY: 'ogni mese', YEARLY: 'ogni anno'};
function endTime(o) { const t = toMin(o.time || '09:00') + (o.time ? o.dur : 15); return pad(Math.floor(t / 60) % 24) + ':' + pad(t % 60); }
function describe(o, opts = {}) {
  const now = opts.now ? new Date(opts.now) : new Date();
  const [y, m, g] = o.date.split('-').map(Number);
  const d = o.date === isoD(now) ? 'oggi' : o.date === isoD(addDays(now, 1)) ? 'domani'
    : new Date(y, m - 1, g).toLocaleDateString('it-IT', {weekday: 'short', day: 'numeric', month: 'short'});
  const parts = [d + (o.time ? ' ' + o.time + '–' + endTime(o) : ', senza orario')];
  if (o.repeat) parts.push(REP_L[o.repeat]);
  if (o.prio) parts.push('urgente');
  if (o.invite) parts.push('con ' + (opts.spouseName || 'invito'));
  if (o.place) parts.push(o.place);
  return parts.join(' · ');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {parsePhrase, buildEvent, buildIcs, isHigh, describe, DEF_REM, HI_PREFIX, HI_COLOR};
}

/* ================= Da qui in giù: solo browser ================= */
if (typeof document !== 'undefined') (function () {

const $ = id => document.getElementById(id);
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
const fmtKey = new Intl.DateTimeFormat('sv-SE', {timeZone: TZ});
const fmtTime = new Intl.DateTimeFormat('it-IT', {timeZone: TZ, hour: '2-digit', minute: '2-digit'});
const romeKey = d => fmtKey.format(d);
const romeTime = d => fmtTime.format(d);
function h(tag, a, ...kids) {
  const e = document.createElement(tag);
  if (a) for (const k in a) {
    const v = a[k]; if (v == null || v === false) continue;
    if (k.startsWith('on')) e[k] = v; else if (k === 'cls') e.className = v;
    else if (['checked', 'value', 'disabled', 'hidden', 'open'].includes(k)) e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(String(c))); }
  return e;
}
const SVGNS = 'http://www.w3.org/2000/svg';
function icon(name, small) {
  const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('class', 'ic' + (small ? ' s' : '')); s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(SVGNS, 'use'); u.setAttribute('href', '#i-' + name); s.append(u); return s;
}
let tt;
function toast(m, ms = 2800) { const t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), ms); }

/* ---------- Stato ---------- */
const settings = Object.assign({spouseName: '', spouseEmail: '', clientId: ''}, LS.get('ag.settings', {}));
const cfgId = () => (window.AGENDA_CONFIG && window.AGENDA_CONFIG.clientId) || '';
const clientId = () => cfgId() || settings.clientId || '';
let templates = LS.get('ag.tpl', []), queue = LS.get('ag.queue', []);
let events = [], filter = 'all', loading = false, lastSync = null;
const inviteName = () => settings.spouseName || (settings.spouseEmail ? settings.spouseEmail.split('@')[0] : '');

/* ---------- Accesso Google (Google Identity Services, token model) ---------- */
// La libreria di Google si scarica solo quando serve: subito se manca l'accesso,
// altrimenti a pagina ferma, così l'avvio resta veloce.
let token = LS.get('ag.token', null), tokenClient = null, pendingAfterLogin = null, gisP = null;
const hasToken = () => !!(token && token.t && token.exp > Date.now() + 60000);
function loadGis() {
  if (gisP) return gisP;
  gisP = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(); s.onerror = () => { gisP = null; rej(new Error('gis')); };
    document.head.append(s);
  });
  return gisP;
}
function initGis() {
  if (tokenClient) return true;
  const o2 = clientId() && window.google && google.accounts && google.accounts.oauth2;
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
function prepareGis() { if (clientId()) loadGis().then(initGis).catch(() => {}); }
// Va chiamata direttamente da un tocco, altrimenti il browser blocca il popup.
function login(after) {
  if (!clientId()) { openSettings(); toast('Prima inserisci l\'ID client OAuth'); return; }
  if (!initGis()) { prepareGis(); toast('Collegamento a Google in corso: riprova tra un secondo'); return; }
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
// Solo i campi usati: risposta più leggera e più veloce sul telefono.
const FIELDS = 'items(id,status,summary,start,end,colorId,location,recurringEventId,htmlLink,attendees(email,self)),nextPageToken';

function norm(e) {
  const s = e.start || {}, en = e.end || {};
  let key, time = '', end = '', start, endD, allDay = false;
  if (s.dateTime) {
    start = new Date(s.dateTime); if (isNaN(start)) return null;
    key = romeKey(start); time = romeTime(start);
    endD = en.dateTime ? new Date(en.dateTime) : new Date(start.getTime() + 3600e3); end = romeTime(endD);
  } else if (s.date) {
    key = s.date; allDay = true; start = new Date(s.date + 'T00:00:00');
    endD = en.date ? new Date(en.date + 'T00:00:00') : addDays(start, 1);
  } else return null;
  const sum = String(e.summary || '(senza titolo)');
  const link = typeof e.htmlLink === 'string' && e.htmlLink.startsWith('https://') ? e.htmlLink : '';
  return {id: e.id, seriesId: e.recurringEventId || '', key, time, end, endMs: endD.getTime(), allDay, start,
    title: sum.replace(/^\s*\[ALTA\]\s*/i, ''), hi: isHigh(sum), place: e.location ? String(e.location) : '',
    rec: !!(e.recurringEventId || e.recurrence), link, guests: (e.attendees || []).filter(a => !a.self).length};
}
async function load() {
  if (loading || !hasToken()) { render(); return; }
  loading = true; $('refresh').classList.add('spinning'); $('list').setAttribute('aria-busy', 'true'); renderFresh();
  try {
    const st = day0(new Date()), en = addDays(st, 31);
    let items = [], pageToken = '';
    do {
      const q = new URLSearchParams({timeMin: st.toISOString(), timeMax: en.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250', timeZone: TZ, fields: FIELDS});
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
  loading = false; $('refresh').classList.remove('spinning'); $('list').setAttribute('aria-busy', 'false'); render();
}
function banner(m) { $('banner').replaceChildren(...(m ? [h('div', {cls: 'banner'}, icon('warn'), h('span', {}, m))] : [])); }

/* ---------- Lista ---------- */
function dayLabel(key) {
  const t = isoD(new Date()), tm = isoD(addDays(new Date(), 1));
  const [y, m, g] = key.split('-').map(Number);
  const s = new Date(y, m - 1, g).toLocaleDateString('it-IT', {weekday: 'long', day: 'numeric', month: 'long'});
  return key === t ? 'Oggi · ' + s : key === tm ? 'Domani · ' + s : s;
}
function counts() {
  const tk = isoD(new Date()), wk = isoD(addDays(new Date(), 7)), fut = events.filter(e => e.key >= tk);
  return {fut, tk, wk, all: fut.length, today: fut.filter(e => e.key === tk).length, week: fut.filter(e => e.key < wk).length, hi: fut.filter(e => e.hi).length};
}
function renderConnect() {
  const box = $('connectBox');
  if (hasToken()) { box.replaceChildren(); return; }
  if (!clientId()) {
    box.replaceChildren(h('section', {cls: 'card'}, h('h2', {}, 'Collega Google Calendar'),
      h('p', {}, 'Serve una volta sola: incolla l\'ID client OAuth (finisce con .apps.googleusercontent.com).'),
      h('div', {cls: 'acts'}, h('button', {cls: 'btn pri', onclick: openSettings}, 'Inserisci ID client'))));
    return;
  }
  box.replaceChildren(h('section', {cls: 'card'},
    h('h2', {}, token ? 'Accesso scaduto' : 'Collega Google Calendar'),
    h('p', {}, token ? 'Google chiude l\'accesso dopo circa un\'ora: un tocco e riparti.' : 'Accedi con il tuo account Google per vedere e aggiungere appuntamenti.'),
    h('div', {cls: 'acts'}, h('button', {cls: 'btn pri', onclick: () => login()}, 'Accedi con Google'))));
}
function render() {
  $('today').textContent = new Date().toLocaleDateString('it-IT', {weekday: 'long', day: 'numeric', month: 'long'});
  renderConnect();
  const c = counts(), has = lastSync != null;
  const seg = (k, n, l, cls) => h('button', {cls: cls || null, 'aria-pressed': String(filter === k), onclick: () => { filter = k; render(); }},
    h('b', {}, has ? n : '–'), h('span', {}, l));
  $('stats').hidden = !has;
  $('stats').replaceChildren(seg('all', c.all, '30 giorni'), seg('today', c.today, 'Oggi'), seg('week', c.week, '7 giorni'), seg('hi', c.hi, 'Priorità', 'hot'));
  renderQueue(); renderTpl();
  const list = c.fut.filter(e => filter === 'all' || (filter === 'today' && e.key === c.tk) || (filter === 'week' && e.key < c.wk) || (filter === 'hi' && e.hi));
  const out = [];
  if (!has && !list.length) {
    if (hasToken()) out.push(h('div', {cls: 'skel'}), h('div', {cls: 'skel'}), h('div', {cls: 'skel'}));
  } else if (!list.length) {
    out.push(filter === 'all' ? emptyState() : h('div', {cls: 'empty'}, h('b', {}, 'Niente da mostrare'), ({today: 'Oggi sei libero.', week: 'Nessun impegno nei prossimi 7 giorni.', hi: 'Nessun impegno ad alta priorità.'})[filter]));
  } else {
    let cur = '', now = Date.now();
    for (const e of list) {
      if (e.key !== cur) { cur = e.key; out.push(h('h2', {cls: 'dayh' + (cur === c.tk ? ' today' : '')}, dayLabel(cur))); }
      out.push(evRow(e, now));
    }
  }
  $('list').replaceChildren(...out); renderFresh();
}
function emptyState() {
  const ex = ['domani alle 10 dentista', 'venerdì alle 20 cena con mia moglie', 'ogni lunedì alle 18 palestra'];
  return h('div', {cls: 'empty'}, h('b', {}, 'Niente in programma nei prossimi 30 giorni'),
    'Scrivi o detta qui sotto. Prova con un esempio:',
    h('div', {cls: 'chips'}, ex.map(t => h('button', {cls: 'chip', onclick: () => { const q = $('q'); q.value = t; q.dispatchEvent(new Event('input')); q.focus(); }}, t))));
}
function evRow(e, now) {
  const meta = [];
  if (e.place) meta.push(h('span', {cls: 'pl'}, icon('pin', true), e.place));
  if (e.rec) meta.push(h('span', {}, icon('rep', true), 'ricorrente'));
  if (e.guests) meta.push(h('span', {}, icon('users', true), e.guests === 1 ? '1 invitato' : e.guests + ' invitati'));
  return h('button', {cls: 'ev' + (e.hi ? ' hi' : '') + (e.endMs < now ? ' past' : ''), onclick: () => openDetail(e)},
    h('span', {cls: 't'}, e.allDay ? h('small', {}, 'Giornata') : [h('b', {}, e.time), h('small', {}, e.end)]),
    h('span', {cls: 'b'},
      h('span', {cls: 'ti'}, e.hi ? h('span', {cls: 'badge'}, 'ALTA') : null, e.title),
      meta.length ? h('span', {cls: 'me'}, meta) : null),
    h('span', {cls: 'chev'}, icon('chev', true)));
}
function renderFresh() { $('fresh').textContent = loading ? 'Aggiornamento…' : lastSync ? 'Aggiornato alle ' + romeTime(lastSync) : ''; }
function renderTpl() {
  if (!templates.length) { $('tplBox').replaceChildren(); return; }
  $('tplBox').replaceChildren(h('span', {cls: 'lbl', id: 'tplLbl'}, 'Rifai al volo'),
    h('div', {cls: 'hscroll', role: 'group', 'aria-labelledby': 'tplLbl'}, templates.slice(0, 8).map(t =>
      h('button', {cls: 'chip', onclick: () => openSheet(Object.assign(blank(), t, {date: isoD(new Date())}))},
        t.prio ? h('span', {cls: 'dot', 'aria-label': 'urgente'}) : null, t.title, t.repeat ? icon('rep', true) : null))));
}
function renderQueue() {
  if (!queue.length) { $('queueBox').replaceChildren(); return; }
  const when = s => s.slice(8, 10) + '/' + s.slice(5, 7) + ' ' + s.slice(11, 16);
  $('queueBox').replaceChildren(h('section', {cls: 'card queue'},
    h('h2', {}, icon('warn'), queue.length === 1 ? '1 appuntamento da sincronizzare' : queue.length + ' appuntamenti da sincronizzare'),
    h('ul', {}, queue.map(q => h('li', {}, q.body.summary + ' · ' + when(q.body.start.dateTime)))),
    h('div', {cls: 'chips'},
      h('button', {cls: 'chip', 'aria-pressed': 'true', onclick: () => hasToken() ? retryQueue() : login(() => retryQueue())}, 'Riprova ora'),
      h('button', {cls: 'chip', onclick: () => downloadIcs(queue)}, 'Scarica .ics'),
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
  const left = []; let ok = 0, i = 0;
  for (; i < queue.length; i++) {
    const q = queue[i];
    try { await gapi('?sendUpdates=' + q.sendUpdates, {method: 'POST', body: JSON.stringify(q.body)}); ok++; }
    catch (e) { left.push(q); if (e.auth) { i++; break; } }
  }
  left.push(...queue.slice(i));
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

/* ---------- Barra rapida con anteprima ---------- */
let pvT;
function preview() {
  clearTimeout(pvT);
  pvT = setTimeout(() => {
    const text = $('q').value.trim(), box = $('preview');
    if (text.length < 3) { box.classList.remove('on'); box.replaceChildren(); return; }
    const o = parsePhrase(text, {spouseName: settings.spouseName});
    box.replaceChildren(icon('clock', true), h('span', {}, (o.title ? o.title + ' · ' : '') + describe(o, {spouseName: inviteName()})));
    box.classList.add('on');
  }, 90);
}
function quick() {
  const text = $('q').value.trim();
  if (!text) { openSheet(blank()); return; }
  const d = Object.assign(blank(), parsePhrase(text, {spouseName: settings.spouseName}));
  if (!d.title) d.title = text.slice(0, 80);
  openSheet(d);
}
function clearQuick() { $('q').value = ''; preview(); }

/* ---------- Pannello (scheda dal basso) ---------- */
let sheetOpen = false, lastFocus = null;
function shell(title, body, foot) {
  $('sheet').replaceChildren(...[
    h('div', {cls: 'sh-head'}, h('h2', {id: 'sheetTitle', tabindex: '-1'}, title),
      h('button', {cls: 'x', 'aria-label': 'Chiudi', onclick: () => show(false)}, icon('x'))),
    h('div', {cls: 'sh-body', id: 'shBody'}, body),
    foot ? h('div', {cls: 'sh-foot'}, foot) : null].filter(Boolean));
  if (!sheetOpen) {
    lastFocus = document.activeElement; show(true);
    requestAnimationFrame(() => { const t = $('sheetTitle'); if (t) t.focus({preventScroll: true}); });
  }
}
function show(on) {
  sheetOpen = on;
  $('sheet').classList.toggle('open', on); $('scrim').classList.toggle('open', on);
  document.body.classList.toggle('lock', on);
  $('main').inert = on; $('bar').inert = on;
  if (!on) { stopMic(); if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus({preventScroll: true}); }
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheetOpen) show(false); });

/* ---------- Dettaglio evento ---------- */
function openDetail(e) {
  const when = dayLabel(e.key) + (e.allDay ? ' · tutto il giorno' : ' · ' + e.time + '–' + e.end);
  const rows = [h('div', {}, icon('clock'), h('span', {}, when))];
  if (e.place) rows.push(h('div', {}, icon('pin'), h('a', {href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(e.place), target: '_blank', rel: 'noopener'}, e.place)));
  if (e.rec) rows.push(h('div', {}, icon('rep'), h('span', {}, 'Evento ricorrente')));
  if (e.guests) rows.push(h('div', {}, icon('users'), h('span', {}, e.guests === 1 ? '1 invitato' : e.guests + ' invitati')));
  const acts = h('div', {cls: 'acts'});
  const base = () => acts.replaceChildren(
    e.link ? h('a', {cls: 'btn sec', href: e.link, target: '_blank', rel: 'noopener'}, icon('ext'), 'Apri in Google Calendar') : null,
    h('button', {cls: 'btn sec', onclick: () => duplicate(e)}, icon('copy'), 'Duplica'),
    h('button', {cls: 'btn dan-o', onclick: confirmDel}, icon('trash'), 'Elimina'));
  // Doppia conferma: il primo tocco chiede, il secondo elimina.
  function confirmDel() {
    if (!hasToken()) { toast('Accedi per eliminare'); return; }
    const btns = e.rec && e.seriesId
      ? [h('button', {cls: 'btn dan', onclick: () => doDelete(e.id, 'Eliminato questo appuntamento')}, 'Elimina solo questo'),
         h('button', {cls: 'btn dan-o', onclick: () => doDelete(e.seriesId, 'Serie eliminata')}, 'Elimina tutta la serie')]
      : [h('button', {cls: 'btn dan', onclick: () => doDelete(e.id, 'Eliminato dal calendario')}, 'Sì, elimina')];
    acts.replaceChildren(h('p', {style: 'margin:0;font-weight:600'}, 'Eliminare da Google Calendar?' + (e.guests ? ' Gli invitati riceveranno un avviso.' : '')),
      ...btns, h('button', {cls: 'btn sec', onclick: base}, 'Annulla'));
    acts.querySelector('.btn.dan').focus();
  }
  async function doDelete(id, label) {
    acts.replaceChildren(h('div', {style: 'text-align:center;padding:12px'}, h('span', {cls: 'spin'})));
    try {
      await gapi('/' + encodeURIComponent(id) + '?sendUpdates=all', {method: 'DELETE'});
      events = events.filter(x => id === e.seriesId ? x.seriesId !== id : x !== e);
      show(false); toast(label); render();
    } catch (err) {
      if (err.status === 410) { events = events.filter(x => x !== e); show(false); render(); return; }
      toast(err.auth ? 'Accedi di nuovo, poi riprova' : 'Eliminazione non riuscita' + (navigator.onLine ? '' : ': sei offline'));
      base(); if (err.auth) render();
    }
  }
  base();
  shell('Dettagli', [
    h('div', {cls: 'sum'}, h('div', {cls: 's1'}, e.hi ? h('span', {cls: 'badge'}, 'ALTA') : null, e.title)),
    h('div', {cls: 'dl'}, rows), acts]);
}
function duplicate(e) {
  const dur = e.allDay ? 60 : Math.max(15, Math.round((e.endMs - new Date(e.start).getTime()) / 60000));
  openSheet({title: e.title, date: e.key >= isoD(new Date()) ? e.key : isoD(new Date()), time: e.allDay ? '' : e.time, dur, place: e.place, prio: e.hi});
}

/* ---------- Scheda di conferma ---------- */
let cur = null;
const blank = () => ({title: '', date: isoD(new Date()), time: '', dur: 60, place: '', repeat: '', prio: false, invite: false, notes: '', other: '', rem: DEF_REM.slice()});
function openSheet(d) {
  cur = Object.assign(blank(), d);
  if (!cur.rem) cur.rem = DEF_REM.slice();
  cur._more = !!(cur.repeat || cur.place || cur.notes);
  renderNew();
}
function updSum() {
  const a = document.querySelector('.sum .s1'), b = document.querySelector('.sum .s2');
  if (a) a.textContent = (cur.title || 'Cosa devi fare?');
  if (b) b.textContent = describe(cur, {spouseName: inviteName()});
}
// Le scelte a "chip" sono pulsanti con aria-pressed; data-k serve a ridare il fuoco dopo il ridisegno.
function chipRow(group, label, opts, isOn, pick, scroll) {
  return h('div', {cls: scroll ? 'hscroll' : 'chips', role: 'group', 'aria-label': label},
    opts.map(o => h('button', {type: 'button', cls: 'chip', 'data-k': group + ':' + (o.v ?? o.m), 'aria-pressed': String(!!isOn(o)), onclick: () => { pick(o); rerender(); }}, o.l)));
}
function rerender() {
  const b = $('shBody'), sc = b ? b.scrollTop : 0;
  const fk = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.k : null;
  renderNew();
  const nb = $('shBody'); if (nb) nb.scrollTop = sc;
  if (fk) { const el = document.querySelector('[data-k="' + fk + '"]'); if (el) el.focus({preventScroll: true}); }
}
function renderNew() {
  const c = cur, td = new Date();
  const ti = h('input', {cls: 'in', id: 'fTitle', value: c.title, placeholder: 'Cosa devi fare?', enterkeyhint: 'done', autocapitalize: 'sentences'});
  ti.oninput = () => { c.title = ti.value; updSum(); };
  ti.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); save($('saveBtn')); } };
  const mic2 = h('button', {cls: 'mic', type: 'button', 'aria-label': 'Detta il titolo', 'aria-pressed': 'false'}, icon('mic'));
  mic2.onclick = () => micClick(mic2, ti, false);
  const di = h('input', {cls: 'in', id: 'fDate', type: 'date', value: c.date}); di.onchange = () => { if (di.value) { c.date = di.value; rerender(); } };
  const tm = h('input', {cls: 'in', id: 'fTime', type: 'time', value: c.time}); tm.onchange = () => { c.time = tm.value; rerender(); };
  const pl = h('input', {cls: 'in', id: 'fPlace', value: c.place, placeholder: 'Indirizzo o negozio'}); pl.oninput = () => { c.place = pl.value; updSum(); };
  const no = h('textarea', {cls: 'in', id: 'fNotes', rows: '2', placeholder: 'Facoltative'}, c.notes); no.oninput = () => c.notes = no.value;
  const ot = h('input', {cls: 'in', id: 'fOther', type: 'email', value: c.other, placeholder: 'nome@gmail.com', inputmode: 'email'}); ot.oninput = () => c.other = ot.value.trim();
  const quickDates = [['Oggi', 0], ['Domani', 1], ['Dopodomani', 2], ['Tra 1 settimana', 7]].map(([l, n]) => ({l, v: isoD(addDays(td, n))}));
  const quickTimes = [{l: 'Senza orario', v: ''}, {l: '9:00', v: '09:00'}, {l: '10:00', v: '10:00'}, {l: '12:00', v: '12:00'}, {l: '15:00', v: '15:00'}, {l: '17:30', v: '17:30'}, {l: '18:00', v: '18:00'}, {l: '20:00', v: '20:00'}];
  const toggle = (cls, ic, label, sub, on, fn) => h('button', {type: 'button', cls: 'tg' + (cls ? ' ' + cls : ''), 'data-k': 'tg:' + ic, 'aria-pressed': String(!!on), onclick: () => { fn(); rerender(); }},
    icon(ic), h('span', {}, label, h('small', {}, sub)));
  const invName = inviteName();
  const more = h('details', {cls: 'more', open: c._more},
    h('summary', {}, icon('chev', true), 'Altre opzioni',
      h('small', {}, [c.repeat ? REP_L[c.repeat] : 'una volta', c.rem.length + ' promemoria', c.place ? 'luogo' : ''].filter(Boolean).join(' · '))),
    h('div', {},
      h('span', {cls: 'lbl', id: 'lRep'}, 'Si ripete?'), chipRow('rep', 'Ripetizione', REP, o => o.v === c.repeat, o => c.repeat = o.v),
      h('span', {cls: 'lbl'}, 'Promemoria (' + c.rem.length + '/' + MAX_REM + ')'),
      chipRow('rem', 'Promemoria', REM, o => c.rem.includes(o.m), o => {
        if (c.rem.includes(o.m)) c.rem = c.rem.filter(x => x !== o.m);
        else if (c.rem.length >= MAX_REM) toast('Google Calendar accetta al massimo 5 promemoria');
        else c.rem = [...c.rem, o.m];
      }),
      h('label', {cls: 'lbl', for: 'fPlace'}, 'Dove'), pl,
      h('label', {cls: 'lbl', for: 'fNotes'}, 'Note'), no,
      h('label', {cls: 'lbl', for: 'fOther'}, 'Altro invitato'), ot));
  more.ontoggle = () => { c._more = more.open; };
  const saveBtn = h('button', {cls: 'btn pri', id: 'saveBtn', onclick: () => save(saveBtn)}, icon('check'), 'Salva');
  const body = [
    h('div', {cls: 'sum', 'aria-live': 'polite'}, h('div', {cls: 's1'}), h('div', {cls: 's2'})),
    h('label', {cls: 'lbl', for: 'fTitle'}, 'Cosa'), h('div', {cls: 'inrow'}, ti, mic2),
    h('span', {cls: 'lbl'}, 'Quando'),
    chipRow('date', 'Giorno', quickDates, o => o.v === c.date, o => c.date = o.v, true),
    h('div', {cls: 'row', style: 'margin-top:8px'}, h('div', {}, h('label', {cls: 'sr', for: 'fDate'}, 'Data'), di), h('div', {}, h('label', {cls: 'sr', for: 'fTime'}, 'Ora'), tm)),
    h('div', {style: 'margin-top:8px'}, chipRow('time', 'Ora', quickTimes, o => o.v === c.time, o => c.time = o.v, true)),
    c.time ? h('div', {}, h('span', {cls: 'lbl'}, 'Durata'), chipRow('dur', 'Durata', DUR, o => o.m === c.dur, o => c.dur = o.m, true)) : null,
    h('span', {cls: 'lbl'}, 'Opzioni'),
    h('div', {cls: 'tgl'},
      toggle('red', 'flag', 'Urgente', 'Rosso + [ALTA]', c.prio, () => { c.prio = !c.prio; }),
      toggle('', 'users', invName ? 'Invita ' + invName : 'Invita', settings.spouseEmail ? 'Riceve l\'invito' : 'Imposta in ⚙︎', c.invite, () => {
        if (!settings.spouseEmail && !c.invite) { toast('Prima imposta nome ed email in ⚙︎ Impostazioni', 3500); return; }
        c.invite = !c.invite;
      })),
    more];
  const isNew = !sheetOpen || !$('saveBtn');
  if (isNew) shell('Nuovo appuntamento', body, [h('button', {cls: 'btn sec', onclick: () => show(false)}, 'Annulla'), saveBtn]);
  else {
    $('shBody').replaceChildren(...body.filter(Boolean));
    $('saveBtn').replaceWith(saveBtn);
  }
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
  if (!btn || btn.disabled) return;
  const ev = buildEvent(cur, settings);
  if (ev.error) { toast(ev.error); return; }
  remember(cur);
  const done = msg => { show(false); clearQuick(); toast(msg, 3800); render(); };
  if (!hasToken() || !navigator.onLine) {
    enqueue(ev);
    done(navigator.onLine ? 'Salvato sul telefono: accedi e tocca "Riprova ora"' : 'Sei offline: salvato in "Da sincronizzare"');
    return;
  }
  btn.disabled = true; btn.replaceChildren(h('span', {cls: 'spin'}), 'Salvo…');
  try {
    await gapi('?sendUpdates=' + ev.sendUpdates, {method: 'POST', body: JSON.stringify(ev.body)});
    done('Aggiunto al calendario' + (ev.body.attendees ? ' · invito inviato' : ''));
    load();
  } catch (err) {
    if (err.auth || isNetErr(err)) { enqueue(ev); done(err.auth ? 'Accesso scaduto: salvato in "Da sincronizzare"' : 'Rete assente: salvato in "Da sincronizzare"'); }
    else { btn.disabled = false; btn.replaceChildren(icon('check'), 'Salva'); toast('Google ha rifiutato l\'evento: ' + err.message, 5000); }
  }
}

/* ---------- Impostazioni ---------- */
function openSettings() {
  const n = h('input', {cls: 'in', id: 'sName', value: settings.spouseName, placeholder: 'Il nome che usi a voce'});
  const e = h('input', {cls: 'in', id: 'sEmail', type: 'email', inputmode: 'email', value: settings.spouseEmail, placeholder: 'nome@gmail.com'});
  const fromConfig = !!cfgId();
  const cid = fromConfig ? null : h('input', {cls: 'in', id: 'sCid', value: settings.clientId, placeholder: '1234-abc.apps.googleusercontent.com'});
  const saveBtn = h('button', {cls: 'btn pri', onclick: () => {
    const em = e.value.trim(), id = cid ? cid.value.trim() : '';
    if (em && !EMAIL_RE.test(em)) return toast('Email non valida');
    if (cid && id && !/\.apps\.googleusercontent\.com$/.test(id)) return toast('L\'ID client deve finire con .apps.googleusercontent.com');
    const changedId = cid && id !== settings.clientId;
    settings.spouseName = n.value.trim(); settings.spouseEmail = em;
    if (cid) settings.clientId = id;
    LS.set('ag.settings', settings);
    if (changedId) { tokenClient = null; token = null; LS.del('ag.token'); prepareGis(); }
    show(false); render(); toast('Impostazioni salvate');
  }}, icon('check'), 'Salva');
  shell('Impostazioni', [
    h('label', {cls: 'lbl', for: 'sName'}, 'Persona da invitare: nome'), n,
    h('label', {cls: 'lbl', for: 'sEmail'}, 'Email'), e,
    h('div', {cls: 'small'}, 'Dicendo «con <nome>» o «con mia moglie» l\'invito si attiva da solo. Questi dati restano solo su questo telefono.'),
    cid ? [h('label', {cls: 'lbl', for: 'sCid'}, 'ID client OAuth di Google'), cid] : null,
    h('span', {cls: 'lbl'}, 'Account Google'),
    hasToken()
      ? h('button', {cls: 'btn sec', style: 'width:100%', onclick: () => { logout(); show(false); }}, 'Disconnetti')
      : h('button', {cls: 'btn sec', style: 'width:100%', onclick: () => { show(false); login(); }}, 'Accedi con Google'),
    isStandalone() ? null : h('button', {cls: 'btn sec', style: 'width:100%;margin-top:8px', onclick: () => { show(false); install(); }}, icon('inst'), "Installa l'app"),
    h('div', {cls: 'info'}, h('b', {}, 'Notifiche: '), 'i promemoria arrivano dall\'app Google Calendar. Tienila installata con le notifiche attive.'),
    h('div', {cls: 'info'}, h('b', {}, 'Priorità: '), 'gli urgenti hanno «[ALTA]» nel titolo e il colore rosso; il recap email delle 7:30 li mette in cima.'),
    h('div', {cls: 'info'}, h('b', {}, 'Voce: '), 'tocca il microfono e parla; alla fine si apre la scheda da confermare.')
  ], [h('button', {cls: 'btn sec', onclick: () => show(false)}, 'Chiudi'), saveBtn]);
}

/* ---------- Voce (Web Speech API, it-IT) ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, micTarget = null, micBtn = null, micBase = '', autoGo = false, heard = '';
function setMic(btn, on) { if (!btn) return; btn.setAttribute('aria-pressed', String(on)); btn.setAttribute('aria-label', on ? 'Ferma la dettatura' : (btn.id === 'mic' ? 'Detta l\'appuntamento' : 'Detta il titolo')); }
function stopMic() { if (rec) { try { rec.stop(); } catch (e) {} } }
function micClick(btn, input, auto) {
  if (!SR) { toast('Dettatura non disponibile qui: usa il microfono della tastiera', 4000); input.focus(); return; }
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
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') toast('Permesso microfono negato: consentilo dalle impostazioni del sito', 4000);
    else if (ev.error === 'no-speech') toast('Non ho sentito nulla, riprova');
    else if (ev.error !== 'aborted') toast('Dettatura interrotta (' + ev.error + ')');
  };
  rec.onend = () => {
    setMic(btn, false); rec = null;
    if (autoGo && heard && micTarget === $('q')) { autoGo = false; quick(); }
  };
  try { rec.start(); setMic(btn, true); if (navigator.vibrate) navigator.vibrate(15); }
  catch (e) { rec = null; toast('Dettatura non partita: tocca di nuovo il microfono'); }
}

/* ---------- Installazione, aggiornamenti e service worker ---------- */
let deferredPrompt = null;
const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
// Invito a installare: una striscia sotto il titolo, chiudibile per 14 giorni.
function renderInstall() {
  const box = $('installBox');
  if (isStandalone() || LS.get('ag.instHide', 0) > Date.now()) { box.replaceChildren(); return; }
  box.replaceChildren(h('div', {cls: 'banner upd'}, icon('inst'), h('span', {}, 'Installa Agenda sulla schermata Home'),
    h('button', {cls: 'go2', onclick: install}, 'Installa'),
    h('button', {cls: 'x', 'aria-label': 'Non ora', onclick: () => { LS.set('ag.instHide', Date.now() + 14 * 864e5); renderInstall(); }}, icon('x', true))));
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; });
window.addEventListener('appinstalled', () => { deferredPrompt = null; renderInstall(); toast('App installata'); });
function installHelp() {
  shell('Installa Agenda', [
    h('div', {cls: 'info'}, h('ol', {},
      h('li', {}, 'Tocca il menu ⋮ in alto a destra di Chrome.'),
      h('li', {}, 'Scegli «Installa app» oppure «Aggiungi a schermata Home».'),
      h('li', {}, 'Conferma con «Installa».'))),
    h('div', {cls: 'small'}, "Se la voce non c'è, ricarica la pagina e riprova tra qualche secondo. Dopo l'installazione trovi l'icona Agenda sulla schermata Home.")
  ], [h('button', {cls: 'btn sec', onclick: () => show(false)}, 'Chiudi')]);
}
async function install() {
  if (!deferredPrompt) { installHelp(); return; }
  deferredPrompt.prompt();
  try { await deferredPrompt.userChoice; } catch (e) {}
  deferredPrompt = null; renderInstall();
}
renderInstall();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  const hadCtrl = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadCtrl) return;
    $('updBox').replaceChildren(h('div', {cls: 'banner upd'}, icon('refresh'), h('span', {}, 'Nuova versione pronta'), h('button', {onclick: () => location.reload()}, 'Aggiorna')));
  });
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

/* ---------- Avvio ---------- */
$('scrim').onclick = () => show(false);
$('setBtn').onclick = openSettings;
$('mic').onclick = () => micClick($('mic'), $('q'), true);
$('qform').onsubmit = e => { e.preventDefault(); quick(); };
$('q').addEventListener('input', preview);
$('refresh').onclick = () => hasToken() ? load() : login();
window.addEventListener('online', () => { banner(''); if (hasToken()) { retryQueue(true); load(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && hasToken() && (!lastSync || Date.now() - lastSync > 60000)) load(); });

const cache = LS.get('ag.cache', null);
if (cache && Array.isArray(cache.events)) { events = cache.events.map(e => Object.assign({}, e, {start: new Date(e.start)})); lastSync = new Date(cache.t); }
render();
if (hasToken()) {
  load(); if (queue.length && navigator.onLine) retryQueue(true);
  (window.requestIdleCallback || (f => setTimeout(f, 2500)))(prepareGis, {timeout: 4000});
} else prepareGis();

const params = new URLSearchParams(location.search);
if (params.has('new')) openSheet(blank());
if (params.has('voice')) setTimeout(() => micClick($('mic'), $('q'), true), 400);
if (params.has('new') || params.has('voice')) history.replaceState(null, '', location.pathname);

})();
