import express from 'express';
import crypto from 'crypto';
import multer from 'multer';
import db from '../config/db.js';
import { authRequired } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { isNonEmptyString, isValidUrl, isValidEmail } from '../utils/validation.js';
import { isOrgMember } from '../utils/orgMembers.js';
import { teamClubRequired } from '../middleware/ownership.js';
import { rolesConPermiso } from '../utils/orgRoles.js';
import { publicStatementLimiter, reportPaymentLimiter } from '../middleware/rateLimit.js';
import { ensureCloudinaryConfigured, uploadBufferToCloudinary } from '../utils/cloudinary.js';
import { HOY_MX } from '../utils/sqlDates.js';
import { runMonthlyChargeGeneration } from '../utils/monthlyCharges.js';

const router = express.Router();

// Cobranza equipo → jugadores ("cuotas del club"). Hermano de routes/billing.js
// (liga → equipo): mismo libro append-only, mismas reglas de cancelación, mismo
// criterio de que el saldo NUNCA se guarda sino que se suma.
//
// Dos cosas que este libro sí hace y el de la liga no:
//
//  1. El papá ESCRIBE. Reporta su pago con comprobante desde un link público
//     (/api/player-billing/statement/:shareToken), sin cuenta y sin sesión —
//     la mayoría de los jugadores no tiene usuario en la plataforma
//     (players.user_id es nullable y no hay flujo para reclamarlo todavía).
//     Ese pago nace en 'pending' y NO baja el saldo hasta que el club lo
//     confirma.
//
//  2. El aviso al papá lo dispara un humano, no el cron. El panel arma el
//     mensaje de WhatsApp y el tesorero lo manda; aquí solo se registra cuándo
//     (club_members.last_reminded_at).

const CHARGE_CATEGORIES = ['mensualidad', 'inscripcion', 'uniforme', 'torneo', 'equipamiento', 'multa', 'otro'];
const PAYMENT_METHODS   = ['transferencia', 'efectivo', 'deposito', 'otro'];
const ACCOUNT_STATUSES  = ['activo', 'baja', 'beca'];

// Cada cuánto, como mucho, el panel de UN equipo vuelve a disparar la
// generación de mensualidades. Refrescar el panel veinte veces seguidas
// dispara UNA sentencia, no veinte: las otras diecinueve serían no-ops (el
// índice las salta) pero cada una cuesta un viaje a Neon. El mapa vive en
// memoria del proceso y se pierde al redesplegar; el peor caso es que se
// vuelva a correr una vez, que es inofensivo por construcción.
const CICLO_THROTTLE_MS = 10 * 60 * 1000;
const ultimaCorridaPorEquipo = new Map();

function tocaCorrerCiclo(teamId) {
  const previa = ultimaCorridaPorEquipo.get(teamId);
  if (previa && Date.now() - previa < CICLO_THROTTLE_MS) return false;
  ultimaCorridaPorEquipo.set(teamId, Date.now());
  return true;
}

function formatMoney(amount, currency = 'MXN') {
  const n = Number(amount);
  if (Number.isNaN(n)) return `${amount} ${currency}`;
  return `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

// Suma de movimientos = saldo. Negativo = el jugador le debe al club.
//
// Los tres estados de un pago que NUNCA entró al saldo se descartan juntos, y
// el caso general de 'payment' sigue sin filtrar por status a propósito:
//
//   pending    reportado, esperando confirmación        → 0
//   rejected   el cobrador no lo reconoció              → 0
//   withdrawn  quien lo reportó lo retiró               → 0
//   void       un pago CONFIRMADO que se canceló        → suma +amount
//
// Ese último suma porque su cancelación ya metió una fila 'adjustment' de signo
// contrario; excluirlo restaría el monto dos veces. Los otros tres no llevan
// ajuste (nunca se abonaron), y por eso necesitan estado propio: si se les
// pusiera 'void' como al cancelado, empezarían a sumar un dinero que no existe.
// Ese fue justo el bug que cazó la prueba de punta a punta.
const BALANCE_SUM_SQL = `
  COALESCE(SUM(
    CASE
      WHEN kind = 'payment' AND status IN ('pending', 'rejected', 'withdrawn') THEN 0
      WHEN kind = 'payment' THEN amount
      WHEN kind = 'adjustment' AND direction = 'credit' THEN amount
      WHEN kind = 'adjustment' AND direction = 'debit'  THEN -amount
      WHEN kind = 'charge' THEN -amount
      ELSE 0
    END
  ), 0)
`;

// El nombre de un miembro del club es UN solo campo, `display_name`. Hasta la
// fase B la API partía ese campo por el primer espacio y devolvía además
// first_name/last_name, para que el frontend de entonces no tuviera que
// cambiar. Eso ya no existe: partir el nombre es justo lo que impedía
// registrar a alguien como "El Güero" sin inventarle un apellido.

async function computeBalance(teamId, memberId) {
  const row = await db.prepare(`
    SELECT ${BALANCE_SUM_SQL} AS balance
    FROM club_ledger_entries
    WHERE team_id = ? AND member_id = ?
  `).get(teamId, memberId);
  return Number(row?.balance || 0);
}

// Misma heurística que la liga: si el jugador ya no debe nada, sus cargos
// abiertos pasan a 'settled' y dejan de disparar recordatorios.
async function settleIfPaid(teamId, memberId) {
  const balance = await computeBalance(teamId, memberId);
  if (balance >= 0) {
    await db.prepare(`
      UPDATE club_ledger_entries
      SET status = 'settled', updated_at = NOW()
      WHERE team_id = ? AND member_id = ? AND kind = 'charge' AND status = 'open'
    `).run(teamId, memberId);
  }
  return balance;
}

// Aviso a la bandeja del EQUIPO. No existe bandeja de jugador: la tabla
// notifications le llega a una liga, a un equipo o a una cuenta, y los
// jugadores no tienen cuenta. Al papá se le avisa por WhatsApp desde el panel.
async function notifyTeam(teamId, type, title, body, extra = {}) {
  await db.prepare(`
    INSERT INTO notifications (recipient_type, recipient_id, type, title, body, data)
    VALUES ('team', ?, ?, ?, ?, ?)
  `).run(
    teamId,
    type,
    title,
    body,
    JSON.stringify({ team_id: teamId, url: `/panel/equipo/${teamId}/finanzas`, ...extra })
  );
}

// El padrón del club es club_members y nada más.
//
// Antes esta función creaba cuentas a partir de player_team_memberships (el
// roster por rama). Eso ataba la contabilidad a que la LIGA inscribiera al
// equipo: un equipo independiente no podía cobrarle a nadie, jamás. Ahora el
// club da de alta a su gente directamente (POST /teams/:id/members) y esto
// solo responde quién está en el padrón.
async function membersOfTeam(teamId, memberIds) {
  if (!Array.isArray(memberIds) || memberIds.length === 0) return new Set();
  const rows = await db.prepare(`
    SELECT id AS member_id
    FROM club_members
    WHERE team_id = ?
      AND id IN (${memberIds.map(() => '?').join(',')})
  `).all(teamId, ...memberIds);
  return new Set(rows.map((r) => r.member_id));
}

// Acceso a un movimiento por su id. No hay id de equipo en la URL, así que se
// resuelve el equipo desde el movimiento y se repite el criterio de
// teamClubRequired: la organización DEL EQUIPO, su dueño, o admin de
// plataforma. La liga no, que es el punto.
async function assertEntryAccess(req, res, entryId) {
  const entry = await db.prepare('SELECT * FROM club_ledger_entries WHERE id = ?').get(entryId);
  if (!entry) {
    res.status(404).json({ error: 'Movimiento no encontrado' });
    return null;
  }
  const team = await db.prepare('SELECT * FROM teams WHERE id = ?').get(entry.team_id);
  if (!team) {
    res.status(404).json({ error: 'Equipo no encontrado' });
    return null;
  }

  // Un movimiento del libro del club es del club. La liga no entra por aquí,
  // igual que no entra por teamClubRequired: confirmar o cancelar un pago de
  // una familia es exactamente la clase de acceso que el modelo le quitó
  // (README, "Roles y fronteras de información"). Antes sí entraba, por dos
  // caminos — membresía en la organización de la liga y owner_user_id de la
  // liga—, y los dos se fueron.
  // Mismos roles que `teamClubRequired`, y por la misma razón: el padrón y su
  // libro son del dueño, el administrador y el tesorero del equipo. Ni el
  // editor de roster ni el coach, aunque sean del mismo equipo.
  //
  // `owner_user_id` ya NO entra como respaldo — se retiró en el paso 4, igual
  // que en la guarda. Aquí un segundo camino sería una segunda puerta al
  // padrón, que es exactamente lo que este dominio existe para no tener.
  const isTeamMember = await isOrgMember(
    req.user.id, team.organization_id, rolesConPermiso('team', 'cuotas_club')
  );

  if (req.user.role === 'admin' || isTeamMember) {
    return { entry, team };
  }
  res.status(403).json({ error: 'El padrón y las cuotas de este equipo solo los administra el equipo' });
  return null;
}

function validateChargeMeta(body) {
  const { category, concept, due_date } = body;
  if (!CHARGE_CATEGORIES.includes(category)) return 'Categoría de cargo no válida';
  if (!isNonEmptyString(concept)) return 'El concepto es obligatorio';
  if (!due_date || Number.isNaN(new Date(due_date).getTime())) return 'La fecha de vencimiento no es válida';
  return null;
}

// Normaliza el cuerpo de "crear cargos" a [{member_id, amount}]. Copia de
// normalizeChargeItems en routes/billing.js con member_id en vez de team_id.
// Se permite amount = 0 (a diferencia del libro de liga) para poder generar la
// mensualidad de TODA la categoría de un jalón incluyendo a los becados, sin
// tener que acordarse de destildarlos uno por uno. Las filas en 0 no se
// insertan (ver el handler): un cargo de cero no es un movimiento contable.
function normalizeChargeItems(body) {
  if (!Array.isArray(body.items) || body.items.length === 0) {
    return { error: 'Selecciona al menos un jugador' };
  }
  const items = [];
  for (const it of body.items) {
    const memberId = Number(it.member_id);
    const amount = Number(it.amount);
    if (!memberId || Number.isNaN(amount) || amount < 0) {
      return { error: 'Cada jugador necesita un monto válido' };
    }
    items.push({ member_id: memberId, amount });
  }
  // si un jugador viene repetido, el último gana
  const byMember = new Map(items.map((i) => [i.member_id, i.amount]));
  return { items: [...byMember].map(([member_id, amount]) => ({ member_id, amount })) };
}

// ─── El padrón del club ─────────────────────────────────────────────────────
//
// Las mismas columnas para el overview y para el padrón a secas. Cada miembro
// sale con su `id`, igual que en POST/PATCH /members y en GET .../entries
// (`{ member: { id, … } }`). Hasta el 2026-12-06 el overview lo llamaba
// `member_id`, el nombre de la columna de los MOVIMIENTOS que apuntan a él (M3
// de PD-27): no rompía nada porque el frontend recargaba el overview después de
// cada escritura, pero era una trampa para el siguiente que leyera el contrato.
// `member_id` sigue siendo el nombre correcto donde sí es eso: en un movimiento
// (`pending_payments`) y en los renglones de "crear cargos".
//
// Es lo más sensible de la app —CURP, nacimiento, tutor y el `share_token` de
// familias que en buena parte son de menores— y solo sale por `teamClubRequired`
// (regla 7 de CLAUDE.md): ni en público ni a la liga.
async function padronDelClub(teamId) {
  return db.prepare(`
    SELECT a.id, a.display_name,
           a.photo_url, a.jersey_number, a.position, a.birth_date, a.curp,
           a.monthly_amount, a.status, a.group_label, a.joined_date, a.note,
           a.tutor_name, a.tutor_phone, a.tutor_email,
           a.share_token, a.last_reminded_at
    FROM club_members a
    WHERE a.team_id = ?
    ORDER BY a.group_label NULLS LAST, a.display_name
  `).all(teamId);
}

// El padrón a secas, para la pestaña Jugadores: es lo único que usa (M6 de
// PD-27). Antes pedía el overview completo —saldos, KPIs, 12 movimientos, 12
// lotes y la vía perezosa de la mensualidad— para pintar una lista de nombres.
router.get('/teams/:id/members', authRequired, teamClubRequired, asyncHandler(async (req, res) => {
  res.json({
    members: await padronDelClub(req.team.id),
    account_statuses: ACCOUNT_STATUSES,
  });
}));

// ─── Panorama del equipo ────────────────────────────────────────────────────

router.get('/teams/:id/overview', authRequired, teamClubRequired, asyncHandler(async (req, res) => {

  const teamId = req.team.id;

  // Vía perezosa de la mensualidad automática. El cron que debería generarla
  // es externo al repositorio y su frecuencia no está documentada en ningún
  // archivo del proyecto: si lleva semanas muerto, ESTO es lo que garantiza
  // que el cargo del mes exista. Es la misma función idempotente que llama el
  // cron, así que no puede duplicar nada (ver utils/monthlyCharges.js).
  //
  // El pre-chequeo es gratis: teamClubRequired ya trajo la fila completa del
  // equipo, así que un club con el ciclo apagado —la mayoría— no paga ni una
  // consulta extra.
  //
  // Se espera el resultado en vez de dispararlo y seguir: si no, el tesorero
  // abre el panel, NO ve la mensualidad del mes y tiene que refrescar. El
  // costo es un viaje más, como mucho una vez cada diez minutos por equipo,
  // sobre un handler que ya hace siete consultas.
  let ciclo = { created: 0, error: null };
  if (req.team.monthly_charge_enabled && tocaCorrerCiclo(teamId)) {
    ciclo = await runMonthlyChargeGeneration(db, { teamId });
  }
  // Sale del padrón del club (club_members), NO del roster de torneo.
  // Un equipo independiente, o uno al que su liga todavía no inscribe en
  // ninguna rama, tiene aquí a toda su gente igual.
  const members = await padronDelClub(teamId);

  const agg = await db.prepare(`
    SELECT member_id AS member_id,
           ${BALANCE_SUM_SQL} AS balance,
           COALESCE(SUM(CASE WHEN kind = 'charge' AND status = 'open' AND due_date < ${HOY_MX} THEN amount ELSE 0 END), 0) AS overdue_charges,
           MIN(CASE WHEN kind = 'charge' AND status = 'open' THEN due_date END) AS next_due_date
    FROM club_ledger_entries
    WHERE team_id = ?
    GROUP BY member_id
  `).all(teamId);
  const byMember = new Map(agg.map((r) => [r.member_id, r]));

  const rows = members.map((p) => {
    const a = byMember.get(p.id);
    const balance = Number(a?.balance || 0);
    const overdueCharges = Number(a?.overdue_charges || 0);
    return {
      ...p,
      balance,
      // El adeudo vencido no puede ser mayor a lo que el jugador debe en total.
      overdue_amount: Math.min(overdueCharges, Math.max(-balance, 0)),
      next_due_date: a?.next_due_date || null,
    };
  });

  // Los de baja no cuentan para el porcentaje al corriente: ya no son plantel.
  const active = rows.filter((r) => r.status !== 'baja');
  const upToDate = active.filter((r) => r.balance >= 0).length;

  // Pero sí cuentan en "Por cobrar": el que se fue debiendo sigue debiendo.
  // Se dice cuánto de ese total es de bajas, porque es dinero que quizá nadie
  // va a perseguir y la pantalla no lo decía (M7 de PD-27).
  const bajasQueDeben = rows.filter((r) => r.status === 'baja' && r.balance < 0);

  const collectedThisMonth = await db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total
    FROM club_ledger_entries
    WHERE team_id = ? AND kind = 'payment' AND status IN ('confirmed', 'settled')
      AND created_at >= date_trunc('month', ${HOY_MX})
  `).get(teamId);

  // Seis meses de cobranza para la gráfica del Resumen.
  const monthlyFlow = await db.prepare(`
    SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month,
           COALESCE(SUM(amount), 0) AS total
    FROM club_ledger_entries
    WHERE team_id = ? AND kind = 'payment' AND status IN ('confirmed', 'settled')
      AND created_at >= date_trunc('month', ${HOY_MX}) - INTERVAL '5 months'
    GROUP BY 1
    ORDER BY 1
  `).all(teamId);

  const pendingPayments = await db.prepare(`
    SELECT e.id, e.member_id AS member_id, e.amount, e.currency, e.payment_method, e.reference,
           e.proof_url, e.note, e.created_at, m.display_name
    FROM club_ledger_entries e
    JOIN club_members m ON m.id = e.member_id
    WHERE e.team_id = ? AND e.kind = 'payment' AND e.status = 'pending'
    ORDER BY e.created_at ASC
  `).all(teamId);

  const recentActivity = await db.prepare(`
    SELECT e.id, e.kind, e.category, e.concept, e.amount, e.status, e.direction,
           e.created_by_side, e.created_at, m.display_name
    FROM club_ledger_entries e
    JOIN club_members m ON m.id = e.member_id
    WHERE e.team_id = ?
    ORDER BY e.created_at DESC, e.id DESC
    LIMIT 12
  `).all(teamId);

  // Historial de lotes de cargos. Antes solo alimentaba el modal de "repetir el
  // mes pasado", que ya no existe; se queda como lectura porque con la
  // mensualidad automática el tesorero necesita una respuesta barata a "¿sí
  // cobró este mes el sistema?". `is_auto` distingue el lote del ciclo del que
  // capturó una persona.
  const recentBatches = await db.prepare(`
    SELECT batch_id,
           MIN(created_at)   AS created_at,
           MAX(category)     AS category,
           MAX(concept)      AS concept,
           MIN(amount)       AS min_amount,
           MAX(amount)       AS max_amount,
           SUM(amount)       AS total_amount,
           MAX(period_label) AS period_label,
           MIN(due_date)     AS due_date,
           bool_or(auto_cycle_key IS NOT NULL) AS is_auto,
           COUNT(*)          AS member_count
    FROM club_ledger_entries
    WHERE team_id = ? AND kind = 'charge' AND batch_id IS NOT NULL
      AND status <> 'void'
    GROUP BY batch_id
    ORDER BY MIN(created_at) DESC
    LIMIT 12
  `).all(teamId);

  res.json({
    team: {
      id: req.team.id,
      name: req.team.name,
      logo_url: req.team.logo_url,
      brand_color: req.team.brand_color,
      contact_phone: req.team.contact_phone,
      contact_email: req.team.contact_email,
      player_billing_reminders_enabled: req.team.player_billing_reminders_enabled,
      monthly_charge_enabled: req.team.monthly_charge_enabled,
      monthly_charge_day: req.team.monthly_charge_day,
      monthly_charge_started_on: req.team.monthly_charge_started_on,
    },
    // Resultado de la última corrida del ciclo. `last_run_failed` existe para
    // que el panel pueda avisar: un catch silencioso aquí reproduciría el mismo
    // modo de falla —dejar de facturar sin que nadie se entere— que motivó todo
    // este diseño.
    billing_cycle: {
      last_run_created: ciclo.created,
      last_run_failed: Boolean(ciclo.error),
    },
    kpis: {
      collected_this_month: Number(collectedThisMonth?.total || 0),
      receivable: rows.reduce((sum, r) => sum + Math.max(-r.balance, 0), 0),
      receivable_baja: bajasQueDeben.reduce((sum, r) => sum - r.balance, 0),
      receivable_baja_count: bajasQueDeben.length,
      overdue: rows.reduce((sum, r) => sum + r.overdue_amount, 0),
      up_to_date_count: upToDate,
      active_count: active.length,
      pending_payments_count: pendingPayments.length,
    },
    members: rows,
    monthly_flow: monthlyFlow.map((m) => ({ month: m.month, total: Number(m.total) })),
    pending_payments: pendingPayments,
    recent_activity: recentActivity,
    recent_batches: recentBatches,
    categories: CHARGE_CATEGORIES,
    payment_methods: PAYMENT_METHODS,
    account_statuses: ACCOUNT_STATUSES,
  });
}));

// Libro de un jugador, visto por el club.
router.get('/teams/:id/members/:memberId/entries', authRequired, teamClubRequired, asyncHandler(async (req, res) => {
  const teamId = req.team.id;
  const memberId = Number(req.params.memberId);

  const inTeam = await membersOfTeam(teamId, [memberId]);
  if (!inTeam.has(memberId)) return res.status(404).json({ error: 'Ese jugador no está en el plantel de este equipo' });

  const member = await db.prepare(
    'SELECT id, display_name FROM club_members WHERE team_id = ? AND id = ?'
  ).get(teamId, memberId);

  const entries = await db.prepare(`
    SELECT * FROM club_ledger_entries
    WHERE team_id = ? AND member_id = ?
    ORDER BY created_at ASC, id ASC
  `).all(teamId, memberId);

  res.json({
    member,
    balance: await computeBalance(teamId, memberId),
    entries,
  });
}));

// ─── Crear cargos ───────────────────────────────────────────────────────────

router.post('/teams/:id/charges', authRequired, teamClubRequired, asyncHandler(async (req, res) => {
  const teamId = req.team.id;

  const metaErr = validateChargeMeta(req.body);
  if (metaErr) return res.status(400).json({ error: metaErr });

  const { items, error } = normalizeChargeItems(req.body);
  if (error) return res.status(400).json({ error });

  const { category, concept, due_date, period_label, note } = req.body;

  const valid = await membersOfTeam(teamId, items.map((i) => i.member_id));
  if (items.some((i) => !valid.has(i.member_id))) {
    return res.status(400).json({ error: 'Uno o más jugadores no están en el plantel de este equipo' });
  }


  const batchId = crypto.randomUUID();
  const cleanConcept = concept.trim();
  const cleanPeriod = isNonEmptyString(period_label) ? period_label.trim().toUpperCase() : null;
  const cleanNote = isNonEmptyString(note) ? note.trim() : null;

  // Un cargo en cero (becado) no es movimiento contable — se omite en silencio.
  const billable = items.filter((i) => i.amount > 0);

  // Un solo INSERT multi-fila, no uno por jugador en un bucle. Antes, si la
  // conexión se caía en el jugador 20 de 40, quedaba MEDIO lote creado, ya
  // visible en los saldos de veinte familias, y no hay acción de "cancelar el
  // lote": había que cancelar cargo por cargo, cada uno con su ajuste.
  //
  // Una sentencia es atómica pase lo que pase, y eso importa aquí porque en
  // este proyecto una transacción NO se puede repartir en varias llamadas:
  // db.prepare toma una conexión del pool por consulta y del otro lado hay un
  // pooler en modo transacción.
  if (billable.length > 0) {
    const filas = billable.map(() => `(?, ?, 'charge', ?, ?, ?, ?, ?, ?, ?, ?, 'team')`).join(', ');
    const args = billable.flatMap(({ member_id, amount }) => [
      teamId, member_id, category, cleanConcept, amount, due_date, cleanPeriod, cleanNote, batchId, req.user.id,
    ]);
    await db.prepare(`
      INSERT INTO club_ledger_entries
        (team_id, member_id, kind, category, concept, amount, due_date, period_label, note, batch_id, created_by_user_id, created_by_side)
      VALUES ${filas}
    `).run(...args);
  }

  res.status(201).json({ created: billable.length, skipped: items.length - billable.length, batch_id: batchId });
}));

// Aquí vivía POST /teams/:id/charges/repeat ("repetir el mes pasado").
//
// Se retiró: la mensualidad ya no se repite a mano, la genera sola el ciclo
// automático (utils/monthlyCharges.js). El endpoint tenía además dos defectos
// que el ciclo elimina de raíz en vez de parchar:
//
//  1. Le volvía a cobrar a quien ya estaba de baja. Solo comprobaba que la
//     fila siguiera existiendo en club_members, no su situación — y una baja
//     es justamente una fila que sigue existiendo (ver DELETE de un miembro:
//     si tiene movimientos no se borra, se le pone status='baja').
//  2. Repetía también los cargos que se habían CANCELADO en el lote original,
//     porque la consulta del lote no filtraba por status.
//
// El gemelo de liga → equipo (/leagues/:leagueId/charges/repeat, en
// routes/billing.js) es otro libro y se queda.
// ─── Registrar un pago recibido (lo captura el club) ────────────────────────

router.post('/teams/:id/members/:memberId/payments', authRequired, teamClubRequired, asyncHandler(async (req, res) => {
  const teamId = req.team.id;
  const memberId = Number(req.params.memberId);

  const inTeam = await membersOfTeam(teamId, [memberId]);
  if (!inTeam.has(memberId)) return res.status(404).json({ error: 'Ese jugador no está en el plantel de este equipo' });

  const { amount, payment_method, reference, proof_url, note } = req.body;
  if (amount === undefined || amount === null || amount === '' || Number.isNaN(Number(amount)) || Number(amount) <= 0) {
    return res.status(400).json({ error: 'El monto debe ser un número mayor a cero' });
  }
  if (!PAYMENT_METHODS.includes(payment_method)) return res.status(400).json({ error: 'Método de pago no válido' });
  if (proof_url && !isValidUrl(proof_url)) return res.status(400).json({ error: 'El comprobante no es una dirección web válida' });

  const concept = isNonEmptyString(note) ? note.trim() : 'Pago recibido';

  const payment = await db.prepare(`
    INSERT INTO club_ledger_entries
      (team_id, member_id, kind, concept, amount, payment_method, reference, proof_url, note, status, created_by_user_id, created_by_side)
    VALUES (?, ?, 'payment', ?, ?, ?, ?, ?, ?, 'confirmed', ?, 'team')
    RETURNING *
  `).get(
    teamId, memberId, concept, Number(amount),
    payment_method,
    isNonEmptyString(reference) ? reference.trim() : null,
    proof_url || null,
    isNonEmptyString(note) ? note.trim() : null,
    req.user.id
  );

  const balance = await settleIfPaid(teamId, memberId);
  res.status(201).json({ payment, balance });
}));

// ─── Confirmar un pago reportado por el papá ────────────────────────────────

router.post('/entries/:entryId/confirm', authRequired, asyncHandler(async (req, res) => {
  const access = await assertEntryAccess(req, res, Number(req.params.entryId));
  if (!access) return;
  const { entry } = access;

  if (entry.kind !== 'payment' || entry.status !== 'pending') {
    return res.status(400).json({ error: 'Solo se puede confirmar un pago pendiente' });
  }

  await db.prepare(`
    UPDATE club_ledger_entries
    SET status = 'confirmed', updated_at = NOW()
    WHERE id = ? AND status = 'pending'
  `).run(entry.id);

  const balance = await settleIfPaid(entry.team_id, entry.member_id);
  res.json({ ok: true, balance });
}));

// ─── Cancelar un movimiento ─────────────────────────────────────────────────

router.post('/entries/:entryId/void', authRequired, asyncHandler(async (req, res) => {
  const access = await assertEntryAccess(req, res, Number(req.params.entryId));
  if (!access) return;
  const { entry } = access;

  if (entry.kind === 'adjustment') {
    return res.status(400).json({ error: 'Un ajuste no se puede cancelar' });
  }

  const reason = isNonEmptyString(req.body?.reason) ? req.body.reason.trim() : null;

  // Rechazar un pago PENDIENTE no lleva ajuste: ese pago nunca entró al saldo
  // (ver BALANCE_SUM_SQL), así que no hay nada que revertir. Meterle un ajuste
  // le restaría al jugador un dinero que nunca se le abonó.
  const isPendingPayment = entry.kind === 'payment' && entry.status === 'pending';

  if (!isPendingPayment) {
    const direction = entry.kind === 'charge' ? 'credit' : 'debit';
    // Idempotente: si ya existe el ajuste que lo revierte, no se crea otro.
    const existingReversal = await db.prepare(
      'SELECT id FROM club_ledger_entries WHERE reverses_entry_id = ?'
    ).get(entry.id);

    if (!existingReversal) {
      await db.prepare(`
        INSERT INTO club_ledger_entries
          (team_id, member_id, kind, concept, amount, direction, note, reverses_entry_id, status, created_by_user_id, created_by_side)
        VALUES (?, ?, 'adjustment', ?, ?, ?, ?, ?, 'applied', ?, 'team')
      `).run(
        entry.team_id, entry.member_id,
        `Cancelación: ${entry.concept}`,
        entry.amount, direction, reason, entry.id, req.user.id
      );
    }
  }

  // 'rejected' en vez de 'void' para un pendiente: ver BALANCE_SUM_SQL. Un
  // pago rechazado nunca se abonó, así que no puede compartir estado con uno
  // que sí se abonó y luego se canceló.
  const nextStatus = isPendingPayment ? 'rejected' : 'void';
  if (entry.status !== nextStatus) {
    await db.prepare(`
      UPDATE club_ledger_entries
      SET status = ?, voided_at = NOW(), voided_by_user_id = ?, note = COALESCE(?, note), updated_at = NOW()
      WHERE id = ?
    `).run(nextStatus, req.user.id, reason, entry.id);
  }

  const balance = await settleIfPaid(entry.team_id, entry.member_id);
  res.json({ ok: true, balance });
}));

// ─── Padrón del club: alta, edición y baja ──────────────────────────────────
//
// Esto es lo que hace que la contabilidad funcione SIN liga. El club da de alta
// a su gente aquí y ya puede cobrarle, aunque no esté inscrito en ningún
// torneo. Nada de esto toca player_team_memberships (el roster por rama, que
// arma la liga y sirve para elegibilidad): son dos padrones distintos que solo
// comparten la tabla `players` como identidad de la persona.

function cleanText(value, max = 120) {
  if (!isNonEmptyString(value)) return null;
  return value.trim().slice(0, max);
}

// El CURP no se repite dentro de un padrón: lo validan el alta y la edición, y
// detrás está el índice único `idx_club_members_team_curp` (config/schema/), que
// es lo que de verdad lo garantiza — dos altas simultáneas pasaban las dos la
// validación (M2 de PD-27). Quien choca contra el índice recibe el mismo 409.
const CURP_REPETIDO = 'Ya tienes a alguien con ese CURP en tu padrón';
const chocaConElCurp = (err) => err?.code === '23505' && err?.constraint === 'idx_club_members_team_curp';

async function curpOcupado(teamId, curp, salvoMemberId = null) {
  const dup = await db.prepare(`
    SELECT id FROM club_members
    WHERE team_id = ? AND UPPER(curp) = UPPER(?) AND id <> ?
  `).get(teamId, curp, salvoMemberId ?? 0);
  return Boolean(dup);
}

function parseJersey(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 999 ? n : undefined; // undefined = inválido
}

router.post('/teams/:id/members', authRequired, teamClubRequired, asyncHandler(async (req, res) => {
  const teamId = req.team.id;
  const {
    display_name, birth_date, position, jersey_number, photo_url, curp,
    monthly_amount, status, group_label, tutor_name, tutor_phone, tutor_email, note,
  } = req.body;

  // Un solo campo de nombre. No hay apellido obligatorio: un club puede tener
  // a alguien registrado solo como "El Güero" y eso es información válida, no
  // un dato incompleto.
  const displayName = isNonEmptyString(display_name) ? display_name.trim() : '';

  if (!displayName) {
    return res.status(400).json({ error: 'El nombre es obligatorio' });
  }
  const jersey = parseJersey(jersey_number);
  if (jersey === undefined) return res.status(400).json({ error: 'El número debe ser un entero entre 0 y 999' });
  if (tutor_email && !isValidEmail(tutor_email)) {
    return res.status(400).json({ error: 'El correo del tutor no es válido' });
  }
  // La situación se guarda desde el alta. Antes se ignoraba: quien registrabas
  // como "Becado" nacía "Activo", y al mes siguiente "usar la cuota de cada
  // quien" le generaba un cargo. Con la mensualidad automática eso dejaría de
  // necesitar que alguien apretara un botón para cobrarle de más.
  if (status !== undefined && !ACCOUNT_STATUSES.includes(status)) {
    return res.status(400).json({ error: 'Estatus de jugador no válido' });
  }
  if (monthly_amount !== undefined && monthly_amount !== null && monthly_amount !== ''
      && (Number.isNaN(Number(monthly_amount)) || Number(monthly_amount) < 0)) {
    return res.status(400).json({ error: 'La cuota debe ser un número mayor o igual a cero' });
  }

  // El CURP sirve para no dar de alta dos veces a la misma persona en el mismo
  // club (por ejemplo al importar del roster y luego capturarla a mano). Es
  // opcional: sin él, dos personas homónimas se dan de alta sin problema, que
  // es lo correcto — el club sabe a quién tiene.
  const cleanCurp = cleanText(curp, 18);
  if (cleanCurp && await curpOcupado(teamId, cleanCurp)) {
    return res.status(409).json({ error: CURP_REPETIDO });
  }

  // UNA sola fila, en el padrón del club. Antes eran dos: una en `players` y
  // otra aquí apuntándole. Esa fila en `players` era el problema — metía al
  // cliente del club en la misma tabla que los jugadores de roster de torneo.
  //
  // 15 columnas, 15 placeholders. Se cuentan a mano a propósito: el bug de
  // `POST /leagues` (19 placeholders para 18 columnas) vivió meses tirando 500
  // en silencio porque nadie los contó.
  const member = await db.prepare(`
    INSERT INTO club_members
      (team_id, display_name, birth_date, position, jersey_number, photo_url, curp,
       share_token, monthly_amount, status, group_label, tutor_name, tutor_phone, tutor_email, note, joined_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${HOY_MX})
    RETURNING *
  `).get(
    teamId,
    displayName,
    birth_date || null,
    cleanText(position, 40),
    jersey,
    cleanText(photo_url, 500),
    cleanCurp,
    crypto.randomUUID(),
    monthly_amount === undefined || monthly_amount === null || monthly_amount === '' ? null : Number(monthly_amount),
    ACCOUNT_STATUSES.includes(status) ? status : 'activo',
    cleanText(group_label, 40),
    cleanText(tutor_name, 80),
    isNonEmptyString(tutor_phone) ? tutor_phone.replace(/[^\d+]/g, '') : null,
    cleanText(tutor_email, 120),
    cleanText(note, 200)
  ).catch((err) => {
    // Otra alta con el mismo CURP ganó la carrera entre la validación y el INSERT.
    if (chocaConElCurp(err)) return null;
    throw err;
  });
  if (!member) return res.status(409).json({ error: CURP_REPETIDO });

  // Una fila, una respuesta. Antes esto devolvía { player, account }: dos
  // mitades de la misma fila, con la forma que tenía cuando la persona vivía
  // en `players` y su ficha de cobranza aquí.
  res.status(201).json({ member });
}));

// Edición de un miembro del padrón: datos de la persona Y su ficha de cobranza
// en una sola llamada, porque en la UI es un solo formulario. Solo se tocan los
// campos que vinieron en el cuerpo — así el botón de WhatsApp puede mandar
// únicamente { mark_reminded: true } sin borrar el resto con NULLs.

router.patch('/teams/:id/members/:memberId', authRequired, teamClubRequired, asyncHandler(async (req, res) => {
  const teamId = req.team.id;
  const memberId = Number(req.params.memberId);

  const inTeam = await membersOfTeam(teamId, [memberId]);
  if (!inTeam.has(memberId)) return res.status(404).json({ error: 'Ese jugador no está en el plantel de este equipo' });


  const {
    display_name, birth_date, position, jersey_number, photo_url, curp,
    monthly_amount, status, group_label, tutor_name, tutor_phone, tutor_email, note, mark_reminded,
  } = req.body;

  if (monthly_amount !== undefined && monthly_amount !== null && monthly_amount !== '') {
    if (Number.isNaN(Number(monthly_amount)) || Number(monthly_amount) < 0) {
      return res.status(400).json({ error: 'La cuota debe ser un número mayor o igual a cero' });
    }
  }
  if (status !== undefined && !ACCOUNT_STATUSES.includes(status)) {
    return res.status(400).json({ error: 'Estatus de jugador no válido' });
  }
  if (tutor_email && !isValidEmail(tutor_email)) {
    return res.status(400).json({ error: 'El correo del tutor no es válido' });
  }

  if (display_name !== undefined && !isNonEmptyString(display_name)) {
    return res.status(400).json({ error: 'El nombre no puede quedar vacío' });
  }
  const jersey = parseJersey(jersey_number);
  if (jersey === undefined) return res.status(400).json({ error: 'El número debe ser un entero entre 0 y 999' });

  // El mismo candado del alta: hasta el 2026-12-06 editar la ficha dejaba poner
  // el CURP de otra persona del padrón (M2 de PD-27). El suyo propio no cuenta.
  const cleanCurp = curp !== undefined ? cleanText(curp, 18) : null;
  if (cleanCurp && await curpOcupado(teamId, cleanCurp, memberId)) {
    return res.status(409).json({ error: CURP_REPETIDO });
  }

  // Solo se tocan los campos que vinieron en el cuerpo — así el botón de
  // WhatsApp puede mandar únicamente { mark_reminded: true } sin borrar el
  // resto de la cuenta con NULLs.
  //
  // Antes esto eran DOS updates contra dos tablas (la persona en `players`, la
  // cuenta aquí). Ahora es uno solo: el miembro del club es una sola fila.
  const sets = [];
  const args = [];

  if (display_name !== undefined) {
    sets.push('display_name = ?'); args.push(display_name.trim());
  }

  // Datos de la persona, ahora en la misma tabla que su cuenta.
  if (birth_date !== undefined)    { sets.push('birth_date = ?');    args.push(birth_date || null); }
  if (position !== undefined)      { sets.push('position = ?');      args.push(cleanText(position, 40)); }
  if (jersey_number !== undefined) { sets.push('jersey_number = ?'); args.push(jersey); }
  if (photo_url !== undefined)     { sets.push('photo_url = ?');     args.push(cleanText(photo_url, 500)); }
  if (curp !== undefined)          { sets.push('curp = ?');          args.push(cleanCurp); }

  if (monthly_amount !== undefined) {
    sets.push('monthly_amount = ?');
    args.push(monthly_amount === '' || monthly_amount === null ? null : Number(monthly_amount));
  }
  if (status !== undefined)      { sets.push('status = ?');      args.push(status); }
  if (group_label !== undefined) { sets.push('group_label = ?'); args.push(cleanText(group_label, 40)); }
  if (note !== undefined)        { sets.push('note = ?');        args.push(cleanText(note, 200)); }
  if (tutor_name !== undefined)  { sets.push('tutor_name = ?');  args.push(isNonEmptyString(tutor_name) ? tutor_name.trim() : null); }
  if (tutor_phone !== undefined) { sets.push('tutor_phone = ?'); args.push(isNonEmptyString(tutor_phone) ? tutor_phone.replace(/[^\d+]/g, '') : null); }
  if (tutor_email !== undefined) { sets.push('tutor_email = ?'); args.push(isNonEmptyString(tutor_email) ? tutor_email.trim() : null); }
  if (mark_reminded)             { sets.push('last_reminded_at = NOW()'); }

  if (sets.length === 0) {
    return res.status(400).json({ error: 'No hay nada que actualizar' });
  }

  sets.push('updated_at = NOW()');
  args.push(teamId, memberId);

  let account;
  try {
    account = await db.prepare(`
      UPDATE club_members
      SET ${sets.join(', ')}
      WHERE team_id = ? AND id = ?
      RETURNING *
    `).get(...args);
  } catch (err) {
    if (chocaConElCurp(err)) return res.status(409).json({ error: CURP_REPETIDO });
    throw err;
  }

  res.json({ member: account });
}));

// Quitar a alguien del padrón del club.
//
// Si ya tiene movimientos NO se borra: el libro es append-only y borrar a la
// persona dejaría cargos y pagos huérfanos, o peor, descuadraría lo cobrado.
// En ese caso se le da de baja (status='baja'), que es lo que de verdad pasa
// en un club: dejó de entrenar, pero lo que pagó (o lo que quedó a deber) es
// historia y ahí se queda.
//
// Solo si nunca tuvo un movimiento se borra de verdad — el caso de "lo capturé
// mal" a los dos minutos.
//
// Antes esto tenía que revisar si la persona seguía referenciada en otros cinco
// lugares (otro club, roster de torneo, estadísticas, el libro, una cuenta de
// usuario) antes de atreverse a borrar su fila de `players`. Ya no: el miembro
// del club es una fila que solo le pertenece a este club. Borrarlo aquí no
// puede tocar el roster de ningún torneo, porque no comparten nada.
router.delete('/teams/:id/members/:memberId', authRequired, teamClubRequired, asyncHandler(async (req, res) => {
  const teamId = req.team.id;
  const memberId = Number(req.params.memberId);

  const inTeam = await membersOfTeam(teamId, [memberId]);
  if (!inTeam.has(memberId)) return res.status(404).json({ error: 'Esa persona no está en tu padrón' });

  const movements = await db.prepare(
    'SELECT 1 FROM club_ledger_entries WHERE team_id = ? AND member_id = ? LIMIT 1'
  ).get(teamId, memberId);

  if (movements) {
    await db.prepare(`
      UPDATE club_members SET status = 'baja', updated_at = NOW()
      WHERE team_id = ? AND id = ?
    `).run(teamId, memberId);
    return res.json({ ok: true, action: 'baja' });
  }

  await db.prepare('DELETE FROM club_members WHERE team_id = ? AND id = ?').run(teamId, memberId);

  res.json({ ok: true, action: 'eliminado' });
}));

// Copiar gente de un roster de torneo al padrón del club.
//
// Atajo de captura, NO un enlace. Copia los nombres una vez y ahí se acaba la
// relación: de ahí en adelante el padrón del club y el roster de la liga viven
// cada uno por su lado, y editar uno no toca al otro. Existe nada más para que
// un club que ya subió 40 jugadores por la plantilla de Excel no los tenga que
// volver a teclear.
//
// A quien ya está en el padrón se le salta (por CURP si lo hay, si no por
// nombre + apellido), así que se puede correr dos veces sin duplicar a nadie.
router.post('/teams/:id/members/import-roster', authRequired, teamClubRequired, asyncHandler(async (req, res) => {
  const teamId = req.team.id;
  const branchId = req.body?.branch_id ? Number(req.body.branch_id) : null;
  const groupLabel = cleanText(req.body?.group_label, 40);

  const enrolled = branchId
    ? await db.prepare('SELECT 1 FROM branch_teams WHERE branch_id = ? AND team_id = ?').get(branchId, teamId)
    : true;
  if (!enrolled) return res.status(400).json({ error: 'Tu equipo no está inscrito en esa rama' });

  const args = [teamId];
  let branchFilter = '';
  if (branchId) { branchFilter = 'AND ptm.branch_id = ?'; args.push(branchId); }

  const source = await db.prepare(`
    SELECT DISTINCT ON (p.id) p.id, p.first_name, p.last_name, p.birth_date,
           p.position, p.jersey_number, p.photo_url, p.curp
    FROM player_team_memberships ptm
    JOIN players p ON p.id = ptm.player_id
    WHERE ptm.team_id = ? AND ptm.end_date IS NULL ${branchFilter}
    ORDER BY p.id
  `).all(...args);

  const existing = await db.prepare(`
    SELECT UPPER(COALESCE(curp, '')) AS curp,
           UPPER(display_name) AS full_name
    FROM club_members
    WHERE team_id = ?
  `).all(teamId);
  const byCurp = new Set(existing.map((e) => e.curp).filter(Boolean));
  const byName = new Set(existing.map((e) => e.full_name));

  let imported = 0;
  for (const row of source) {
    // El CURP se limpia igual que en el alta (sin espacios, vacío = sin CURP):
    // el índice único del padrón no distingue "ABC" de " ABC" si nadie lo hace.
    const cleanCurp = cleanText(row.curp, 18);
    const curp = (cleanCurp || '').toUpperCase();
    const fullName = `${row.first_name} ${row.last_name}`.toUpperCase();
    if ((curp && byCurp.has(curp)) || byName.has(fullName)) continue;

    // Se COPIA el texto, no se enlaza la fila. Ese siempre fue el criterio, y
    // ahora el esquema lo hace literal: del roster de torneo sale un nombre y
    // aquí nace un miembro del club que no tiene ninguna relación con aquella
    // fila. Si mañana la liga lo mueve de rama o lo da de baja del roster, el
    // club lo sigue teniendo y cobrándole sin enterarse — y al revés también.
    try {
      await db.prepare(`
        INSERT INTO club_members
          (team_id, display_name, birth_date, position, jersey_number, photo_url, curp,
           share_token, group_label, joined_date)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ${HOY_MX})
      `).run(
        teamId,
        `${row.first_name} ${row.last_name}`.trim(),
        row.birth_date, row.position, row.jersey_number, row.photo_url, cleanCurp,
        crypto.randomUUID(), groupLabel
      );
    } catch (err) {
      // Alguien la dio de alta con ese CURP mientras corría la importación: ya
      // está en el padrón, que es lo que se buscaba. Cuenta como saltada.
      if (chocaConElCurp(err)) continue;
      throw err;
    }

    if (curp) byCurp.add(curp);
    byName.add(fullName);
    imported++;
  }

  res.status(201).json({ imported, skipped: source.length - imported });
}));

// Regenerar el link del papá (si se filtró en un grupo equivocado). El token
// viejo deja de funcionar en cuanto se reemplaza.
router.post('/teams/:id/members/:memberId/rotate-token', authRequired, teamClubRequired, asyncHandler(async (req, res) => {
  const teamId = req.team.id;
  const memberId = Number(req.params.memberId);

  const inTeam = await membersOfTeam(teamId, [memberId]);
  if (!inTeam.has(memberId)) return res.status(404).json({ error: 'Ese jugador no está en el plantel de este equipo' });

  const account = await db.prepare(`
    UPDATE club_members
    SET share_token = ?, updated_at = NOW()
    WHERE team_id = ? AND id = ?
    RETURNING share_token
  `).get(crypto.randomUUID(), teamId, memberId);

  res.json({ share_token: account.share_token });
}));

// ─── Ajustes del equipo ─────────────────────────────────────────────────────

// Solo se tocan los campos que vinieron en el cuerpo, igual que el PATCH de un
// miembro del padrón.
//
// Antes esto hacía Boolean(req.body?.player_billing_reminders_enabled) sin
// preguntar si la clave venía: en cuanto el panel mandó el interruptor del
// ciclo mensual, ese mismo PATCH apagaba los recordatorios en silencio.
router.patch('/teams/:id/settings', authRequired, teamClubRequired, asyncHandler(async (req, res) => {
  const {
    player_billing_reminders_enabled: recordatorios,
    monthly_charge_enabled: cicloActivo,
    monthly_charge_day: diaDeCobro,
  } = req.body || {};

  let dia;
  if (diaDeCobro !== undefined && diaDeCobro !== null && diaDeCobro !== '') {
    dia = Number(diaDeCobro);
    if (!Number.isInteger(dia) || dia < 1 || dia > 28) {
      return res.status(400).json({
        error: 'La fecha de pago debe ser un día del 1 al 28. Los días 29, 30 y 31 no existen en todos los meses.',
      });
    }
  }

  // Encender el ciclo sin fecha de pago dejaría al generador sin saber cuándo
  // cobrar, y el club creería que ya quedó configurado.
  const diaFinal = dia !== undefined ? dia : req.team.monthly_charge_day;
  if (cicloActivo === true && !diaFinal) {
    return res.status(400).json({ error: 'Antes de activar el cobro automático hay que elegir la fecha de pago' });
  }

  const sets = [];
  const args = [];

  if (recordatorios !== undefined) {
    sets.push('player_billing_reminders_enabled = ?');
    args.push(Boolean(recordatorios));
  }
  if (dia !== undefined) {
    sets.push('monthly_charge_day = ?');
    args.push(dia);
  }
  if (cicloActivo !== undefined) {
    sets.push('monthly_charge_enabled = ?');
    args.push(Boolean(cicloActivo));
    // El ancla se mueve SOLO en la transición apagado → encendido, y se
    // compara contra el valor que la fila tiene AHORA (el UPDATE lee el valor
    // viejo de la columna). Es lo que impide que un club que apagó el ciclo en
    // marzo y lo vuelve a encender en diciembre reciba un mes retroactivo.
    sets.push(`monthly_charge_started_on = CASE
      WHEN ?::boolean = TRUE AND monthly_charge_enabled = FALSE THEN ${HOY_MX}
      ELSE monthly_charge_started_on END`);
    args.push(Boolean(cicloActivo));
  }

  if (sets.length === 0) return res.status(400).json({ error: 'No hay nada que actualizar' });

  args.push(req.team.id);
  const team = await db.prepare(`
    UPDATE teams SET ${sets.join(', ')}
    WHERE id = ?
    RETURNING player_billing_reminders_enabled, monthly_charge_enabled,
              monthly_charge_day, monthly_charge_started_on
  `).get(...args);

  // Al encender el ciclo se genera de inmediato, para que el tesorero vea el
  // resultado en la misma pantalla en vez de esperar a un cron que no controla.
  let ciclo = { created: 0, error: null };
  if (cicloActivo === true) {
    ultimaCorridaPorEquipo.delete(req.team.id);
    ciclo = await runMonthlyChargeGeneration(db, { teamId: req.team.id });
  }

  res.json({ ...team, billing_cycle: { last_run_created: ciclo.created, last_run_failed: Boolean(ciclo.error) } });
}));

// ─── Estado de cuenta público del jugador (SIN sesión) ──────────────────────
//
// Esto es lo que el papá abre desde WhatsApp. No hay login de por medio: el
// token ES la credencial. Por eso la respuesta se arma a mano campo por campo
// en vez de devolver la fila completa — de aquí nunca debe salir el teléfono
// del tutor, el id interno del jugador, ni rastro de ningún otro jugador.

async function loadAccountByToken(shareToken) {
  if (!isNonEmptyString(shareToken)) return null;
  return db.prepare(`
    SELECT a.team_id, a.id AS member_id, a.monthly_amount, a.status, a.display_name,
           a.photo_url, a.jersey_number,
           t.name AS team_name, t.logo_url AS team_logo_url, t.brand_color,
           t.contact_phone AS team_phone, t.contact_email AS team_email
    FROM club_members a
    JOIN teams   t ON t.id = a.team_id
    WHERE a.share_token = ?
  `).get(String(shareToken).trim());
}

router.get('/statement/:shareToken', publicStatementLimiter, asyncHandler(async (req, res) => {
  const account = await loadAccountByToken(req.params.shareToken);
  if (!account) return res.status(404).json({ error: 'Este estado de cuenta no existe o fue reemplazado' });

  const entries = await db.prepare(`
    -- Sin la columna note: es la nota INTERNA del tesorero ("la mamá pidió prórroga"),
    -- y el campo que la captura promete que no aparece aquí. No se pintaba,
    -- pero viajaba en el JSON y se leía con la pestaña de red del navegador.
    SELECT id, kind, category, concept, amount, currency, due_date, period_label, status,
           direction, payment_method, reference, proof_url, reverses_entry_id,
           voided_at, created_at
    FROM club_ledger_entries
    WHERE team_id = ? AND member_id = ?
    ORDER BY created_at ASC, id ASC
  `).all(account.team_id, account.member_id);

  const agg = await db.prepare(`
    SELECT ${BALANCE_SUM_SQL} AS balance,
           MIN(CASE WHEN kind = 'charge' AND status = 'open' THEN due_date END) AS next_due_date,
           COALESCE(SUM(CASE WHEN kind = 'charge' AND status = 'open' AND due_date < ${HOY_MX} THEN amount ELSE 0 END), 0) AS overdue_charges
    FROM club_ledger_entries
    WHERE team_id = ? AND member_id = ?
  `).get(account.team_id, account.member_id);

  const balance = Number(agg?.balance || 0);
  const hasPending = entries.some((e) => e.kind === 'payment' && e.status === 'pending');

  res.json({
    member: {
      display_name: account.display_name,
      photo_url: account.photo_url,
      jersey_number: account.jersey_number,
    },
    team: {
      name: account.team_name,
      logo_url: account.team_logo_url,
      brand_color: account.brand_color,
      contact_phone: account.team_phone,
      contact_email: account.team_email,
    },
    monthly_amount: account.monthly_amount,
    balance,
    currency: 'MXN',
    next_due_date: agg?.next_due_date || null,
    overdue_amount: Math.min(Number(agg?.overdue_charges || 0), Math.max(-balance, 0)),
    has_pending_payment: hasPending,
    payment_methods: PAYMENT_METHODS,
    entries,
  });
}));

// El papá reporta su pago. Nace 'pending': NO baja el saldo hasta que el club
// lo confirma. Es el reemplazo directo de mandar la captura por WhatsApp y que
// el tesorero la anote en su Excel.
router.post('/statement/:shareToken/report-payment', reportPaymentLimiter, asyncHandler(async (req, res) => {
  const account = await loadAccountByToken(req.params.shareToken);
  if (!account) return res.status(404).json({ error: 'Este estado de cuenta no existe o fue reemplazado' });

  const { amount, payment_method, reference, proof_url, note } = req.body;
  if (amount === undefined || amount === null || amount === '' || Number.isNaN(Number(amount)) || Number(amount) <= 0) {
    return res.status(400).json({ error: 'El monto debe ser un número mayor a cero' });
  }
  if (!PAYMENT_METHODS.includes(payment_method)) return res.status(400).json({ error: 'Método de pago no válido' });
  if (proof_url && !isValidUrl(proof_url)) return res.status(400).json({ error: 'El comprobante no es una dirección web válida' });

  // Un pago pendiente a la vez por jugador: si el papá le da dos veces al
  // botón, o reporta de nuevo antes de que el club revise, no se le llena la
  // bandeja al tesorero de duplicados que luego tiene que rechazar a mano.
  const alreadyPending = await db.prepare(`
    SELECT id FROM club_ledger_entries
    WHERE team_id = ? AND member_id = ? AND kind = 'payment' AND status = 'pending'
  `).get(account.team_id, account.member_id);
  if (alreadyPending) {
    return res.status(409).json({ error: 'Ya tienes un pago esperando confirmación del club. Espera a que lo revisen.' });
  }

  const memberName = account.display_name;

  await db.prepare(`
    INSERT INTO club_ledger_entries
      (team_id, member_id, kind, concept, amount, payment_method, reference, proof_url, note, status, created_by_side)
    VALUES (?, ?, 'payment', ?, ?, ?, ?, ?, ?, 'pending', 'player')
  `).run(
    account.team_id, account.member_id,
    'Pago reportado por el jugador',
    Number(amount),
    payment_method,
    isNonEmptyString(reference) ? reference.trim() : null,
    proof_url || null,
    isNonEmptyString(note) ? note.trim() : null
  );

  await notifyTeam(
    account.team_id,
    'player_payment_reported',
    'Un pago espera tu confirmación 🧾',
    `${memberName} reportó un pago de ${formatMoney(amount)} (${payment_method}). `
      + `Revísalo en Finanzas para que se aplique a su estado de cuenta.`,
    { member_id: account.member_id }
  );

  res.status(201).json({ ok: true });
}));

// Mismo caso que en el libro de la liga: el papá que se equivocó al reportar no
// se puede quedar atorado esperando a que el club lo rechace. Solo retira lo
// que reportó él (created_by_side='player'), nunca un pago que capturó el club.
router.post('/statement/:shareToken/withdraw-payment', reportPaymentLimiter, asyncHandler(async (req, res) => {
  const account = await loadAccountByToken(req.params.shareToken);
  if (!account) return res.status(404).json({ error: 'Este estado de cuenta no existe o fue reemplazado' });

  const pending = await db.prepare(`
    SELECT id FROM club_ledger_entries
    WHERE team_id = ? AND member_id = ? AND kind = 'payment'
      AND status = 'pending' AND created_by_side = 'player'
  `).get(account.team_id, account.member_id);

  if (!pending) return res.status(404).json({ error: 'No tienes ningún pago esperando confirmación' });

  await db.prepare(`
    UPDATE club_ledger_entries
    SET status = 'withdrawn', voided_at = NOW(),
        note = 'Retirado por el jugador antes de confirmarse', updated_at = NOW()
    WHERE id = ?
  `).run(pending.id);

  res.json({ ok: true });
}));

// Subida del comprobante por parte del papá. No puede usar POST /api/upload
// porque ese exige sesión y aquí no hay cuenta: el share_token es la
// credencial, igual que en los dos endpoints de arriba.
//
// Nota de privacidad: la URL que devuelve Cloudinary es pública para quien la
// tenga (no hay firma). Es el mismo trato que ya recibe proof_url en la
// cobranza liga→equipo, y el archivo va a una carpeta aparte para poder
// aplicarle una política distinta más adelante sin tocar los logos.
const proofUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/^image\//.test(file.mimetype)) cb(null, true);
    else cb(new Error('Solo se permiten archivos de imagen'));
  },
});

router.post('/statement/:shareToken/upload-proof', reportPaymentLimiter, proofUpload.single('file'), async (req, res) => {
  try {
    const account = await loadAccountByToken(req.params.shareToken);
    if (!account) return res.status(404).json({ error: 'Este estado de cuenta no existe o fue reemplazado' });
    if (!req.file) return res.status(400).json({ error: 'No se recibió ningún archivo' });

    if (!ensureCloudinaryConfigured()) {
      return res.status(500).json({ error: 'El almacenamiento de imágenes no está configurado. Avísale a tu club.' });
    }

    // Sin recorte cuadrado: un comprobante suele ser una captura alta y
    // angosta, y encajarla en 800x800 dejaría el monto ilegible. Solo se le
    // pone un techo generoso para que nadie suba un archivo enorme.
    const result = await uploadBufferToCloudinary(req.file.buffer, {
      folder: 'lifa-app/comprobantes',
      transformation: [{ width: 1600, height: 1600, crop: 'limit' }],
    });
    res.status(201).json({ url: result.secure_url });
  } catch (err) {
    console.error('Error subiendo comprobante:', err);
    res.status(502).json({ error: 'No se pudo subir el comprobante. Intenta de nuevo.' });
  }
});

export default router;
