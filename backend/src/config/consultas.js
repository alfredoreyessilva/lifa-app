// Cómo habla la app con Postgres: la traducción de `?` a `$n`, el envoltorio
// `.get()` / `.all()` / `.run()` y la transacción de verdad.
//
// Vive aparte de db.js porque no importa `pg` ni abre conexiones: recibe una
// función que consulta, o un cliente ya tomado del pool. Así se prueba en el
// CI con un cliente de mentira (tests/unit/transaccion.test.mjs), y db.js se
// queda con el pool y el arranque del esquema.

export function toPgPlaceholders(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

// `consultar(texto, params)` es `pool.query` para `db.prepare` y
// `client.query` para `tx.prepare`: las dos devuelven `{ rows, rowCount }`.
export function prepararSobre(consultar) {
  return function prepare(sql) {
    const pgSql = toPgPlaceholders(sql);
    return {
      async get(...params) {
        const { rows } = await consultar(pgSql, params);
        return rows[0] || undefined;
      },
      async all(...params) {
        const { rows } = await consultar(pgSql, params);
        return rows;
      },
      async run(...params) {
        let finalSql = pgSql;
        const isInsert = /^\s*INSERT/i.test(pgSql);
        if (isInsert && !/RETURNING/i.test(pgSql)) {
          finalSql = `${pgSql} RETURNING id`;
        }
        const result = await consultar(finalSql, params);
        return {
          lastInsertRowid: result.rows[0]?.id,
          changes: result.rowCount,
        };
      },
    };
  };
}

export const TRANSACCION_TERMINADA =
  'Esta transacción ya terminó: una consulta de tx.prepare llegó tarde (¿falta un await?).';

// Una transacción real: todo lo que pase por `tx.prepare` se guarda junto o no
// se guarda nada (PD-15).
//
// Por qué hace falta y no basta `db.prepare`: cada `db.prepare` toma del pool
// la conexión que esté libre, así que dos escrituras seguidas pueden ir por
// conexiones distintas, y un BEGIN mandado por una no protege a la otra. Aquí
// TODO va por el mismo cliente, de BEGIN a COMMIT. El pooler de Neon (PgBouncer
// en modo transacción) sí respeta eso: le deja a ese cliente la misma conexión
// del servidor mientras dura la transacción. Es lo mismo que hace initSchema()
// en cada arranque desde septiembre.
//
// Las reglas para quien la use:
//  - Adentro, solo `tx.prepare`. Una consulta con `db.prepare` dentro del
//    callback va por otra conexión: no ve lo que la transacción no ha
//    guardado, no se deshace con ella, y si toca una fila que la transacción
//    ya bloqueó se queda esperando a una transacción que la espera a ella.
//  - Adentro, nada que no sea la base: ni un fetch ni subir una imagen. La
//    conexión queda apartada del pool mientras dure, y son 10.
//  - Lo que se valida, se valida ANTES de abrirla. Un 400 a media transacción
//    funciona (se lanza y se deshace), pero no tiene por qué ocupar conexión.
//
// Si el callback lanza, se deshace y el error sigue su camino: la ruta lo deja
// llegar a asyncHandler como cualquier otro. Si el ROLLBACK mismo falla, la
// conexión no se devuelve al pool, se descarta: puede haber quedado a media
// transacción, y la siguiente consulta que la tomara heredaría eso.
export async function enTransaccion(client, trabajo) {
  let abierta = true;
  const consultar = (texto, params) => {
    if (!abierta) return Promise.reject(new Error(TRANSACCION_TERMINADA));
    return client.query(texto, params);
  };
  const tx = { prepare: prepararSobre(consultar) };

  let descartar;
  try {
    await client.query('BEGIN');
    const resultado = await trabajo(tx);
    await client.query('COMMIT');
    return resultado;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (errDelRollback) {
      descartar = errDelRollback;
    }
    throw err;
  } finally {
    abierta = false;
    client.release(descartar);
  }
}
