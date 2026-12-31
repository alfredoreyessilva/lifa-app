// El bot de WhatsApp, la bitácora del cron, los roles de una organización y qué se
// publica de un roster.
import { TODOS_LOS_ROLES } from '../../utils/orgRoles.js';
import { HOY_MX } from '../../utils/sqlDates.js';

export default async function botCronAndRoles(run) {
  // Historial de conversación del bot de WhatsApp (routes/bot.js). La tabla
  // faltaba: bot.js se escribió asumiéndola y nunca se creó aquí, así que en
  // cuanto llegara el primer mensaje real el SELECT habría tronado con
  // "relation bot_messages does not exist" — y como el webhook no alcanza a
  // responder 200, Meta reintenta el mismo mensaje una y otra vez. No se
  // había notado porque el bot todavía no está conectado (falta el número de
  // WhatsApp y la llave de Anthropic), así que este código nunca se ejecutó.
  //
  // `role` solo acepta los dos valores que la API de Claude entiende. Si
  // algún día se renombran, hay que cambiarlos aquí Y en bot.js: un CHECK
  // "mejorado" por su cuenta es exactamente lo que tiró los pagos del papá
  // en la fase A de la separación del padrón.
  //
  // Nota de privacidad: aquí quedan el teléfono y la conversación completa
  // de CLIENTES de la tienda — gente sin cuenta en la plataforma. No hay
  // borrado por antigüedad todavía, así que la tabla crece sin límite.
  await run(`
    CREATE TABLE IF NOT EXISTS bot_messages (
      id              SERIAL PRIMARY KEY,
      organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      wa_from         TEXT NOT NULL,
      role            TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content         TEXT NOT NULL,
      created_at      TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  // El índice es exactamente la consulta de los últimos 10 turnos de bot.js.
  await run(`
    CREATE INDEX IF NOT EXISTS idx_bot_messages_conversacion
      ON bot_messages(organization_id, wa_from, created_at DESC)
  `);

  // ── Bitácora de corridas del cron, y candado de las fases diarias ──
  //
  // `POST /api/notifications/trigger` hace dos trabajos con cadencias
  // incompatibles: los avisos de partido necesitan correr cada pocos minutos
  // (su ventana es de una hora) y la cobranza necesita correr una vez al
  // día. Como el cron es externo al repositorio y su frecuencia no se
  // conoce, hoy una de las dos mitades está mal servida y no se sabe cuál.
  //
  // Esta tabla resuelve la mitad diaria sin tocar nada afuera: la corrida
  // de cobranza RECLAMA el día insertando su fila, y quien no gane la
  // reclamación se salta esas fases. Que el cron llame cada 15 minutos o
  // una vez al día deja de importar.
  //
  // La garantía es de la BASE, no del código — mismo criterio que
  // idx_club_ledger_auto_cycle: dos llamadas simultáneas del cron no pueden
  // colarse las dos, porque la segunda choca contra el UNIQUE y su
  // ON CONFLICT DO NOTHING la deja sin fila que devolver. Con una
  // comprobación en JS habría ventana de carrera de verdad.
  //
  // `ran_on` es la fecha en México (HOY_MX), no CURRENT_DATE: con Neon en
  // UTC, el día se cortaría a las 18:00 hora local y la corrida de la tarde
  // contaría como del día siguiente.
  //
  // `finished_at` NULL con `started_at` viejo = corrida que se cayó a medias
  // (el proceso murió sin poder soltar su reclamación). La siguiente llamada
  // la retoma; sin eso, un reinicio a media corrida dejaría el día bloqueado
  // hasta la medianoche.
  await run(`
    CREATE TABLE IF NOT EXISTS cron_runs (
      id          SERIAL PRIMARY KEY,
      phase       TEXT NOT NULL,
      ran_on      DATE NOT NULL,
      started_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ,
      result      JSONB,
      UNIQUE (phase, ran_on)
    )
  `);

  // ── El latido del cron ──
  //
  // La tabla nació guardando solo la corrida DIARIA de cobranza (una fila
  // por día). Estas dos columnas le agregan el otro uso: contar CADA llamada
  // al endpoint, que es lo que contesta la pregunta abierta del README —
  // "nadie sabe cada cuánto corre el cron" — sin entrar al panel de nadie.
  //
  // Son dos formas de fila en la misma tabla, y el discriminante es `phase`:
  //
  //   phase='trigger'   una fila por día, `calls` se incrementa en cada
  //                     llamada y `last_call_at` es la más reciente.
  //                     `finished_at`/`result` no se usan.
  //   phase='cobranza'  una fila por día, la reclamación del bloque diario.
  //                     `calls` se queda en 0; lo que importa es
  //                     `started_at`/`finished_at`/`result`.
  //
  // Una fila por día y no una por llamada: con el cron cada 15 minutos serían
  // ~35 mil filas al año para responder algo que un contador contesta igual.
  await run(`ALTER TABLE cron_runs ADD COLUMN IF NOT EXISTS calls INTEGER NOT NULL DEFAULT 0`);
  await run(`ALTER TABLE cron_runs ADD COLUMN IF NOT EXISTS last_call_at TIMESTAMPTZ`);

  // ── El alta de un jugador se fecha en México, no en UTC ──
  //
  // `start_date` nació con DEFAULT CURRENT_DATE, que se evalúa en la zona
  // del servidor de Postgres — y Neon corre en UTC. Consecuencia: un alta
  // capturada después de las 18:00 hora de México nacía fechada al día
  // siguiente. Es el mismo desfase que se cerró en los dos libros de
  // cobranza el 2026-09-19 (ver utils/sqlDates.js); al roster le faltaban
  // estos tres lugares: los dos UPDATE de routes/players.js y este DEFAULT.
  //
  // Su CREATE TABLE NO se toca (regla 8: el esquema se agrega, no se
  // edita). Este ALTER corre en cada arranque y es idempotente, así que
  // deja igual a una base nueva y a la que ya existe.
  //
  // Las filas ya escritas se quedan como están: una fecha mal cortada del
  // pasado no se sabe distinguir de una buena, y aquí se resuelve al leer,
  // no se migra (regla 4).
  await run(`
    ALTER TABLE player_team_memberships
      ALTER COLUMN start_date SET DEFAULT ${HOY_MX}
  `);

  // ── Los roles de una organización dejan de ser tres ──
  //
  // El CHECK original aceptaba solo owner/admin/editor. El modelo decidido
  // el 2026-09-19 (README, "Roles y fronteras de información") suma tesorero,
  // editor de roster y coach, y le da a 'editor' un significado concreto: el
  // VISOR que toma marcadores en la cancha.
  //
  // Su CREATE TABLE NO se toca (regla 8). Y no migra ni una fila:
  // el CHECK nuevo es un SUPERCONJUNTO del viejo, así que todo lo ya escrito
  // lo cumple — al 2026-09-19 solo había filas 'owner' y 'admin'.
  //
  // La lista sale de utils/orgRoles.js y no se escribe a mano aquí: es un
  // valor que viaja por la API, y la regla 6 dice que se cambia en los tres
  // lados o en ninguno. Importándola, no hay forma de que la base acepte un
  // rol que el código no conoce, ni al revés.
  //
  // Qué roles valen para cada TIPO de organización no cabe en este CHECK —el
  // tipo vive en `organizations`, otra tabla— y por eso se valida al invitar.
  await run(`ALTER TABLE organization_members DROP CONSTRAINT IF EXISTS organization_members_role_check`);
  await run(`
    ALTER TABLE organization_members
      ADD CONSTRAINT organization_members_role_check
      CHECK (role IN (${TODOS_LOS_ROLES.map((r) => `'${r}'`).join(', ')}))
  `);

  // ─────────────────────────────────────────────────────────────────────────
  // Paso 4 del modelo de roles (README, "Roles y fronteras de información"):
  // la invitación dice con qué rol entra quien la reclame.
  //
  // Hasta aquí no lo decía. `routes/invites.js` escribía 'admin' a secas en
  // las de organización, y las de equipo no daban de alta a nadie — solo
  // llenaban `teams.owner_user_id`. El rol se elige al GENERAR el link y no
  // al reclamarlo, porque quien invita es quien sabe a qué viene la persona;
  // quien lo reclama solo prueba que el link llegó a sus manos.
  //
  // Nace NULL y lo ya escrito se queda NULL (regla 8: el esquema se agrega,
  // no se edita). El claim lee una invitación sin rol con el default que
  // tenía antes —'admin' las de organización, 'owner' las de equipo—, así
  // que un link repartido ayer vale exactamente lo mismo después de
  // desplegar esto. Por eso no lleva backfill: no hay nada que reparar.
  //
  // Mismo criterio que el CHECK de arriba: la lista sale de utils/orgRoles.js
  // y no se escribe a mano (regla 6). Qué roles valen para CADA TIPO de
  // organización sigue sin caber en un CHECK —el tipo vive en otra tabla— y
  // se valida al invitar, en routes/invites.js.
  await run(`ALTER TABLE invites ADD COLUMN IF NOT EXISTS role TEXT`);
  await run(`ALTER TABLE invites DROP CONSTRAINT IF EXISTS invites_role_check`);
  await run(`
    ALTER TABLE invites
      ADD CONSTRAINT invites_role_check
      CHECK (role IS NULL OR role IN (${TODOS_LOS_ROLES.map((r) => `'${r}'`).join(', ')}))
  `);

  // ─────────────────────────────────────────────────────────────────────────
  // Roster público: la liga decide al crear la categoría (README, "Roster
  // público y pase de lista", 2026-09-20).
  //
  // Las dos nacen APAGADAS, y ese default es la decisión de verdad: es lo que
  // va a quedar en la mayoría de las categorías, y es la única respuesta que
  // no lastima a nadie si la pregunta se contesta a las prisas. Publicar el
  // nombre, el número y la cara de un menor en una página abierta no le
  // aporta nada a la competencia.
  //
  //   roster_public   si el roster de esa categoría sale en público
  //   roster_photos   si además puede salir la foto
  //
  // NOT NULL con default: una categoría que ya existía queda en FALSE, que es
  // exactamente lo que hoy hace el sistema (no publica ningún roster), así que
  // esto no cambia nada de lo ya escrito.
  await run(`ALTER TABLE categories ADD COLUMN IF NOT EXISTS roster_public BOOLEAN NOT NULL DEFAULT FALSE`);
  await run(`ALTER TABLE categories ADD COLUMN IF NOT EXISTS roster_photos BOOLEAN NOT NULL DEFAULT FALSE`);

  // El veto del equipo sobre las caras de sus jugadores. La categoría fija el
  // techo; esto solo puede BAJARLO — no existe la operación contraria, y por
  // eso la foto se publica únicamente si las dos están de acuerdo:
  //
  //     categories.roster_photos AND COALESCE(branch_teams.show_photos, TRUE)
  //
  // Nullable a propósito: NULL significa "sigue a la categoría", así que un
  // equipo que nunca tocó nada no bloquea a su liga, y un FALSE explícito es
  // una decisión que alguien tomó. Son tres estados y no dos, y por eso no
  // lleva NOT NULL DEFAULT.
  //
  // Va en `branch_teams` porque es exactamente una fila por rama + equipo:
  // el consentimiento de las familias es de ESE roster, no del equipo para
  // siempre ni de la categoría entera.
  await run(`ALTER TABLE branch_teams ADD COLUMN IF NOT EXISTS show_photos BOOLEAN`);
}
