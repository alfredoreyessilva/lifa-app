// Quién contesta por un equipo y qué pasa al invitarlo (utils/leagueInvites.js).
// README, "Un equipo vive en varias ligas". El viaje completo contra Postgres
// está en billing-multiliga.e2e.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  AJUSTES_DEL_CLUB, ESTADOS_DE_INVITACION, alInvitar, equipoEnElHomeSql, equipoParaLaLiga, patronDeBusqueda, quienContesta,
} from '../../src/utils/leagueInvites.js';
import { puede, rolesConPermiso } from '../../src/utils/orgRoles.js';

const A = 1, B = 2, EQUIPO = 50;
const equipo = (extra) => ({ leagueId: B, team_id: EQUIPO, creado_por: A, entregado: false, visible: true, es_miembro: false, pendiente: false, ...extra });

test('por un equipo entregado contesta él; por uno sin entregar, la liga que lo creó', () => {
  assert.deepEqual(quienContesta({ entregado: true, creado_por: A, team_id: EQUIPO }), { tipo: 'team', id: EQUIPO });
  assert.deepEqual(quienContesta({ entregado: false, creado_por: A, team_id: EQUIPO }), { tipo: 'league', id: A });
  assert.deepEqual(quienContesta({ entregado: true, creado_por: null, team_id: EQUIPO }), { tipo: 'team', id: EQUIPO });
});

test('uno que nadie administra no tiene quién conteste', () => {
  assert.equal(quienContesta({ entregado: false, creado_por: null, team_id: EQUIPO }), null);
  assert.equal(alInvitar(equipo({ creado_por: null })).status, 404);
});

test('una liga invita a los que ve, y el aviso va a quien contesta', () => {
  assert.deepEqual(alInvitar(equipo()), { accion: 'invitar', contesta: { tipo: 'league', id: A } });
  assert.deepEqual(alInvitar(equipo({ entregado: true })), { accion: 'invitar', contesta: { tipo: 'team', id: EQUIPO } });
});

test('uno que no se ve contesta lo mismo que uno que no existe', () => {
  const noExiste = alInvitar({ leagueId: B });
  assert.equal(noExiste.status, 404);
  assert.deepEqual(alInvitar(equipo({ visible: false })), noExiste);
  assert.deepEqual(alInvitar(equipo({ visible: false, entregado: true })), noExiste);
});

test('la que lo creó regresa a uno suyo sin entregar, aunque no se vea', () => {
  assert.deepEqual(alInvitar(equipo({ leagueId: A, visible: false })), { accion: 'entrar' });
});

test('pero si ya lo entregó, lo invita como cualquier otra', () => {
  assert.deepEqual(alInvitar(equipo({ leagueId: A, visible: false, entregado: true })),
    { accion: 'invitar', contesta: { tipo: 'team', id: EQUIPO } });
});

test('ni al que ya está, ni dos veces al mismo', () => {
  assert.equal(alInvitar(equipo({ es_miembro: true })).status, 409);
  assert.equal(alInvitar(equipo({ leagueId: A, es_miembro: true })).status, 409);
  assert.equal(alInvitar(equipo({ pendiente: true })).status, 409);
});

test('invitar y contestar es del dueño y del administrador, en la liga y en el equipo', () => {
  assert.deepEqual(rolesConPermiso('league', 'participacion'), ['owner', 'admin']);
  assert.deepEqual(rolesConPermiso('team', 'participacion'), ['owner', 'admin']);
  for (const tipo of ['media', 'store', 'clinic', 'brand']) assert.equal(puede(tipo, 'owner', 'participacion'), false);
});

test('una liga recibe al equipo sin los ajustes de las cuotas de su club', () => {
  const fila = { id: EQUIPO, name: 'HALCONES', self_managed: true, monthly_charge_enabled: true, monthly_charge_day: 5, monthly_charge_started_on: '2026-09-01', player_billing_reminders_enabled: true };
  assert.deepEqual(equipoParaLaLiga(fila), { id: EQUIPO, name: 'HALCONES', self_managed: true });
  assert.equal(fila.monthly_charge_day, 5);
});

// La lista se escribe a mano, y un ajuste nuevo del club que no se agregue le
// llegaría a la liga sin que nadie lo note. Por eso se lee el código que los guarda.
test('todo lo que el club puede ajustar de sus cuotas está en esa lista', () => {
  const codigo = readFileSync(new URL('../../src/routes/playerBilling.js', import.meta.url), 'utf8');
  const [, ruta] = codigo.match(/router\.patch\('\/teams\/:id\/settings'([\s\S]*?)UPDATE teams SET/) ?? [];
  assert.ok(ruta, 'no se encontró la ruta de los ajustes del club');
  const ajustes = [...ruta.matchAll(/sets\.push\(['`](\w+) =/g)].map((m) => m[1]);
  assert.deepEqual([...ajustes].sort(), [...AJUSTES_DEL_CLUB].sort());
});

test('lo que se teclea se busca tal cual: % y _ no son comodines', () => {
  assert.equal(patronDeBusqueda('  toros '), '%toros%');
  assert.equal(patronDeBusqueda('100%_\\'), '%100\\%\\_\\\\%');
  assert.equal(patronDeBusqueda(null), '%%');
});

test('los estados son los del CHECK, y el home se pregunta con el alias que toca', () => {
  assert.deepEqual(ESTADOS_DE_INVITACION, ['pending', 'accepted', 'declined', 'cancelled']);
  assert.match(equipoEnElHomeSql('eq'), /eq\.show_on_platform = TRUE/);
  assert.equal(equipoEnElHomeSql().includes('?'), false);
});

test('mostrarse es decisión del equipo aunque juegue en una liga sin publicar', () => {
  // Hasta el 2026-12-29 la regla pedía además no jugar en ninguna liga.
  assert.equal(/NOT EXISTS/.test(equipoEnElHomeSql()), false);
});
