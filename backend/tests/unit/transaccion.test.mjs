// La transacción de verdad de db.transaction (PD-15).
//
// Hasta el 2026-12-06 la app no tenía una: cada db.prepare toma la conexión
// libre del pool, y guardar la ficha de un equipo eran tres escrituras
// sueltas. Si la segunda fallaba, la primera ya estaba guardada.
//
// Aquí se prueba el orden de lo que se le manda al cliente con uno de mentira
// que anota cada consulta. Que el pooler de Neon respete el BEGIN de un mismo
// cliente se comprobó contra desarrollo-local (docs/CHANGELOG.md, 2026-12-06),
// y la ruta que la usa, en enlace-de-equipos.e2e.mjs, sección 12.

import test from 'node:test';
import assert from 'node:assert/strict';

import { enTransaccion, prepararSobre, TRANSACCION_TERMINADA } from '../../src/config/consultas.js';

function clienteDeMentira({ falla = null } = {}) {
  const enviadas = [];
  const soltado = [];
  return {
    enviadas,
    soltado,
    async query(texto, params) {
      enviadas.push(params ? `${texto} ${JSON.stringify(params)}` : texto);
      if (falla && falla.test(texto)) throw new Error(`falló: ${texto}`);
      if (/RETURNING id/.test(texto)) return { rows: [{ id: 41 }], rowCount: 1 };
      return { rows: [{ n: 1 }], rowCount: 1 };
    },
    release(err) { soltado.push(err ?? null); },
  };
}

test('lo que va por tx.prepare queda entre BEGIN y COMMIT, en el mismo cliente', async () => {
  const c = clienteDeMentira();
  const r = await enTransaccion(c, async (tx) => {
    await tx.prepare('UPDATE teams SET name = ? WHERE id = ?').run('A', 7);
    await tx.prepare('UPDATE organizations SET description = ? WHERE id = ?').run('d', 9);
    return 'listo';
  });
  assert.equal(r, 'listo', 'devuelve lo que devolvió el callback');
  assert.deepEqual(c.enviadas, [
    'BEGIN',
    'UPDATE teams SET name = $1 WHERE id = $2 ["A",7]',
    'UPDATE organizations SET description = $1 WHERE id = $2 ["d",9]',
    'COMMIT',
  ]);
  assert.deepEqual(c.soltado, [null], 'y devuelve la conexión al pool una sola vez');
});

test('si el callback lanza, se deshace todo y el error sigue su camino', async () => {
  const c = clienteDeMentira();
  const error = new Error('El color del club debe ser un hexadecimal');
  await assert.rejects(
    enTransaccion(c, async (tx) => {
      await tx.prepare('UPDATE teams SET name = ? WHERE id = ?').run('A', 7);
      throw error;
    }),
    (e) => e === error,
  );
  assert.deepEqual(c.enviadas, ['BEGIN', 'UPDATE teams SET name = $1 WHERE id = $2 ["A",7]', 'ROLLBACK']);
  assert.deepEqual(c.soltado, [null], 'la conexión está sana después del ROLLBACK: vuelve al pool');
});

test('si falla una consulta de en medio, no se manda COMMIT', async () => {
  const c = clienteDeMentira({ falla: /UPDATE organizations/ });
  await assert.rejects(enTransaccion(c, async (tx) => {
    await tx.prepare('UPDATE teams SET name = ? WHERE id = ?').run('A', 7);
    await tx.prepare('UPDATE organizations SET country_id = ? WHERE id = ?').run(3, 9);
    await tx.prepare('UPDATE teams SET city = ? WHERE id = ?').run('X', 7);
  }), /falló: UPDATE organizations/);
  assert.equal(c.enviadas.at(-1), 'ROLLBACK');
  assert.ok(!c.enviadas.includes('COMMIT'));
  assert.ok(!c.enviadas.some((q) => q.includes('city')), 'lo que seguía no se manda');
});

test('si falla el COMMIT, se intenta deshacer y el error sale', async () => {
  const c = clienteDeMentira({ falla: /^COMMIT$/ });
  await assert.rejects(enTransaccion(c, async () => 'nada'), /falló: COMMIT/);
  assert.deepEqual(c.enviadas, ['BEGIN', 'COMMIT', 'ROLLBACK']);
  assert.deepEqual(c.soltado, [null]);
});

test('si el ROLLBACK también falla, la conexión se descarta en vez de volver al pool', async () => {
  const c = clienteDeMentira({ falla: /^(UPDATE|ROLLBACK)/ });
  await assert.rejects(
    enTransaccion(c, async (tx) => { await tx.prepare('UPDATE teams SET name = ? WHERE id = ?').run('A', 7); }),
    /falló: UPDATE/,
    'el error que sale es el original, no el del ROLLBACK',
  );
  assert.equal(c.soltado.length, 1);
  assert.match(c.soltado[0]?.message ?? '', /falló: ROLLBACK/, 'release(err) le dice al pool que la tire');
});

test('una consulta que llega después del COMMIT no toca el cliente', async () => {
  const c = clienteDeMentira();
  let tarde;
  await enTransaccion(c, async (tx) => {
    // Sin await: la promesa se crea después de terminar, como un await olvidado.
    tarde = () => tx.prepare('UPDATE teams SET name = ? WHERE id = ?').run('B', 7);
  });
  await assert.rejects(tarde(), (e) => e.message === TRANSACCION_TERMINADA);
  assert.deepEqual(c.enviadas, ['BEGIN', 'COMMIT'], 'el cliente ya volvió al pool: ahí puede estar atendiendo a otro');
});

test('tx.prepare se porta igual que db.prepare: .get, .all y el RETURNING id de un INSERT', async () => {
  const c = clienteDeMentira();
  await enTransaccion(c, async (tx) => {
    assert.deepEqual(await tx.prepare('SELECT 1 AS n').get(), { n: 1 });
    assert.deepEqual(await tx.prepare('SELECT 1 AS n').all(), [{ n: 1 }]);
    const r = await tx.prepare('INSERT INTO t (a) VALUES (?)').run('x');
    assert.deepEqual(r, { lastInsertRowid: 41, changes: 1 });
  });
  assert.ok(c.enviadas.includes('INSERT INTO t (a) VALUES ($1) RETURNING id ["x"]'));
});

test('prepararSobre no agrega RETURNING si el INSERT ya lo trae', async () => {
  const enviadas = [];
  const prepare = prepararSobre(async (texto) => { enviadas.push(texto); return { rows: [{ id: 5 }], rowCount: 1 }; });
  await prepare('INSERT INTO t (a) VALUES (?) RETURNING id, a').run('x');
  assert.deepEqual(enviadas, ['INSERT INTO t (a) VALUES ($1) RETURNING id, a']);
});
