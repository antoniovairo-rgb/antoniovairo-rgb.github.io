// Ricerca veloce: confronto senza accenti/maiuscole e scelta dei risultati. Dati di esempio inventati.
const test = require('node:test');
const assert = require('node:assert/strict');
const {fold, matchTerms, splitFound} = require('../app.js');

test('ricerca senza accenti e maiuscole, tutte le parole', () => {
  assert.equal(fold('Città PERCHÉ'), 'citta perche');
  assert.equal(matchTerms('denti', 'Dentista Marco'), true);
  assert.equal(matchTerms('perche', 'Chiedere perché'), true);
  assert.equal(matchTerms('cena roma', 'Cena da amici Via Roma 1'), true);
  assert.equal(matchTerms('cena milano', 'Cena da amici Via Roma 1'), false);
  assert.equal(matchTerms('   ', 'qualsiasi'), false);
});

test('una riga per serie: la prossima volta; passati dal più recente', () => {
  const now = new Date(2026, 11, 10, 12, 0).getTime();
  const ev = (id, seriesId, y, m, d, hh) => { const start = new Date(y, m, d, hh); return {id, seriesId, start, endMs: start.getTime() + 3600e3}; };
  const list = [
    ev('w1', 'w', 2026, 11, 7, 10), ev('w2', 'w', 2026, 11, 13, 10), ev('w3', 'w', 2026, 11, 16, 10),
    ev('a', '', 2026, 11, 20, 9), ev('b', '', 2026, 10, 2, 9), ev('c', '', 2026, 11, 1, 9),
    ev('s1', 's', 2026, 10, 1, 9), ev('s2', 's', 2026, 10, 8, 9),
  ];
  const f = splitFound(list, now);
  assert.deepEqual(f.next.map(e => e.id), ['w2', 'a']);
  assert.deepEqual(f.past.map(e => e.id), ['c', 's2', 'b']);
  assert.equal(splitFound(list, now, 1, 1).next.length, 1);
});
