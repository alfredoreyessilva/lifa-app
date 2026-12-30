// El equipo que un partido ya trae y que no sale en la lista de la liga — README,
// "Un partido y sus equipos". Lo que se cuida aquí es que capturar un marcador
// nunca obligue a cambiarle el equipo a un partido.

import test from 'node:test';
import assert from 'node:assert/strict';
import { savedTeamOption } from '../../src/utils/matchTeams.js';

const OSOS = { id: 5, name: 'OSOS' };
const LINCES = { id: 9, name: 'LINCES' };

test('si el equipo está en la lista, no hace falta otra opción', () => {
  assert.equal(savedTeamOption('OSOS', 5, [OSOS, LINCES]), null);
  assert.equal(savedTeamOption(' osos ', 5, [OSOS, LINCES]), null, 'sin distinguir mayúsculas ni espacios, como el servidor');
});

test('un partido nuevo no trae equipo guardado', () => {
  assert.equal(savedTeamOption(undefined, undefined, [OSOS]), null);
  assert.equal(savedTeamOption('', null, [OSOS]), null);
});

test('un equipo que se cambió el nombre sale con el de antes y dice el de hoy', () => {
  assert.deepEqual(savedTeamOption('OSOS', 5, [{ id: 5, name: 'OSOS REALES' }, LINCES]), {
    value: 'OSOS', label: 'OSOS (nombre anterior)', note: 'Hoy se llama OSOS REALES.', linked: true, today: 'OSOS REALES',
  });
});

test('uno que salió de la liga sigue saliendo, y se dice', () => {
  assert.deepEqual(savedTeamOption('OSOS', 5, [LINCES]), {
    value: 'OSOS', label: 'OSOS (fuera de la liga)', note: 'Ya no está en tu liga. Puedes guardar sin cambiarlo.',
    linked: true, today: null,
  });
});

test('si sigue inscrito en la rama, de ahí sale cómo se llama hoy', () => {
  const op = savedTeamOption('OSOS', 5, [LINCES], [{ id: 5, name: 'OSOS REALES' }]);
  assert.equal(op.label, 'OSOS (fuera de la liga)');
  assert.equal(op.today, 'OSOS REALES');
});

test('un nombre sin equipo se ofrece igual, y es el único que se avisa', () => {
  assert.deepEqual(savedTeamOption('OSOS', null, [LINCES]), {
    value: 'OSOS', label: 'OSOS (sin conectar)', note: null, linked: false, today: null,
  });
  assert.equal(savedTeamOption('OSOS', null, undefined).linked, false, 'aunque la lista no haya llegado');
});

test('el valor es el nombre tal cual lo guarda el partido: con otro, el selector no lo encuentra', () => {
  assert.equal(savedTeamOption('Osos del Norte ', 5, [LINCES]).value, 'Osos del Norte ');
});
