// Los 300 pasos del esquema viajan juntos (config/db.js, PD-03). Aquí se prueba lo que
// hace Node con una conexión de mentira: qué manda, y qué entiende de lo que regresa. Que
// Postgres los corra bien y que uno roto no se lleve a los demás no se puede probar sin
// Postgres: se comprueba contra una rama de Neon.

import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import ESQUEMA from '../../src/config/schema/index.js';

let enviados; // lo que recibió la conexión
let contestar; // qué contesta: (texto) => resultado, o lanza
let devuelta; // ¿se regresó la conexión al pool?

// Antes de importar db.js, que toma `Pool` al cargarse.
pg.Pool = class {
  on() {}
  async connect() {
    return {
      query: async (texto, params) => { enviados.push({ texto, params }); return contestar(texto) ?? { rows: [], command: 'OK' }; },
      release: () => { devuelta = true; },
    };
  }
};
process.env.DATABASE_URL = 'postgres://nadie:nada@localhost:1/nada';
const { initSchema } = await import('../../src/config/db.js');

const CORRER = /FROM pg_temp\.correr_pasos/;

async function arrancar(t, respuestas = () => undefined) {
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  enviados = [];
  devuelta = false;
  contestar = (texto) => respuestas(texto) ?? (texto === 'COMMIT' ? { command: 'COMMIT' } : undefined);
  return initSchema();
}

const pasos = [];
for (const tramo of ESQUEMA) await tramo(async (sql, opciones) => { pasos.push({ sql, ...opciones }); });
const conFallas = (filas) => (texto) => (CORRER.test(texto) ? { rows: filas } : undefined);

test('todos los pasos van en un solo viaje, en su orden', async (t) => {
  const r = await arrancar(t);
  const viajes = enviados.filter((e) => CORRER.test(e.texto));
  assert.equal(viajes.length, 1);
  assert.deepEqual(viajes[0].params[0], pasos.map((p) => p.sql));
  assert.equal(r.pasos, pasos.length);
  assert.ok(enviados.length < 10, `fueron ${enviados.length} viajes`);
});

test('primero el candado, después los pasos, y la función se borra antes del COMMIT', async (t) => {
  await arrancar(t);
  const donde = (patron) => enviados.findIndex((e) => patron.test(e.texto));
  const orden = [/^BEGIN/, /pg_advisory_xact_lock/, /CREATE FUNCTION pg_temp/, CORRER, /^DROP FUNCTION pg_temp/, /^COMMIT/].map(donde);
  assert.ok(!orden.includes(-1), orden.join());
  assert.deepEqual(orden, [...orden].sort((a, b) => a - b));
});

test('la falla que regresa se anota con SU paso, y la que se espera no', async (t) => {
  const esperada = pasos.findIndex((p) => p.seEspera);
  assert.ok(esperada > 0);
  const { seEspera } = pasos[esperada];
  const r = await arrancar(t, conFallas([
    { n: 1, codigo: '42601', motivo: 'syntax error at or near "TABEL"' },
    { n: esperada + 1, codigo: seEspera, motivo: 'ya existe' },
  ]));
  assert.equal(r.fallas.length, 1);
  assert.match(r.fallas[0].paso, /^CREATE TABLE IF NOT EXISTS users/);
  assert.equal(r.fallas[0].motivo, '[42601] syntax error at or near "TABEL"');

  // El mismo paso, con otro código, sí se anota.
  const otra = await arrancar(t, conFallas([{ n: esperada + 1, codigo: '55P03', motivo: 'lock timeout' }]));
  assert.equal(otra.fallas.length, 1);
});

test('si Postgres contesta ROLLBACK al COMMIT, se dice que no se guardó nada', async (t) => {
  const r = await arrancar(t, (texto) => (texto === 'COMMIT' ? { command: 'ROLLBACK' } : undefined));
  assert.equal(r.guardado, false);
});

test('si el viaje truena, el arranque falla en voz alta: ROLLBACK, y la conexión regresa', async (t) => {
  await assert.rejects(
    arrancar(t, (texto) => { if (CORRER.test(texto)) throw new Error('Connection terminated'); }),
    /Connection terminated/,
  );
  assert.equal(enviados.at(-1).texto, 'ROLLBACK');
  assert.ok(devuelta);
});
