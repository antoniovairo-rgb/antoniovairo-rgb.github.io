// Test del parser delle frasi: node --test agenda/tests/
// Data di riferimento fissa: mercoledì 9 dicembre 2026, ore 22:00.
// Nomi di esempio generici: i dati personali non vanno nel repo.
const test = require('node:test');
const assert = require('node:assert/strict');
const {parsePhrase, buildEvent, buildIcs, isHigh, describe, dayRem, DEF_REM} = require('../app.js');

const now = new Date(2026, 11, 9, 22, 0);
const opts = {now, spouseName: 'Anna'};
const P = s => parsePhrase(s, opts);

test('domani alle 10 + titolo', () => {
  const r = P('domani alle 10 dentista Marco');
  assert.equal(r.date, '2026-12-10'); assert.equal(r.time, '10:00');
  assert.equal(r.title, 'Dentista Marco'); assert.equal(r.prio, false); assert.equal(r.invite, false);
});

test('giorno della settimana, dalle/alle, urgente, con <nome>', () => {
  const r = P('giovedì dalle 14 alle 18 sopralluogo urgente con Anna');
  assert.equal(r.date, '2026-12-10'); assert.equal(r.time, '14:00'); assert.equal(r.dur, 240);
  assert.equal(r.prio, true); assert.equal(r.invite, true); assert.equal(r.title, 'Sopralluogo');
});

test('ricorrenza settimanale su un giorno', () => {
  const r = P('ogni lunedì alle 17:30 nuoto Luca');
  assert.equal(r.repeat, 'WEEKLY'); assert.equal(r.date, '2026-12-14'); assert.equal(r.time, '17:30');
  assert.equal(r.title, 'Nuoto Luca');
});

test('data con mese per esteso', () => {
  const r = P('il 23 dicembre alle 10:30 Leroy Merlin');
  assert.equal(r.date, '2026-12-23'); assert.equal(r.time, '10:30'); assert.equal(r.title, 'Leroy Merlin');
});

test('"con mia moglie" invita anche senza nome impostato', () => {
  const r = parsePhrase('venerdì alle 20 cena con mia moglie', {now});
  assert.equal(r.invite, true); assert.equal(r.title, 'Cena'); assert.equal(r.date, '2026-12-11');
});

test('senza nome impostato "con X" non invita nessuno', () => {
  const r = parsePhrase('domani alle 9 caffè con Anna', {now});
  assert.equal(r.invite, false);
});

test('altre forme: pomeriggio, mese prossimo anno, ogni mese', () => {
  assert.equal(P('domani alle 3 del pomeriggio banca').time, '15:00');
  assert.equal(P('il 5 gennaio alle 9 visita').date, '2027-01-05');
  assert.equal(P('ogni mese pagare condominio').repeat, 'MONTHLY');
  assert.equal(P('dopodomani stasera cinema').time, '20:00');
});

test('buildEvent: alta priorità, promemoria, invito, ricorrenza', () => {
  const c = Object.assign(P('ogni lunedì alle 17:30 nuoto urgente con Anna'), {rem: DEF_REM.slice(), other: ''});
  const {body, sendUpdates, error} = buildEvent(c, {spouseName: 'Anna', spouseEmail: 'anna@example.com'});
  assert.equal(error, undefined);
  assert.equal(body.summary, '[ALTA] Nuoto');
  assert.equal(body.colorId, '11');
  assert.deepEqual(body.reminders.overrides.map(x => x.minutes), [60, 120, 1440, 2880, 10080]);
  assert.equal(body.reminders.useDefault, false);
  assert.deepEqual(body.recurrence, ['RRULE:FREQ=WEEKLY']);
  assert.equal(body.start.dateTime, '2026-12-14T17:30:00'); assert.equal(body.start.timeZone, 'Europe/Rome');
  assert.equal(body.end.dateTime, '2026-12-14T18:30:00');
  assert.equal(body.attendees[0].email, 'anna@example.com'); assert.equal(sendUpdates, 'all');
});

test('buildEvent: invito senza email impostata dà errore chiaro', () => {
  const c = Object.assign(P('domani alle 10 cena con mia moglie'), {rem: []});
  assert.match(buildEvent(c, {}).error, /email/);
});

test('buildIcs produce un VCALENDAR valido', () => {
  const ev = buildEvent(Object.assign(P('domani alle 10 dentista'), {rem: [60]}), {});
  const ics = buildIcs([{id: 'x', ...ev}], new Date(Date.UTC(2026, 11, 9)));
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART;TZID=Europe\/Rome:20261210T100000/);
  assert.match(ics, /TRIGGER:-PT60M/);
  assert.match(ics, /END:VCALENDAR$/);
});

test('alta priorità in lettura: solo con [ALTA] nel titolo', () => {
  assert.equal(isHigh('[ALTA] Sopralluogo'), true);
  assert.equal(isHigh('  [alta] visita'), true);
  assert.equal(isHigh('Pagare condominio'), false);
  assert.equal(isHigh(undefined), false);
});

test('anteprima leggibile della frase', () => {
  const o = P('giovedì dalle 14 alle 18 sopralluogo urgente con Anna');
  assert.equal(describe(o, {now, spouseName: 'Anna'}), 'domani 14:00–18:00 · urgente · con Anna');
  const w = P('ogni lunedì alle 17:30 nuoto Luca');
  assert.equal(describe(w, {now}), 'lun 14 dic 17:30–18:30 · ogni settimana');
  assert.equal(describe(P('il 23 dicembre Leroy Merlin'), {now}), 'mer 23 dic, tutto il giorno');
});

test('senza orario: evento "Giornata" con promemoria alle 9', () => {
  const ev = buildEvent(Object.assign(P('dopodomani pagare bollo'), {rem: DEF_REM.slice()}), {});
  assert.deepEqual(ev.body.start, {date: '2026-12-11'});
  assert.deepEqual(ev.body.end, {date: '2026-12-12'});
  // sera prima 20:00, giorno prima 9:00, 2 giorni prima 9:00, 1 settimana prima 9:00 (mai minuti negativi)
  assert.deepEqual(ev.body.reminders.overrides.map(r => r.minutes), [240, 900, 2340, 9540]);
  assert.deepEqual(dayRem([0, 60, 4320]), [240, 3780]);
  const end = buildEvent({title: 'Fine mese', date: '2026-12-31', time: '', rem: []}, {});
  assert.deepEqual(end.body.end, {date: '2027-01-01'});
  const ics = buildIcs([{id: 'g', ...ev}], new Date(Date.UTC(2026, 11, 9)));
  assert.match(ics, /DTSTART;VALUE=DATE:20261211\r\nDTEND;VALUE=DATE:20261212/);
  assert.match(ics, /TRIGGER:-PT240M/); assert.match(ics, /TRIGGER:-PT900M/);
});

test('ripetizione ogni 2/3 giorni, giorni alterni, ogni 2 settimane', () => {
  const a = P('ogni 2 giorni alle 8 medicina');
  assert.equal(a.repeat, 'DAILY;INTERVAL=2'); assert.equal(a.time, '08:00'); assert.equal(a.title, 'Medicina');
  const b = P('ogni tre giorni annaffiare le piante');
  assert.equal(b.repeat, 'DAILY;INTERVAL=3'); assert.equal(b.time, ''); assert.equal(b.title, 'Annaffiare le piante');
  assert.equal(P('a giorni alterni palestra alle 18').repeat, 'DAILY;INTERVAL=2');
  assert.equal(P('ogni 2 settimane alle 9 pulizie').repeat, 'WEEKLY;INTERVAL=2');
  assert.equal(P('ogni quindici giorni riunione').repeat, 'DAILY;INTERVAL=15');
  assert.equal(P('ogni 6 mesi tagliando').repeat, 'MONTHLY;INTERVAL=6');
  assert.equal(P('ogni giorno alle 20 vitamine').repeat, 'DAILY');
  assert.equal(P('ogni lunedì alle 17:30 nuoto').repeat, 'WEEKLY');
  assert.match(describe(b, {now}), /ogni 3 giorni$/);
  assert.match(describe(P('ogni 2 settimane alle 9 pulizie'), {now}), /ogni 2 settimane$/);
  const ev = buildEvent(Object.assign(a, {rem: [60]}), {});
  assert.deepEqual(ev.body.recurrence, ['RRULE:FREQ=DAILY;INTERVAL=2']);
  assert.match(buildIcs([{id: 'r', ...ev}], new Date(Date.UTC(2026, 11, 9))), /\r\nRRULE:FREQ=DAILY;INTERVAL=2\r\n/);
});

test('modifica di tutta la serie: spostamento e regole', () => {
  const {shiftKey, simpleRule, moveRule} = require('../app.js');
  assert.equal(shiftKey('2026-01-06', '2026-12-22', '2026-12-22'), '2026-01-06');
  assert.equal(shiftKey('2026-01-06', '2026-12-22', '2026-12-23'), '2026-01-07');
  assert.equal(shiftKey('2026-03-28', '2026-12-22', '2026-12-20'), '2026-03-26');
  assert.equal(simpleRule(['RRULE:FREQ=DAILY;INTERVAL=2']), 'DAILY;INTERVAL=2');
  assert.equal(simpleRule(['RRULE:FREQ=WEEKLY;BYDAY=TU']), '');
  assert.deepEqual(moveRule(['RRULE:FREQ=WEEKLY;BYDAY=TU'], '2026-12-23'), ['RRULE:FREQ=WEEKLY;BYDAY=WE']);
  assert.deepEqual(moveRule(['RRULE:FREQ=WEEKLY;BYDAY=MO,WE'], '2026-12-23'), ['RRULE:FREQ=WEEKLY;BYDAY=MO,WE']);
  assert.deepEqual(moveRule(['EXDATE:20261229', 'RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20270101'], '2026-12-24'), ['EXDATE:20261229', 'RRULE:FREQ=WEEKLY;BYDAY=TH;UNTIL=20270101']);
});
