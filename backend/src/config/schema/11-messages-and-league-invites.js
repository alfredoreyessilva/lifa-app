// Mensajes a una persona, el CURP sin repetir en un padrón y las invitaciones de una
// liga a un equipo.
import { ESTADOS_DE_INVITACION } from '../../utils/leagueInvites.js';

export default async function messagesAndLeagueInvites(run) {
  // ─────────────────────────────────────────────────────────────────────────
  // Un mensaje de CFBAMX a una persona (README, "Un mensaje de CFBAMX a una
  // persona", 2026-12-01): la bandeja ya era de cada persona, pero solo
  // guardaba avisos para una liga o un equipo. 'user' es una cuenta:
  // `recipient_id` es users.id. Lo escribe scripts/mandar-mensaje.mjs y lo lee
  // routes/notifications.js. Mismo patrón que `match_events`: el CHECK se rehace
  // con DROP + ADD, con el nombre que Postgres le dio al nacer en la columna.
  await run(`ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_recipient_type_check`);
  await run(`ALTER TABLE notifications ADD CONSTRAINT notifications_recipient_type_check CHECK (recipient_type IN ('league', 'team', 'user'))`);

  // ─────────────────────────────────────────────────────────────────────────
  // El CURP no se repite dentro del padrón de un club (M2 de PD-27,
  // 2026-12-06). El alta ya lo validaba, pero dos altas simultáneas pasaban
  // las dos la validación, y la edición ni lo revisaba. Sin distinguir
  // mayúsculas, como la validación de routes/playerBilling.js, que traduce el
  // choque contra este índice al mismo 409. Un CURP vacío no es un CURP: el
  // código lo guarda como NULL, y el `<> ''` cuida que una fila vieja con ''
  // no cuente como repetida. Al crearlo, producción tenía 0 personas en el
  // padrón y desarrollo-local 0 con CURP.
  await run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_club_members_team_curp ON club_members (team_id, UPPER(curp)) WHERE curp IS NOT NULL AND curp <> ''`);

  // ─────────────────────────────────────────────────────────────────────────
  // La invitación de una liga a un equipo que ya existe (PD-07, 2026-12-29;
  // README, "Un equipo vive en varias ligas"). Aceptarla crea su fila en
  // `league_teams`; esta tabla solo guarda quién invitó y qué contestaron.
  //
  // El índice único es solo de las pendientes: una liga puede volver a
  // invitar a quien le dijo que no, pero no tener dos sin contestar. La lista
  // de estados sale de utils/leagueInvites.js, como la de los roles (regla 6).
  await run(`
    CREATE TABLE IF NOT EXISTS league_team_invites (
      id SERIAL PRIMARY KEY,
      league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN (${ESTADOS_DE_INVITACION.map((e) => `'${e}'`).join(', ')})),
      invited_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      answered_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      answered_at TIMESTAMP
    )
  `);
  await run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_league_team_invites_pending ON league_team_invites (league_id, team_id) WHERE status = 'pending'`);
  await run(`CREATE INDEX IF NOT EXISTS idx_league_team_invites_team ON league_team_invites (team_id)`);
}
