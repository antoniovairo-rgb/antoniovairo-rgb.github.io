// Il numero di versione mostrato nell'app deve coincidere con la cache del service worker.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const {VER} = require('../app.js');

test('versione dell\'app = cache di sw.js', () => {
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.match(VER, /^\d+$/);
  assert.equal((sw.match(/const CACHE = 'agenda-v(\d+)'/) || [])[1], VER);
});
