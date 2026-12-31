// La estructura de un torneo: categorías, ramas, conferencias y grupos, y qué
// equipo juega en cada rama. También el panel de una liga (GET
// /leagues/:leagueId/manage), que trae todo eso junto.
import express from 'express';
import db from '../../config/db.js';
import { authRequired } from '../../middleware/auth.js';
import { categoryOwnerRequired, leagueOwnerRequired, groupOwnerRequired, branchOwnerRequired, conferenceOwnerRequired, tournamentOwnerRequired } from '../../middleware/ownership.js';
import { isNonEmptyString } from '../../utils/validation.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { interruptoresDeCategoria } from '../../utils/rosterVisibility.js';
import { equipoParaLaLiga } from '../../utils/leagueInvites.js';
import { enlazarPartidosDelEquipo } from '../../utils/enlaceDeEquipos.js';
import { toNull } from './shared.js';

const router = express.Router();

/* ===================== CATEGORÍAS ===================== */
router.put('/categories/:categoryId', authRequired, categoryOwnerRequired, asyncHandler(async (req, res) => {
  const { name, sort_order, season, year, auto_status_enabled, auto_status_window_hours } = req.body;
  if (name !== undefined && !isNonEmptyString(name)) {
    return res.status(400).json({ error: 'El nombre de la categoría no puede estar vacío' });
  }

  // auto_status_enabled y auto_status_window_hours viajan juntos: si no se
  // menciona el interruptor en esta edición, no tocamos ninguno de los dos
  // (para no borrar la configuración por accidente al editar solo el nombre).
  const touchingAutoStatus = auto_status_enabled !== undefined;
  const hoursSql = touchingAutoStatus ? '?' : 'auto_status_window_hours';

  // Los dos interruptores del roster público viajan juntos por el mismo motivo
  // que el de arriba: editar el nombre de la categoría no puede apagarle la
  // foto a nadie, ni encenderla. Si la edición no los menciona, no se tocan.
  const roster = interruptoresDeCategoria(req.body);
  const rosterSql = roster ? ',\n      roster_public = ?,\n      roster_photos = ?' : '';

  const params = [
    toNull(name ? name.trim().toUpperCase() : name),
    toNull(sort_order),
    toNull(season ? season.trim().toUpperCase() : season),
    toNull(year ? parseInt(year) : year),
    toNull(auto_status_enabled),
  ];
  if (touchingAutoStatus) {
    params.push(auto_status_enabled ? parseInt(auto_status_window_hours) : null);
  }
  if (roster) {
    params.push(roster.roster_public, roster.roster_photos);
  }
  params.push(req.category.id);

  await db.prepare(`
    UPDATE categories SET
      name       = COALESCE(?, name),
      sort_order = COALESCE(?, sort_order),
      season     = COALESCE(?, season),
      year       = COALESCE(?, year),
      auto_status_enabled      = COALESCE(?, auto_status_enabled),
      auto_status_window_hours = ${hoursSql}${rosterSql}
    WHERE id = ?
  `).run(...params);

  res.json(await db.prepare('SELECT * FROM categories WHERE id = ?').get(req.category.id));
}));

router.delete('/categories/:categoryId', authRequired, categoryOwnerRequired, asyncHandler(async (req, res) => {
  await db.prepare('DELETE FROM categories WHERE id = ?').run(req.category.id);
  res.json({ ok: true });
}));

// Renombra un torneo (y opcionalmente cambia su año). No toca nada de lo
// que cuelga de él.
router.put('/tournaments/:tournamentId', authRequired, tournamentOwnerRequired, asyncHandler(async (req, res) => {
  const { name, year, sort_order, logo_url } = req.body;
  if (name !== undefined && !isNonEmptyString(name)) {
    return res.status(400).json({ error: 'El nombre del torneo no puede estar vacío' });
  }
  if (year !== undefined && !Number.isInteger(parseInt(year))) {
    return res.status(400).json({ error: 'El año no es válido' });
  }

  await db.prepare(`
    UPDATE tournaments SET
      name       = COALESCE(?, name),
      year       = COALESCE(?, year),
      sort_order = COALESCE(?, sort_order),
      logo_url   = COALESCE(?, logo_url)
    WHERE id = ?
  `).run(
    toNull(name ? name.trim() : name),
    toNull(year !== undefined ? parseInt(year) : year),
    toNull(sort_order),
    toNull(logo_url),
    req.tournament.id,
  );

  res.json(await db.prepare('SELECT * FROM tournaments WHERE id = ?').get(req.tournament.id));
}));

// Borra el torneo completo, y en cascada TODO lo que cuelga de él:
// categorías, ramas, conferencias, grupos, y partidos. Es destructivo e
// irreversible (por eso el frontend pide escribir el nombre del torneo
// para confirmar antes de llamar esta ruta).
router.delete('/tournaments/:tournamentId', authRequired, tournamentOwnerRequired, asyncHandler(async (req, res) => {
  await db.prepare('DELETE FROM tournaments WHERE id = ?').run(req.tournament.id);
  res.json({ ok: true });
}));

/* ===================== GRUPOS ===================== */
// Un grupo pertenece a una categoría específica (ej. "Conferencia 14 Grandes"
// dentro de "Varonil Mayor 2026") — a diferencia de equipos/sedes, que son de
// toda la liga, cada categoría arma sus propios grupos.
router.post('/categories/:categoryId/groups', authRequired, categoryOwnerRequired, asyncHandler(async (req, res) => {
  const { name, description, sort_order } = req.body;
  if (!isNonEmptyString(name)) return res.status(400).json({ error: 'El nombre del grupo es obligatorio' });

  const result = await db.prepare(`
    INSERT INTO groups (category_id, name, description, sort_order)
    VALUES (?, ?, ?, ?)
  `).run(
    req.category.id,
    name.trim().toUpperCase(),
    description ? description.trim() : null,
    sort_order || 0,
  );

  res.status(201).json(await db.prepare('SELECT * FROM groups WHERE id = ?').get(result.lastInsertRowid));
}));

// --- Pruebas de la nueva jerarquía (Categoría -> Rama) ---
// Igual que con torneos, todavía no la usa ninguna pantalla real, solo
// pantallas de prueba, mientras terminamos de construir el modelo nuevo.
router.post('/categories/:categoryId/branches', authRequired, categoryOwnerRequired, asyncHandler(async (req, res) => {
  const { name, sort_order } = req.body;
  if (!isNonEmptyString(name)) return res.status(400).json({ error: 'El nombre de la rama es obligatorio' });

  const result = await db.prepare(`
    INSERT INTO branches (category_id, name, sort_order)
    VALUES (?, ?, ?)
  `).run(
    req.category.id,
    name.trim(),
    sort_order || 0,
  );

  res.status(201).json(await db.prepare('SELECT * FROM branches WHERE id = ?').get(result.lastInsertRowid));
}));

router.get('/categories/:categoryId/branches', authRequired, categoryOwnerRequired, asyncHandler(async (req, res) => {
  const branches = await db.prepare(`
    SELECT * FROM branches WHERE category_id = ?
    ORDER BY sort_order ASC, name ASC
  `).all(req.category.id);
  res.json(branches);
}));

router.put('/branches/:branchId', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  const { name, sort_order } = req.body;
  if (name !== undefined && !isNonEmptyString(name)) {
    return res.status(400).json({ error: 'El nombre de la rama no puede estar vacío' });
  }

  await db.prepare(`
    UPDATE branches SET
      name       = COALESCE(?, name),
      sort_order = COALESCE(?, sort_order)
    WHERE id = ?
  `).run(
    toNull(name ? name.trim() : name),
    toNull(sort_order),
    req.branch.id,
  );

  res.json(await db.prepare('SELECT * FROM branches WHERE id = ?').get(req.branch.id));
}));

// Borra una rama y, en cascada, sus conferencias, grupos y partidos.
router.delete('/branches/:branchId', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  await db.prepare('DELETE FROM branches WHERE id = ?').run(req.branch.id);
  res.json({ ok: true });
}));

// --- Pruebas de la nueva jerarquía (Rama -> Conferencia) ---
router.post('/branches/:branchId/conferences', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  const { name, sort_order } = req.body;
  if (!isNonEmptyString(name)) return res.status(400).json({ error: 'El nombre de la conferencia es obligatorio' });

  const result = await db.prepare(`
    INSERT INTO conferences (branch_id, name, sort_order)
    VALUES (?, ?, ?)
  `).run(req.branch.id, name.trim(), sort_order || 0);

  res.status(201).json(await db.prepare('SELECT * FROM conferences WHERE id = ?').get(result.lastInsertRowid));
}));

router.get('/branches/:branchId/conferences', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  const conferences = await db.prepare(`
    SELECT * FROM conferences WHERE branch_id = ?
    ORDER BY sort_order ASC, name ASC
  `).all(req.branch.id);
  res.json(conferences);
}));

router.put('/conferences/:conferenceId', authRequired, conferenceOwnerRequired, asyncHandler(async (req, res) => {
  const { name, sort_order } = req.body;
  if (name !== undefined && !isNonEmptyString(name)) {
    return res.status(400).json({ error: 'El nombre de la conferencia no puede estar vacío' });
  }

  await db.prepare(`
    UPDATE conferences SET
      name       = COALESCE(?, name),
      sort_order = COALESCE(?, sort_order)
    WHERE id = ?
  `).run(
    toNull(name ? name.trim() : name),
    toNull(sort_order),
    req.conference.id,
  );

  res.json(await db.prepare('SELECT * FROM conferences WHERE id = ?').get(req.conference.id));
}));

// Borra una conferencia y, en cascada, sus grupos. Los partidos que apunten
// a esa conferencia (conference_id) quedan sin conferencia, no se borran.
router.delete('/conferences/:conferenceId', authRequired, conferenceOwnerRequired, asyncHandler(async (req, res) => {
  await db.prepare('DELETE FROM conferences WHERE id = ?').run(req.conference.id);
  res.json({ ok: true });
}));

// Grupo colgado DIRECTO de la rama, sin conferencia — ambos niveles son
// opcionales e independientes (ver comentario en config/schema/ sobre groups.branch_id).
router.post('/branches/:branchId/groups', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  const { name, sort_order } = req.body;
  if (!isNonEmptyString(name)) return res.status(400).json({ error: 'El nombre del grupo es obligatorio' });

  const result = await db.prepare(`
    INSERT INTO groups (category_id, branch_id, name, sort_order)
    VALUES (?, ?, ?, ?)
  `).run(req.category.id, req.branch.id, name.trim(), sort_order || 0);

  res.status(201).json(await db.prepare('SELECT * FROM groups WHERE id = ?').get(result.lastInsertRowid));
}));

// Todos los grupos de la rama de una sola vez: los colgados directo de
// ella + los que cuelgan de cualquiera de sus conferencias — para la
// pestaña "Grupos" del panel, que los muestra juntos en una sola lista.
router.get('/branches/:branchId/groups', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  const groups = await db.prepare(`
    SELECT g.*, c.name AS conference_name
    FROM groups g
    LEFT JOIN conferences c ON c.id = g.conference_id
    WHERE g.branch_id = ?
       OR g.conference_id IN (SELECT id FROM conferences WHERE branch_id = ?)
    ORDER BY c.name ASC NULLS FIRST, g.sort_order ASC, g.name ASC
  `).all(req.branch.id, req.branch.id);
  res.json(groups);
}));

// Equipos inscritos en esta rama. Antes era una conclusión implícita (el
// equipo aparecía porque ya tenía partidos); ahora es explícito, para poder
// subirle su roster desde antes de que exista el calendario.
//
// Trae además la conferencia/grupo del equipo dentro de esta rama: es el dato
// del que los partidos deducen su conferencia, en vez de capturarla uno por
// uno (ver utils/matchScope.js).
router.get('/branches/:branchId/teams', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  const teams = await db.prepare(`
    SELECT bt.id AS branch_team_id, t.id, t.name, t.logo_url,
           bt.conference_id, cf.name AS conference_name,
           bt.group_id,      g.name  AS group_name
    FROM branch_teams bt
    JOIN teams t ON t.id = bt.team_id
    LEFT JOIN conferences cf ON cf.id = bt.conference_id
    LEFT JOIN groups      g  ON g.id  = bt.group_id
    WHERE bt.branch_id = ?
    ORDER BY t.name
  `).all(req.branch.id);
  res.json(teams);
}));

// Valida que la conferencia y el grupo que se quieren asignar a un equipo
// pertenezcan de verdad a ESTA rama. Sin esto se podría colar el id de una
// conferencia de otra liga y los partidos quedarían derivando hacia una
// estructura que no les corresponde. Devuelve el error, o null si todo bien.
async function validateScopeForBranch(branch, conferenceId, groupId) {
  if (conferenceId) {
    const conference = await db.prepare('SELECT * FROM conferences WHERE id = ? AND branch_id = ?')
      .get(conferenceId, branch.id);
    if (!conference) return 'La conferencia indicada no pertenece a esta rama';
  }
  if (groupId) {
    const group = await db.prepare(`
      SELECT g.* FROM groups g
      WHERE g.id = ?
        AND (g.branch_id = ? OR g.conference_id IN (SELECT id FROM conferences WHERE branch_id = ?))
    `).get(groupId, branch.id, branch.id);
    if (!group) return 'El grupo indicado no pertenece a esta rama';
    // Si vienen los dos, tienen que ser coherentes entre sí: un grupo que
    // cuelga de la conferencia B no puede representar al equipo en la A.
    if (conferenceId && group.conference_id && Number(group.conference_id) !== Number(conferenceId)) {
      return 'El grupo elegido no pertenece a esa conferencia';
    }
  }
  return null;
}

// Inscribe un equipo a esta rama. Solo la liga puede hacerlo (branchOwnerRequired
// da acceso por dueño de LIGA, no de equipo) — se decidió explícitamente no
// permitir que un equipo se auto-inscriba.
//
// conference_id/group_id son opcionales: una rama que no se divide en
// conferencias simplemente no los manda. Cuando sí vienen, es el momento en
// que se dice UNA vez lo que antes se repetía en cada partido.
router.post('/branches/:branchId/teams', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  const { team_id, conference_id, group_id } = req.body;
  if (!team_id) return res.status(400).json({ error: 'team_id es obligatorio' });

  const team = await db.prepare('SELECT * FROM teams WHERE id = ?').get(team_id);
  if (!team) return res.status(404).json({ error: 'Equipo no encontrado' });

  // Solo los de la liga, que ya aceptaron jugar en ella, los que ya eran
  // invitados de este torneo o los que ya estaban en esta rama. Hasta el
  // 2026-12-29 entraba cualquier equipo por su id, sin preguntarle (README, "Un
  // equipo vive en varias ligas").
  const { elegible } = await db.prepare(`
    SELECT (
      EXISTS (SELECT 1 FROM league_teams WHERE league_id = ? AND team_id = ?)
      OR EXISTS (SELECT 1 FROM tournament_teams WHERE tournament_id = ? AND team_id = ?)
      OR EXISTS (SELECT 1 FROM branch_teams WHERE branch_id = ? AND team_id = ?)
    ) AS elegible
  `).get(req.league.id, team.id, req.category.tournament_id, team.id, req.branch.id, team.id);
  if (!elegible) {
    return res.status(409).json({
      error: 'Ese equipo no está en tu liga. Invítalo desde Equipos y, cuando acepte, inscríbelo aquí.',
    });
  }

  const scopeError = await validateScopeForBranch(req.branch, conference_id, group_id);
  if (scopeError) return res.status(400).json({ error: scopeError });

  // DO UPDATE en vez de DO NOTHING: volver a inscribir un equipo que ya
  // estaba, ahora con conferencia, tiene que poder corregirla y no salir en
  // silencio sin haber hecho nada.
  const branchTeam = await db.prepare(`
    INSERT INTO branch_teams (branch_id, team_id, conference_id, group_id)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (branch_id, team_id) DO UPDATE
      SET conference_id = EXCLUDED.conference_id,
          group_id      = EXCLUDED.group_id
    RETURNING *
  `).get(req.branch.id, team_id, conference_id || null, group_id || null);

  // Inscribirlo es decir "este equipo juega aquí": sus partidos de este
  // torneo que lo nombraban en texto quedan enlazados, como al invitarlo al
  // torneo (PD-50). Una categoría sin torneo enlaza solo los suyos.
  await enlazarPartidosDelEquipo(team, req.category.tournament_id
    ? { tournamentId: req.category.tournament_id }
    : { categoryId: req.category.id });

  res.status(201).json(branchTeam);
}));

// Cambia la conferencia/grupo de un equipo YA inscrito, sin tener que darlo
// de baja y volverlo a inscribir. Al cambiarla, todos los partidos de ese
// equipo en esta rama pasan a derivar la conferencia nueva de inmediato: no
// hay nada que actualizar partido por partido.
router.put('/branches/:branchId/teams/:teamId', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  const { conference_id, group_id } = req.body;

  const existing = await db.prepare('SELECT * FROM branch_teams WHERE branch_id = ? AND team_id = ?')
    .get(req.branch.id, req.params.teamId);
  if (!existing) return res.status(404).json({ error: 'Ese equipo no está inscrito en esta rama' });

  const scopeError = await validateScopeForBranch(req.branch, conference_id, group_id);
  if (scopeError) return res.status(400).json({ error: scopeError });

  const updated = await db.prepare(`
    UPDATE branch_teams SET conference_id = ?, group_id = ?
    WHERE branch_id = ? AND team_id = ?
    RETURNING *
  `).get(conference_id || null, group_id || null, req.branch.id, req.params.teamId);

  res.json(updated);
}));

router.delete('/branches/:branchId/teams/:teamId', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  await db.prepare('DELETE FROM branch_teams WHERE branch_id = ? AND team_id = ?').run(req.branch.id, req.params.teamId);
  res.json({ ok: true });
}));

// --- Pruebas de la nueva jerarquía (Conferencia -> Grupo) ---
router.post('/conferences/:conferenceId/groups-test', authRequired, conferenceOwnerRequired, asyncHandler(async (req, res) => {
  const { name, sort_order } = req.body;
  if (!isNonEmptyString(name)) return res.status(400).json({ error: 'El nombre del grupo es obligatorio' });

  const result = await db.prepare(`
    INSERT INTO groups (category_id, conference_id, name, sort_order)
    VALUES (?, ?, ?, ?)
  `).run(req.category.id, req.conference.id, name.trim(), sort_order || 0);

  res.status(201).json(await db.prepare('SELECT * FROM groups WHERE id = ?').get(result.lastInsertRowid));
}));

router.get('/conferences/:conferenceId/groups-test', authRequired, conferenceOwnerRequired, asyncHandler(async (req, res) => {
  const groups = await db.prepare(`
    SELECT * FROM groups WHERE conference_id = ?
    ORDER BY sort_order ASC, name ASC
  `).all(req.conference.id);
  res.json(groups);
}));

router.put('/groups/:id', authRequired, groupOwnerRequired, asyncHandler(async (req, res) => {
  const { name, description, sort_order } = req.body;
  if (name !== undefined && !isNonEmptyString(name)) {
    return res.status(400).json({ error: 'El nombre del grupo no puede estar vacío' });
  }

  await db.prepare(`
    UPDATE groups SET
      name        = COALESCE(?, name),
      description = COALESCE(?, description),
      sort_order  = COALESCE(?, sort_order)
    WHERE id = ?
  `).run(
    toNull(name ? name.trim().toUpperCase() : name),
    toNull(description),
    toNull(sort_order),
    req.group.id,
  );

  res.json(await db.prepare('SELECT * FROM groups WHERE id = ?').get(req.group.id));
}));

router.delete('/groups/:id', authRequired, groupOwnerRequired, asyncHandler(async (req, res) => {
  await db.prepare('DELETE FROM groups WHERE id = ?').run(req.group.id);
  res.json({ ok: true });
}));

/* ===================== PANEL DE LIGA ===================== */
router.get('/leagues/:leagueId/manage', authRequired, leagueOwnerRequired, asyncHandler(async (req, res) => {
  const league = req.league;
  const categories = await db.prepare('SELECT * FROM categories WHERE league_id = ? ORDER BY sort_order ASC, name ASC').all(league.id);
  const categoriesWithMatches = await Promise.all(
    categories.map(async (cat) => ({
      ...cat,
      matches: await db.prepare('SELECT * FROM matches WHERE category_id = ? ORDER BY match_date ASC').all(cat.id),
      groups:  await db.prepare('SELECT * FROM groups WHERE category_id = ? ORDER BY sort_order ASC, name ASC').all(cat.id),
    }))
  );
  // Los de su lista (`league_teams`), no los que creó: de aquí se eligen los
  // equipos de un partido, y uno que llegó por invitación también juega.
  const teams  = await db.prepare(`
    SELECT t.* FROM league_teams lt JOIN teams t ON t.id = lt.team_id
    WHERE lt.league_id = ?
    ORDER BY t.sort_order ASC, t.name ASC
  `).all(league.id);
  const venues = await db.prepare('SELECT * FROM venues WHERE league_id = ? ORDER BY sort_order ASC, name ASC').all(league.id);
  res.json({ league, categories: categoriesWithMatches, teams: teams.map(equipoParaLaLiga), venues });
}));

export default router;
