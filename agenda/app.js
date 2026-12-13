/* Agenda — PWA collegata a Google Calendar.
 * Nessun dato personale in questo file: nome ed email della persona da invitare
 * e l'ID client si impostano dall'app e restano nel localStorage del telefono.
 * Il parser delle frasi è puro (nessun DOM) ed è esportato per i test con Node.
 */
'use strict';

/* ================= Costanti e utilità pure ================= */
// Versione mostrata nell'app: deve coincidere con la cache di sw.js ('agenda-v' + VER), lo controlla un test.
const VER = '19';
const TZ = 'Europe/Rome';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
// Lettura email: permesso facoltativo, chiesto solo quando si tocca "Da email".
const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const HI_PREFIX = '[ALTA]';
const HI_COLOR = '11';
const MAX_REM = 5;
const DEF_REM = [60, 120, 1440, 2880, 10080];
const REM = [{m:0,l:"All'ora"},{m:60,l:'1 ora'},{m:120,l:'2 ore'},{m:1440,l:'1 giorno'},{m:2880,l:'2 giorni'},{m:4320,l:'3 giorni'},{m:10080,l:'1 settimana'}];
// Ripetizione: il valore è il pezzo di RRULE dopo "FREQ=" (con INTERVAL per "ogni 2 giorni" e simili).
const REP = [{v:'',l:'Una volta'},{v:'DAILY',l:'Ogni giorno'},{v:'DAILY;INTERVAL=2',l:'Ogni 2 giorni'},{v:'DAILY;INTERVAL=3',l:'Ogni 3 giorni'},
  {v:'WEEKLY',l:'Ogni settimana'},{v:'WEEKLY;INTERVAL=2',l:'Ogni 2 settimane'},{v:'MONTHLY',l:'Ogni mese'},{v:'YEARLY',l:'Ogni anno'}];
const REM_DAY = [{m:0,l:'La sera prima, 20:00'},{m:1440,l:'Il giorno prima, 9:00'},{m:2880,l:'2 giorni prima, 9:00'},{m:4320,l:'3 giorni prima, 9:00'},{m:10080,l:'1 settimana prima, 9:00'}];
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
  const NUM = {due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, quindici: 15};
  const UNIT = {giorn: 'DAILY', settiman: 'WEEKLY', mes: 'MONTHLY', ann: 'YEARLY'};
  if ((m = cut(rx('ogni\\s+(\\d{1,2}|' + Object.keys(NUM).join('|') + ')\\s+(giorn|settiman|mes|ann)[a-z]*')))) {
    const n = NUM[m[1].toLowerCase()] || +m[1], f = UNIT[m[2].toLowerCase()];
    if (n >= 1 && f) o.repeat = f + (n > 1 ? ';INTERVAL=' + n : '');
  }
  else if (cut(rx('a giorni alterni|un giorno s[iì] e uno no'))) o.repeat = 'DAILY;INTERVAL=2';
  else if (cut(rx('ogni giorno|tutti i giorni|ogni mattina|ogni sera|quotidianamente'))) o.repeat = 'DAILY';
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
 * Promemoria per gli eventi "Giornata". Google li conta dalla mezzanotte d'inizio e non accetta
 * valori negativi via API (-540 "il giorno stesso alle 9" diventa 0, cioè mezzanotte: verificato il 10/12/2026).
 * Quindi: scelte sotto il giorno → 240 = la sera prima alle 20:00; N giorni prima → alle 9:00 (900 = il giorno prima alle 9).
 */
function dayRem(rem) {
  return [...new Set(rem.map(m => m < 1440 ? 240 : m - 1440 + 900))].sort((a, b) => a - b).slice(0, MAX_REM);
}
/** Inverso di dayRem, per modificare un evento Giornata già esistente. */
const undayRem = ov => [...new Set(ov.map(x => x < 900 ? 0 : x - 900 + 1440))];

/**
 * Trasforma la scheda compilata nel corpo per Calendar API events.insert.
 * Restituisce {body, sendUpdates} oppure {error}.
 */
function buildEvent(c, s) {
  const title = String(c.title || '').trim();
  if (!title) return {error: 'Scrivi cosa devi fare'};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date || '')) return {error: 'Scegli una data'};
  const [y, mo, g] = c.date.split('-').map(Number);
  const att = [];
  if (c.invite) {
    if (!s.spouseEmail) return {error: 'Imposta l\'email della persona da invitare in ⚙︎'};
    att.push({email: s.spouseEmail, displayName: s.spouseName || undefined});
  }
  if (c.other) { if (EMAIL_RE.test(c.other)) att.push({email: c.other}); else return {error: 'Email invitato non valida'}; }
  let start, end, rem;
  if (c.time) {
    const [hh, mm] = c.time.split(':').map(Number), st = new Date(y, mo - 1, g, hh, mm);
    start = {dateTime: fmtLocal(st), timeZone: TZ};
    end = {dateTime: fmtLocal(new Date(st.getTime() + c.dur * 60000)), timeZone: TZ};
    rem = [...new Set(c.rem || [])].sort((a, b) => a - b).slice(0, MAX_REM);
  } else {
    // Senza orario: evento "Giornata" (tutto il giorno), come quelli creati in Google Calendar.
    start = {date: c.date};
    end = {date: isoD(new Date(y, mo - 1, g + 1))};
    rem = dayRem(c.rem || []);
  }
  const body = {
    summary: (c.prio ? HI_PREFIX + ' ' : '') + title,
    start, end,
    reminders: {useDefault: false, overrides: rem.map(m => ({method: 'popup', minutes: m}))}
  };
  if (c.prio) body.colorId = HI_COLOR;
  if (c.place) body.location = c.place;
  if (c.notes) body.description = c.notes;
  if (c.repeat) body.recurrence = ['RRULE:FREQ=' + c.repeat];
  if (att.length) body.attendees = att;
  return {body, sendUpdates: att.length ? 'all' : 'none'};
}

/* Modifica di tutta la serie: se sposti il giorno di questa volta, l'intera serie si sposta degli stessi giorni. */
const dayNum = k => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) / 864e5;
function shiftKey(masterKey, instKey, newKey) {
  const d = new Date((dayNum(masterKey) + dayNum(newKey) - dayNum(instKey)) * 864e5);
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}
/** Regola semplice (FREQ e INTERVAL) che i chip sanno mostrare, altrimenti ''. */
const simpleRule = rec => ((rec || []).map(r => (r.match(/^RRULE:FREQ=((?:DAILY|WEEKLY|MONTHLY|YEARLY)(?:;INTERVAL=\d+)?)$/) || [])[1]).find(Boolean)) || '';
/** Regole di Google Calendar (es. BYDAY=TU): se cambia il giorno della settimana, un solo BYDAY segue il nuovo giorno. */
function moveRule(rec, newKey) {
  const wd = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][new Date(dayNum(newKey) * 864e5).getUTCDay()];
  return (rec || []).map(r => /^RRULE:/.test(r) ? r.replace(/(^|;)BYDAY=(SU|MO|TU|WE|TH|FR|SA)(?=;|$)/, '$1BYDAY=' + wd) : r);
}

/* Ricerca: senza accenti né maiuscole; tutte le parole devono comparire (in qualsiasi ordine). */
const fold = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function matchTerms(q, text) {
  const terms = fold(q).split(/\s+/).filter(Boolean), t = fold(text);
  return terms.length > 0 && terms.every(w => t.includes(w));
}
/** Risultati della ricerca: una sola riga per serie ricorrente (la prossima volta, o l'ultima passata),
 *  "Prossimi" in ordine di data, "Passati" dal più recente. Elementi: {id, seriesId, start: Date, endMs}. */
function splitFound(list, nowMs, maxNext = 40, maxPast = 20) {
  const seen = new Map();
  for (const e of list) {
    const k = e.seriesId || e.id, o = seen.get(k), up = e.endMs >= nowMs;
    if (!o) { seen.set(k, e); continue; }
    const oUp = o.endMs >= nowMs;
    if (up && (!oUp || e.start < o.start)) seen.set(k, e);
    else if (!up && !oUp && e.start > o.start) seen.set(k, e);
  }
  const all = [...seen.values()];
  return {next: all.filter(e => e.endMs >= nowMs).sort((a, b) => a.start - b.start).slice(0, maxNext),
    past: all.filter(e => e.endMs < nowMs).sort((a, b) => b.start - a.start).slice(0, maxPast)};
}

/** Alta priorità in lettura: solo il prefisso [ALTA] nel titolo (il colore rosso da solo non basta). */
const isHigh = summary => /^\s*\[ALTA\]/i.test(String(summary || ''));
// Compleanni e ricorrenze: passano e basta, non sono mai "in ritardo" (scelta di Antonio, 13/12).
// Google li marca con eventType "birthday" (quelli dei Contatti); quelli scritti a mano si riconoscono dal titolo.
const isOccasion = (summary, type) => String(type || '').toLowerCase() === 'birthday'
  || /(?:^|[^a-zà-ÿ])(?:compleann|anniversari|onomastic|mesiversari|birthday)/i.test(String(summary || ''));

/** File .iCalendar dalle richieste in coda (orari locali Europe/Rome). */
function buildIcs(items, stampDate) {
  const f = s => s.replace(/[-:]/g, '').slice(0, 15);
  const esc = s => (s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const stamp = (stampDate || new Date()).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Agenda//IT', 'CALSCALE:GREGORIAN'];
  items.forEach((it, i) => {
    const r = it.body;
    L.push('BEGIN:VEVENT', 'UID:agenda-' + (it.id || i) + '@agenda.local', 'DTSTAMP:' + stamp,
      ...(r.start.date
        ? ['DTSTART;VALUE=DATE:' + r.start.date.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + r.end.date.replace(/-/g, '')]
        : ['DTSTART;TZID=' + TZ + ':' + f(r.start.dateTime), 'DTEND;TZID=' + TZ + ':' + f(r.end.dateTime)]),
      'SUMMARY:' + esc(r.summary));
    if (r.location) L.push('LOCATION:' + esc(r.location));
    if (r.description) L.push('DESCRIPTION:' + esc(r.description));
    if (r.recurrence) L.push(...r.recurrence);
    (r.attendees || []).forEach(a => L.push('ATTENDEE;RSVP=TRUE:mailto:' + a.email));
    ((r.reminders && r.reminders.overrides) || []).forEach(a =>
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(r.summary), 'TRIGGER:' + (a.minutes < 0 ? 'PT' + -a.minutes : '-PT' + a.minutes) + 'M', 'END:VALARM'));
    L.push('END:VEVENT');
  });
  L.push('END:VCALENDAR');
  return L.join('\r\n');
}

/** Riassunto leggibile di un appuntamento interpretato (anteprima e scheda). */
const REP_L = {DAILY: 'ogni giorno', WEEKLY: 'ogni settimana', MONTHLY: 'ogni mese', YEARLY: 'ogni anno'};
const REP_N = {DAILY: 'giorni', WEEKLY: 'settimane', MONTHLY: 'mesi', YEARLY: 'anni'};
/** "DAILY;INTERVAL=2" → "ogni 2 giorni". */
function repL(v) {
  const m = String(v || '').match(/^(DAILY|WEEKLY|MONTHLY|YEARLY)(?:;INTERVAL=(\d+))?$/);
  if (!m) return '';
  return m[2] && +m[2] > 1 ? 'ogni ' + m[2] + ' ' + REP_N[m[1]] : REP_L[m[1]];
}
function endTime(o) { const t = toMin(o.time || '09:00') + (o.time ? o.dur : 15); return pad(Math.floor(t / 60) % 24) + ':' + pad(t % 60); }
function describe(o, opts = {}) {
  const now = opts.now ? new Date(opts.now) : new Date();
  const [y, m, g] = o.date.split('-').map(Number);
  const d = o.date === isoD(now) ? 'oggi' : o.date === isoD(addDays(now, 1)) ? 'domani'
    : new Date(y, m - 1, g).toLocaleDateString('it-IT', {weekday: 'short', day: 'numeric', month: 'short'});
  const parts = [d + (o.time ? ' ' + o.time + '–' + endTime(o) : ', tutto il giorno')];
  if (o.repeat) parts.push(repL(o.repeat));
  if (o.prio) parts.push('urgente');
  if (o.invite) parts.push('con ' + (opts.spouseName || 'invito'));
  if (o.place) parts.push(o.place);
  return parts.join(' · ');
}


/* ================= Email di conferma → appuntamento (pura) ================= */
const HTML_ENT = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', egrave: 'è', eacute: 'é', agrave: 'à',
  ograve: 'ò', ugrave: 'ù', igrave: 'ì', Egrave: 'È', deg: '°', ordm: 'º', euro: '€', laquo: '«', raquo: '»', ndash: '–', mdash: '—'};
/** Testo leggibile da corpo email (anche HTML): via tag, entità, link e tabelle. */
function cleanText(t) {
  return String(t || '')
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d|table)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#\d+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCharCode(+e.slice(1)) : (HTML_ENT[e] ?? m))
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[\u034F\u00AD\u200B-\u200F\u2060\uFEFF]/g, '')
    .replace(/[|*# \t]+/g, ' ')
    .replace(/ +/g, ' ')
    .replace(/ *\n[\s]*/g, '\n')
    .trim();
}
const WD_SHORT = 'lun|mar|mer|gio|ven|sab|dom';
/** Tutte le date trovate nel testo, in ordine di posizione. */
function findDates(t, now) {
  const out = [];
  const push = (i, len, y, mo, d) => {
    const dt = new Date(y, mo, d);
    if (mo < 0 || mo > 11 || dt.getMonth() !== mo || y < 2000 || y > 2100) return;
    out.push({i, end: i + len, date: isoD(dt)});
  };
  let m;
  const reIso = /(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)/g;
  while ((m = reIso.exec(t))) push(m.index, m[0].length, +m[1], +m[2] - 1, +m[3]);
  const reNum = /(?<![\d./-])(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?!\d)/g;
  while ((m = reNum.exec(t))) { let y = +m[3]; if (m[3].length === 2) y += 2000; push(m.index, m[0].length, y, +m[2] - 1, +m[1]); }
  const reTxt = new RegExp(B1 + '(?:(?:' + WDRE + '|' + WD_SHORT + ')\\.?,?\\s+)?(\\d{1,2})\\s+(' + MO.join('|') + ')(?:\\s+(\\d{4}))?' + B2, 'gi');
  while ((m = reTxt.exec(t))) {
    const mo = MO.indexOf(m[2].toLowerCase()), d = +m[1];
    let y = m[3] ? +m[3] : now.getFullYear();
    if (!m[3] && new Date(y, mo, d) < day0(now)) y++;
    push(m.index, m[0].length, y, mo, d);
  }
  return out.sort((a, b) => a.i - b.i);
}
// Ora "10:30" o "10.30", con eventuale fine "- 13:00"; esclude pezzi di date come 15.12.2026.
const TIME_RE = /(?<![\d.:/])([01]?\d|2[0-3])[:.]([0-5]\d)(?![.:/]?\d)(?:\s*(?:-|–|alle|a)\s*([01]?\d|2[0-3])[:.]([0-5]\d)(?!\d))?/;
// Prima ora valida nel pezzo di testo; "00:00" è quasi sempre un segnaposto e si salta.
function timeIn(seg) {
  const re = new RegExp(TIME_RE.source, 'g'); let m;
  while ((m = re.exec(seg))) {
    if (+m[1] === 0 && +m[2] === 0) continue;
    let dur = 60;
    if (m[3]) { const d = (+m[3] * 60 + +m[4]) - (+m[1] * 60 + +m[2]); if (d > 0) dur = d; }
    return {time: pad(+m[1]) + ':' + m[2], dur, at: m.index};
  }
  return null;
}
function senderName(from) {
  const s = String(from || '');
  const m = s.match(/^\s*"?([^"<]+?)"?\s*</);
  return (m ? m[1] : s.replace(/@.*/, '')).trim();
}
const GENERIC = new RegExp(B1 + '(?:riepilogo|promemoria|reminder|giorno|notifica|accettazione|conferma(?:t[oa])?|confirmation|appointment|booking|reservation|appuntament[oi]|prenotazion[ei]|programmat[oa]|con successo|in attesa di|il tuo|la tua|è stat[oa]|ricevut[oa]|tuo|tua|di|del|della|per|il|la|al|ecco)' + B2, 'gi');
/** Titolo breve dall'oggetto; se resta solo testo generico usa il mittente. */
function titleFrom(subj, sender) {
  let s = String(subj || '')
    .replace(/^\s*(?:(?:re|r|fwd|fw|i|inoltro)\s*:\s*)+/i, '')
    .replace(/\s+[-–]\s+(?:cliente|ordine|order|pratica)\b.*$/i, '')
    .replace(/\b(?:n[°º.]|nr\.?|numero)\s*/gi, ' ')
    .replace(/\b(?=(?:[A-Z-]*\d){4})[A-Z0-9-]{6,}(?:,[A-Z0-9-]+)*\b/gi, ' ');
  // Date anche abbreviate, come nelle conferme dei ristoranti: "dom, 13 dic".
  s = s.replace(new RegExp(B1 + '(?:(?:il\\s+)?giorno\\s+)?(?:(?:' + WDRE + '|lun|mar|mer|gio|ven|sab|dom)\\.?,?\\s+)?\\d{1,2}\\s+(?:' + MO.join('|') + '|gen|feb|mar|apr|mag|giu|lug|ago|sett?|ott|nov|dic)\\.?(?:\\s+\\d{4})?' + B2, 'gi'), ' ')
    .replace(/\b(?:il\s+)?\d{1,4}[./-]\d{1,2}(?:[./-]\d{2,4})?\b/g, ' ')
    .replace(/\b(?:alle\s+ore|alle|ore|dalle)\s+\d{1,2}[:.]\d{2}\b|\b\d{1,2}[:.]\d{2}\b/gi, ' ');
  const core = s.replace(GENERIC, ' ').replace(/[!:,;]/g, ' ').replace(/\s+/g, ' ')
    .replace(/(?:\s[-–])+(?=\s)/g, ' -').replace(/^[\s\-–]+|[\s\-–]+$/g, '');
  const t = core.length >= 3 ? core : (sender || s.trim() || 'Appuntamento');
  return (t[0].toUpperCase() + t.slice(1)).slice(0, 60);
}
/**
 * Da un'email ({subject, from, text}) a una bozza di appuntamento.
 * Sceglie la prima data da oggi in poi (altrimenti la prima trovata) e l'ora vicina a quella data.
 */
function parseEmail(mail, opts = {}) {
  const now = opts.now ? new Date(opts.now) : new Date();
  const subj = String(mail.subject || '').trim();
  const all = cleanText(subj) + '\n' + cleanText(mail.text || '');
  const today = isoD(now);
  const dates = findDates(all, now);
  const pick = dates.find(d => d.date >= today) || dates[0] || null;
  let time = '', dur = 60;
  if (pick) {
    // La stessa data può comparire più volte (oggetto, testo, riquadro): vale l'ora più vicina dopo una di queste.
    let best = null;
    for (const d of dates.filter(x => x.date === pick.date)) {
      const r = timeIn(all.slice(d.end, d.end + 120));
      if (r && (!best || r.at < best.at)) best = r;
    }
    const r = best || timeIn(all.slice(Math.max(0, pick.i - 80), pick.i));
    if (r) { time = r.time; dur = r.dur; }
  }
  let place = '';
  // "Presso …" oppure un'etichetta seguita da due punti o da un a capo (tabelle); mai la sede legale né l'indirizzo email.
  const pm = all.match(/(?:presso(?:\s+il\s+negozio\s+di)?(?![\wÀ-ÿ])|(?:indirizzo|luogo|sede|location|dove)(?=[ \t]*(?::|\n)))\s*:?\s*([^\n]{3,120})/i)
    || all.match(/(?:^|\n)\s*((?:via|viale|piazza|piazzale|corso|largo|vicolo|lungotevere|strada|località)\s+[^\n]{2,60}?\d[^\n]{0,50})/i);
  if (pm) {
    place = pm[1].split(/\s+[A-ZÀ-Ý][A-Za-zÀ-ÿ' ]{1,25}:\s/)[0].split(/\.\s|\s{2,}|\s+(?:alle|ore|dalle|il giorno|il|entro)\s+\d/i)[0].replace(/[\s,.;:]+$/, '').trim().slice(0, 70);
  }
  const sender = senderName(mail.from);
  return {title: titleFrom(subj, sender), date: pick ? pick.date : '', time, dur, place,
    found: !!pick, past: !!pick && pick.date < today, notes: 'Da email: ' + subj.replace(/^\s*(?:(?:re|r|fwd|fw|i|inoltro)\s*:\s*)+/i, '') + (sender ? ' (' + sender + ')' : '')};
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {VER, shiftKey, simpleRule, moveRule, fold, matchTerms, splitFound, parsePhrase, buildEvent, buildIcs, isHigh, isOccasion, describe, dayRem, parseEmail, cleanText, findDates, titleFrom, DEF_REM, HI_PREFIX, HI_COLOR};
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
// act = {l: 'Annulla', fn}: il messaggio mostra un pulsante e resta più a lungo.
function toast(m, ms = 2800, act) {
  const t = $('toast');
  t.replaceChildren(...[h('span', {}, m), act && h('button', {cls: 'tact', onclick: () => { t.classList.remove('show', 'act'); act.fn(); }}, act.l)].filter(Boolean));
  t.classList.toggle('act', !!act); t.classList.add('show');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show', 'act'), act ? Math.max(ms, 6000) : ms);
}

/* ---------- Stato ---------- */
const settings = Object.assign({spouseName: '', spouseEmail: '', clientId: '', theme: 'light', quickSave: true}, LS.get('ag.settings', {}));
// Aspetto: chiaro (predefinito, scelta di Antonio), scuro o come il telefono.
const THEMES = [{v: 'light', l: 'Chiaro'}, {v: 'dark', l: 'Scuro'}, {v: 'auto', l: 'Come il telefono'}];
function applyTheme() {
  const t = THEMES.some(x => x.v === settings.theme) ? settings.theme : 'light';
  document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  const m = document.getElementById('themeColor'); if (m) m.content = dark ? '#0b1020' : '#f3f5f9';
}
applyTheme();
if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
const cfgId = () => (window.AGENDA_CONFIG && window.AGENDA_CONFIG.clientId) || '';
const clientId = () => cfgId() || settings.clientId || '';
let templates = LS.get('ag.tpl', []), queue = LS.get('ag.queue', []);
let events = [], filter = 'all', loading = false, lastSync = null;
// Ricerca: indice del calendario (±1 anno, serie come una riga) e prossima volta delle serie trovate.
let findIdx = null, idxP = null, nextOf = {};
const inviteName = () => settings.spouseName || (settings.spouseEmail ? settings.spouseEmail.split('@')[0] : '');

/* ---------- Accesso Google (Google Identity Services, token model) ---------- */
// La libreria di Google si scarica solo quando serve: subito se manca l'accesso,
// altrimenti a pagina ferma, così l'avvio resta veloce.
let token = LS.get('ag.token', null), tokenClient = null, pendingAfterLogin = null, gisP = null;
let gtoken = LS.get('ag.gtoken', null), mailClient = null, pendingMail = null;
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
      flushDone();
      const next = pendingAfterLogin; pendingAfterLogin = null; if (next) next();
    },
    error_callback: popupErr
  });
  mailClient = o2.initTokenClient({
    client_id: clientId(),
    scope: GMAIL_SCOPE,
    callback: resp => {
      if (!resp || resp.error || !resp.access_token) { toast('Permesso non concesso' + (resp && resp.error ? ' (' + resp.error + ')' : '')); return; }
      if (o2.hasGrantedAllScopes && !o2.hasGrantedAllScopes(resp, GMAIL_SCOPE)) { toast('Lettura email non concessa: riprova e lascia la spunta sulla posta', 4500); return; }
      gtoken = {t: resp.access_token, exp: Date.now() + (+resp.expires_in || 3600) * 1000};
      LS.set('ag.gtoken', gtoken); LS.set('ag.gmailOk', true);
      const next = pendingMail; pendingMail = null; if (next) next();
    },
    error_callback: popupErr
  });
  return true;
}
function popupErr(err) { toast(err && err.type === 'popup_closed' ? 'Accesso annullato' : 'Il popup di Google non si è aperto: riprova'); }
function prepareGis() { if (clientId()) loadGis().then(initGis).catch(() => {}); }
// Va chiamata direttamente da un tocco, altrimenti il browser blocca il popup.
function login(after) {
  if (!clientId()) { openSettings(); toast('Prima inserisci l\'ID client OAuth'); return; }
  if (!initGis()) { prepareGis(); toast('Collegamento a Google in corso: riprova tra un secondo'); return; }
  pendingAfterLogin = after || null;
  tokenClient.requestAccessToken({prompt: ''});
}
// Scrittura senza accesso valido (scelta di Antonio, 10/12): con la rete attiva niente coda silenziosa.
// Si apre subito l'accesso a Google e, appena fatto, l'azione riparte da sola. Senza rete: messaggio.
// Va chiamata direttamente da un tocco (popup). Restituisce true se l'azione deve fermarsi.
function needAuth(after, offlineMsg) {
  if (hasToken()) return false;
  if (!navigator.onLine) { toast(offlineMsg || 'Serve la rete: riprova quando torna'); return true; }
  login(after); return true;
}
// Google ha rifiutato l'accesso a metà operazione (fuori dal tocco): il popup si apre dal pulsante del messaggio.
const authToast = (after, what) => toast('Accesso a Google scaduto' + (what ? ': ' + what : ''), 8000, {l: 'Accedi', fn: () => login(after)});
function logout() {
  if (token && token.t && window.google && google.accounts && google.accounts.oauth2) {
    try { google.accounts.oauth2.revoke(token.t, () => {}); } catch (e) {}
  }
  if (gtoken && gtoken.t && window.google && google.accounts && google.accounts.oauth2) {
    try { google.accounts.oauth2.revoke(gtoken.t, () => {}); } catch (e) {}
  }
  token = null; LS.del('ag.token'); events = []; lastSync = null; LS.del('ag.cache');
  gtoken = null; LS.del('ag.gtoken'); LS.del('ag.gmailOk'); mailCache = null;
  render(); toast('Disconnesso');
}

/* ---------- Calendar API ---------- */
async function gapi(path, opts = {}) {
  if (!hasToken()) { const e = new Error('auth'); e.auth = true; throw e; }
  if (opts.method && opts.method !== 'GET') { findIdx = null; nextOf = {}; }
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
const FIELDS = 'items(id,status,summary,eventType,start,end,colorId,location,recurringEventId,htmlLink,organizer(self),attendees(email,self)),nextPageToken';
// "In ritardo": attività dei giorni precedenti non ancora segnate Fatto, al massimo 3 giorni indietro (scelta di Antonio).
const LATE_DAYS = 3;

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
    // I compleanni dei Contatti arrivano come "Compleanno di X Compleanno": la parola ripetuta in fondo si toglie.
    title: sum.replace(/^\s*\[ALTA\]\s*/i, '').replace(/^(compleanno\s.+?)\s+compleanno\s*$/i, '$1'), hi: isHigh(sum), place: e.location ? String(e.location) : '',
    rec: !!(e.recurringEventId || e.recurrence), link, guests: (e.attendees || []).filter(a => !a.self).length,
    // organizer.self arriva solo quando è true (Google omette i booleani falsi): senza, l'evento è un invito di altri.
    mine: !!(e.organizer && e.organizer.self), occ: isOccasion(sum, e.eventType)};
}
async function load() {
  if (loading || !hasToken()) { render(); return; }
  loading = true; $('refresh').classList.add('spinning'); $('list').setAttribute('aria-busy', 'true'); renderFresh();
  try {
    const st = addDays(day0(new Date()), -LATE_DAYS), en = addDays(day0(new Date()), 31);
    let items = [], pageToken = '';
    do {
      const q = new URLSearchParams({timeMin: st.toISOString(), timeMax: en.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250', timeZone: TZ, fields: FIELDS});
      if (pageToken) q.set('pageToken', pageToken);
      const r = await gapi('?' + q);
      items = items.concat(r.items || []); pageToken = r.nextPageToken || '';
    } while (pageToken && items.length < 1000);
    const gone = new Set(doneQ.map(x => x.id));
    events = items.filter(e => e.status !== 'cancelled' && !isGone(gone, e)).map(norm).filter(Boolean).sort((a, b) => a.start - b.start);
    lastSync = new Date(); banner('');
    saveCache();
  } catch (err) {
    if (err.auth) banner('');
    else if (isNetErr(err) && !navigator.onLine) banner('Sei offline: vedi l\'ultima copia salvata.');
    else banner('Non riesco a leggere il calendario (' + err.message + '). Tocca ⟳ per riprovare.');
  }
  loading = false; $('refresh').classList.remove('spinning'); $('list').setAttribute('aria-busy', 'false'); render();
}
// Copia della lista per l'avvio istantaneo e per l'uso senza rete.
function saveCache() { LS.set('ag.cache', {t: lastSync ? lastSync.getTime() : Date.now(), events: events.map(e => Object.assign({}, e, {start: new Date(e.start).toISOString()}))}); }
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
  // In ritardo: finite prima di oggi, negli ultimi LATE_DAYS giorni, create da me (non gli inviti di altri),
  // mai compleanni e ricorrenze (occ manca nelle copie salvate prima della v18: lì vale il titolo).
  const t0 = day0(new Date()).getTime(), from = isoD(addDays(new Date(), -LATE_DAYS));
  const late = events.filter(e => e.key < tk && e.key >= from && e.endMs <= t0 && e.mine !== false && !(e.occ || isOccasion(e.title)));
  return {fut, late, tk, wk, all: fut.length, today: fut.filter(e => e.key === tk).length, week: fut.filter(e => e.key < wk).length, hi: fut.filter(e => e.hi).length};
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
  const tdl = {weekday: 'long', day: 'numeric', month: 'long'};
  $('today').textContent = new Date().toLocaleDateString('it-IT', innerWidth < 430 ? {weekday: 'short', day: 'numeric', month: 'short'} : tdl);
  renderConnect();
  const c = counts(), has = lastSync != null;
  const seg = (k, n, l, cls) => h('button', {cls: cls || null, 'aria-pressed': String(filter === k), onclick: () => { filter = k; render(); }},
    h('b', {}, has ? n : '–'), h('span', {}, l));
  $('stats').hidden = !has;
  $('stats').replaceChildren(seg('all', c.all, '30 giorni'), seg('today', c.today, 'Oggi'), seg('week', c.week, '7 giorni'), seg('hi', c.hi, 'Priorità', 'hot'));
  // Un riquadro che non riesce a disegnarsi non deve mai lasciare vuota la lista.
  [renderQueue, renderTpl].forEach(f => { try { f(); } catch (err) { console.error(err); } });
  const list = c.fut.filter(e => filter === 'all' || (filter === 'today' && e.key === c.tk) || (filter === 'week' && e.key < c.wk) || (filter === 'hi' && e.hi));
  const out = [], late = c.late.filter(e => filter !== 'hi' || e.hi);
  if (late.length) {
    const many = late.length > 4 && !lateOpen, now = Date.now();
    out.push(h('h2', {cls: 'dayh late'}, 'In ritardo · ' + late.length), ...(many ? late.slice(0, 3) : late).map(e => evRow(e, now, 'late')));
    if (many) out.push(h('button', {cls: 'more-late', onclick: () => { lateOpen = true; render(); }}, 'Mostra tutte (' + late.length + ')'));
  }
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
let lateOpen = false;
const occLabel = t => /anniversar|onomastic|mesiversar/i.test(t) ? 'ricorrenza' : 'compleanno';
// mode: '' lista normale, 'late' sezione In ritardo, 'find' risultati della ricerca (con data, senza cerchio).
function evRow(e, now, mode) {
  const late = mode === 'late', find = mode === 'find';
  const meta = [];
  if (e.place) meta.push(h('span', {cls: 'pl'}, icon('pin', true), e.place));
  // Compleanni e ricorrenze: viola con la torta, al posto di "ricorrente".
  const occ = !e.hi && (e.occ || isOccasion(e.title));
  if (occ) meta.push(h('span', {cls: 'occ'}, icon('cake', true), occLabel(e.title)));
  else if (e.rec) meta.push(h('span', {}, icon('rep', true), 'ricorrente'));
  if (e.guests) meta.push(h('span', {}, icon('users', true), e.guests === 1 ? '1 invitato' : e.guests + ' invitati'));
  // Cerchio a sinistra = "Fatto" (elimina l'attività); il resto della riga apre i Dettagli.
  const lateDay = () => { const [y, m, g] = e.key.split('-').map(Number), d = new Date(y, m - 1, g);
    return e.key === isoD(addDays(new Date(), -1)) ? 'ieri' : d.toLocaleDateString('it-IT', {weekday: 'short'}) + ' ' + g; };
  const findDay = () => { const [y, m, g] = e.key.split('-').map(Number), d = new Date(y, m - 1, g), yr = y !== new Date().getFullYear();
    return [h('b', {}, g + ' ' + d.toLocaleDateString('it-IT', {month: 'short'}).replace('.', '')),
      h('small', {}, (yr ? y : d.toLocaleDateString('it-IT', {weekday: 'short'})) + ' · ' + (e.allDay ? 'Giornata' : e.time))]; };
  const row = h('div', {cls: 'ev' + (e.hi ? ' hi' : occ ? ' occ' : '') + (late ? ' late' : find ? ' find' + (e.endMs < now ? ' past' : '') : e.endMs < now ? ' past' : '')},
    find ? null : h('button', {cls: 'ck', 'aria-label': 'Fatto: ' + e.title, 'aria-expanded': 'false', onclick: () => armDone(e, row)}, h('span', {cls: 'ring'}, icon('check', true))),
    h('button', {cls: 'evb', onclick: () => { if (find) { rememberFind(); openDetail(e, openFind); } else openDetail(e); }},
      h('span', {cls: 't'}, find ? findDay() : late ? [h('b', {}, lateDay()), h('small', {}, e.allDay ? 'Giornata' : e.time)]
        : e.allDay ? h('small', {}, 'Giornata') : [h('b', {}, e.time), h('small', {}, e.end)]),
      h('span', {cls: 'b'},
        h('span', {cls: 'ti'}, e.hi ? h('span', {cls: 'badge'}, 'ALTA') : null, e.title),
        meta.length ? h('span', {cls: 'me'}, meta) : null),
      h('span', {cls: 'chev'}, icon('chev', true))));
  if (!find && armId === e.id) armRow(e, row);
  return row;
}

/* ---------- Fatto: cerchio + conferma = l'attività viene eliminata (scelta di Antonio, 10/12) ---------- */
// Doppia conferma (richiesta di Antonio, 13/12): il cerchio chiede, solo "Sì, elimina" elimina. Il pulsante
// compare lontano dal cerchio, così un doppio tocco per sbaglio non basta; un secondo tocco sul cerchio = "No".
const ARM_MS = 8000;
let armId = '', armT = 0;
function armDone(e, row) {
  if (doneT[e.id]) return;
  const again = armId === e.id;
  disarm();
  if (again) return;
  armId = e.id; armT = setTimeout(disarm, ARM_MS);
  armRow(e, row, true);
}
function armRow(e, row, focus) {
  const yes = h('button', {cls: 'yes', onclick: () => { disarm(); markDone(e, row); }}, 'Sì, elimina');
  row.classList.add('arm');
  row.querySelector('.ck').setAttribute('aria-expanded', 'true');
  row.append(h('div', {cls: 'arm-bar', role: 'group', 'aria-label': 'Conferma: ' + e.title},
    h('span', {}, h('b', {}, 'Fatto?'), h('small', {}, e.seriesId ? 'Tolgo solo questa volta' : 'Lo tolgo dal calendario')),
    yes, h('button', {cls: 'no', onclick: () => { disarm(); const c = row.querySelector('.ck'); if (c && document.contains(c)) c.focus({preventScroll: true}); }}, 'No')));
  if (focus) yes.focus({preventScroll: true});
}
function disarm() {
  clearTimeout(armT); armId = '';
  document.querySelectorAll('.ev.arm').forEach(r => {
    r.classList.remove('arm'); const b = r.querySelector('.arm-bar'); if (b) b.remove();
    const c = r.querySelector('.ck'); if (c) c.setAttribute('aria-expanded', 'false');
  });
}

/* ---------- Eliminazioni con "Annulla" (Fatto e Dettagli) ---------- */
// L'eliminazione parte dopo DONE_MS o quando l'app va in background: fino ad allora "Annulla" la rimette
// senza chiamare Google. Voce in attesa (ag.done): {id, rec, su, ser}
//  rec: una volta di una ripetizione segnata Fatto: come da guida Google si legge l'istanza e la si riscrive con
//       status "cancelled", la serie continua (developers.google.com/workspace/calendar/api/guides/recurringevents);
//  su:  avviso agli invitati: 'all' dai Dettagli, altrimenti nessuno (Fatto);
//  ser: tutta la serie (id = evento principale).
// Riprovata all'avvio, al ritorno della rete e dopo l'accesso.
const DONE_MS = 6000, doneT = {}, held = {};
let doneQ = LS.get('ag.done', []);
const saveDoneQ = () => LS.set('ag.done', doneQ);
const isGone = (gone, e) => gone.has(e.id) || (!!e.seriesId && gone.has(e.seriesId)) || (!!e.recurringEventId && gone.has(e.recurringEventId));
function delLater(item, match, msg, row) {
  const id = item.id;
  if (doneT[id]) return;
  doneQ = doneQ.filter(x => x.id !== id).concat(item); saveDoneQ();
  held[id] = events.filter(match);
  const hide = () => { if (doneT[id] && doneT[id] !== 'run') { events = events.filter(x => !match(x)); render(); } };
  if (row) { row.classList.add('done'); setTimeout(hide, 450); }
  doneT[id] = setTimeout(() => commitDone(id), DONE_MS);
  if (!row) hide();
  toast(msg, DONE_MS, {l: 'Annulla', fn: () => undoDone(id)});
}
function markDone(e, row) {
  if (needAuth(() => markDone(e, row), 'Serve la rete per segnarla come fatta')) return;
  delLater(e.seriesId ? {id: e.id, rec: 1} : {id: e.id}, x => x.id === e.id, 'Eliminato · ' + e.title, row);
}
function restoreHeld(id) {
  const back = (held[id] || []).filter(x => !events.some(y => y.id === x.id));
  delete held[id];
  if (back.length) { events = events.concat(back).sort((a, b) => a.start - b.start); saveCache(); }
  render();
}
function undoDone(id) {
  if (!doneT[id] || doneT[id] === 'run') { toast('Già eliminato da Google Calendar'); return; }
  clearTimeout(doneT[id]); delete doneT[id];
  doneQ = doneQ.filter(x => x.id !== id); saveDoneQ();
  restoreHeld(id); toast('Rimesso in agenda');
}
async function commitDone(id) {
  clearTimeout(doneT[id]); doneT[id] = 'run';
  const it = doneQ.find(x => x.id === id) || {id}, path = '/' + encodeURIComponent(id), su = it.su === 'all' ? 'all' : 'none';
  try {
    if (it.rec) {
      const inst = await gapi(path);
      if (inst.status !== 'cancelled') await gapi(path + '?sendUpdates=' + su, {method: 'PUT', body: JSON.stringify(Object.assign(inst, {status: 'cancelled'}))});
    } else await gapi(path + '?sendUpdates=' + su, {method: 'DELETE'});
  }
  catch (err) {
    if (err.status !== 404 && err.status !== 410) {
      delete doneT[id];
      if (err.auth) { authToast(flushDone, 'accedi e lo tolgo dal calendario'); return; }
      if (isNetErr(err)) { toast('Sei offline: lo elimino appena torna la rete', 4000); return; }
      doneQ = doneQ.filter(x => x.id !== id); saveDoneQ();
      restoreHeld(id); toast('Google non l\'ha eliminato: ' + err.message, 5000); return;
    }
  }
  delete doneT[id]; delete held[id];
  doneQ = doneQ.filter(x => x.id !== id); saveDoneQ();
}
// Elimina subito quelle in attesa (app in background, rete tornata, nuovo avvio).
function flushDone() {
  if (!hasToken() || !navigator.onLine) return;
  doneQ.forEach(x => { if (doneT[x.id] !== 'run') commitDone(x.id); });
}
function renderFresh() { $('fresh').textContent = [loading ? 'Aggiornamento…' : lastSync ? 'Aggiornato alle ' + romeTime(lastSync) : '', 'v' + VER].filter(Boolean).join(' · '); }
function renderTpl() {
  if (!templates.length) { $('tplBox').replaceChildren(); return; }
  $('tplBox').replaceChildren(h('span', {cls: 'lbl', id: 'tplLbl'}, 'Rifai al volo'),
    h('div', {cls: 'hscroll', role: 'group', 'aria-labelledby': 'tplLbl'}, templates.slice(0, 8).map(t =>
      h('button', {cls: 'chip', onclick: () => openSheet(Object.assign(blank(), t, {date: isoD(new Date())}))},
        t.prio ? h('span', {cls: 'dot', 'aria-label': 'urgente'}) : null, t.title, t.repeat ? icon('rep', true) : null))));
}
function renderQueue() {
  if (!queue.length) { $('queueBox').replaceChildren(); return; }
  // Gli eventi "Giornata" hanno start.date (senza ora): prima qui l'app si fermava e la lista restava vuota.
  const when = st => { const s = (st && (st.dateTime || st.date)) || ''; return s.slice(8, 10) + '/' + s.slice(5, 7) + (st && st.dateTime ? ' ' + s.slice(11, 16) : ' · Giornata'); };
  $('queueBox').replaceChildren(h('section', {cls: 'card queue'},
    h('h2', {}, icon('warn'), queue.length === 1 ? '1 appuntamento da sincronizzare' : queue.length + ' appuntamenti da sincronizzare'),
    h('ul', {}, queue.map(q => h('li', {}, ((q.body && q.body.summary) || '(senza titolo)') + ' · ' + when(q.body && q.body.start)))),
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
    try { await insertEv(q); ok++; }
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
// Barra rapida: con il testo il tasto diventa ✓ e salva subito (con "Annulla" dopo); "Modifica" apre la scheda.
function updGo() {
  const has = !!$('q').value.trim(), direct = has && settings.quickSave, go = $('go');
  go.replaceChildren(icon(direct ? 'check' : 'plus'));
  go.setAttribute('aria-label', direct ? 'Salva subito' : has ? 'Controlla e salva' : 'Nuovo appuntamento');
}
function parsedQuick() {
  const text = $('q').value.trim();
  const d = Object.assign(blank(), parsePhrase(text, {spouseName: settings.spouseName}));
  if (!d.title) d.title = text.slice(0, 80);
  return d;
}
function preview() {
  clearTimeout(pvT);
  updGo();
  pvT = setTimeout(() => {
    const text = $('q').value.trim(), box = $('preview');
    if (text.length < 3) { box.classList.remove('on'); box.replaceChildren(); return; }
    const o = parsePhrase(text, {spouseName: settings.spouseName});
    box.replaceChildren(icon('clock', true), h('span', {}, (o.title ? o.title + ' · ' : '') + describe(o, {spouseName: inviteName()})),
      h('button', {type: 'button', cls: 'pvEdit', onclick: () => openSheet(parsedQuick())}, 'Modifica'));
    box.classList.add('on');
  }, 90);
}
function quick(fromVoice) {
  if (!$('q').value.trim()) { openSheet(blank()); return; }
  const d = parsedQuick();
  if (fromVoice || !settings.quickSave) { openSheet(d); return; }
  cur = d; save(null);
}
function clearQuick() { $('q').value = ''; preview(); }

/* ---------- Pannello (scheda dal basso) ---------- */
let sheetOpen = false, lastFocus = null;
// opt.full: schermo intero con opt.head al posto del titolo (ricerca); opt.focus: elemento da attivare all'apertura.
function shell(title, body, foot, opt = {}) {
  $('sheet').classList.toggle('full', !!opt.full);
  $('sheet').replaceChildren(...[
    opt.head
      ? h('div', {cls: 'sh-head'}, h('h2', {id: 'sheetTitle', cls: 'sr', tabindex: '-1'}, title), opt.head)
      : h('div', {cls: 'sh-head'}, h('h2', {id: 'sheetTitle', tabindex: '-1'}, title),
          h('button', {cls: 'x', 'aria-label': 'Chiudi', onclick: () => show(false)}, icon('x'))),
    h('div', {cls: 'sh-body', id: 'shBody'}, body),
    foot ? h('div', {cls: 'sh-foot'}, foot) : null].filter(Boolean));
  const target = () => opt.focus || $('sheetTitle');
  if (!sheetOpen) { lastFocus = document.activeElement; show(true); }
  requestAnimationFrame(() => { const t = target(); if (t && document.contains(t)) t.focus({preventScroll: true}); });
}
// Il tasto Indietro di Android chiude la scheda aperta invece di uscire dall'app.
let ignorePop = false;
function show(on, fromPop) {
  if (on && !sheetOpen) { try { history.pushState({sheet: 1}, ''); } catch (e) {} }
  if (!on && sheetOpen && !fromPop && history.state && history.state.sheet) { ignorePop = true; try { history.back(); } catch (e) { ignorePop = false; } }
  sheetOpen = on;
  $('sheet').classList.toggle('open', on); $('scrim').classList.toggle('open', on);
  document.body.classList.toggle('lock', on);
  $('main').inert = on; $('bar').inert = on;
  if (!on) { stopMic(); if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus({preventScroll: true}); }
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheetOpen) show(false); });
window.addEventListener('popstate', () => { if (ignorePop) { ignorePop = false; return; } if (sheetOpen) show(false, true); });

/* ---------- Dettaglio evento ---------- */
// back: se arrivi dalla ricerca, un tasto riporta ai risultati.
function openDetail(e, back) {
  const when = dayLabel(e.key) + (e.allDay ? ' · tutto il giorno' : ' · ' + e.time + '–' + e.end);
  const rows = [h('div', {}, icon('clock'), h('span', {}, when))];
  if (e.place) rows.push(h('div', {}, icon('pin'), h('a', {href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(e.place), target: '_blank', rel: 'noopener'}, e.place)));
  if (!e.hi && (e.occ || isOccasion(e.title))) { const l = occLabel(e.title); rows.push(h('div', {cls: 'occ'}, icon('cake'), h('span', {}, l[0].toUpperCase() + l.slice(1)))); }
  if (e.rec) rows.push(h('div', {}, icon('rep'), h('span', {}, 'Evento ricorrente')));
  if (e.guests) rows.push(h('div', {}, icon('users'), h('span', {}, e.guests === 1 ? '1 invitato' : e.guests + ' invitati')));
  const acts = h('div', {cls: 'acts'});
  // Ricorrente: si sceglie se modificare solo questa volta o tutta la serie.
  const editBtn = h('button', {cls: 'btn pri', onclick: () => e.seriesId ? askScope() : openEdit(e, editBtn)}, icon('edit'), 'Modifica');
  function askScope() {
    const one = h('button', {cls: 'btn pri', onclick: () => openEdit(e, one, 'one')}, 'Solo questa volta');
    const all = h('button', {cls: 'btn sec', onclick: () => openEdit(e, all, 'series')}, icon('rep'), 'Tutta la serie');
    acts.replaceChildren(h('p', {cls: 'ask'}, 'Cosa vuoi modificare?'), one, all, h('button', {cls: 'btn sec', onclick: base}, 'Annulla'));
    one.focus();
  }
  const base = () => acts.replaceChildren(...[editBtn,
    e.link ? h('a', {cls: 'btn sec', href: e.link, target: '_blank', rel: 'noopener'}, icon('ext'), 'Apri in Google Calendar') : null,
    h('button', {cls: 'btn sec', onclick: () => duplicate(e)}, icon('copy'), 'Duplica'),
    h('button', {cls: 'btn dan-o', onclick: confirmDel}, icon('trash'), 'Elimina'),
    back ? h('button', {cls: 'btn sec', onclick: back}, icon('search'), 'Torna alla ricerca') : null].filter(Boolean));
  // Doppia conferma: "Elimina" chiede, il secondo tocco elimina; tutta la serie chiede ancora una volta.
  // Dopo, per qualche secondo, "Annulla" rimette tutto senza toccare Google.
  const warn = e.guests ? ' Gli invitati riceveranno un avviso.' : '';
  function ask(text, ...btns) {
    acts.replaceChildren(h('p', {cls: 'ask'}, text), ...btns, h('button', {cls: 'btn sec', onclick: base}, 'Annulla'));
    acts.querySelector('.btn.dan, .btn.dan-o').focus();
  }
  function confirmDel() {
    if (needAuth(confirmDel, 'Serve la rete per eliminare')) return;
    if (e.seriesId) ask('Si ripete: cosa vuoi eliminare?' + warn,
      h('button', {cls: 'btn dan', onclick: () => delNow(false)}, 'Solo questa volta'),
      h('button', {cls: 'btn dan-o', onclick: confirmSeries}, icon('rep'), 'Tutta la serie'));
    else ask('Eliminare «' + e.title + '» da Google Calendar?' + warn,
      h('button', {cls: 'btn dan', onclick: () => delNow(false)}, icon('trash'), 'Sì, elimina'));
  }
  function confirmSeries() {
    ask('Sicuro? Spariscono tutte le volte di «' + e.title + '», passate e future.' + warn,
      h('button', {cls: 'btn dan', onclick: () => delNow(true)}, icon('trash'), 'Sì, elimina tutta la serie'));
  }
  function delNow(series) {
    show(false);
    if (series) delLater({id: e.seriesId, su: 'all', ser: 1}, x => x.seriesId === e.seriesId, 'Serie eliminata · ' + e.title);
    else delLater({id: e.id, su: 'all'}, x => x.id === e.id, 'Eliminato · ' + e.title);
  }
  base();
  shell('Dettagli', [
    h('div', {cls: 'sum'}, h('div', {cls: 's1'}, e.hi ? h('span', {cls: 'badge'}, 'ALTA') : null, e.title)),
    h('div', {cls: 'dl'}, rows), acts]);
}
/* ---------- Modifica di un evento esistente ---------- */
// Si legge l'evento intero e lo si riscrive (events.update): così non si perde nulla di ciò che l'app non mostra.
// scope: 'one' solo questa volta (istanza), 'series' tutta la serie (evento principale).
async function openEdit(e, btn, scope) {
  if (needAuth(() => openEdit(e, null, scope), 'Serve la rete per modificare')) return;
  const series = scope === 'series' && !!e.seriesId, label = btn ? [...btn.childNodes] : null;
  if (btn) { btn.disabled = true; btn.replaceChildren(h('span', {cls: 'spin'})); }
  let full;
  try { full = await gapi('/' + encodeURIComponent(series ? e.seriesId : e.id)); }
  catch (err) {
    if (btn) { btn.disabled = false; btn.replaceChildren(...label); }
    if (err.auth) authToast(() => openEdit(e, null, scope)); else toast('Non riesco ad aprire l\'evento' + (navigator.onLine ? '' : ': sei offline')); return;
  }
  if (series) return openSeries(e, full);
  const allDay = !!(full.start && full.start.date), sp = (settings.spouseEmail || '').toLowerCase();
  const ov = full.reminders && full.reminders.useDefault === false ? (full.reminders.overrides || []).map(r => +r.minutes) : DEF_REM.slice();
  const rule = !e.seriesId && (full.recurrence || []).map(r => (r.match(/^RRULE:FREQ=((?:DAILY|WEEKLY|MONTHLY|YEARLY)(?:;INTERVAL=\d+)?)$/) || [])[1]).find(Boolean);
  openSheet({title: e.title, date: e.key, time: allDay ? '' : e.time,
    dur: allDay ? 60 : Math.max(5, Math.round((e.endMs - new Date(e.start).getTime()) / 60000)),
    place: full.location || '', notes: full.description || '', prio: e.hi, repeat: rule || '',
    invite: !!sp && (full.attendees || []).some(a => String(a.email || '').toLowerCase() === sp),
    rem: allDay ? undayRem(ov) : ov,
    _edit: {id: e.id, rec: !!(e.seriesId || (full.recurrence && !rule)), orig: full}});
  requestAnimationFrame(() => { const t = $('sheetTitle'); if (t) t.focus({preventScroll: true}); });
}
// Tutta la serie: si modifica l'evento principale. Data mostrata = questa volta; se la cambi, la serie si sposta.
function openSeries(e, m) {
  const allDay = !!(m.start && m.start.date), sp = (settings.spouseEmail || '').toLowerCase();
  const ms = allDay ? new Date(m.start.date + 'T00:00:00') : new Date(m.start.dateTime);
  const me = allDay ? null : new Date((m.end && m.end.dateTime) || ms.getTime() + 3600e3);
  const ov = m.reminders && m.reminders.useDefault === false ? (m.reminders.overrides || []).map(r => +r.minutes) : DEF_REM.slice();
  const rule = simpleRule(m.recurrence), sum = String(m.summary || '');
  openSheet({title: sum.replace(/^\s*\[ALTA\]\s*/i, '') || e.title, date: e.key, time: allDay ? '' : romeTime(ms),
    dur: allDay ? 60 : Math.max(5, Math.round((me - ms) / 60000)),
    place: m.location || '', notes: m.description || '', prio: isHigh(sum), repeat: rule,
    invite: !!sp && (m.attendees || []).some(a => String(a.email || '').toLowerCase() === sp),
    rem: allDay ? undayRem(ov) : ov,
    _edit: {id: m.id, rec: false, series: true, keepRule: !rule, instKey: e.key, masterKey: allDay ? m.start.date : romeKey(ms), orig: m}});
  requestAnimationFrame(() => { const t = $('sheetTitle'); if (t) t.focus({preventScroll: true}); });
}
async function saveEdit(btn) {
  if (btn.disabled) return;
  const ed = cur._edit;
  // Serie: la data di partenza si sposta degli stessi giorni di cui hai spostato questa volta.
  const newKey = ed.series ? shiftKey(ed.masterKey, ed.instKey, cur.date) : cur.date;
  const ev = buildEvent(Object.assign({}, cur, {date: newKey}), settings);
  if (ev.error) { toast(ev.error); return; }
  if (needAuth(() => saveEdit(btn), 'Serve la rete per modificare')) return;
  if (!navigator.onLine) { toast('Serve la rete per modificare'); return; }
  const b = ev.body, full = JSON.parse(JSON.stringify(ed.orig));
  Object.assign(full, {summary: b.summary, start: b.start, end: b.end, reminders: b.reminders});
  if (b.location) full.location = b.location; else delete full.location;
  if (b.description) full.description = b.description; else delete full.description;
  if (cur.prio) full.colorId = HI_COLOR; else if (full.colorId === HI_COLOR) delete full.colorId;
  if (ed.series && ed.keepRule) full.recurrence = moveRule(full.recurrence, newKey);
  else if (ed.series) full.recurrence = ['RRULE:FREQ=' + (cur.repeat || ed.orig.recurrence && simpleRule(ed.orig.recurrence) || 'DAILY')];
  else if (!ed.rec) { if (cur.repeat) full.recurrence = ['RRULE:FREQ=' + cur.repeat]; else delete full.recurrence; }
  // Invitati: restano quelli che c'erano; si aggiunge o toglie solo la persona impostata e l'eventuale altro invitato.
  const low = x => String(x || '').toLowerCase(), sp = low(settings.spouseEmail);
  let att = (full.attendees || []).slice();
  if (sp) {
    const has = att.some(a => low(a.email) === sp);
    if (cur.invite && !has) att.push({email: settings.spouseEmail, displayName: settings.spouseName || undefined});
    if (!cur.invite && has) att = att.filter(a => low(a.email) !== sp);
  }
  if (cur.other && !att.some(a => low(a.email) === low(cur.other))) att.push({email: cur.other});
  if (att.length) full.attendees = att; else delete full.attendees;
  const su = att.some(a => !a.self) || (ed.orig.attendees || []).some(a => !a.self) ? 'all' : 'none';
  const put = body => gapi('/' + encodeURIComponent(ed.id) + '?sendUpdates=' + su, {method: 'PUT', body: JSON.stringify(body)});
  const what = describe(cur, {spouseName: inviteName()});
  btn.disabled = true; btn.replaceChildren(h('span', {cls: 'spin'}), 'Salvo…');
  try {
    await put(full);
    show(false); render();
    toast((ed.series ? 'Serie modificata · ' : 'Modificato · ') + what, 3800, {l: 'Annulla', fn: async () => {
      try { await put(ed.orig); toast('Modifica annullata'); } catch (e) { toast('Non sono riuscito ad annullare la modifica', 4500); }
      load();
    }});
    load();
  } catch (err) {
    btn.disabled = false; btn.replaceChildren(icon('check'), 'Salva');
    if (err.auth) authToast(() => saveEdit(btn), 'accedi e salvo la modifica');
    else toast(isNetErr(err) ? 'Rete assente: riprova' : 'Google non ha accettato la modifica: ' + err.message, 5000);
  }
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
  cur._more = !!(cur.repeat || cur.place || (cur.notes && !cur._mail));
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
  const quickTimes = [{l: 'Tutto il giorno', v: ''}, {l: '9:00', v: '09:00'}, {l: '10:00', v: '10:00'}, {l: '12:00', v: '12:00'}, {l: '15:00', v: '15:00'}, {l: '17:30', v: '17:30'}, {l: '18:00', v: '18:00'}, {l: '20:00', v: '20:00'}];
  const toggle = (cls, ic, label, sub, on, fn) => h('button', {type: 'button', cls: 'tg' + (cls ? ' ' + cls : ''), 'data-k': 'tg:' + ic, 'aria-pressed': String(!!on), onclick: () => { fn(); rerender(); }},
    icon(ic), h('span', {}, label, h('small', {}, sub)));
  const invName = inviteName(), nRem = c.time ? c.rem.length : dayRem(c.rem).length;
  const more = h('details', {cls: 'more', open: c._more},
    h('summary', {}, icon('chev', true), 'Altre opzioni',
      h('small', {}, [c._edit && c._edit.rec ? 'solo questa volta' : c._edit && c._edit.series && c._edit.keepRule ? 'ricorrente' : c.repeat ? repL(c.repeat) : 'una volta', nRem + ' promemoria', c.place ? 'luogo' : ''].filter(Boolean).join(' · '))),
    h('div', {},
      c._edit && c._edit.rec
        ? h('div', {cls: 'small', style: 'margin-top:14px'}, 'Modifichi solo questa volta. Per tutte: Dettagli → Modifica → Tutta la serie.')
        : c._edit && c._edit.series && c._edit.keepRule
          ? h('div', {cls: 'small', style: 'margin-top:14px'}, 'La ripetizione resta quella impostata in Google Calendar.')
          : (() => { const reps = REP.filter(o => !(c._edit && c._edit.series && !o.v));   // una serie non diventa "una volta": per fermarla, Elimina → tutta la serie
              return [h('span', {cls: 'lbl', id: 'lRep'}, 'Si ripete?'), chipRow('rep', 'Ripetizione', reps.some(o => o.v === c.repeat) ? reps : [...reps, {v: c.repeat, l: repL(c.repeat).replace(/^o/, 'O')}], o => o.v === c.repeat, o => c.repeat = o.v)]; })(),
      h('span', {cls: 'lbl'}, 'Promemoria (' + nRem + '/' + MAX_REM + ')'),
      c.time ? chipRow('rem', 'Promemoria', REM, o => c.rem.includes(o.m), o => {
        if (c.rem.includes(o.m)) c.rem = c.rem.filter(x => x !== o.m);
        else if (c.rem.length >= MAX_REM) toast('Google Calendar accetta al massimo 5 promemoria');
        else c.rem = [...c.rem, o.m];
      }) : chipRow('remd', 'Promemoria', REM_DAY, o => o.m ? c.rem.includes(o.m) : c.rem.some(x => x < 1440), o => {
        const on = o.m ? c.rem.includes(o.m) : c.rem.some(x => x < 1440);
        if (on) c.rem = c.rem.filter(x => o.m ? x !== o.m : x >= 1440);
        else if (dayRem(c.rem).length >= MAX_REM) toast('Google Calendar accetta al massimo 5 promemoria');
        else c.rem = [...c.rem, o.m];
      }),
      h('label', {cls: 'lbl', for: 'fPlace'}, 'Dove'), pl,
      h('label', {cls: 'lbl', for: 'fNotes'}, 'Note'), no,
      h('label', {cls: 'lbl', for: 'fOther'}, 'Altro invitato'), ot));
  more.ontoggle = () => { c._more = more.open; };
  const saveBtn = h('button', {cls: 'btn pri', id: 'saveBtn', onclick: () => save(saveBtn)}, icon('check'), 'Salva');
  const ml = c._mail, mlWarn = ml && (ml.past || !ml.found);
  const body = [
    ml ? h('div', {cls: 'banner' + (mlWarn ? '' : ' upd')}, icon(mlWarn ? 'warn' : 'mail'), h('span', {},
      !ml.found ? 'Nell\'email non ho trovato la data: sceglila tu.'
        : ml.past ? 'La data dell\'email è già passata: controllala.'
        : 'Dati presi dall\'email: controllali prima di salvare.')) : null,
    c._edit && c._edit.series ? h('div', {cls: 'banner upd'}, icon('rep'), h('span', {}, 'Modifichi tutta la serie: vale per tutte le volte. Se cambi il giorno, si sposta tutta la serie.')) : null,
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
  if (isNew) shell(c._edit ? (c._edit.series ? 'Modifica tutta la serie' : 'Modifica') : 'Nuovo appuntamento', body, [h('button', {cls: 'btn sec', onclick: () => ml ? mailSheet() : show(false)}, ml ? 'Indietro' : 'Annulla'), saveBtn]);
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
async function undo(id, ev) {
  try {
    await gapi('/' + encodeURIComponent(id) + '?sendUpdates=' + ev.sendUpdates, {method: 'DELETE'});
    toast(ev.body.attendees ? 'Annullato · invito ritirato' : 'Annullato');
  } catch (e) { if (e.auth) { authToast(() => undo(id, ev), 'accedi e annullo'); return; } toast('Non sono riuscito ad annullare: eliminalo dalla lista', 4500); }
  load();
}
const insertEv = ev => gapi('?sendUpdates=' + ev.sendUpdates, {method: 'POST', body: JSON.stringify(ev.body)});
// btn = Salva della scheda; null = salvataggio diretto dalla barra (tasto ✓).
async function save(btn) {
  if (cur && cur._edit && btn) return saveEdit(btn);
  const b = btn || $('go'), direct = !btn;
  if (b.disabled) return;
  const ev = buildEvent(cur, settings);
  if (ev.error) { if (direct) openSheet(cur); toast(ev.error); return; }
  const what = describe(cur, {spouseName: inviteName()});
  const done = (msg, act) => { show(false); clearQuick(); toast(msg, 3800, act); render(); };
  // Solo senza rete si mette in "Da sincronizzare"; con accesso scaduto si accede e poi si salva.
  if (!navigator.onLine) { if (!cur._mail && !cur._edit) remember(cur); enqueue(ev); done('Sei offline: salvato in "Da sincronizzare"'); return; }
  const again = cur;
  if (needAuth(() => { cur = again; save(btn); })) return;
  if (!cur._mail && !cur._edit) remember(cur);
  b.disabled = true; b.replaceChildren(...[h('span', {cls: 'spin'}), direct ? '' : 'Salvo…'].filter(Boolean));
  try {
    const made = await insertEv(ev);
    b.disabled = false; if (!direct) b.replaceChildren(icon('check'), 'Salva');
    done('Aggiunto · ' + what + (ev.body.attendees ? ' · invito inviato' : ''), made && made.id ? {l: 'Annulla', fn: () => undo(made.id, ev)} : null);
    load();
  } catch (err) {
    const again = cur;
    if (err.auth) { b.disabled = false; if (direct) updGo(); else b.replaceChildren(icon('check'), 'Salva'); authToast(() => { cur = again; save(btn); }, 'accedi e salvo'); }
    else if (err instanceof TypeError || !navigator.onLine) { b.disabled = false; if (!direct) b.replaceChildren(icon('check'), 'Salva'); enqueue(ev); done('Rete assente: salvato in "Da sincronizzare"'); }
    else if (isNetErr(err)) { b.disabled = false; if (direct) updGo(); else b.replaceChildren(icon('check'), 'Salva'); toast('Google non risponde: riprova tra poco', 5000); }
    else { b.disabled = false; if (direct) updGo(); else b.replaceChildren(icon('check'), 'Salva'); toast('Google ha rifiutato l\'evento: ' + err.message, 5000); }
  }
}

/* ---------- Da email (Gmail in sola lettura) ---------- */
// Le email si leggono sul telefono, al momento, e non si salvano: in memoria resta solo l'ultimo elenco.
const hasMail = () => !!(gtoken && gtoken.t && gtoken.exp > Date.now() + 60000);
const MAIL_Q = 'newer_than:60d -in:sent -in:chats -category:promotions -category:social (appuntamento OR appuntamenti OR prenotazione OR prenotato OR prenotata OR visita OR consegna OR ritiro OR sopralluogo OR booking OR reservation OR appointment)';
let mailQ = '', mailCache = null, mailSeq = 0;
// Va chiamata direttamente da un tocco, come login().
function mailLogin(after) {
  if (!clientId()) { openSettings(); toast('Prima inserisci l\'ID client OAuth'); return; }
  if (!initGis()) { prepareGis(); toast('Collegamento a Google in corso: riprova tra un secondo'); return; }
  pendingMail = after || null;
  mailClient.requestAccessToken({prompt: ''});
}
async function gmail(path) {
  if (!hasMail()) { const e = new Error('auth'); e.auth = true; throw e; }
  const r = await fetch(GMAIL_API + path, {headers: {Authorization: 'Bearer ' + gtoken.t}});
  if (r.ok) return r.json();
  let j = null; try { j = (await r.json()).error; } catch (e) {}
  const msg = (j && j.message) || ('HTTP ' + r.status), why = msg + ' ' + JSON.stringify((j && (j.details || j.errors)) || '');
  if (r.status === 401 || (r.status === 403 && /insufficient|SCOPE_INSUFFICIENT/i.test(why))) {
    gtoken = null; LS.del('ag.gtoken'); const e = new Error('auth'); e.auth = true; throw e;
  }
  const e = new Error(msg); e.status = r.status;
  if (r.status === 403 && /accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(why)) e.off = true;
  throw e;
}
/* ---------- Ricerca veloce (schermo intero, risultati sopra la tastiera) ---------- */
// Tre fonti, mostrate man mano: 1) la lista già caricata (subito, anche offline); 2) un indice del calendario
// da un anno fa a un anno avanti (singleEvents=false: le serie sono una riga; confronto su titolo e luogo,
// basta l'inizio della parola: Google con q cerca solo parole intere, verificato il 10/12); 3) Google con q
// (parole intere anche in note e invitati). Per le serie trovate si chiede a Google la prossima volta.
let findQ = '', findSeq = 0, findT;
const IDX_TTL = 600000, IDX_FIELDS = 'items(id,status,summary,eventType,start,end,colorId,location,recurrence,recurringEventId,htmlLink,organizer(self),attendees(email,self)),nextPageToken';
const findRange = () => ({timeMin: addDays(day0(new Date()), -365).toISOString(), timeMax: addDays(day0(new Date()), 366).toISOString()});
function loadIdx() {
  if (findIdx && Date.now() - findIdx.t < IDX_TTL) return Promise.resolve(findIdx);
  if (!idxP) idxP = (async () => {
    let items = [], pageToken = '';
    do {
      const p = new URLSearchParams(Object.assign(findRange(), {singleEvents: 'false', maxResults: '2500', timeZone: TZ, fields: IDX_FIELDS}));
      if (pageToken) p.set('pageToken', pageToken);
      const r = await gapi('?' + p);
      items = items.concat(r.items || []); pageToken = r.nextPageToken || '';
    } while (pageToken && items.length < 10000);
    findIdx = {t: Date.now(), items}; return findIdx;
  })().finally(() => { idxP = null; });
  return idxP;
}
// Prossima volta di una serie (null se finita). Una chiamata per serie, poi resta in memoria.
async function nextInstance(id) {
  if (id in nextOf) return nextOf[id];
  const p = new URLSearchParams({timeMin: new Date().toISOString(), maxResults: '1', timeZone: TZ, fields: 'items(id,status,summary,start,end,colorId,location,recurringEventId,htmlLink,organizer(self),attendees(email,self))'});
  const r = await gapi('/' + encodeURIComponent(id) + '/instances?' + p);
  return (nextOf[id] = ((r.items || []).map(norm).filter(Boolean)[0]) || null);
}
const recentFind = () => LS.get('ag.findRecent', []);
function rememberFind() {
  const q = findQ.trim(); if (q.length < 2) return;
  LS.set('ag.findRecent', [q, ...recentFind().filter(x => fold(x) !== fold(q))].slice(0, 6));
}
function openFind() {
  const q = h('input', {cls: 'in', id: 'fQ', type: 'search', value: findQ, placeholder: 'Cerca un evento o un\'attività', enterkeyhint: 'search', autocomplete: 'off', spellcheck: 'false'});
  const head = h('form', {cls: 'fhead', role: 'search'},
    h('button', {cls: 'x', type: 'button', 'aria-label': 'Chiudi la ricerca', onclick: () => show(false)}, icon('back')),
    h('label', {cls: 'sr', for: 'fQ'}, 'Cerca eventi e attività'), q);
  head.onsubmit = ev => { ev.preventDefault(); q.blur(); findQ = q.value.trim(); rememberFind(); runFind(0); };
  q.oninput = () => { findQ = q.value.trim(); runFind(350); };
  shell('Cerca', [h('div', {cls: 'fstat', id: 'fHint', 'aria-live': 'polite'}), h('div', {id: 'fList'})], null, {full: true, head, focus: q});
  runFind(0);
}
function findRows(found, nowMs) {
  const out = [];
  if (found.next.length) out.push(h('h2', {cls: 'dayh'}, 'Prossimi'), ...found.next.map(e => evRow(e, nowMs, 'find')));
  if (found.past.length) out.push(h('h2', {cls: 'dayh'}, 'Già passati'), ...found.past.map(e => evRow(e, nowMs, 'find')));
  return out;
}
function findHome(box, hint) {
  const rec = recentFind();
  hint.textContent = '';
  box.replaceChildren(rec.length
    ? h('div', {}, h('span', {cls: 'lbl', id: 'fRecL'}, 'Ricerche recenti'),
        h('div', {cls: 'chips', role: 'group', 'aria-labelledby': 'fRecL'}, rec.map(t => h('button', {cls: 'chip', onclick: () => { const q = $('fQ'); q.value = t; findQ = t; runFind(0); }}, icon('search', true), t))))
    : h('div', {cls: 'small ftip'}, 'Scrivi una parola del titolo o del luogo: basta l\'inizio, per esempio «denti» o «bollo».'));
}
function runFind(wait) {
  const box = $('fList'), hint = $('fHint'); if (!box) return;
  const my = ++findSeq, qq = findQ, nowMs = Date.now(), gone = new Set(doneQ.map(x => x.id));
  clearTimeout(findT);
  if (qq.length < 2) { findHome(box, hint); return; }
  const pool = new Map(), add = list => list.forEach(e => { if (e && !isGone(gone, e) && !pool.has(e.id)) pool.set(e.id, e); });
  let pending = 0, failed = false;
  const live = () => my === findSeq && document.contains(box);
  const paint = () => {
    if (!live()) return;
    const rows = findRows(splitFound([...pool.values()], nowMs), nowMs);
    if (rows.length) box.replaceChildren(...[...rows, pending ? null : h('div', {cls: 'small ftip'}, !online ? 'Solo nei prossimi 30 giorni.' : failed ? 'Google non ha risposto: risultati solo in parte.' : 'Cercato da un anno fa a un anno avanti.')].filter(Boolean));
    else box.replaceChildren(pending ? h('div', {cls: 'skel'}) : h('div', {cls: 'empty'}, h('b', {}, 'Nessun risultato per «' + qq + '»'), !online ? 'Senza rete cerco solo nei prossimi 30 giorni.' : failed ? 'Google non ha risposto: riprova tra poco.' : 'Prova con un\'altra parola.'));
    hint.replaceChildren(...(pending ? [h('span', {cls: 'spin'}), ' Cerco in tutto il calendario…'] : []));
  };
  const online = hasToken() && navigator.onLine;
  add(events.filter(e => matchTerms(qq, e.title + ' ' + e.place)));
  if (!online) { paint(); if (!hasToken()) hint.textContent = 'Accedi a Google per cercare in tutto il calendario.'; return; }
  const job = f => { pending++; return f().catch(() => { failed = true; }).finally(() => { pending--; paint(); }); };
  job(async () => {
    const idx = await loadIdx(); if (!live()) return;
    const masters = [];
    for (const it of idx.items) {
      if (it.status === 'cancelled' || !matchTerms(qq, (it.summary || '') + ' ' + (it.location || ''))) continue;
      if (it.recurrence) masters.push(it.id); else add([norm(it)]);
    }
    paint();
    await Promise.all(masters.slice(0, 12).map(id => nextInstance(id).then(e => add([e])).catch(() => {})));
  });
  // Parole intere anche nelle note e negli invitati (dopo una breve pausa nella digitazione).
  if (/[a-zà-ú]{3,}/i.test(qq)) {
    pending++;
    findT = setTimeout(() => { pending--; if (!live()) return; job(async () => {
      const p = new URLSearchParams(Object.assign(findRange(), {q: qq, singleEvents: 'true', orderBy: 'startTime', maxResults: '250', timeZone: TZ, fields: FIELDS}));
      const r = await gapi('?' + p); if (live()) add((r.items || []).filter(e => e.status !== 'cancelled').map(norm));
    }); }, wait);
  }
  paint();
}

function openMail() {
  if (hasMail()) return mailSheet();
  if (LS.get('ag.gmailOk', false)) return mailLogin(mailSheet);
  shell('Dalle email', [
    h('p', {cls: 'lead'}, 'Crea un appuntamento da un\'email di conferma: negozi, visite, consegne, ristoranti.'),
    h('div', {cls: 'info'}, h('b', {}, 'Permesso: '), 'serve la lettura della posta (solo lettura, niente invii o modifiche). Le email si leggono qui sul telefono: l\'app non le salva e non le manda a nessuno.'),
    h('div', {cls: 'info'}, 'Google può avvisarti che l\'app non è verificata: succede perché è un\'app tua in prova. Il permesso dura circa un\'ora, poi basta un tocco per rinnovarlo.')
  ], [h('button', {cls: 'btn sec', onclick: () => show(false)}, 'Annulla'),
      h('button', {cls: 'btn pri', onclick: () => mailLogin(mailSheet)}, icon('mail'), 'Consenti')]);
}
function mailSheet() {
  const q = h('input', {cls: 'in', id: 'mQ', type: 'search', value: mailQ, placeholder: 'Cerca: negozio, medico, officina…', enterkeyhint: 'search', autocomplete: 'off'});
  const form = h('form', {cls: 'inrow', role: 'search'},
    h('label', {cls: 'sr', for: 'mQ'}, 'Cerca nelle email'), q,
    h('button', {cls: 'sq', type: 'submit', 'aria-label': 'Cerca'}, icon('search')));
  form.onsubmit = ev => { ev.preventDefault(); q.blur(); mailQ = q.value.trim(); fetchMail(true); };
  shell('Dalle email', [form, h('div', {cls: 'small', id: 'mHint'}), h('div', {id: 'mList', 'aria-live': 'polite'})],
    [h('button', {cls: 'btn sec', style: 'flex:1', onclick: () => show(false)}, 'Chiudi')]);
  fetchMail(false);
}
async function fetchMail(force) {
  const box = $('mList'); if (!box) return;
  const my = ++mailSeq;
  $('mHint').textContent = mailQ ? 'Email dell\'ultimo anno con «' + mailQ + '». Tocca quella giusta.' : 'Conferme degli ultimi 60 giorni. Tocca quella giusta.';
  if (!force && mailCache && mailCache.q === mailQ && Date.now() - mailCache.t < 300000) { box.replaceChildren(...mailRows(mailCache.list)); return; }
  box.setAttribute('aria-busy', 'true');
  box.replaceChildren(h('div', {cls: 'skel'}), h('div', {cls: 'skel'}), h('div', {cls: 'skel'}));
  try {
    const q = mailQ ? 'newer_than:1y -in:sent -in:chats ' + mailQ : MAIL_Q;
    const r = await gmail('/messages?maxResults=15&fields=messages(id)&q=' + encodeURIComponent(q));
    const metas = await Promise.all((r.messages || []).map(m => gmail('/messages/' + m.id +
      '?format=metadata&metadataHeaders=Subject&metadataHeaders=From&fields=id,snippet,internalDate,payload/headers').catch(() => null)));
    if (my !== mailSeq || !document.contains(box)) return;
    mailCache = {q: mailQ, t: Date.now(), list: metas.filter(Boolean)};
    box.replaceChildren(...mailRows(mailCache.list));
  } catch (err) {
    if (my === mailSeq && document.contains(box)) box.replaceChildren(mailErr(err));
  } finally { box.setAttribute('aria-busy', 'false'); }
}
function mailRows(list) {
  if (!list.length) return [h('div', {cls: 'empty'}, h('b', {}, 'Nessuna email trovata'), mailQ ? 'Prova con un\'altra parola.' : 'Cerca il nome del negozio o dello studio.')];
  return list.map(m => {
    const hd = n => ((((m.payload || {}).headers) || []).find(x => x.name.toLowerCase() === n) || {}).value || '';
    const subject = hd('subject') || '(senza oggetto)', from = hd('from');
    const p = parseEmail({subject, from, text: m.snippet || ''});
    const got = new Date(+m.internalDate || Date.now());
    const b = h('button', {cls: 'mrow', type: 'button'},
      h('span', {cls: 'mt'}, h('b', {}, senderName(from) || 'Mittente'), h('small', {}, got.toLocaleDateString('it-IT', {day: 'numeric', month: 'short'}))),
      h('span', {cls: 'ms'}, subject),
      p.found && !p.past ? h('span', {cls: 'mh'}, icon('clock', true), describe(p)) : null,
      h('span', {cls: 'mn'}, cleanText(m.snippet || '')));
    b.onclick = () => pickMail(m.id, subject, from, b);
    return b;
  });
}
function mailErr(err) {
  const msg = err.auth ? 'Il permesso per leggere le email è scaduto o non è stato dato.'
    : err.off ? 'La Gmail API non è attiva nel progetto Google Cloud. Attivala (API e servizi → Libreria → Gmail API → Abilita), aspetta qualche minuto e riprova.'
    : isNetErr(err) ? 'Rete assente o Gmail non risponde.' : 'Gmail ha risposto: ' + err.message;
  return h('div', {}, h('div', {cls: 'banner'}, icon('warn'), h('span', {}, msg)),
    h('button', {cls: 'btn sec', style: 'width:100%', onclick: () => err.auth ? mailLogin(mailSheet) : fetchMail(true)}, err.auth ? 'Consenti di nuovo' : 'Riprova'));
}
// Corpo dell'email: testo semplice se è sostanzioso, altrimenti HTML (poi ripulito da parseEmail).
function b64u(s) { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/')); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
function bodyText(payload) {
  const out = {plain: '', html: ''};
  (function walk(x) {
    if (!x) return;
    const mt = String(x.mimeType || '').toLowerCase();
    if (x.body && x.body.data && (mt === 'text/plain' || mt === 'text/html')) {
      const ct = ((x.headers || []).find(k => /^content-type$/i.test(k.name)) || {}).value || '';
      const cs = (ct.match(/charset="?([\w-]+)/i) || [])[1] || 'utf-8';
      let t; try { t = new TextDecoder(cs).decode(b64u(x.body.data)); } catch (e) { t = new TextDecoder().decode(b64u(x.body.data)); }
      out[mt === 'text/plain' ? 'plain' : 'html'] += t + '\n';
    }
    (x.parts || []).forEach(walk);
  })(payload);
  return (out.plain.trim().length > 200 ? out.plain : (out.html || out.plain)).slice(0, 80000);
}
async function pickMail(id, subject, from, btn) {
  if (btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true'); btn.classList.add('wait');
  try {
    const m = await gmail('/messages/' + id + '?format=full&fields=payload');
    const p = parseEmail({subject, from, text: bodyText(m.payload)});
    openSheet({title: p.title, date: p.found ? p.date : isoD(new Date()), time: p.time, dur: p.dur, place: p.place, notes: p.notes,
      _mail: {found: p.found, past: p.past}});
    requestAnimationFrame(() => { const t = $('sheetTitle'); if (t) t.focus({preventScroll: true}); });
  } catch (err) {
    btn.removeAttribute('aria-busy'); btn.classList.remove('wait');
    if (err.auth || err.off) { const box = $('mList'); if (box) box.replaceChildren(mailErr(err)); }
    else toast('Non riesco ad aprire l\'email: ' + (isNetErr(err) ? 'rete assente' : err.message), 4000);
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
    if (changedId) { tokenClient = null; mailClient = null; token = null; gtoken = null; LS.del('ag.token'); LS.del('ag.gtoken'); prepareGis(); }
    show(false); render(); toast('Impostazioni salvate');
  }}, icon('check'), 'Salva');
  const themeRow = () => h('div', {cls: 'chips', role: 'group', 'aria-label': 'Aspetto', id: 'themeRow'}, THEMES.map(o =>
    h('button', {type: 'button', cls: 'chip', 'aria-pressed': String(settings.theme === o.v), onclick: () => {
      settings.theme = o.v; LS.set('ag.settings', settings); applyTheme(); $('themeRow').replaceWith(themeRow()); $('themeRow').querySelector('[aria-pressed=true]').focus();
    }}, o.l)));
  const qsRow = () => h('div', {cls: 'chips', role: 'group', 'aria-label': 'Tasto della barra', id: 'qsRow'}, [{v: true, l: 'Salva subito'}, {v: false, l: 'Apri la scheda'}].map(o =>
    h('button', {type: 'button', cls: 'chip', 'aria-pressed': String(settings.quickSave === o.v), onclick: () => {
      settings.quickSave = o.v; LS.set('ag.settings', settings); updGo(); $('qsRow').replaceWith(qsRow()); $('qsRow').querySelector('[aria-pressed=true]').focus();
    }}, o.l)));
  shell('Impostazioni', [
    h('span', {cls: 'lbl', style: 'margin-top:4px'}, 'Aspetto'), themeRow(),
    h('span', {cls: 'lbl'}, 'Tasto ✓ della barra in basso'), qsRow(),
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
    h('div', {cls: 'info'}, h('b', {}, 'Voce: '), 'tocca il microfono e parla; alla fine si apre la scheda da confermare.'),
    h('div', {cls: 'info'}, h('b', {}, 'Da email: '), 'tocca la busta in alto e scegli un\'email di conferma. Le email si leggono solo qui sul telefono e non vengono salvate.'),
    h('div', {cls: 'info'}, h('b', {}, 'Fatto: '), 'tocca il cerchio a sinistra di un\'attività, poi «Sì, elimina»: viene tolta dal calendario (se si ripete, solo quella volta). Hai qualche secondo per «Annulla». Lo stesso vale per «Elimina» nei Dettagli.'),
    h('div', {cls: 'small', style: 'text-align:center;margin-top:14px'}, 'Agenda · versione ' + VER)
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
    if (autoGo && heard && micTarget === $('q')) { autoGo = false; quick(true); }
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
$('mailBtn').onclick = openMail;
$('findBtn').onclick = openFind;
$('mic').onclick = () => micClick($('mic'), $('q'), true);
$('qform').onsubmit = e => { e.preventDefault(); quick(); };
$('q').addEventListener('input', preview);
$('refresh').onclick = () => hasToken() ? load() : login();
window.addEventListener('online', () => { banner(''); if (hasToken()) { retryQueue(true); flushDone(); load(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) { flushDone(); return; } if (hasToken() && (!lastSync || Date.now() - lastSync > 60000)) load(); });

const cache = LS.get('ag.cache', null);
if (cache && Array.isArray(cache.events)) { const gone = new Set(doneQ.map(x => x.id)); events = cache.events.filter(e => !isGone(gone, e)).map(e => Object.assign({}, e, {start: new Date(e.start)})); lastSync = new Date(cache.t); }
render();
if (hasToken()) {
  load(); if (queue.length && navigator.onLine) retryQueue(true); flushDone();
  (window.requestIdleCallback || (f => setTimeout(f, 2500)))(prepareGis, {timeout: 4000});
} else prepareGis();

const params = new URLSearchParams(location.search);
if (params.has('new')) openSheet(blank());
if (params.has('voice')) setTimeout(() => micClick($('mic'), $('q'), true), 400);
if (params.has('new') || params.has('voice')) history.replaceState(null, '', location.pathname);

})();
