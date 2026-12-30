// Un partido no sale de su liga — README, "Un partido no sale de su liga".
// Aquí va lo que se puede probar sin Postgres: cómo se lee un id, qué se revisa
// y qué se contesta. Que la consulta sepa de verdad de quién es cada cosa, y que
// las dos rutas la usen, lo recorre la sección 14 de
// tests/enlace-de-equipos.e2e.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMPOS, DUENOS_SQL, leerId, lugarPedido, hayQueRevisar, loQueNoCabe } from '../../src/utils/lugarDelPartido.js';

const LIGA = 1, OTRA = 2;
// El partido vive en la categoría 10, rama 100, con todo lo demás puesto.
const ANTES = {
  id: 7, category_id: 10, branch_id: 100, venue_id: 20, group_id: 30, group_id_2: 31,
  conference_id: null, conference_override_id: 40, phase_id: 50,
};
const TODO_SUYO = {
  category_id: LIGA, branch_id: 10, venue_id: LIGA, group_id: LIGA, group_id_2: LIGA,
  conference_id: LIGA, conference_override_id: LIGA, phase_id: LIGA,
};
const revisar = (cuerpo, duenos = {}, antes = ANTES) => {
  const { lugar, error } = lugarPedido(cuerpo, antes);
  return error || loQueNoCabe({ lugar, antes, leagueId: LIGA, duenos: { ...TODO_SUYO, ...duenos } });
};

test('leerId: lo que no vino no se toca, y vacío es "ninguno"', () => {
  assert.equal(leerId(undefined), undefined);
  for (const vacio of [null, '', 0]) assert.equal(leerId(vacio), null, JSON.stringify(vacio));
  assert.equal(leerId(12), 12);
  assert.equal(leerId('12'), 12, 'un <select> manda texto');
});

test('leerId: lo que no es un id no se convierte en uno', () => {
  for (const basura of ['abc', '12abc', '1.5', 1.5, -3, '-3', true, false, [5], { id: 5 }, 2147483648, '99999999999']) {
    assert.ok(Number.isNaN(leerId(basura)), JSON.stringify(basura));
  }
  assert.equal(leerId(2147483647), 2147483647, 'el tope de INTEGER todavía cabe');
});

test('una edición que no menciona el lugar lo deja igual y no pregunta nada', () => {
  const { lugar } = lugarPedido({ home_score: 21, away_score: 14 }, ANTES);
  assert.deepEqual(lugar, Object.fromEntries(CAMPOS.map((c) => [c, ANTES[c]])));
  assert.equal(hayQueRevisar(lugar, ANTES), false);
});

test('mandar lo mismo que ya tenía tampoco pregunta, venga como número o como texto', () => {
  const cuerpo = Object.fromEntries(CAMPOS.map((c) => [c, ANTES[c] === null ? '' : String(ANTES[c])]));
  assert.equal(hayQueRevisar(lugarPedido(cuerpo, ANTES).lugar, ANTES), false);
});

test('quitar se puede siempre, menos la categoría', () => {
  const vacios = Object.fromEntries(CAMPOS.map((c) => [c, null]));
  const { lugar } = lugarPedido(vacios, ANTES);
  assert.equal(lugar.category_id, 10);
  for (const c of CAMPOS.filter((x) => x !== 'category_id')) assert.equal(lugar[c], null, c);
  assert.equal(hayQueRevisar(lugar, ANTES), false);
});

test('lo de la misma liga pasa', () => {
  assert.equal(revisar({ category_id: 11, branch_id: 110 }, { branch_id: 11 }), null);
  assert.equal(revisar({
    venue_id: 21, group_id: 32, group_id_2: 33, conference_id: 41, conference_override_id: 42, phase_id: 51,
  }), null);
});

test('lo de otra liga, no: ninguno de los ocho', () => {
  for (const campo of CAMPOS) {
    const dueno = campo === 'branch_id' ? 99 : OTRA;
    const error = revisar({ [campo]: 999 }, { [campo]: dueno });
    assert.match(error || '', /no es de esta (liga|categoría) o ya no existe/, campo);
  }
});

test('lo que no existe se contesta igual que lo ajeno, y lo que no es un id también', () => {
  for (const campo of CAMPOS) {
    const ajeno = revisar({ [campo]: 999 }, { [campo]: campo === 'branch_id' ? 99 : OTRA });
    assert.equal(revisar({ [campo]: 999 }, { [campo]: null }), ajeno, campo);
    assert.equal(revisar({ [campo]: 'abc' }), ajeno, campo);
  }
});

test('la rama es de la categoría, no solo de la liga', () => {
  // Otra categoría de la misma liga: el partido saldría en el calendario de una
  // y en la tabla de la otra.
  assert.match(revisar({ branch_id: 110 }, { branch_id: 11 }), /^La rama no es de esta categoría/);
});

test('cambiar la categoría sin su rama deja la rama de la otra: no pasa', () => {
  assert.match(revisar({ category_id: 11 }, { branch_id: 10 }), /^La rama no es de esta categoría/);
  assert.equal(revisar({ category_id: 11, branch_id: null }), null, 'sin rama sí');
});

test('lo que el partido ya traía no frena una edición, aunque fuera de otra liga', () => {
  const ajeno = { branch_id: 99, venue_id: OTRA, group_id: OTRA, phase_id: OTRA };
  assert.equal(revisar({ home_score: 7 }, ajeno), null);
  assert.equal(revisar({ venue_id: 21 }, { ...ajeno, venue_id: LIGA }), null, 'y se puede corregir de a uno');
});

test('al crear no hay nada de antes: se revisa todo lo que llegue', () => {
  const nuevo = { category_id: 10 };
  assert.equal(revisar({}, {}, nuevo), null);
  assert.equal(hayQueRevisar(lugarPedido({}, nuevo).lugar, nuevo), false);
  assert.equal(revisar({ branch_id: 100, venue_id: 20 }, {}, nuevo), null);
  assert.match(revisar({ branch_id: 300 }, { branch_id: 30 }, nuevo), /^La rama/);
  assert.match(revisar({ phase_id: 60 }, { phase_id: OTRA }, nuevo), /^La fase/);
});

test('la consulta pide un parámetro por campo y contesta con los mismos nombres, en el mismo orden', () => {
  assert.equal((DUENOS_SQL.match(/\?/g) || []).length, CAMPOS.length);
  assert.deepEqual([...DUENOS_SQL.matchAll(/\)\s+AS (\w+)/g)].map((m) => m[1]), CAMPOS);
});
