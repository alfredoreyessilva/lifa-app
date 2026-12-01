// Le manda un mensaje de CFBAMX a UNA persona: le llega a su "Mis
// notificaciones" y a nadie más (README, "Un mensaje de CFBAMX a una persona").
// Nada lo manda solo: cada mensaje es distinto —el primero fue el premio de
// quien ganó el ranking de predicciones de ONEFA 2026— y lo escribe quien lo
// manda.
//
// El texto NO va en el repositorio, que es público: lleva datos de contacto. Va
// en un .json fuera del repo (reglas en src/utils/mensajeDeCfbamx.js):
//
//   {
//     "clave":  "premio-ranking-2026",    una por mensaje
//     "icono":  "🏆",                      opcional; sin él, el del tipo (📣)
//     "titulo": "…",                       un renglón
//     "cuerpo": "…",                       los saltos de línea (\n) se respetan
//     "boton":  { "texto": "Escribir por WhatsApp →", "url": "https://wa.me/52…" }
//   }                                      el botón es opcional
//
// SIMULA POR DEFECTO: dice a quién le llega, cómo se ve y si ya se le mandó.
// Desde la carpeta `backend/`:
//
//   node scripts/mandar-mensaje.mjs <mensaje.json> --para <id>                    simula
//   node scripts/mandar-mensaje.mjs <mensaje.json> --para <id> --apply            lo manda
//   node scripts/mandar-mensaje.mjs <mensaje.json> --para <id> --quitar           simula quitarlo
//   node scripts/mandar-mensaje.mjs <mensaje.json> --para <id> --quitar --apply   lo quita
//
// La cuenta va en --para y no en el .json: así el mismo texto le llega primero a
// quien lo escribe, que lo revisa en su celular, y después a quien es.
//
// La misma clave a la misma persona es el mismo mensaje: mandarlo otra vez
// corrige el texto y conserva su fecha (no vuelve a salir como nuevo), en vez de
// mandar otro.
//
// Va contra la base de DATABASE_URL: la del .env (la rama `desarrollo-local`), o
// la que se pase en la línea del comando. No escribe nada si esa base todavía no
// acepta mensajes a una persona, que es lo que pasa mientras no arranque ahí el
// backend con la migración del 2026-12-01.

import fs from 'node:fs';
import dotenv from 'dotenv';
import pg from 'pg';
import { claveValida, validarMensaje } from '../src/utils/mensajeDeCfbamx.js';

dotenv.config();

const args = process.argv.slice(2);
const APLICAR = args.includes('--apply');
const QUITAR = args.includes('--quitar');
const iPara = args.indexOf('--para');
const PARA = iPara >= 0 ? Number(args[iPara + 1]) : NaN;
const ARCHIVO = args.find((a, i) => !a.startsWith('--') && (iPara < 0 || i !== iPara + 1));

function salir(motivo) {
  console.error(`\n${motivo}\n`);
  process.exit(1);
}

if (!ARCHIVO || !Number.isInteger(PARA) || PARA <= 0) {
  salir('Uso: node scripts/mandar-mensaje.mjs <mensaje.json> --para <id de la cuenta> [--quitar] [--apply]');
}
if (!process.env.DATABASE_URL) salir('Falta DATABASE_URL (revisa tu .env o pásala en la línea del comando).');

let entrada;
try {
  entrada = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8').replace(/^﻿/, ''));
} catch (err) {
  salir(`No se pudo leer ${ARCHIVO}: ${err.message}`);
}

// Para quitar basta la clave; para mandar, el mensaje entero.
const { errores, mensaje } = validarMensaje(entrada);
const clave = typeof entrada?.clave === 'string' ? entrada.clave.trim() : '';
if (QUITAR ? !claveValida(clave) : errores.length > 0) {
  salir(['El mensaje no se puede mandar:', ...(QUITAR ? ['La clave no es válida.'] : errores).map((e) => `  - ${e}`)].join('\n'));
}

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  // `true` a propósito, y solo aplica si DATABASE_URL viene sin sslmode: si la
  // trae, la cadena pisa esto. Ver el comentario en config/db.js.
  ssl: { rejectUnauthorized: true },
  max: 1,
});
const client = await pool.connect();

try {
  console.log(`Base: ${new URL(process.env.DATABASE_URL).hostname.split('.')[0]}`);

  // ¿Esta base ya acepta un mensaje a una persona? Sin la migración, el INSERT
  // tronaría con el CHECK; mejor decirlo antes y no escribir nada.
  const { rows: [check] } = await client.query(`
    SELECT pg_get_constraintdef(oid) AS def
    FROM pg_constraint
    WHERE conname = 'notifications_recipient_type_check'
  `);
  if (!check || !check.def.includes("'user'")) {
    salir('Esta base todavía no acepta mensajes a una persona: falta que arranque aquí el backend con la migración del 2026-12-01. No se escribió nada.');
  }

  // `created_at` de `users` y de `notifications` es TIMESTAMP sin zona, guardado
  // en UTC: se convierte antes de salir, como en routes/notifications.js. Sin
  // eso, `pg` lo lee en la zona de esta máquina y la fecha sale corrida (en
  // Cancún, cinco horas).
  const { rows: [cuenta] } = await client.query(`
    SELECT u.id, u.name, u.role, u.created_at AT TIME ZONE 'UTC' AS created_at,
           (SELECT COUNT(*)::int FROM predictions p WHERE p.user_id = u.id) AS predicciones
    FROM users u
    WHERE u.id = $1
  `, [PARA]);
  if (!cuenta) salir(`No existe la cuenta ${PARA}. No se escribió nada.`);

  const { rows: previos } = await client.query(`
    SELECT id, title, created_at AT TIME ZONE 'UTC' AS created_at
    FROM notifications
    WHERE recipient_type = 'user' AND recipient_id = $1
      AND type = 'platform_message' AND data->>'clave' = $2
    ORDER BY id
  `, [cuenta.id, clave]);
  const previo = previos[0] ?? null;

  const alta = new Date(cuenta.created_at).toISOString().slice(0, 10);
  console.log(`Para: cuenta ${cuenta.id} · ${cuenta.name}${cuenta.role === 'admin' ? ' (admin)' : ''} · alta ${alta} · ${cuenta.predicciones} predicciones`);
  console.log(`Clave: ${clave}`);
  console.log(previo
    ? `Ya se le mandó: aviso ${previo.id}, el ${new Date(previo.created_at).toISOString().slice(0, 16).replace('T', ' ')} UTC.`
    : 'Todavía no se le ha mandado.');

  if (QUITAR) {
    if (!previo) {
      console.log('\nNo hay nada que quitar.');
    } else if (!APLICAR) {
      console.log(`\nSIMULACIÓN: se quitaría el aviso ${previo.id}. Para quitarlo, repite con --apply.`);
    } else {
      const { rowCount } = await client.query(`
        DELETE FROM notifications
        WHERE recipient_type = 'user' AND recipient_id = $1
          AND type = 'platform_message' AND data->>'clave' = $2
      `, [cuenta.id, clave]);
      console.log(`\nListo: se quitó (${rowCount} ${rowCount === 1 ? 'fila' : 'filas'}).`);
    }
  } else {
    // Así se ve en la bandeja (components/NotificationCard.jsx).
    const { titulo, cuerpo, data } = mensaje;
    console.log('\n─── Así le llega ───────────────────────────────────────────');
    console.log(`${data.icon ?? '📣'}  PARA TI · De: CFBAMX`);
    console.log(`\n${titulo}\n`);
    console.log(cuerpo);
    if (data.url) console.log(`\n[ ${data.cta} ]  →  ${data.url}`);
    console.log('────────────────────────────────────────────────────────────');

    if (!APLICAR) {
      console.log(`\nSIMULACIÓN: no se escribió nada. Para ${previo ? 'corregirlo' : 'mandarlo'}, repite con --apply.`);
    } else if (previo) {
      await client.query(`
        UPDATE notifications SET title = $2, body = $3, data = $4
        WHERE id = $1
      `, [previo.id, titulo, cuerpo, JSON.stringify(data)]);
      console.log(`\nListo: se corrigió el aviso ${previo.id}, con su fecha de antes.`);
    } else {
      const { rows: [nuevo] } = await client.query(`
        INSERT INTO notifications (recipient_type, recipient_id, type, title, body, data)
        VALUES ('user', $1, 'platform_message', $2, $3, $4)
        RETURNING id
      `, [cuenta.id, titulo, cuerpo, JSON.stringify(data)]);
      console.log(`\nListo: aviso ${nuevo.id}. Le llega la próxima vez que abra la app.`);
    }
  }
} finally {
  client.release();
  await pool.end();
}
