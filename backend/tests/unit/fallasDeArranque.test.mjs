// Pruebas de lo que se avisa cuando falla un paso del arranque
// (utils/fallasDeArranque.js). Dos cosas importan más que el texto: que una
// falla nunca se pierda en silencio —que es el bug que esto cierra— y que no
// salgan datos de nadie hacia Sentry.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  anotarFalla, avisoDeCaida, avisoDeFallas, describirPaso, motivoDe, seAvisa,
} from '../../src/utils/fallasDeArranque.js';
import { avisarCaida, avisarFallas } from '../../src/config/avisoDeArranque.js';

const errorDePg = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });

const RELLENO = `
  INSERT INTO league_teams (league_id, team_id) -- el que estuvo muerto
  SELECT league_id, id FROM teams
  ON CONFLICT (league_id, team_id) DO NOTHING`;
const NULO = errorDePg('23502', 'null value in column "league_id" of relation "league_teams" violates not-null constraint');

// ── Que no se pierda ninguna ─────────────────────────────────────────────

test('la falla que estuvo días callada se anota con qué paso fue y por qué', () => {
  const falla = anotarFalla(RELLENO, NULO);
  assert.match(falla.paso, /^INSERT INTO league_teams \(league_id, team_id\) SELECT/);
  assert.match(falla.motivo, /^\[23502\] null value in column "league_id"/);
});

test('un paso que se espera que falle no se anota, pero solo con ESE código', () => {
  const yaExiste = errorDePg('42P07', 'relation "x" already exists');
  assert.equal(anotarFalla('ALTER TABLE x', yaExiste, '42P07'), null);
  assert.ok(anotarFalla('ALTER TABLE x', errorDePg('55P03', 'lock timeout'), '42P07'));
});

test('un error sin código —se cortó la conexión— también se anota', () => {
  // Comparar `err.code === seEspera` a secas lo escondería: los dos undefined.
  const falla = anotarFalla('SELECT 1', new Error('Connection terminated unexpectedly'));
  assert.equal(falla.motivo, '[sin código] Connection terminated unexpectedly');
});

test('el eco de una transacción ya perdida no se cuenta como otra falla', () => {
  assert.equal(anotarFalla('SELECT 1', errorDePg('25P02', 'current transaction is aborted')), null);
});

// ── Que no salgan datos ──────────────────────────────────────────────────

test('el CURP que Postgres pone en `detail` no llega al aviso', () => {
  const repetido = errorDePg('23505', 'could not create unique index "idx_club_members_team_curp"', {
    detail: 'Key (team_id, upper(curp))=(5, GOMC100101HDFXXX09) is duplicated.',
  });
  const aviso = avisoDeFallas({ fallas: [anotarFalla('CREATE UNIQUE INDEX …', repetido)], guardado: true });
  assert.ok(!JSON.stringify(aviso).includes('GOMC100101'));
});

test('la clase 22 cita el dato en su mensaje, así que se dice sin citarlo', () => {
  const motivo = motivoDe(errorDePg('22P02', 'invalid input syntax for type integer: "55 1234 5678"'));
  assert.match(motivo, /^\[22P02\]/);
  assert.ok(!motivo.includes('1234'));
});

// ── Qué aviso sale ───────────────────────────────────────────────────────

const falla = (paso, motivo = '[23502] x') => ({ paso, motivo });

test('un arranque sin fallas no manda nada', () => {
  assert.equal(avisoDeFallas({ fallas: [], guardado: true }), null);
});

test('una falla y varias se dicen distinto, en un solo aviso', () => {
  assert.match(avisoDeFallas({ fallas: [falla('A')], guardado: true }).mensaje, /^Falló un paso del arranque: A — /);
  const varias = avisoDeFallas({ fallas: [falla('A'), falla('B'), falla('C')], guardado: true });
  assert.match(varias.mensaje, /^Fallaron 3 pasos del arranque: A — .*, y 2 más$/);
  assert.equal(varias.pasos.length, 3);
  assert.equal(varias.nivel, 'error');
});

test('si no se guardó nada, lo dice y es más grave; aun sin causa anotada', () => {
  // La causa es la última: después de ella ya no corrió ningún paso.
  const aviso = avisoDeFallas({ fallas: [falla('UPDATE inofensivo'), falla('CREATE TABEL x', '[42601] syntax error')], guardado: false });
  assert.match(aviso.mensaje, /no guardó NINGÚN paso, por este: CREATE TABEL x/);
  assert.equal(aviso.nivel, 'fatal');
  assert.ok(avisoDeFallas({ fallas: [], guardado: false }));
});

test('la misma falla en otro arranque lleva la misma huella; otra distinta, no', () => {
  const huella = (...fallas) => avisoDeFallas({ fallas, guardado: true }).huella.join();
  assert.equal(huella(falla('A')), huella(falla('A')));
  assert.notEqual(huella(falla('A')), huella(falla('A'), falla('B')));
  assert.notEqual(huella(falla('A')), avisoDeFallas({ fallas: [falla('A')], guardado: false }).huella.join());
});

test('con 300 fallas el aviso lleva las primeras 20, no todas', () => {
  const fallas = Array.from({ length: 300 }, (_, i) => falla(`paso ${i}`));
  assert.equal(avisoDeFallas({ fallas, guardado: true }).pasos.length, 20);
});

test('la API que no arrancó sale como fatal y con el motivo', () => {
  const aviso = avisoDeCaida(errorDePg('55P03', 'canceling statement due to lock timeout'));
  assert.equal(aviso.nivel, 'fatal');
  assert.match(aviso.mensaje, /^La API no arrancó: \[55P03\]/);
});

test('un paso largo cabe en un renglón', () => {
  const texto = describirPaso(`CREATE TABLE x (\n  ${'columna TEXT,\n  '.repeat(50)})`);
  assert.ok(texto.length <= 140 && !texto.includes('\n') && texto.endsWith('…'));
});

// ── Que el aviso no tumbe nada ───────────────────────────────────────────

test('aunque reciba algo inesperado, avisar no lanza: el servidor ya está sirviendo', async (t) => {
  const antes = process.env.RENDER;
  process.env.RENDER = 'true';
  t.after(() => { if (antes === undefined) delete process.env.RENDER; else process.env.RENDER = antes; });
  t.mock.method(console, 'error', () => {});
  assert.equal(avisarFallas(undefined), false);
  assert.equal(avisarFallas({ guardado: true, fallas: [] }), false);
  await avisarCaida(undefined);
});

// ── Desde dónde ──────────────────────────────────────────────────────────

test('solo avisa Render: ni `npm run dev`, ni las suites, ni un NODE_ENV suelto', () => {
  assert.equal(seAvisa({ RENDER: 'true' }), true);
  assert.equal(seAvisa({}), false);
  assert.equal(seAvisa({ NODE_ENV: 'production', npm_lifecycle_event: 'start' }), false);
});

test('en db.js, cada `seEspera` es un código de Postgres y dice por qué', () => {
  const db = fs.readFileSync(new URL('../../src/config/db.js', import.meta.url), 'utf8');
  const marcas = db.split(/\r?\n/).filter((l) => l.includes('{ seEspera:'));
  assert.ok(marcas.length > 0);
  for (const l of marcas) assert.match(l, /\{ seEspera: '[0-9A-Z]{5}' \}\); \/\/ \S+/);
});
