// Quién puede salir de una organización y qué se cancela con eso
// (utils/salidaDeMiembros.js). README, "Salir de una organización".
//
// Lo que importa fijar: que siempre quede un dueño, que un administrador no toque
// a uno, y que a quien quitan no le quede vivo ningún link que haya podido ver.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  avisoDeSalida, dejaDeEntregar, motivoParaNoCambiarRol, motivoParaNoSalir, rolesDeLinksQueSeCancelan,
} from '../../src/utils/salidaDeMiembros.js';

const gente = (...roles) => roles.map((role, i) => ({ user_id: i + 1, role }));
const dueno = (id) => ({ id, puedeDuenos: true });
const administrador = (id) => ({ id, puedeDuenos: false });

// ── Salir ─────────────────────────────────────────────────────────────────

test('un dueño se retira si queda otro, sin ceder nada antes', () => {
  assert.equal(motivoParaNoSalir({ miembros: gente('owner', 'owner'), userId: 1, quienLlama: dueno(1) }), null);
});

test('un dueño quita a otro dueño', () => {
  assert.equal(motivoParaNoSalir({ miembros: gente('owner', 'owner'), userId: 1, quienLlama: dueno(2) }), null);
});

test('el único dueño no se retira, y se le dice qué hacer', () => {
  const conGente = motivoParaNoSalir({ miembros: gente('owner', 'admin'), userId: 1, quienLlama: dueno(1) });
  assert.equal(conGente.status, 409);
  assert.match(conGente.error, /único dueño/);
  assert.match(conGente.error, /Cambiar rol/);

  const sinNadie = motivoParaNoSalir({ miembros: gente('owner'), userId: 1, quienLlama: dueno(1) });
  assert.equal(sinNadie.status, 409);
  assert.match(sinNadie.error, /invita a otro dueño/);
});

test('ni el admin de la plataforma quita al único dueño', () => {
  assert.equal(motivoParaNoSalir({ miembros: gente('owner', 'admin'), userId: 1, quienLlama: dueno(99) }).status, 409);
});

test('un administrador no quita a un dueño, aunque haya dos', () => {
  assert.equal(motivoParaNoSalir({ miembros: gente('owner', 'owner', 'admin'), userId: 1, quienLlama: administrador(3) }).status, 403);
});

test('un administrador quita a quien no es dueño, y se retira', () => {
  const miembros = gente('owner', 'admin', 'admin');
  assert.equal(motivoParaNoSalir({ miembros, userId: 2, quienLlama: administrador(3) }), null);
  assert.equal(motivoParaNoSalir({ miembros, userId: 3, quienLlama: administrador(3) }), null);
});

test('una liga sin dueño y con una sola persona no se vacía', () => {
  assert.equal(motivoParaNoSalir({ miembros: gente('admin'), userId: 1, quienLlama: administrador(1) }).status, 400);
});

test('quien no está, 404: también un id que no es un número', () => {
  assert.equal(motivoParaNoSalir({ miembros: gente('owner'), userId: 7, quienLlama: dueno(1) }).status, 404);
  assert.equal(motivoParaNoSalir({ miembros: gente('owner'), userId: Number('x'), quienLlama: dueno(1) }).status, 404);
});

// ── Cambiar el rol ────────────────────────────────────────────────────────

test('un dueño le cambia el rol a otro, y no a sí mismo', () => {
  const miembros = gente('owner', 'owner');
  assert.equal(motivoParaNoCambiarRol({ miembros, userId: 1, rol: 'admin', quienLlama: dueno(2) }), null);
  const aSiMismo = motivoParaNoCambiarRol({ miembros, userId: 1, rol: 'admin', quienLlama: dueno(1) });
  assert.equal(aSiMismo.status, 409);
  assert.match(aSiMismo.error, /Retirarme/);
});

test('al único dueño no se le baja el rol', () => {
  assert.equal(motivoParaNoCambiarRol({ miembros: gente('owner', 'admin'), userId: 1, rol: 'admin', quienLlama: dueno(99) }).status, 409);
});

test('un administrador ni nombra dueños ni le cambia el rol a uno', () => {
  const miembros = gente('owner', 'owner', 'admin', 'coach');
  assert.equal(motivoParaNoCambiarRol({ miembros, userId: 1, rol: 'admin', quienLlama: administrador(3) }).status, 403);
  assert.equal(motivoParaNoCambiarRol({ miembros, userId: 4, rol: 'owner', quienLlama: administrador(3) }).status, 403);
  assert.equal(motivoParaNoCambiarRol({ miembros, userId: 4, rol: 'admin', quienLlama: administrador(3) }), null);
});

// ── Los links que se cancelan ─────────────────────────────────────────────

test('si sale un dueño, los de todos los roles; si sale un administrador, los que no son de dueño', () => {
  assert.deepEqual(rolesDeLinksQueSeCancelan('league', 'owner'), ['owner', 'admin', 'treasurer', 'editor']);
  assert.deepEqual(rolesDeLinksQueSeCancelan('league', 'admin'), ['admin', 'treasurer', 'editor']);
});

test('quien no podía invitar no se lleva ninguno', () => {
  assert.deepEqual(rolesDeLinksQueSeCancelan('team', 'coach'), []);
  assert.deepEqual(rolesDeLinksQueSeCancelan('team', 'treasurer'), []);
});

test('al bajar de rol, solo los que ya no va a ver', () => {
  assert.deepEqual(rolesDeLinksQueSeCancelan('team', 'owner', 'admin'), ['owner']);
  assert.deepEqual(rolesDeLinksQueSeCancelan('team', 'admin', 'coach'), ['admin', 'treasurer', 'roster_editor', 'coach']);
  assert.deepEqual(rolesDeLinksQueSeCancelan('team', 'coach', 'admin'), []);
});

test('los links de entrega se cancelan si sale, o baja, alguien que podía entregar equipos', () => {
  assert.equal(dejaDeEntregar('league', 'owner'), true);
  assert.equal(dejaDeEntregar('league', 'admin'), true);
  assert.equal(dejaDeEntregar('league', 'owner', 'treasurer'), true);
  assert.equal(dejaDeEntregar('league', 'admin', 'editor'), true);
});

test('y no se tocan si sigue pudiendo, si nunca pudo o si no es una liga', () => {
  assert.equal(dejaDeEntregar('league', 'owner', 'admin'), false);
  assert.equal(dejaDeEntregar('league', 'treasurer'), false);
  assert.equal(dejaDeEntregar('league', 'treasurer', 'admin'), false);
  for (const tipo of ['team', 'media', 'store', 'un tipo que no existe']) assert.equal(dejaDeEntregar(tipo, 'owner'), false, tipo);
});

// ── El aviso ──────────────────────────────────────────────────────────────

test('el aviso dice de qué equipos se canceló el link de entrega, con todos sus nombres', () => {
  const base = { nombre: 'Ana López', organizacion: 'Liga del Valle', tipo: 'league', rol: 'admin', quien: 'Luis Pérez' };
  assert.equal(
    avisoDeSalida({ ...base, entregas: ['Halcones'] }).cuerpo,
    'Luis Pérez le quitó el acceso. Su rol era Administrador. '
      + 'Se canceló el link de entrega de Halcones: si ya se había mandado, hay que generar otro.'
  );
  assert.equal(
    avisoDeSalida({ ...base, canceladas: 2, entregas: ['Halcones', 'Osos', 'Toros'] }).cuerpo,
    'Luis Pérez le quitó el acceso. Su rol era Administrador. Se cancelaron 2 invitaciones pendientes que pudo copiar. '
      + 'Se cancelaron los links de entrega de Halcones, Osos y Toros: si ya se habían mandado, hay que generar otros.'
  );
  const muchos = Array.from({ length: 14 }, (_, i) => `Equipo ${i + 1}`);
  const { cuerpo } = avisoDeSalida({ ...base, entregas: muchos });
  for (const equipo of muchos) assert.ok(cuerpo.includes(equipo), equipo);
});

test('el aviso dice quién, cómo salió, su rol y cuántas invitaciones se cancelaron', () => {
  const base = { nombre: 'Ana López', organizacion: 'Liga del Valle', tipo: 'league' };
  assert.deepEqual(avisoDeSalida({ ...base, rol: 'owner' }), {
    titulo: 'Ana López ya no tiene acceso a Liga del Valle',
    cuerpo: 'Se retiró por su cuenta. Su rol era Dueño.',
  });
  assert.equal(
    avisoDeSalida({ ...base, rol: 'treasurer', quien: 'CFBAMX' }).cuerpo,
    'CFBAMX le quitó el acceso. Su rol era Tesorero de liga.'
  );
  assert.equal(
    avisoDeSalida({ ...base, rol: 'admin', quien: 'Luis Pérez', canceladas: 1 }).cuerpo,
    'Luis Pérez le quitó el acceso. Su rol era Administrador. Se canceló 1 invitación pendiente que pudo copiar.'
  );
  assert.equal(
    avisoDeSalida({ ...base, rol: 'admin', quien: 'Luis Pérez', canceladas: 3 }).cuerpo,
    'Luis Pérez le quitó el acceso. Su rol era Administrador. Se cancelaron 3 invitaciones pendientes que pudo copiar.'
  );
});
