// Con qué reglas se compite en una rama: fases, clasificación, tabla de
// posiciones, modo ONEFA y títulos.
import express from 'express';
import db from '../../config/db.js';
import { authRequired } from '../../middleware/auth.js';
import { branchOwnerRequired, phaseOwnerRequired, titleOwnerRequired } from '../../middleware/ownership.js';
import { isNonEmptyString } from '../../utils/validation.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { PHASE_TYPES, PHASE_TYPE_KEYS } from '../../utils/matchPhase.js';
import { TIEBREAKER_CATALOG, TIEBREAKER_PRESETS, MULTI_TEAM_MODES } from '../../utils/standings.js';
import { buildBranchStandings } from '../../utils/branchStandings.js';
import { ONEFA_LEAGUE_ID, ONEFA_CHOICES, defaultChoice, blockedReason, planOnefaMode } from '../../utils/onefaMode.js';
import { toNull } from './shared.js';

const router = express.Router();

// ── Fases, títulos y tabla de posiciones ─────────────────────────────────
//
// Las tres cosas viven juntas porque son el mismo modelo: la FASE dice qué
// juegos cuentan, la TABLA los cuenta, y el TÍTULO dice a qué nivel de esa
// tabla (o de qué partido) sale un campeón. Ver utils/standings.js para el
// reglamento de desempates y utils/branchStandings.js para el armado.

// Catálogo para poblar los selectores del panel. Es estático — sale del
// código, no de la base — así que el frontend no tiene que repetir la lista
// de criterios ni las etiquetas: si mañana se agrega un criterio nuevo al
// catálogo, aparece solo en el panel sin tocar el frontend.
router.get('/standings-catalog', authRequired, asyncHandler(async (req, res) => {
  res.json({
    tiebreakers: Object.entries(TIEBREAKER_CATALOG).map(([key, def]) => ({
      key, label: def.label, help: def.help || null, universe: def.universe,
    })),
    presets: Object.entries(TIEBREAKER_PRESETS).map(([key, p]) => ({
      key, label: p.label, description: p.description,
      tiebreakers: p.tiebreakers, multi_team_mode: p.multi_team_mode,
      points_win: p.points_win ?? null,
      points_draw: p.points_draw ?? null,
      points_loss: p.points_loss ?? null,
    })),
    phase_types: Object.entries(PHASE_TYPES).map(([key, p]) => ({
      key, label: p.label, counts_for_standings: p.counts_for_standings,
    })),
  });
}));

// --- Fases ---
router.get('/branches/:branchId/phases', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  const phases = await db.prepare(`
    SELECT p.*,
           (SELECT COUNT(*)::int FROM matches m WHERE m.phase_id = p.id) AS match_count
    FROM phases p
    WHERE p.branch_id = ?
    ORDER BY p.sort_order ASC, p.id ASC
  `).all(req.branch.id);

  // Las reglas de clasificación van aparte y no en un LEFT JOIN: desde que
  // hay una por conferencia, una fase puede tener varias, y el JOIN repetiría
  // la fase una vez por regla.
  const rules = await db.prepare(`
    SELECT q.id, q.phase_id, q.conference_id, cf.name AS conference_name,
           q.from_scope, q.top_n, q.plus_best_n, q.of_rank, q.target_phase_id,
           q.cross_tiebreakers
    FROM phase_qualifications q
    JOIN phases p ON p.id = q.phase_id
    LEFT JOIN conferences cf ON cf.id = q.conference_id
    WHERE p.branch_id = ?
    ORDER BY q.conference_id NULLS FIRST, q.id ASC
  `).all(req.branch.id);
  for (const p of phases) p.qualifications = rules.filter((r) => r.phase_id === p.id);

  // Las jornadas que ya existen en el calendario de esta rama, y cuántos de
  // sus partidos siguen SIN fase propia. Es lo que permite crear una fase y
  // adoptar de un golpe los partidos que ya la tenían escrita como texto —
  // sin esto, una liga con 133 partidos tendría que editarlos uno por uno.
  const weekLabels = await db.prepare(`
    SELECT UPPER(COALESCE(m.week_label, '')) AS label,
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE m.phase_id IS NULL)::int AS unassigned
    FROM matches m
    WHERE m.branch_id = ? AND m.is_draft = FALSE AND m.week_label IS NOT NULL AND m.week_label <> ''
    GROUP BY 1
    ORDER BY 1
  `).all(req.branch.id);

  res.json({ phases, week_labels: weekLabels });
}));

router.post('/branches/:branchId/phases', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  const { name, type, counts_for_standings, sort_order, adopt_week_labels } = req.body;
  if (!isNonEmptyString(name)) return res.status(400).json({ error: 'El nombre de la fase es obligatorio' });
  if (type !== undefined && !PHASE_TYPE_KEYS.includes(type)) {
    return res.status(400).json({ error: 'Tipo de fase no válido' });
  }

  const phaseType = type || 'regular';
  // Si no se dice explícitamente, el default lo pone el TIPO de fase: una
  // eliminatoria nace sin contar para la tabla, una regular contando. Que se
  // pueda cambiar es a propósito: hay ligas donde el repechaje sí suma.
  const counts = counts_for_standings === undefined
    ? PHASE_TYPES[phaseType].counts_for_standings
    : Boolean(counts_for_standings);

  const result = await db.prepare(`
    INSERT INTO phases (branch_id, name, type, counts_for_standings, sort_order)
    VALUES (?, ?, ?, ?, ?)
  `).run(req.branch.id, name.trim(), phaseType, counts, sort_order || 0);

  // Adopción opcional: los partidos de estas jornadas pasan a esta fase. Solo
  // toca los que NO tienen fase todavía — una fase ya asignada a mano manda
  // sobre esto y no se pisa nunca.
  let adopted = 0;
  const labels = Array.isArray(adopt_week_labels)
    ? adopt_week_labels.filter((l) => typeof l === 'string' && l.trim()).map((l) => l.trim().toUpperCase())
    : [];
  if (labels.length) {
    const upd = await db.prepare(`
      UPDATE matches SET phase_id = ?
      WHERE branch_id = ? AND phase_id IS NULL
        AND UPPER(COALESCE(week_label, '')) = ANY(?)
    `).run(result.lastInsertRowid, req.branch.id, labels);
    adopted = upd.changes;
  }

  const phase = await db.prepare('SELECT * FROM phases WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ ...phase, adopted });
}));

router.put('/phases/:phaseId', authRequired, phaseOwnerRequired, asyncHandler(async (req, res) => {
  const { name, type, counts_for_standings, sort_order } = req.body;
  if (name !== undefined && !isNonEmptyString(name)) {
    return res.status(400).json({ error: 'El nombre de la fase no puede estar vacío' });
  }
  if (type !== undefined && !PHASE_TYPE_KEYS.includes(type)) {
    return res.status(400).json({ error: 'Tipo de fase no válido' });
  }

  await db.prepare(`
    UPDATE phases SET
      name                 = COALESCE(?, name),
      type                 = COALESCE(?, type),
      counts_for_standings = COALESCE(?, counts_for_standings),
      sort_order           = COALESCE(?, sort_order)
    WHERE id = ?
  `).run(
    toNull(name ? name.trim() : name),
    toNull(type),
    counts_for_standings === undefined ? null : Boolean(counts_for_standings),
    toNull(sort_order),
    req.phase.id,
  );

  res.json(await db.prepare('SELECT * FROM phases WHERE id = ?').get(req.phase.id));
}));

// Borrar una fase NO borra sus partidos: quedan con phase_id en NULL y su
// fase vuelve a derivarse de week_label, que es el respaldo de siempre.
// Es lo mismo que hace el borrado de una conferencia con sus partidos.
router.delete('/phases/:phaseId', authRequired, phaseOwnerRequired, asyncHandler(async (req, res) => {
  await db.prepare('DELETE FROM phases WHERE id = ?').run(req.phase.id);
  res.json({ ok: true });
}));

// Regla de clasificación de una fase: "de esta fase pasan los primeros N de
// cada grupo / conferencia / de la tabla general". Es UNA por fase y
// conferencia (si ya había, se reemplaza) — dos reglas para las mismas tablas
// no describirían nada, se contradirían. `conference_id` en null es la regla
// de toda la rama; con valor, solo vale para las tablas de esa conferencia.
router.put('/phases/:phaseId/qualification', authRequired, phaseOwnerRequired, asyncHandler(async (req, res) => {
  const { from_scope, top_n, plus_best_n, of_rank, target_phase_id, conference_id, cross_tiebreakers } = req.body;

  if (!['branch', 'conference', 'group'].includes(from_scope)) {
    return res.status(400).json({ error: 'El alcance debe ser rama, conferencia o grupo' });
  }
  const topN = Number(top_n);
  if (!Number.isInteger(topN) || topN < 1) {
    return res.status(400).json({ error: 'Cuántos clasifican debe ser un número de 1 o más' });
  }
  const plusN = plus_best_n === undefined || plus_best_n === null || plus_best_n === '' ? 0 : Number(plus_best_n);
  if (!Number.isInteger(plusN) || plusN < 0) {
    return res.status(400).json({ error: 'Los lugares extra deben ser 0 o más' });
  }

  if (target_phase_id) {
    const target = await db.prepare('SELECT id FROM phases WHERE id = ? AND branch_id = ?')
      .get(Number(target_phase_id), req.branch.id);
    if (!target) return res.status(400).json({ error: 'La fase de destino no existe en esta rama' });
  }

  const confId = conference_id === undefined || conference_id === null || conference_id === '' ? null : Number(conference_id);
  if (confId !== null) {
    const conf = await db.prepare('SELECT id FROM conferences WHERE id = ? AND branch_id = ?')
      .get(confId, req.branch.id);
    if (!conf) return res.status(400).json({ error: 'La conferencia no es de esta rama' });
  }

  // Con qué se comparan los lugares extra. Solo criterios generales: esos
  // equipos quizá nunca jugaron entre sí (ver computeQualification).
  let cross = null;
  if (cross_tiebreakers !== undefined && cross_tiebreakers !== null) {
    if (!Array.isArray(cross_tiebreakers) || !cross_tiebreakers.length
      || cross_tiebreakers.some((k) => TIEBREAKER_CATALOG[k]?.universe !== 'all')) {
      return res.status(400).json({ error: 'Los lugares extra solo se comparan con criterios generales del catálogo' });
    }
    cross = JSON.stringify(cross_tiebreakers);
  }

  await db.prepare('DELETE FROM phase_qualifications WHERE phase_id = ? AND conference_id IS NOT DISTINCT FROM ?::int')
    .run(req.phase.id, confId);
  await db.prepare(`
    INSERT INTO phase_qualifications
      (phase_id, conference_id, from_scope, top_n, plus_best_n, of_rank, target_phase_id, cross_tiebreakers)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb)
  `).run(
    req.phase.id, confId, from_scope, topN, plusN,
    // `of_rank` solo significa algo si hay lugares extra: es "qué lugar se
    // compara entre tablas" (3 = los mejores terceros). Sin lugares extra no
    // hay nada que comparar, así que se guarda en null.
    plusN > 0 ? (Number(of_rank) || topN + 1) : null,
    target_phase_id ? Number(target_phase_id) : null,
    plusN > 0 ? cross : null,
  );

  res.json(await db.prepare('SELECT * FROM phase_qualifications WHERE phase_id = ? AND conference_id IS NOT DISTINCT FROM ?::int')
    .get(req.phase.id, confId));
}));

// Borra la regla de UNA conferencia (`?conference_id=`), o la de toda la rama
// si no se dice ninguna. Las de las otras conferencias no se tocan.
router.delete('/phases/:phaseId/qualification', authRequired, phaseOwnerRequired, asyncHandler(async (req, res) => {
  const confId = req.query.conference_id ? Number(req.query.conference_id) : null;
  await db.prepare('DELETE FROM phase_qualifications WHERE phase_id = ? AND conference_id IS NOT DISTINCT FROM ?::int')
    .run(req.phase.id, confId);
  res.json({ ok: true });
}));

// --- Configuración de la tabla ---
router.put('/branches/:branchId/standings-config', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  const {
    standings_levels, tiebreakers, tiebreaker_mode, tiebreakers_by_level,
    points_win, points_draw, points_loss,
  } = req.body;

  const LEVELS = ['branch', 'conference', 'group'];
  if (standings_levels !== undefined) {
    if (!Array.isArray(standings_levels) || standings_levels.some((l) => !LEVELS.includes(l))) {
      return res.status(400).json({ error: 'Los niveles de la tabla deben ser rama, conferencia o grupo' });
    }
  }

  // Misma validación para la lista de la rama y para la de cada nivel, en un
  // solo lugar: si un criterio desconocido se colara, la tabla se ordenaría
  // ignorándolo en silencio, que es la peor forma de fallar.
  const listaInvalida = (lista) => {
    if (!Array.isArray(lista) || !lista.length) return 'Hace falta al menos un criterio de desempate';
    const unknown = lista.find((k) => !TIEBREAKER_CATALOG[k]);
    return unknown ? `Criterio de desempate desconocido: ${unknown}` : null;
  };

  if (tiebreakers !== undefined) {
    const error = listaInvalida(tiebreakers);
    if (error) return res.status(400).json({ error });
  }
  if (tiebreaker_mode !== undefined && !MULTI_TEAM_MODES.includes(tiebreaker_mode)) {
    return res.status(400).json({ error: `El modo de empate múltiple debe ser uno de: ${MULTI_TEAM_MODES.join(', ')}` });
  }

  // Reglamento propio por nivel. Se manda el mapa COMPLETO: lo que no venga
  // se borra, y {} devuelve todos los niveles a heredar el de la rama. Es a
  // propósito — un merge parcial haría imposible quitar un nivel sin inventar
  // un valor centinela.
  if (tiebreakers_by_level !== undefined) {
    if (tiebreakers_by_level === null || typeof tiebreakers_by_level !== 'object' || Array.isArray(tiebreakers_by_level)) {
      return res.status(400).json({ error: 'El reglamento por nivel debe venir como un objeto por nivel' });
    }
    for (const [nivel, cfg] of Object.entries(tiebreakers_by_level)) {
      if (!LEVELS.includes(nivel)) {
        return res.status(400).json({ error: `Nivel desconocido: ${nivel}` });
      }
      const error = listaInvalida(cfg?.tiebreakers);
      if (error) return res.status(400).json({ error: `${error} (en el nivel ${nivel})` });
      if (cfg.multi_team_mode !== undefined && !MULTI_TEAM_MODES.includes(cfg.multi_team_mode)) {
        return res.status(400).json({ error: `El modo de empate múltiple del nivel ${nivel} debe ser uno de: ${MULTI_TEAM_MODES.join(', ')}` });
      }
    }
  }

  // Los tres puntos van juntos o no van: dejar points_win puesto y
  // points_draw en NULL daría una tabla que suma con un reglamento a medias.
  const pointsGiven = [points_win, points_draw, points_loss].filter((v) => v !== undefined && v !== null);
  if (pointsGiven.length && pointsGiven.length < 3) {
    return res.status(400).json({ error: 'Para usar sistema de puntos hay que definir los tres valores (ganar, empatar, perder)' });
  }

  await db.prepare(`
    UPDATE branches SET
      standings_levels = COALESCE(?::jsonb, standings_levels),
      tiebreakers      = COALESCE(?::jsonb, tiebreakers),
      tiebreaker_mode  = COALESCE(?, tiebreaker_mode),
      tiebreakers_by_level = CASE WHEN ?::boolean THEN ?::jsonb ELSE tiebreakers_by_level END,
      points_win       = ?,
      points_draw      = ?,
      points_loss      = ?
    WHERE id = ?
  `).run(
    standings_levels === undefined ? null : JSON.stringify(standings_levels),
    tiebreakers === undefined ? null : JSON.stringify(tiebreakers),
    toNull(tiebreaker_mode),
    // Dos parámetros para una columna: el primero dice si esta petición toca
    // el mapa por nivel y el segundo trae el valor. Hace falta porque aquí
    // null SIGNIFICA algo ("quítalo todo"), así que el COALESCE que usan las
    // demás columnas para decir "no tocar" no sirve.
    tiebreakers_by_level !== undefined,
    tiebreakers_by_level === undefined || !Object.keys(tiebreakers_by_level).length
      ? null
      : JSON.stringify(tiebreakers_by_level),
    points_win ?? null,
    points_draw ?? null,
    points_loss ?? null,
    req.branch.id,
  );

  res.json(await db.prepare('SELECT * FROM branches WHERE id = ?').get(req.branch.id));
}));

// --- Modo ONEFA ---
//
// La competencia completa de ONEFA de un clic (README, "Modo ONEFA"). El plan
// sale de utils/onefaMode.js, que es puro; aquí solo se lee la estructura de
// la rama y se escribe el plan. Solo existe para la liga ONEFA, y eso se
// revisa también al aplicar: esconder el botón no basta.
async function estructuraParaOnefa(branchId) {
  const conferences = await db.prepare(`
    SELECT id, name FROM conferences WHERE branch_id = ? ORDER BY sort_order ASC, id ASC
  `).all(branchId);
  const groups = await db.prepare(`
    SELECT g.id, g.name, g.conference_id
    FROM groups g
    JOIN conferences cf ON cf.id = g.conference_id
    WHERE cf.branch_id = ?
    ORDER BY g.sort_order ASC, g.name ASC
  `).all(branchId);
  const counts = await db.prepare(`
    SELECT (SELECT COUNT(*)::int FROM phases WHERE branch_id = ?) AS phases,
           (SELECT COUNT(*)::int FROM titles WHERE branch_id = ?) AS titles
  `).get(branchId, branchId);
  return {
    conferences: conferences.map((c) => ({ ...c, groups: groups.filter((g) => g.conference_id === c.id) })),
    counts,
  };
}

router.get('/branches/:branchId/onefa-mode', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  if (req.league.id !== ONEFA_LEAGUE_ID) return res.json({ available: false });

  const { conferences, counts } = await estructuraParaOnefa(req.branch.id);
  const { plan, error } = planOnefaMode({ conferences });
  res.json({
    available: true,
    blocked_reason: blockedReason(counts) || error || null,
    choices: Object.entries(ONEFA_CHOICES).map(([key, c]) => ({ key, label: c.label })),
    conferences: conferences.map((c) => ({
      id: c.id,
      name: c.name,
      groups: c.groups.map((g) => g.name),
      choice: defaultChoice(c),
      can_use_groups: c.groups.length >= 2,
    })),
    plan: plan || null,
  });
}));

router.post('/branches/:branchId/onefa-mode', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  if (req.league.id !== ONEFA_LEAGUE_ID) {
    return res.status(403).json({ error: 'El Modo ONEFA solo está disponible en la liga ONEFA' });
  }

  const { conferences, counts } = await estructuraParaOnefa(req.branch.id);
  const bloqueo = blockedReason(counts);
  if (bloqueo) return res.status(409).json({ error: bloqueo });

  const { plan, error } = planOnefaMode({ conferences, choices: req.body?.choices || {} });
  if (error) return res.status(400).json({ error });

  // Todo en UNA sentencia: del otro lado hay un pooler en modo transacción y
  // cada db.prepare toma su propia conexión, así que repartirlo en varias
  // llamadas podía dejar una rama con fases y sin títulos. `guard` repite la
  // revisión de arriba dentro de la sentencia: si entre las dos alguien creó
  // una fase, no se escribe nada y se contesta 409.
  //
  // La clasificación y el título apuntan a su fase por NOMBRE, que es único
  // dentro del plan: las fases no existen hasta que esta misma sentencia las
  // crea, y el RETURNING de `fases` es lo único que trae sus ids.
  const resultado = await db.prepare(`
    WITH guard AS (
      SELECT b.id FROM branches b
      WHERE b.id = ?
        AND NOT EXISTS (SELECT 1 FROM phases ph WHERE ph.branch_id = b.id)
        AND NOT EXISTS (SELECT 1 FROM titles ti WHERE ti.branch_id = b.id)
    ), config AS (
      UPDATE branches SET
        standings_levels     = ?::jsonb,
        tiebreakers          = ?::jsonb,
        tiebreaker_mode      = ?,
        tiebreakers_by_level = NULL,
        points_win           = NULL,
        points_draw          = NULL,
        points_loss          = NULL
      WHERE id IN (SELECT id FROM guard)
      RETURNING id
    ), fases AS (
      INSERT INTO phases (branch_id, name, type, counts_for_standings, sort_order)
      SELECT g.id, f.name, f.type, f.counts_for_standings, f.sort_order
      FROM guard g
      CROSS JOIN jsonb_to_recordset(?::jsonb)
        AS f(name TEXT, type TEXT, counts_for_standings BOOLEAN, sort_order INTEGER)
      RETURNING id, name
    ), reglas AS (
      INSERT INTO phase_qualifications
        (phase_id, conference_id, from_scope, top_n, plus_best_n, of_rank, target_phase_id, cross_tiebreakers)
      SELECT origen.id, q.conference_id, q.from_scope, q.top_n, q.plus_best_n, q.of_rank, destino.id, q.cross_tiebreakers
      FROM jsonb_to_recordset(?::jsonb)
        AS q(phase TEXT, target TEXT, conference_id INTEGER, from_scope TEXT,
             top_n INTEGER, plus_best_n INTEGER, of_rank INTEGER, cross_tiebreakers JSONB)
      JOIN fases origen ON origen.name = q.phase
      LEFT JOIN fases destino ON destino.name = q.target
      RETURNING id
    ), titulos AS (
      INSERT INTO titles (branch_id, name, scope, decided_by, phase_id, sort_order)
      SELECT g.id, t.name, t.scope, t.decided_by, f.id, t.sort_order
      FROM guard g
      CROSS JOIN jsonb_to_recordset(?::jsonb)
        AS t(name TEXT, scope TEXT, decided_by TEXT, phase TEXT, sort_order INTEGER)
      JOIN fases f ON f.name = t.phase
      RETURNING id
    )
    SELECT (SELECT COUNT(*) FROM config)::int  AS aplicado,
           (SELECT COUNT(*) FROM fases)::int   AS fases,
           (SELECT COUNT(*) FROM reglas)::int  AS reglas,
           (SELECT COUNT(*) FROM titulos)::int AS titulos
  `).get(
    req.branch.id,
    JSON.stringify(plan.standings.standings_levels),
    JSON.stringify(plan.standings.tiebreakers),
    plan.standings.tiebreaker_mode,
    JSON.stringify(plan.phases),
    JSON.stringify(plan.qualifications),
    JSON.stringify(plan.titles),
  );

  if (!resultado?.aplicado) {
    return res.status(409).json({ error: 'Alguien acaba de crear fases o títulos en esta rama: vuelve a abrir la competencia' });
  }
  res.json({ ok: true, ...resultado });
}));

// --- Títulos ---
router.get('/branches/:branchId/titles', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  res.json(await db.prepare(`
    SELECT ti.*, ph.name AS phase_name
    FROM titles ti
    LEFT JOIN phases ph ON ph.id = ti.phase_id
    WHERE ti.branch_id = ?
    ORDER BY ti.sort_order ASC, ti.id ASC
  `).all(req.branch.id));
}));

router.post('/branches/:branchId/titles', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  const { name, scope, decided_by, phase_id, sort_order } = req.body;
  const error = await validateTitle({ name, scope, decided_by, phase_id, branchId: req.branch.id });
  if (error) return res.status(400).json({ error });

  const by = decided_by || 'match';
  const result = await db.prepare(`
    INSERT INTO titles (branch_id, name, scope, decided_by, phase_id, sort_order)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    req.branch.id, name.trim(), scope, by,
    by === 'match' ? Number(phase_id) : null,
    sort_order || 0,
  );

  res.status(201).json(await db.prepare('SELECT * FROM titles WHERE id = ?').get(result.lastInsertRowid));
}));

router.put('/titles/:titleId', authRequired, titleOwnerRequired, asyncHandler(async (req, res) => {
  const { name, scope, decided_by, phase_id, sort_order } = req.body;
  const merged = {
    name: name ?? req.title.name,
    scope: scope ?? req.title.scope,
    decided_by: decided_by ?? req.title.decided_by,
    phase_id: phase_id === undefined ? req.title.phase_id : phase_id,
    branchId: req.branch.id,
  };
  const error = await validateTitle(merged);
  if (error) return res.status(400).json({ error });

  await db.prepare(`
    UPDATE titles SET
      name       = ?,
      scope      = ?,
      decided_by = ?,
      phase_id   = ?,
      sort_order = COALESCE(?, sort_order)
    WHERE id = ?
  `).run(
    merged.name.trim(), merged.scope, merged.decided_by,
    merged.decided_by === 'match' ? Number(merged.phase_id) : null,
    toNull(sort_order),
    req.title.id,
  );

  res.json(await db.prepare('SELECT * FROM titles WHERE id = ?').get(req.title.id));
}));

router.delete('/titles/:titleId', authRequired, titleOwnerRequired, asyncHandler(async (req, res) => {
  await db.prepare('DELETE FROM titles WHERE id = ?').run(req.title.id);
  res.json({ ok: true });
}));

// El campeón normalmente NO se guarda: se deriva al leer. Esto guarda la
// EXCEPCIÓN — "el campeón es este otro aunque los números digan lo
// contrario" (desempate por sorteo, sanción, título compartido). Mismo papel
// que matches.conference_override_id.
router.put('/titles/:titleId/winner', authRequired, titleOwnerRequired, asyncHandler(async (req, res) => {
  const { scope_id, team_id, note } = req.body;
  if (!Number.isInteger(Number(team_id))) return res.status(400).json({ error: 'Falta el equipo campeón' });

  // El título de rama no tiene alcance concreto; los de conferencia/grupo sí,
  // y sin él no se sabría de cuál de las conferencias se está hablando.
  const scopeId = req.title.scope === 'branch' ? null : Number(scope_id);
  if (req.title.scope !== 'branch' && !Number.isInteger(scopeId)) {
    return res.status(400).json({ error: 'Falta decir de qué conferencia o grupo es este campeón' });
  }

  const enrolled = await db.prepare(
    'SELECT 1 FROM branch_teams WHERE branch_id = ? AND team_id = ?'
  ).get(req.branch.id, Number(team_id));
  if (!enrolled) return res.status(400).json({ error: 'Ese equipo no está inscrito en esta rama' });

  // Un solo campeón por (título, alcance): se borra el anterior y se escribe
  // el nuevo. Los dos índices únicos parciales del esquema lo respaldan del lado
  // de la base, incluido el caso scope_id = NULL.
  if (scopeId === null) {
    await db.prepare('DELETE FROM title_overrides WHERE title_id = ? AND scope_id IS NULL').run(req.title.id);
  } else {
    await db.prepare('DELETE FROM title_overrides WHERE title_id = ? AND scope_id = ?').run(req.title.id, scopeId);
  }

  await db.prepare(`
    INSERT INTO title_overrides (title_id, scope_id, team_id, note, created_by_user_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(req.title.id, scopeId, Number(team_id), isNonEmptyString(note) ? note.trim() : null, req.user.id);

  res.json({ ok: true });
}));

// Quita el campeón puesto a mano: el título vuelve a derivarse solo.
router.delete('/titles/:titleId/winner', authRequired, titleOwnerRequired, asyncHandler(async (req, res) => {
  const scopeId = req.query.scope_id ? Number(req.query.scope_id) : null;
  if (scopeId === null) {
    await db.prepare('DELETE FROM title_overrides WHERE title_id = ? AND scope_id IS NULL').run(req.title.id);
  } else {
    await db.prepare('DELETE FROM title_overrides WHERE title_id = ? AND scope_id = ?').run(req.title.id, scopeId);
  }
  res.json({ ok: true });
}));

async function validateTitle({ name, scope, decided_by, phase_id, branchId }) {
  if (!isNonEmptyString(name)) return 'El nombre del título es obligatorio';
  if (!['branch', 'conference', 'group'].includes(scope)) {
    return 'El nivel del título debe ser rama, conferencia o grupo';
  }
  const by = decided_by || 'match';
  if (!['standings', 'match'].includes(by)) return 'El título se define por tabla o por partido';

  if (by === 'match') {
    if (!Number.isInteger(Number(phase_id))) {
      return 'Un título que se define por partido necesita decir en qué fase se juega';
    }
    const phase = await db.prepare('SELECT * FROM phases WHERE id = ? AND branch_id = ?').get(Number(phase_id), branchId);
    if (!phase) return 'Esa fase no existe en esta rama';
  }
  return null;
}

// La tabla completa para el panel: incluye la configuración y las fases con
// todos sus campos, que la vista pública no necesita.
// Con los brackets, también los que todavía no se publican: la vista previa
// del panel enseña la proyección y cuántos partidos faltan para que salga.
router.get('/branches/:branchId/standings', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  res.json(await buildBranchStandings(req.branch.id, { withBrackets: true }));
}));

export default router;
