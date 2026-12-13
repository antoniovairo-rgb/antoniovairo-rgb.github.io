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
  assert.equal(titleFrom('Il tuo tagliando del 12/01', 'Officina'), 'Tagliando');
  // date abbreviate delle conferme dei ristoranti (13/12: prima il titolo diventava "Dom 13 dic")
  assert.equal(titleFrom('Conferma della prenotazione del dom, 13 dic', 'Ristorante Esempio'), 'Ristorante Esempio');
  assert.equal(titleFrom('Prenotazione confermata per sab, 2 gen 2027', 'Pizzeria Esempio'), 'Pizzeria Esempio');
  assert.equal(titleFrom('Promemoria: lun, 4 gen alle 20:00', 'Studio Esempio'), 'Studio Esempio');
  assert.equal(titleFrom('Marmista: appuntamento 3 mar', 'X'), 'Marmista');
});

test('prenotazione ristorante: titolo senza data, ora dal testo, indirizzo e non la sede legale', () => {
  const html = '<p>La conferma della tua prenotazione</p><div>͏‌ ﻿͏‌ ﻿͏‌ ﻿͏‌ ﻿</div>' +
    '<p>Ciao, il tuo tavolo è confermato</p><p>Preparati per la prenotazione del giorno sabato 19 dicembre alle ore 20:00.</p>' +
    '<div>Trattoria Esempio</div><div>sabato 19 dicembre</div><div>20:00</div><div>4 persone</div><div>Via Esempio, 10, 00100 Roma</div>' +
    '<p>Registrata con il numero 123 Sede legale: 1 rue Exemple, 75000 Parigi, Francia</p>';
  const r = E('La conferma della tua prenotazione per Trattoria Esempio - Roma  il giorno sabato 19 dicembre', 'Piattaforma <info@example.com>', html);
  assert.equal(r.title, 'Trattoria Esempio - Roma'); assert.equal(r.date, '2026-12-19'); assert.equal(r.time, '20:00');
  assert.equal(r.place, 'Via Esempio, 10, 00100 Roma');
});

test('assistenza a domicilio: niente luogo da "indirizzo email" o sede legale', () => {
  const r = E('Marca Appointment Confirmation: 1234567890', 'Assistenza <x@example.com>',
    '<p>Data: Mar 15.12.2026</p><p>Orario: 08:00 - 13:00</p><p>avente sede legale in Via Esempio n. 1, 20100 Milano. Scrivici all\'indirizzo email:</p><a href="mailto:a@example.com">a@example.com</a>');
  assert.equal(r.title, 'Marca'); assert.equal(r.time, '08:00'); assert.equal(r.dur, 300); assert.equal(r.place, '');
});

test('tabella con etichette: "Location" su riga a parte, 00:00 ignorato', () => {
  const r = E('Spa Esempio - Conferma Prenotazione ABC2026123456', 'noreply@example.com',
    '<table><tr><td><p>Location</p></td><td><p>Spa Esempio</p></td></tr><tr><td><p>Data</p></td><td><p>20 dicembre 2026</p></td></tr></table>' +
    '<table><tr><td><p>20/12/26 00:00</p></td><td><p>Ingresso</p></td></tr><tr><td><p>20/12/26 10:30</p></td><td><p>Massaggio</p></td></tr></table>');
  assert.equal(r.title, 'Spa Esempio'); assert.equal(r.date, '2026-12-20'); assert.equal(r.time, '10:30'); assert.equal(r.place, 'Spa Esempio');
});
