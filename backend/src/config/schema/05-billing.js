// Los dos libros de dinero (liga → equipos y club → jugadores), el padrón del club,
// la mensualidad automática y los equipos independientes.

export default async function billing(run) {
  // ─────────────────────────────────────────────────────────────────────────
  // Cobranza liga → equipos ("estado de cuenta"). Libro append-only por
  // (liga, equipo): la liga registra cargos (renta de campo, arbitraje,
  // transmisión, inscripción, multas…) y los pagos que recibe. El saldo NO
  // se guarda: se calcula sumando movimientos (ver routes/billing.js).
  //
  // Reglas del libro:
  //  - Un movimiento no se edita ni se borra nunca.
  //  - Un cargo/pago mal hecho se "cancela": se marca status='void' (solo
  //    para que deje de disparar recordatorios) y se inserta una fila
  //    'adjustment' que revierte el monto (direction 'credit'/'debit').
  //  - 'batch_id' agrupa los cargos creados en un mismo alta en bloque, para
  //    poder repetirlos la jornada siguiente con un clic.
  // ─────────────────────────────────────────────────────────────────────────
  await run(`
    CREATE TABLE IF NOT EXISTS team_ledger_entries (
      id SERIAL PRIMARY KEY,
      league_id  INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
      team_id    INTEGER NOT NULL REFERENCES teams(id)   ON DELETE CASCADE,
      kind       TEXT NOT NULL CHECK (kind IN ('charge', 'payment', 'adjustment')),
      category   TEXT,
      concept    TEXT NOT NULL,
      amount     NUMERIC(12,2) NOT NULL CHECK (amount > 0),
      currency   TEXT NOT NULL DEFAULT 'MXN',
      due_date   DATE,
      week_label TEXT,
      status     TEXT NOT NULL DEFAULT 'open',
      direction  TEXT CHECK (direction IN ('credit', 'debit')),
      payment_method TEXT,
      reference  TEXT,
      proof_url  TEXT,
      note       TEXT,
      batch_id   TEXT,
      reverses_entry_id  INTEGER REFERENCES team_ledger_entries(id) ON DELETE SET NULL,
      created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_side    TEXT NOT NULL DEFAULT 'league' CHECK (created_by_side IN ('league', 'team')),
      voided_by_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
      voided_at  TIMESTAMP,
      reminded_due_soon        BOOLEAN NOT NULL DEFAULT FALSE,
      overdue_reminder_count   INTEGER NOT NULL DEFAULT 0,
      last_overdue_reminder_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_ledger_team   ON team_ledger_entries(team_id, created_at)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_ledger_league ON team_ledger_entries(league_id, status)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_ledger_batch  ON team_ledger_entries(batch_id)`);
  await run(`
    CREATE INDEX IF NOT EXISTS idx_ledger_due
    ON team_ledger_entries(due_date)
    WHERE kind = 'charge' AND status = 'open'
  `);

  // Interruptor por liga para los recordatorios automáticos de cobranza
  // (cargo por vencer / vencido). Nace apagado: la liga lo prende cuando ya
  // cargó a sus equipos y quiere que la plataforma les recuerde sola.
  await run(`ALTER TABLE leagues ADD COLUMN IF NOT EXISTS billing_reminders_enabled BOOLEAN NOT NULL DEFAULT FALSE`);

  // Equipos independientes: un equipo ya no depende de pertenecer a una
  // liga para existir en la plataforma (ej. equipos que buscan
  // representación de medios/proveedores sin afiliarse a ninguna liga
  // todavía). league_id se queda como está para todo equipo que ya tenga
  // una liga de origen — solo se vuelve opcional para los que se registren
  // sin una (ver POST /manage/teams). El CREATE TABLE de 01-base.js ya no
  // exige NOT NULL para bases nuevas; este ALTER es para las que ya
  // existían con la restricción vieja.
  await run(`ALTER TABLE teams ALTER COLUMN league_id DROP NOT NULL`);

  // "¿Aparece en el home?" es decisión propia del equipo, sin aprobación de
  // nadie de por medio — mismo criterio que products.show_on_platform, no el
  // de leagues.is_public/publish_requested (esos sí pasan por un admin). A uno
  // que juega en una liga publicada este campo no le afecta: sale por ella
  // (equipoEnElHomeSql, en utils/leagueInvites.js). Nace en FALSO: un equipo
  // nuevo no aparece en el home hasta que su representante lo pida
  // expresamente desde su panel — no se le limita ninguna otra función de la
  // plataforma por seguir así.
  await run(`ALTER TABLE teams ADD COLUMN IF NOT EXISTS show_on_platform BOOLEAN NOT NULL DEFAULT FALSE`);
  await run(`CREATE INDEX IF NOT EXISTS idx_teams_show_on_platform ON teams(show_on_platform) WHERE league_id IS NULL`);

  // Invitaciones de tipo 'org_admin': a diferencia de 'team' (que
  // REEMPLAZA al representante en teams.owner_user_id), esta agrega a
  // quien la reclama como un miembro más de organization_members — así
  // una liga o equipo puede tener varios administradores con acceso
  // simultáneo, no solo un dueño único. organization_id apunta a la
  // organización (de la liga o del equipo, ambas ya tienen una) que se
  // está invitando a administrar.
  await run(`ALTER TABLE invites ADD COLUMN IF NOT EXISTS organization_id INTEGER REFERENCES organizations(id) ON DELETE CASCADE`);
  await run(`CREATE INDEX IF NOT EXISTS idx_invites_organization ON invites(organization_id)`);

  // ─────────────────────────────────────────────────────────────────────────
  // Aquí vivían `player_ledger_entries` y `team_player_accounts`: la primera
  // versión de la cobranza equipo → jugador, cuando el cliente del club era
  // una fila en `players`. Las reemplazaron `club_members` y
  // `club_ledger_entries` más abajo — ver "SEPARACIÓN DE FONDO".
  //
  // Sus CREATE se quitaron de aquí a propósito: mientras estuvieran, cada
  // arranque del servidor volvía a crear las tablas vacías después de
  // borrarlas, y nunca se acababa de limpiar. Una base nueva ya no las tiene.
  //
  // En una base que YA las tenga siguen ahí, con sus datos, hasta que alguien
  // corra scripts/cleanup-legacy-club-padron.mjs — que simula por defecto y
  // avisa si encuentra movimientos que no sean de prueba. No se dropean desde
  // aquí porque una tabla de dinero no se borra como efecto secundario de
  // reiniciar un servidor.
  // ─────────────────────────────────────────────────────────────────────────

  // Interruptor por equipo para los recordatorios automáticos de cuotas,
  // equivalente a leagues.billing_reminders_enabled. Nace apagado: el club
  // lo prende cuando ya cargó sus cuotas y quiere que la plataforma le
  // avise sola de los vencidos.
  await run(`ALTER TABLE teams ADD COLUMN IF NOT EXISTS player_billing_reminders_enabled BOOLEAN NOT NULL DEFAULT FALSE`);

  // Color de marca del club, para que su panel de trabajo se sienta suyo y
  // no una pantalla genérica. Nullable: en NULL el panel usa el amarillo de
  // CFBAMX (--flag). Es solo acento de UI — no se usa en el sitio público.
  await run(`ALTER TABLE teams ADD COLUMN IF NOT EXISTS brand_color TEXT`);

  // ─────────────────────────────────────────────────────────────────────────
  // SEPARACIÓN DE FONDO: el cliente del club deja de ser un `players`.
  //
  // La versión anterior ya decía que el padrón del club es independiente del
  // roster de torneo, y en cuanto a FILAS lo era: importar del roster creaba
  // una persona nueva, no reusaba la misma. Pero las dos poblaciones seguían
  // viviendo en la tabla `players`, y eso traía tres problemas reales:
  //
  //   1. Nada en la fila decía a qué mundo pertenecía. La separación existía
  //      solo porque ninguna consulta los cruzaba — un acuerdo tácito, no una
  //      regla que la base impusiera.
  //   2. `GET /players/:id/card` es público y servía CUALQUIER fila de
  //      `players`, así que los clientes del padrón —nombre, fecha de
  //      nacimiento, CURP, foto, en buena parte menores de edad— eran
  //      consultables adivinando un id. Ya se cortó en players.js, pero la
  //      causa de raíz era compartir tabla.
  //   3. `players.first_name`/`last_name` son NOT NULL, y eso le imponía al
  //      club una formalidad que no tiene: cuando registra a alguien puede
  //      conocerlo nada más por su apodo, y el tesorero tenía que inventarle
  //      un apellido para poder guardarlo.
  //
  // Son dos cosas distintas y ahora lo son también en el esquema:
  //
  //   players        → quién puede jugar en qué rama de qué torneo. Lo arma
  //                    la liga, sirve para elegibilidad, y pide datos
  //                    formales (nombre, apellido, CURP) porque de eso
  //                    depende que un partido no se proteste.
  //   club_members   → a quién le cobra el club. Lo arma el club, es su
  //                    relación comercial con una familia, y admite el nivel
  //                    de informalidad que esa relación tiene de verdad.
  //
  // Las tablas viejas (`team_player_accounts`, `player_ledger_entries`) ya no
  // se crean aquí, pero tampoco se dropean desde una migración: una tabla de
  // dinero no se borra como efecto secundario de reiniciar un servidor. En
  // una base que ya las tenga siguen ahí hasta que alguien corra
  // scripts/cleanup-legacy-club-padron.mjs, que simula por defecto.
  // ─────────────────────────────────────────────────────────────────────────
  await run(`
    CREATE TABLE IF NOT EXISTS club_members (
      id SERIAL PRIMARY KEY,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,

      -- UN solo campo de nombre, a diferencia de players.first_name/last_name.
      -- Es lo que el club escriba: "Juan Pérez", "El Güero", "Sofía (hija de
      -- Marta)". Lo único obligatorio de una persona aquí.
      display_name TEXT NOT NULL,

      -- Todo lo demás de identidad es opcional de verdad. Un club puede
      -- cobrarle a alguien de quien solo sabe el apodo y el teléfono de su mamá.
      birth_date    DATE,
      curp          TEXT,
      photo_url     TEXT,
      position      TEXT,
      jersey_number INTEGER,

      -- La relación comercial con este club.
      monthly_amount NUMERIC(12,2),
      status TEXT NOT NULL DEFAULT 'activo' CHECK (status IN ('activo', 'baja', 'beca')),
      group_label TEXT,
      tutor_name  TEXT,
      tutor_phone TEXT,
      tutor_email TEXT,
      note        TEXT,

      -- Link del estado de cuenta público que el papá abre sin tener cuenta.
      share_token TEXT UNIQUE NOT NULL,

      joined_date      DATE,
      last_reminded_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_club_members_team ON club_members(team_id)`);

  // El libro de cuotas del club. Misma forma que player_ledger_entries
  // (append-only, cancelación por reversa, saldo calculado) pero colgado de
  // club_members, no de players: así el dinero del club no puede quedar
  // atado a una fila del roster de torneo ni desaparecer si la liga mueve a
  // alguien de rama.
  await run(`
    CREATE TABLE IF NOT EXISTS club_ledger_entries (
      id SERIAL PRIMARY KEY,
      team_id   INTEGER NOT NULL REFERENCES teams(id)        ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES club_members(id) ON DELETE CASCADE,
      kind       TEXT NOT NULL CHECK (kind IN ('charge', 'payment', 'adjustment')),
      category   TEXT,
      concept    TEXT NOT NULL,
      amount     NUMERIC(12,2) NOT NULL CHECK (amount > 0),
      currency   TEXT NOT NULL DEFAULT 'MXN',
      due_date   DATE,
      period_label TEXT,
      status     TEXT NOT NULL DEFAULT 'open',
      direction  TEXT CHECK (direction IN ('credit', 'debit')),
      payment_method TEXT,
      reference  TEXT,
      proof_url  TEXT,
      note       TEXT,
      batch_id   TEXT,
      reverses_entry_id  INTEGER REFERENCES club_ledger_entries(id) ON DELETE SET NULL,
      created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      -- 'player' y no 'member' a propósito: es el mismo valor que ya viaja en
      -- la API y que lee el frontend (TeamOverviewSection distingue el
      -- movimiento que reportó el papá). Renombrarlo aquí sería un cambio de
      -- contrato disfrazado de migración.
      created_by_side    TEXT NOT NULL DEFAULT 'team' CHECK (created_by_side IN ('team', 'player')),
      provider            TEXT,
      provider_payment_id TEXT,
      fee_amount          NUMERIC(12,2),
      voided_by_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
      voided_at  TIMESTAMP,
      reminded_due_soon        BOOLEAN NOT NULL DEFAULT FALSE,
      overdue_reminder_count   INTEGER NOT NULL DEFAULT 0,
      last_overdue_reminder_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_club_ledger_team   ON club_ledger_entries(team_id, created_at)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_club_ledger_member ON club_ledger_entries(member_id, created_at)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_club_ledger_batch  ON club_ledger_entries(batch_id)`);
  await run(`
    CREATE INDEX IF NOT EXISTS idx_club_ledger_due
    ON club_ledger_entries(due_date)
    WHERE kind = 'charge' AND status = 'open' AND due_date IS NOT NULL
  `);

  // La primera versión de la tabla salió con CHECK (... IN ('team','member')),
  // y el código escribe 'player' — así que todo pago reportado desde el link
  // público reventaba contra el constraint. `CREATE TABLE IF NOT EXISTS` no
  // corrige una tabla que ya existe, así que el constraint se rehace aquí.
  // El par DROP IF EXISTS + ADD sí es idempotente (ADD por sí solo no lo es).
  await run(`ALTER TABLE club_ledger_entries DROP CONSTRAINT IF EXISTS club_ledger_entries_created_by_side_check`);
  await run(`
    ALTER TABLE club_ledger_entries
    ADD CONSTRAINT club_ledger_entries_created_by_side_check
    CHECK (created_by_side IN ('team', 'player'))
  `);

  // ── Ciclo de mensualidad automática ──────────────────────────────────
  //
  // Reemplaza al botón "Repetir el mes pasado", que le volvía a cobrar a
  // quien ya estaba de baja y no impedía generar el mismo mes dos veces.
  // El club define UNA fecha (el día en que se paga) y el cargo nace solo,
  // cinco días antes, para todo miembro activo con cuota definida.
  await run(`ALTER TABLE teams ADD COLUMN IF NOT EXISTS monthly_charge_enabled BOOLEAN NOT NULL DEFAULT FALSE`);
  await run(`ALTER TABLE teams ADD COLUMN IF NOT EXISTS monthly_charge_day INTEGER`);

  // Fecha en que el club encendió el ciclo. Es el candado contra generar
  // meses retroactivos: nunca se genera un periodo cuya fecha de pago sea
  // anterior a esta. Sin él, un club que lleva un año en la app y prende el
  // interruptor hoy recibiría doce meses de cargos inventados.
  await run(`ALTER TABLE teams ADD COLUMN IF NOT EXISTS monthly_charge_started_on DATE`);

  // 1–28 y no 1–31: elimina de raíz el caso borde de febrero y de los meses
  // de 30 días. "El último día del mes" no existe en esta versión.
  // DROP + ADD porque ADD por sí solo no es idempotente (mismo idiom que arriba).
  await run(`ALTER TABLE teams DROP CONSTRAINT IF EXISTS teams_monthly_charge_day_check`);
  await run(`
    ALTER TABLE teams
    ADD CONSTRAINT teams_monthly_charge_day_check
    CHECK (monthly_charge_day IS NULL OR (monthly_charge_day BETWEEN 1 AND 28))
  `);

  // Identidad del cargo que generó el ciclo: 'mensualidad:OCT-2026'.
  // NULL en todo lo que capturó un humano.
  //
  // El índice parcial de abajo es la ÚNICA garantía de que no se cobre dos
  // veces el mismo mes. No se confía al código porque el cron y el panel
  // pueden generar a la vez: con el índice, la segunda sentencia salta las
  // filas en conflicto; con una comprobación en JS habría ventana de carrera.
  //
  // Dos decisiones de la forma del índice:
  //
  //  1. El predicado es INMUTABLE (auto_cycle_key nunca cambia), así que una
  //     fila jamás sale del índice. Cancelar un cargo automático impide que
  //     se regenere — que es lo correcto para dinero: cancelar la mensualidad
  //     de octubre significa "esta persona no debe octubre", y el robot no le
  //     gana al humano. Si se filtrara por status, el cargo cancelado saldría
  //     del índice y la siguiente corrida lo reviviría.
  //  2. La columna nace NULL en el 100% de las filas existentes, así que el
  //     índice se crea sobre CERO filas y no puede fallar por duplicados
  //     históricos. Importa porque un paso que falla no detiene el arranque
  //     (ver CORRER_PASOS, en ../db.js): llega un correo, pero mientras tanto
  //     la mensualidad no se genera (ver hayIndice() en utils/monthlyCharges.js).
  //
  // Sin CONCURRENTLY a propósito: no puede correr dentro de un bloque de
  // transacción, y initSchema() envuelve todo en BEGIN.
  await run(`ALTER TABLE club_ledger_entries ADD COLUMN IF NOT EXISTS auto_cycle_key TEXT`);
  await run(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_club_ledger_auto_cycle
    ON club_ledger_entries (team_id, member_id, auto_cycle_key)
    WHERE auto_cycle_key IS NOT NULL
  `);
}
