// Qué se ofrece sobre cada persona en "Quién tiene acceso" (utils/miembros.js).
// README, "Salir de una organización".

import test from 'node:test';
import assert from 'node:assert/strict';

import { accionesDeMiembro, entregasQueSeCancelan, linksQueSeCancelan } from '../../src/utils/miembros.js';

const gente = (...roles) => roles.map((role, i) => ({ user_id: i + 1, role }));
const comoDueno = { puedeInvitar: true, puedeTocarDuenos: true };
const comoAdministrador = { puedeInvitar: true, puedeTocarDuenos: false };
const ver = (members, userId, yo, permisos) =>
  accionesDeMiembro({ member: members.find((m) => m.user_id === userId), members, yo, ...permisos });

test('con otro dueño, un dueño ve "Retirarme" y nada de ceder el puesto', () => {
  assert.deepEqual(ver(gente('owner', 'owner'), 1, 1, comoDueno), { cambiarRol: false, salida: 'retire', nota: null });
});

test('sobre otro dueño, un dueño ve "Cambiar rol" y "Quitar"', () => {
  assert.deepEqual(ver(gente('owner', 'owner'), 2, 1, comoDueno), { cambiarRol: true, salida: 'remove', nota: null });
});

test('sobre un dueño, un administrador no ve nada', () => {
  assert.deepEqual(ver(gente('owner', 'owner', 'admin'), 1, 3, comoAdministrador), { cambiarRol: false, salida: null, nota: null });
});

test('el único dueño lee qué hacer en lugar del botón', () => {
  assert.deepEqual(ver(gente('owner', 'coach'), 1, 1, comoDueno), {
    cambiarRol: false, salida: null, nota: 'Para poder retirarte, nombra a otro dueño con «Cambiar rol»',
  });
  assert.equal(ver(gente('owner'), 1, 1, comoDueno).nota, 'Para poder retirarte, invita a otro dueño');
});

test('a quien se quedó solo sin ser dueño no se le pide invitar a un dueño: no puede', () => {
  assert.equal(ver(gente('admin'), 1, 1, comoAdministrador).nota, 'Para poder retirarte, invita a alguien más');
});

test('al único dueño, el admin de la plataforma tampoco lo quita', () => {
  assert.deepEqual(ver(gente('owner', 'admin'), 1, 99, comoDueno), { cambiarRol: false, salida: null, nota: null });
});

test('un administrador quita y le cambia el rol a quien no es dueño, y se retira', () => {
  assert.deepEqual(ver(gente('owner', 'admin', 'coach'), 3, 2, comoAdministrador), { cambiarRol: true, salida: 'remove', nota: null });
  assert.deepEqual(ver(gente('owner', 'admin', 'coach'), 2, 2, comoAdministrador), { cambiarRol: false, salida: 'retire', nota: null });
});

test('cuántas invitaciones se cancelan: las que veía y ya no', () => {
  const pendientes = [{ role: 'owner' }, { role: 'coach' }, { role: 'coach' }];
  assert.equal(linksQueSeCancelan(pendientes, ['owner', 'admin', 'coach']), 3);
  assert.equal(linksQueSeCancelan(pendientes, ['admin', 'coach']), 2);
  assert.equal(linksQueSeCancelan(pendientes, ['owner', 'admin', 'coach'], ['admin', 'coach']), 1);
  assert.equal(linksQueSeCancelan(pendientes, []), 0);
});

test('con el servidor de antes, que no manda de quién ve los links, no se promete nada', () => {
  assert.equal(linksQueSeCancelan([{ role: 'coach' }], undefined), 0);
  assert.equal(linksQueSeCancelan(null, ['coach']), 0);
  assert.deepEqual(entregasQueSeCancelan(undefined, true), []);
  assert.deepEqual(entregasQueSeCancelan([{ team_id: 1, team_name: 'Osos' }], undefined), []);
});

test('de qué equipos se cancela el link de entrega: de todos, si deja de poder entregar', () => {
  const entregas = [{ team_id: 1, team_name: 'Halcones' }, { team_id: 2, team_name: 'Osos' }];
  assert.deepEqual(entregasQueSeCancelan(entregas, true), ['Halcones', 'Osos'], 'sale');
  assert.deepEqual(entregasQueSeCancelan(entregas, true, false), ['Halcones', 'Osos'], 'baja a tesorero');
  assert.deepEqual(entregasQueSeCancelan(entregas, true, true), [], 'de dueño a administrador sigue entregando');
  assert.deepEqual(entregasQueSeCancelan(entregas, false), [], 'un tesorero nunca los vio');
});
