// Compleanni e ricorrenze non finiscono mai in "In ritardo" (scelta di Antonio, 13/12). Solo esempi inventati.
const test = require('node:test');
const assert = require('node:assert/strict');
const {isOccasion} = require('../app.js');

test('compleanni dei Contatti: eventType birthday', () => {
  assert.equal(isOccasion('Compleanno di Mario Rossi', 'birthday'), true);
  assert.equal(isOccasion('Qualsiasi titolo', 'BIRTHDAY'), true);
});
test('compleanni e ricorrenze scritti a mano: dal titolo', () => {
  for (const t of ['Compleanno Zia Rosa', 'Buon compleanno a Luca', 'compleanno nonna', 'Anniversario di matrimonio',
    'Mesiversario', 'Onomastico di Giuseppe', "Birthday party Tom", 'Festa: compleanno Sara']) assert.equal(isOccasion(t, 'default'), true, t);
});
test('le attività normali restano attività', () => {
  for (const t of ['Pagare condominio', 'Lavastoviglie', 'Comprare regalo', 'Dentista', '', undefined]) assert.equal(isOccasion(t, 'default'), false, String(t));
  assert.equal(isOccasion('Riunione', undefined), false);
});
