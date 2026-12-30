// Qué equipo es cada nombre de un partido — README, "Un partido y sus
// equipos". La consulta vive en un solo lugar y se pega como texto dentro de
// otras sentencias (crear, editar, los dos Excel, "Publicar todos" y los
// tres caminos que vuelven elegible a un equipo). Lo que se puede romper
// sin Postgres es justo eso: el orden y el número de sus parámetros. Un signo
// de más dentro del fragmento corre la numeración de TODA la sentencia que lo
// lleva, y el error sale hasta que alguien publica.
//
// Que la consulta dé el mismo equipo que antes, con datos reales, se midió en
// solo lectura (CHANGELOG, 2026-12-02 y 2026-12-29); que cada camino enlace, y
// que editar un partido no le quite su equipo, lo recorre
// tests/enlace-de-equipos.e2e.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { equipoElegibleSql, ENLAZAR_LOS_QUE_FALTEN } from '../../src/utils/enlaceDeEquipos.js';

const signos = (sql) => (sql.match(/\?/g) || []).length;

test('con dos signos de parámetro, el primero es la categoría y el segundo el nombre', () => {
  const sql = equipoElegibleSql('?', '?');
  assert.equal(signos(sql), 2);
  const categoria = sql.indexOf('c.id = ?');
  const nombre = sql.indexOf('UPPER(TRIM(?))');
  assert.ok(categoria > -1 && nombre > -1, sql);
  assert.ok(categoria < nombre, 'la categoría va antes que el nombre');
});

test('las columnas que se piden no agregan parámetros', () => {
  assert.equal(signos(equipoElegibleSql('?', '?', 't.id, t.name, t.home_stream_links')), 2);
});

test('resuelto con columnas del partido, el fragmento no lleva ni un parámetro', () => {
  // Va dentro del UPDATE de "Publicar todos" y del enlace al dar de alta un
  // equipo: si llevara uno, se comería el id del torneo o el nombre.
  assert.equal(signos(ENLAZAR_LOS_QUE_FALTEN), 0);
  assert.match(ENLAZAR_LOS_QUE_FALTEN, /home_team_id = COALESCE\(m\.home_team_id,/);
  assert.match(ENLAZAR_LOS_QUE_FALTEN, /away_team_id = COALESCE\(m\.away_team_id,/);
  assert.ok(ENLAZAR_LOS_QUE_FALTEN.includes('c.id = m.category_id'));
  assert.ok(ENLAZAR_LOS_QUE_FALTEN.includes('UPPER(TRIM(m.home_team))'));
  assert.ok(ENLAZAR_LOS_QUE_FALTEN.includes('UPPER(TRIM(m.away_team))'));
});

test('el orden: miembro de la liga, invitado al torneo, inscrito en la rama; y a empate, el id menor', () => {
  const sql = equipoElegibleSql('?', '?');
  assert.match(sql, /ORDER BY CASE WHEN lt\.team_id IS NOT NULL THEN 1 WHEN tt\.team_id IS NOT NULL THEN 2 ELSE 3 END, t\.id/);
  assert.match(sql, /LIMIT 1/);
  // La membresía cuenta igual en una categoría sin torneo, que hasta el
  // 2026-12-29 solo preguntaba por la liga que creó al equipo.
  assert.match(sql, /ON lt\.league_id = c\.league_id AND lt\.team_id = t\.id/);
  assert.match(sql, /FROM branch_teams bt JOIN branches b ON b\.id = bt\.branch_id\s+WHERE b\.category_id = c\.id AND bt\.team_id = t\.id/);
});

test('dónde juega un equipo no sale de quién lo creó', () => {
  // README, "Un equipo vive en varias ligas": `teams.league_id` dice qué liga lo
  // creó. Preguntándole a ella, un equipo que llegó por invitación no existía y
  // uno que ya se fue seguía jugando.
  assert.doesNotMatch(equipoElegibleSql('?', '?'), /\bt\.league_id/);
  assert.doesNotMatch(ENLAZAR_LOS_QUE_FALTEN, /\bt\.league_id/);
});

test('el fragmento no lleva comentarios SQL', () => {
  // Un comentario "--" dentro de un fragmento que se pega en otra sentencia
  // se comería el resto de la línea donde caiga.
  assert.doesNotMatch(equipoElegibleSql('?', '?'), /--/);
  assert.doesNotMatch(ENLAZAR_LOS_QUE_FALTEN, /--/);
});
