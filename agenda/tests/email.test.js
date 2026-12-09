// Test della lettura delle email di conferma: node --test agenda/tests/
// Esempi inventati, scritti sul modello dei formati più comuni (nessun dato reale).
const test = require('node:test');
const assert = require('node:assert/strict');
const {parseEmail, cleanText, findDates, titleFrom} = require('../app.js');

const now = new Date(2026, 11, 9, 22, 0);
const E = (subject, from, text) => parseEmail({subject, from, text}, {now});

test('negozio: giorno in lettere, ora, punto vendita (HTML)', () => {
  const r = E('Riepilogo appuntamenti Negozio Casa - Cliente Mario Rossi', '"Negozio Casa" <noreply@example.com>',
    '<p>Gentile cliente,</p><p>Giorno: mercoledì 23 dicembre 2026<br>Alle ore: 10:30<br>Presso il Negozio di: Centro Servizio: preventivo</p>');
  assert.equal(r.title, 'Negozio Casa'); assert.equal(r.date, '2026-12-23'); assert.equal(r.time, '10:30');
  assert.equal(r.place, 'Centro'); assert.equal(r.found, true); assert.equal(r.past, false);
});

test('consegna: data gg.mm.aaaa con fascia oraria e indirizzo', () => {
  const r = E('Appuntamento programmato con successo! - Ordine N° AB12345', 'Mobili Esempio <info@example.com>',
    'La consegna è programmata. Data: Mar 15.12.2026 | Orario: 08:00 - 13:00\nIndirizzo: Via Roma 1, 00100 Roma');
  assert.equal(r.title, 'Mobili Esempio'); assert.equal(r.date, '2026-12-15');
  assert.equal(r.time, '08:00'); assert.equal(r.dur, 300); assert.equal(r.place, 'Via Roma 1, 00100 Roma');
});

test('data ISO già passata: segnalata come passata, luogo senza l\'ora', () => {
  const r = E('Conferma prenotazione visita', 'Studio Esempio <x@example.com>',
    'La visita è stata programmata il giorno 2026-11-13, presso Via Roma 1, 00100 Roma alle 9:15.');
  assert.equal(r.date, '2026-11-13'); assert.equal(r.past, true); assert.equal(r.time, '09:15');
  assert.equal(r.place, 'Via Roma 1, 00100 Roma'); assert.equal(r.title, 'Visita');
});

test('ristorante: Re/Fwd tolti, data senza anno, ora con il punto', () => {
  const r = E('Re: Fwd: Prenotazione confermata - Ristorante Esempio', 'booking@example.com',
    'Ti aspettiamo sabato 19 dicembre alle 20.30. Persone: 4');
  assert.equal(r.title, 'Ristorante Esempio'); assert.equal(r.date, '2026-12-19'); assert.equal(r.time, '20:30');
  assert.match(r.notes, /^Da email: Prenotazione confermata/);
});

test('senza data: nessuna proposta di giorno', () => {
  const r = E('Grazie per la registrazione', 'Servizio <s@example.com>', 'Benvenuto! Il tuo account è attivo.');
  assert.equal(r.found, false); assert.equal(r.date, ''); assert.equal(r.time, '');
});

test('pezzi di date non scambiati per orari', () => {
  const r = E('Promemoria', 'x@example.com', 'Scadenza 15.12.2026');
  assert.equal(r.date, '2026-12-15'); assert.equal(r.time, '');
  assert.deepEqual(findDates('10/02/2027 e 31-04-2027', now).map(d => d.date), ['2027-02-10']);
});

test('pulizia testo e titoli', () => {
  assert.equal(cleanText('<style>p{}</style><b>Ciao</b>&nbsp;&egrave; <a href="https://x.it">qui</a>'), 'Ciao è qui');
  assert.equal(titleFrom('Conferma appuntamento', 'Officina Esempio'), 'Officina Esempio');
  assert.equal(titleFrom('Il tuo tagliando del 12/01', 'Officina'), 'Tagliando 12/01');
});
