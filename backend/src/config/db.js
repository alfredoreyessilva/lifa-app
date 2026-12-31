import pg from 'pg';
import { prepararSobre, enTransaccion } from './consultas.js';
import ESQUEMA from './schema/index.js';
import { decidirCandadoProduccion, hoyEnMexico } from '../utils/prodGuard.js';
import { anotarFalla } from '../utils/fallasDeArranque.js';

const { Pool } = pg;

// ── Candado contra escribir en producción desde local ──
//
// La regla 1 de CLAUDE.md —"nunca probar contra producción"— era hasta hoy
// solo texto. La DATABASE_URL local apunta a la base real, así que cualquier
// clic en localhost:5173 escribe filas de verdad y nada lo impide. Esto la
// convierte en mecanismo.
//
// Solo actúa con EVIDENCIA POSITIVA de que el arranque es local:
// `npm_lifecycle_event === 'dev'` (o sea, `npm run dev`) o NODE_ENV=development
// puesta a mano. Nunca por AUSENCIA de NODE_ENV, y la diferencia importa:
// Render corre `npm start` y en el repositorio no hay render.yaml que
// garantice que define NODE_ENV. Un candado que se dispara "cuando no dice
// production" tumbaría el servicio real el día que Render cambie ese default.
// El costo de equivocarse no es simétrico: de un lado se pierde una sesión
// local, del otro se cae la API.
//
// La señal es de npm y NO de node a propósito. La lectura obvia sería
// `process.execArgv.includes('--watch')`, y está MAL: el modo watch de Node
// relanza el programa en un proceso HIJO, y el hijo ve `execArgv` vacío.
// Se probó, no se supuso. (El hijo sí hereda `WATCH_REPORT_DEPENDENCIES=1`,
// pero eso es interno de Node y no hay promesa de que siga existiendo.)
// `npm_lifecycle_event` en cambio es npm quien la pone, vale 'dev' o 'start'
// según el script, y sobrevive al hijo de watch.
//
// El host de producción NO está escrito aquí: el repositorio es PÚBLICO. Sale
// de PROD_DATABASE_HOST, que vive en el .env, que sí está en .gitignore. Sin
// esa variable el candado no puede hacer nada — y entonces lo dice en voz
// alta en lugar de callarse, que es la otra forma de fallar.
//
// La salida de emergencia es ALLOW_PROD_DB con la FECHA DE HOY en México
// (ALLOW_PROD_DB=2026-09-19), no un "1". Un "1" olvidado en el .env deja el
// candado muerto para siempre y nadie se entera; una fecha deja de servir
// mañana sola. Misma idea que el resto del proyecto: que la garantía sea un
// dato, no la memoria de alguien.
//
// Lo que NO cubre, dicho de frente: `npm start` en local y los scripts de
// backend/scripts/ (que usan `pg` directo por la regla 3 y simulan por
// default). Cubre el accidente real, que es `npm run dev`.

// La decisión vive en utils/prodGuard.js, que es puro y sí lo prueba el CI.
// Aquí queda solo el efecto: avisar o negarse a arrancar.
function revisarQueNoSeaProduccion(databaseUrl) {
  const hoyMx = hoyEnMexico();
  const decision = decidirCandadoProduccion({
    databaseUrl,
    npmLifecycleEvent: process.env.npm_lifecycle_event,
    nodeEnv: process.env.NODE_ENV,
    prodHost: process.env.PROD_DATABASE_HOST,
    allowProdDb: process.env.ALLOW_PROD_DB,
    hoyMx,
  });

  if (decision.accion === 'pasar') return;

  if (decision.accion === 'avisar') {
    console.warn(decision.autorizado
      ? `[db] PRODUCCIÓN (${decision.host}) desde un arranque local, autorizado con ALLOW_PROD_DB=${hoyMx}. ` +
        'Todo lo que escribas es real.'
      : `[db] Arranque local sin PROD_DATABASE_HOST: no hay candado. Conectando a ${decision.host || '(host ilegible)'}. ` +
        'Si esa es la base real, todo lo que hagas desde localhost se escribe de verdad. ' +
        'Define PROD_DATABASE_HOST en backend/.env para que esto deje de ser un aviso y sea un candado.');
    return;
  }

  throw new Error(
    `Este arranque es local y DATABASE_URL apunta a PRODUCCIÓN (${decision.host}).\n` +
    '\n' +
    'Para cualquier prueba que escriba, crea una rama en Neon (Branches → New\n' +
    'branch, copia instantánea) y apunta DATABASE_URL ahí. Es la regla 1 de\n' +
    'CLAUDE.md y lo que exige backend/tests/README.md para las suites e2e.\n' +
    '\n' +
    'Si de verdad tienes que tocar producción desde local, pásalo en la línea de\n' +
    'comandos para esta corrida (no lo escribas en el .env, ahí se olvida\n' +
    `encendido):  $env:ALLOW_PROD_DB="${hoyMx}"; npm run dev`
  );
}

let pool;
function getPool() {
  if (!pool) {
    if (!process.env.DATABASE_URL) {
      throw new Error(
        'Falta la variable de entorno DATABASE_URL. Define la cadena de conexión de Postgres (Neon) antes de iniciar el servidor.'
      );
    }
    // Se revisa aquí y no al importar el módulo: en ESM los imports se
    // evalúan ANTES del cuerpo de server.js, o sea antes de dotenv.config(),
    // y ahí process.env todavía no tiene lo del .env. getPool() corre cuando
    // initSchema() pide la primera conexión, que ya es después.
    revisarQueNoSeaProduccion(process.env.DATABASE_URL);

    // Tamaño y tiempos del pool explícitos, no los de fábrica de `pg`:
    //  - `max`: Render (plan gratuito) corre una sola instancia, así que 10
    //    conexiones alcanzan de sobra y quedan muy por debajo del límite de
    //    Neon. Si algún día hay varias instancias, bajar este número o usar
    //    el endpoint con pooler de Neon — configurable con PG_POOL_MAX para
    //    no tener que tocar el código.
    //  - `connectionTimeoutMillis`: el default de `pg` es 0 = esperar para
    //    siempre. Con Neon durmiéndose tras inactividad, eso deja peticiones
    //    colgadas sin respuesta; mejor fallar en 10s con un error claro.
    //  - `idleTimeoutMillis`: cerramos nosotros las conexiones ociosas antes
    //    de que Neon las corte de su lado.
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      // No es decorativo, pero tampoco manda: cuando DATABASE_URL trae
      // ?sslmode=..., `pg` parsea la cadena y PISA este objeto
      // (Object.assign en connection-parameters.js), así que el valor real
      // sale de la URL. Solo se usa si la cadena viene SIN sslmode — y ahí
      // `true` es lo que evita conectar sin validar el certificado.
      //
      // Decía `false`, que pedía justo lo contrario. No tenía efecto porque
      // sslmode=require se traduce hoy a verify-full, pero en pg v9 ese mismo
      // `require` pasa a significar "cifra y no valides" (semántica libpq):
      // la validación se habría apagado sola en un `npm update`, sin que
      // cambiara una línea. Por eso la URL dice verify-full y esto dice true.
      ssl: { rejectUnauthorized: true },
      max: Number(process.env.PG_POOL_MAX) || 10,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
    });

    // Sin este manejador, un error en una conexión *ociosa* (típico cuando
    // Neon duerme y corta del otro lado) se emite como evento 'error' sin
    // escucha en el Pool, y eso tira el proceso entero de Node. Con esto solo
    // se descarta esa conexión: el pool abre otra en la siguiente consulta.
    pool.on('error', (err) => {
      console.error('[db] Error en conexión ociosa del pool:', err.message);
    });
  }
  return pool;
}

// La traducción de `?` a `$n` y el envoltorio .get()/.all()/.run() viven en
// consultas.js, que no abre conexiones; aquí solo se les da el pool.
const prepare = prepararSobre((texto, params) => getPool().query(texto, params));

async function exec(sql) {
  await getPool().query(sql);
}

// `await db.transaction(async (tx) => { await tx.prepare('…').run(…); … })`:
// todo lo que vaya por `tx.prepare` se guarda junto o no se guarda nada. Las
// reglas de uso están en consultas.js, junto a enTransaccion().
async function transaction(trabajo) {
  const client = await getPool().connect();
  return enTransaccion(client, trabajo);
}

const db = { prepare, exec, transaction };

// Corre los pasos del esquema uno tras otro, DENTRO de Postgres, y regresa solo los que
// fallaron. Existe para no hacer un viaje por paso: son 300, y en Render tardaban 18.8 s
// que casi todos eran espera de ida y vuelta (PD-03, README, "Los 300 pasos, en un viaje").
//
// Cada paso va en su propio bloque con EXCEPTION, que es un SAVEPOINT: el que falla se
// deshace solo y los demás siguen. Sin eso, en Postgres UNA instrucción fallida echa a
// perder la transacción entera. Un error de sintaxis también es de su paso y de nadie
// más, porque EXECUTE revisa cada texto hasta que le toca.
//
// `n := i` no sobra: la variable de un FOR es del FOR y tapa a la que se devuelve, así
// que usar `n` ahí regresaría NULL y no se sabría qué paso falló.
//
// Es temporal (`pg_temp`) y se borra antes del COMMIT: del otro lado hay un pooler que
// reusa la sesión, y el siguiente arranque la encontraría ya creada.
const CORRER_PASOS = `
  CREATE FUNCTION pg_temp.correr_pasos(pasos text[])
  RETURNS TABLE (n int, codigo text, motivo text)
  LANGUAGE plpgsql AS $f$
  BEGIN
    FOR i IN 1 .. array_length(pasos, 1) LOOP
      BEGIN
        EXECUTE pasos[i];
      EXCEPTION WHEN OTHERS THEN
        n := i;
        codigo := SQLSTATE;
        motivo := SQLERRM;
        RETURN NEXT;
      END;
    END LOOP;
  END $f$`;

// Devuelve cómo le fue: `{ pasos, ms, fallas, guardado }`. Que un paso falle no
// detiene el arranque; server.js se lo pasa a config/avisoDeArranque.js para que
// llegue un correo.
export async function initSchema() {
  // Candado a nivel de base de datos (no necesita Redis ni nada externo):
  // si corren dos instancias del servidor a la vez (Render escalando por
  // tráfico, o un redeploy donde la vieja y la nueva coinciden un instante),
  // la segunda se ESPERA aquí hasta que la primera termine, en vez de correr
  // las migraciones ambas al mismo tiempo. Es "advisory" porque no bloquea
  // ninguna tabla real, solo es una bandera que todas las instancias respetan.
  //
  // ── Por qué de TRANSACCIÓN y no de sesión ──
  //
  // La primera versión usaba pg_advisory_lock(), que vive en la SESIÓN. Eso es
  // incompatible con el endpoint que usamos de Neon: la cadena de conexión
  // apunta al **pooler** (PgBouncer en modo transacción), donde "sesión" no
  // significa una conexión propia — el pooler reparte conexiones de servidor
  // entre clientes al terminar cada transacción. Resultado real, visto en la
  // base: el lock quedó tomado en una conexión que después volvió al pool y
  // siguió atendiendo consultas normales de la app, ociosa y con el candado
  // puesto. La siguiente migración se habría quedado esperando **para
  // siempre**, y con ella el arranque del servidor.
  //
  // pg_advisory_xact_lock() se suelta solo al terminar la transacción, pase lo
  // que pase — commit, rollback, o que se caiga el proceso. No hay forma de
  // filtrarlo, y el pooler mantiene la misma conexión de servidor durante toda
  // la transacción, que es justo lo que este candado necesita.
  const MIGRATION_LOCK_KEY = 727272; // número arbitrario, solo debe ser el mismo en todas las instancias

  // Aquí todavía no se corre nada: run() solo junta los pasos, en orden, y viajan juntos
  // más abajo. Por eso un paso no puede preguntarle algo a la base para decidir el que
  // sigue: esa decisión va dentro de su SQL.
  //
  // Un paso que falla en TODOS los arranques y no importa lo dice con `seEspera` y su
  // código de Postgres; con cualquier otro código, ese mismo paso sí se anota.
  const pasos = [];
  const run = async (sql, { seEspera } = {}) => { pasos.push({ sql, seEspera }); };
  for (const tramo of ESQUEMA) await tramo(run);

  const client = await getPool().connect();
  const inicio = Date.now();

  try {
    await client.query('BEGIN');

    // Si otra instancia está migrando, aquí se espera. El tope evita que un
    // candado atorado cuelgue el arranque en silencio: prefiere fallar con un
    // error que se vea en los logs a quedarse esperando sin decir nada.
    await client.query("SET LOCAL lock_timeout = '60s'");
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);

    await client.query(CORRER_PASOS);
    const { rows } = await client.query(
      'SELECT n, codigo, motivo FROM pg_temp.correr_pasos($1)', [pasos.map((p) => p.sql)],
    );
    await client.query('DROP FUNCTION pg_temp.correr_pasos(text[])');

    const fallas = rows.map(({ n, codigo, motivo }) => {
      const { sql, seEspera } = pasos[n - 1];
      return anotarFalla(sql, { code: codigo, message: motivo }, seEspera);
    }).filter(Boolean);

    // Si la transacción se hubiera perdido a pesar de todo, Postgres contesta
    // ROLLBACK a este COMMIT y no lanza ningún error: sin mirar la respuesta,
    // parecería que todo se guardó.
    const { command } = await client.query('COMMIT');
    const guardado = command === 'COMMIT';
    const ms = Date.now() - inicio;

    for (const f of fallas.slice(0, 10)) console.error(`[db] Falló un paso del arranque: ${f.paso} — ${f.motivo}`);
    if (guardado) console.log(`[db] Esquema al día: ${pasos.length} pasos en ${(ms / 1000).toFixed(1)} s, ${fallas.length} con falla.`);
    else console.error(`[db] NINGUNO de los ${pasos.length} pasos del arranque se guardó: la transacción se deshizo.`);

    return { pasos: pasos.length, ms, fallas, guardado };
  } catch (err) {
    // El ROLLBACK suelta el candado por sí solo (es de transacción). Se
    // registra el error en vez de tragárselo: una migración que no se aplicó
    // tiene que verse en los logs del arranque.
    await client.query('ROLLBACK').catch(() => {});
    console.error('[db] Falló la migración del esquema:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

export default db;
