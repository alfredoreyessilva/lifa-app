import { HOY_MX } from './sqlDates.js';

// Recordatorios de cobranza, disparados por el mismo cron externo que ya llama
// a POST /api/notifications/trigger. Se llaman desde el bloque DIARIO de ese
// handler (routes/notifications.js), no en cada corrida: los avisos de partido
// quieren frecuencia alta y esto no, así que las dos cadencias se separaron
// con el candado de utils/cronSchedule.js. Que corran de más no rompería nada
// —siguen siendo idempotentes por sus banderas por fila—, pero barrer los dos
// libros completos cada quince minutos no le sirve a nadie.
//
// Son DOS libros distintos y cada uno tiene su función exportada:
//   - runBillingReminders        → liga → equipos (aviso por movimiento)
//   - runPlayerBillingReminders  → equipo → jugadores (aviso agregado por equipo)
// Comparten cadencia y helpers; ver el bloque de la segunda, más abajo, para
// por qué una avisa por movimiento y la otra no.
//
// Mismo patrón idempotente que la "Fase 3" de ese archivo: banderas por fila
// para no repetir, ventana de fechas acotada, y todo va a la bandeja in-app
// (tabla `notifications`), sin push ni correo.
//
// Cadencia fija (no configurable en la V1):
//   - "por vencer":  una sola vez, cuando faltan 3 días o menos.
//   - "vencido":     cada 3 días, hasta un máximo de 4 recordatorios.
// Solo corre para ligas con billing_reminders_enabled = TRUE.

const DUE_SOON_DAYS = 3;
const OVERDUE_REPEAT_DAYS = 3;
const OVERDUE_MAX_REMINDERS = 4;

// Las dos ventanas de fecha viven aquí arriba y las comparten los DOS libros.
//
// Antes estaban duplicadas —una copia por libro— y fue exactamente ahí donde
// se separaron: el libro de jugadores se pasó a HOY_MX y el de la liga se
// quedó en CURRENT_DATE. Como Neon corre en UTC, a la liga se le avisaba de un
// cargo "vencido" desde las 18:00 hora de México del MISMO día en que vencía,
// y el equipo recibía el regaño el día que le tocaba pagar. Es el desajuste
// que documenta utils/sqlDates.js, arreglado en un libro y no en el otro.
//
// Las dos asumen que la tabla viene aliaseada como `e`, que es como la nombran
// las cuatro consultas de este archivo.
const DUE_SOON_WINDOW = `e.due_date BETWEEN ${HOY_MX} AND (${HOY_MX} + ${DUE_SOON_DAYS})`;
const OVERDUE_WINDOW  = `e.due_date < ${HOY_MX}`;

function formatAmount(amount, currency = 'MXN') {
  const n = Number(amount);
  if (Number.isNaN(n)) return `${amount} ${currency}`;
  return `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

function conceptLabel(row) {
  return row.concept || 'Cargo';
}

// Inserta el aviso en la bandeja del equipo. `data.url` lleva al estado de
// cuenta del equipo, igual que el resto de notificaciones usan data.url.
async function notifyTeam(db, charge, type, title, body) {
  await db.prepare(`
    INSERT INTO notifications (recipient_type, recipient_id, type, title, body, data)
    VALUES ('team', ?, ?, ?, ?, ?)
  `).run(
    charge.team_id,
    type,
    title,
    body,
    JSON.stringify({
      entry_id: charge.id,
      team_id: charge.team_id,
      league_id: charge.league_id,
      url: `/panel/equipo/${charge.team_id}/estado-de-cuenta`,
    })
  );
}

// Las dos funciones capturan su error para no tumbar al resto del bloque diario
// (la mensualidad va después y es dinero), pero lo DEVUELVEN en `error`, igual
// que runMonthlyChargeGeneration. Hasta el 2026-12-06 lo tragaban: devolvían el
// conteo parcial como si hubieran terminado, el cron marcaba el día como hecho y
// esos recordatorios se perdían sin que nadie se enterara (PD-33). Con `error`,
// routes/notifications.js lo sube a la respuesta, cron.yml lo trata como falla y
// el día queda sin cerrar para que la siguiente llamada lo reintente.
export async function runBillingReminders(db) {
  const result = { dueSoon: 0, overdue: 0, error: null };

  try {
    // (1) Cargos por vencer — una sola vez.
    const dueSoon = await db.prepare(`
      SELECT e.id, e.team_id, e.league_id, e.concept, e.amount, e.currency, e.due_date,
             t.name AS team_name, l.name AS league_name
      FROM team_ledger_entries e
      JOIN teams   t ON t.id = e.team_id
      JOIN leagues l ON l.id = e.league_id
      WHERE e.kind = 'charge'
        AND e.status = 'open'
        AND e.reminded_due_soon = FALSE
        AND e.due_date IS NOT NULL
        AND ${DUE_SOON_WINDOW}
        AND l.billing_reminders_enabled = TRUE
    `).all();

    for (const charge of dueSoon) {
      await notifyTeam(
        db,
        charge,
        'billing_due_soon',
        'Cargo por vencer ⏰',
        `Tu liga ${charge.league_name} te registró un cargo de ${formatAmount(charge.amount, charge.currency)} `
          + `(${conceptLabel(charge)}) que vence pronto. Ponte al corriente con la liga.`
      );
      await db.prepare('UPDATE team_ledger_entries SET reminded_due_soon = TRUE, updated_at = NOW() WHERE id = ?')
        .run(charge.id);
      result.dueSoon++;
    }

    // (2) Cargos vencidos — se repite cada OVERDUE_REPEAT_DAYS, con tope.
    const overdue = await db.prepare(`
      SELECT e.id, e.team_id, e.league_id, e.concept, e.amount, e.currency, e.due_date,
             e.overdue_reminder_count,
             t.name AS team_name, l.name AS league_name
      FROM team_ledger_entries e
      JOIN teams   t ON t.id = e.team_id
      JOIN leagues l ON l.id = e.league_id
      WHERE e.kind = 'charge'
        AND e.status = 'open'
        AND e.due_date IS NOT NULL
        AND ${OVERDUE_WINDOW}
        AND e.overdue_reminder_count < ${OVERDUE_MAX_REMINDERS}
        AND (
          e.last_overdue_reminder_at IS NULL
          OR e.last_overdue_reminder_at < NOW() - INTERVAL '${OVERDUE_REPEAT_DAYS} days'
        )
        AND l.billing_reminders_enabled = TRUE
    `).all();

    for (const charge of overdue) {
      await notifyTeam(
        db,
        charge,
        'billing_overdue',
        'Cargo vencido 🔴',
        `El cargo de ${formatAmount(charge.amount, charge.currency)} (${conceptLabel(charge)}) con tu liga `
          + `${charge.league_name} ya venció. Regulariza tu pago para no acumular adeudo.`
      );
      await db.prepare(`
        UPDATE team_ledger_entries
        SET overdue_reminder_count = overdue_reminder_count + 1,
            last_overdue_reminder_at = NOW(),
            updated_at = NOW()
        WHERE id = ?
      `).run(charge.id);
      result.overdue++;
    }
  } catch (err) {
    // No debe tumbar el resto del cron, pero tampoco esconderse: ver arriba.
    console.error('runBillingReminders falló:', err);
    result.error = err.message;
  }

  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// Recordatorios de cuotas (equipo → jugadores).
//
// Una diferencia de fondo con el de arriba: aquí el aviso va AGREGADO, uno por
// equipo y por corrida ("3 jugadores tienen cuotas vencidas — $2,400 en total"),
// no uno por movimiento. Dos razones:
//
//  1. Un equipo de 40 jugadores generaría 40 avisos idénticos en la misma
//     corrida y volvería inservible su bandeja. Una liga tiene 8 equipos; un
//     equipo tiene decenas de jugadores.
//  2. El destinatario real es el tesorero, y lo que necesita saber es "hoy
//     tienes que perseguir a estos", no el detalle movimiento por movimiento
//     (ese ya lo tiene en el panel de Finanzas).
//
// El aviso NO le llega al papá: la tabla notifications le llega a una liga, a
// un equipo o a una cuenta, y los jugadores no tienen cuenta en la
// plataforma. Al papá lo contacta el tesorero por WhatsApp desde el
// panel, con el mensaje y el link ya armados.
//
// Las banderas por fila (reminded_due_soon / overdue_reminder_count) se siguen
// marcando por movimiento aunque el aviso sea agregado, así que cada cargo
// respeta su propio tope de 4 recordatorios igual que en el libro de la liga.

function playerCountLabel(n) {
  return Number(n) === 1 ? '1 jugador' : `${n} jugadores`;
}

async function notifyTeamAggregate(db, teamId, type, title, body) {
  await db.prepare(`
    INSERT INTO notifications (recipient_type, recipient_id, type, title, body, data)
    VALUES ('team', ?, ?, ?, ?, ?)
  `).run(
    teamId,
    type,
    title,
    body,
    JSON.stringify({ team_id: teamId, url: `/panel/equipo/${teamId}/finanzas` })
  );
}

export async function runPlayerBillingReminders(db) {
  const result = { dueSoon: 0, overdue: 0, error: null };

  try {
    // (1) Cuotas por vencer — una sola vez por movimiento.
    const dueSoon = await db.prepare(`
      SELECT e.team_id,
             COUNT(DISTINCT e.member_id) AS player_count,
             SUM(e.amount) AS total_amount
      FROM club_ledger_entries e
      JOIN teams t ON t.id = e.team_id
      WHERE e.kind = 'charge'
        AND e.status = 'open'
        AND e.reminded_due_soon = FALSE
        AND e.due_date IS NOT NULL
        AND ${DUE_SOON_WINDOW}
        AND t.player_billing_reminders_enabled = TRUE
      GROUP BY e.team_id
    `).all();

    for (const row of dueSoon) {
      await notifyTeamAggregate(
        db,
        row.team_id,
        'player_billing_due_soon',
        'Cuotas por vencer ⏰',
        `${playerCountLabel(row.player_count)} tienen cuotas que vencen pronto, `
          + `${formatAmount(row.total_amount)} en total. Mándales el recordatorio desde Finanzas.`
      );
      // Se vuelve a filtrar con las mismas condiciones para marcar exactamente
      // los movimientos que se acaban de contar.
      await db.prepare(`
        UPDATE club_ledger_entries e
        SET reminded_due_soon = TRUE, updated_at = NOW()
        WHERE e.team_id = ?
          AND e.kind = 'charge'
          AND e.status = 'open'
          AND e.reminded_due_soon = FALSE
          AND e.due_date IS NOT NULL
          AND ${DUE_SOON_WINDOW}
      `).run(row.team_id);
      result.dueSoon++;
    }

    // (2) Cuotas vencidas — se repite cada OVERDUE_REPEAT_DAYS, con tope por
    // movimiento.
    const overdueWindow = `
      e.kind = 'charge'
      AND e.status = 'open'
      AND e.due_date IS NOT NULL
      AND ${OVERDUE_WINDOW}
      AND e.overdue_reminder_count < ${OVERDUE_MAX_REMINDERS}
      AND (
        e.last_overdue_reminder_at IS NULL
        OR e.last_overdue_reminder_at < NOW() - INTERVAL '${OVERDUE_REPEAT_DAYS} days'
      )
    `;

    const overdue = await db.prepare(`
      SELECT e.team_id,
             COUNT(DISTINCT e.member_id) AS player_count,
             SUM(e.amount) AS total_amount
      FROM club_ledger_entries e
      JOIN teams t ON t.id = e.team_id
      WHERE ${overdueWindow}
        AND t.player_billing_reminders_enabled = TRUE
      GROUP BY e.team_id
    `).all();

    for (const row of overdue) {
      await notifyTeamAggregate(
        db,
        row.team_id,
        'player_billing_overdue',
        'Cuotas vencidas 🔴',
        `${playerCountLabel(row.player_count)} tienen cuotas vencidas, `
          + `${formatAmount(row.total_amount)} en total. Revisa quiénes en Finanzas.`
      );
      await db.prepare(`
        UPDATE club_ledger_entries e
        SET overdue_reminder_count = e.overdue_reminder_count + 1,
            last_overdue_reminder_at = NOW(),
            updated_at = NOW()
        WHERE e.team_id = ? AND ${overdueWindow}
      `).run(row.team_id);
      result.overdue++;
    }
  } catch (err) {
    // Mismo criterio que runBillingReminders: no tumba el resto del cron, y el
    // error se devuelve.
    console.error('runPlayerBillingReminders falló:', err);
    result.error = err.message;
  }

  return result;
}
