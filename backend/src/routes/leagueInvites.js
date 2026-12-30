import { Router } from 'express';
import db from '../config/db.js';
import { authRequired } from '../middleware/auth.js';
import { leagueTeamsRequired, teamParticipationRequired, puedeEnEquipo } from '../middleware/ownership.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { orgTieneMiembrosSql } from '../utils/orgMembers.js';
import { enlazarPartidosDelEquipo } from '../utils/enlaceDeEquipos.js';
import { alInvitar, equipoEnElHomeSql, patronDeBusqueda, quienContesta } from '../utils/leagueInvites.js';

// Cómo entra a una liga un equipo que ya existe: la liga lo invita y el equipo
// acepta (README, "Un equipo vive en varias ligas", 2026-12-29). Hasta ese día
// una liga agregaba a cualquiera sin preguntarle.
//
// No confundir con routes/invites.js: aquellos son links para una PERSONA —la
// entrega de un equipo, o un rol en una organización—. Esto es entre una liga y
// un equipo, no lleva token y se contesta desde el panel.
const router = Router();

const PANEL_DE_EQUIPOS = (leagueId) => `/panel/liga/${leagueId}/estructura?seccion=equipos`;

// Busca equipos que ya existen, para invitarlos. Solo los que ya se ven en el
// home y los que esta liga creó y sacó, y nunca uno que nadie administra: no
// habría quién acepte. De sus ligas salen solo las publicadas y esta misma.
//
// Las columnas van nombradas una por una: la búsqueda que había antes
// (`GET /manage/teams/search`) respondía `t.*` de cualquier equipo a cualquier
// cuenta.
router.get('/leagues/:leagueId/teams', authRequired, leagueTeamsRequired, asyncHandler(async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (q.length < 2) return res.json({ teams: [] });

  const patron = patronDeBusqueda(q);
  const teams = await db.prepare(`
    SELECT t.id, t.name, t.logo_url, t.city, t.institution,
           ${orgTieneMiembrosSql('o')} AS self_managed,
           (t.league_id = ? AND NOT ${orgTieneMiembrosSql('o')}) AS joins_directly,
           EXISTS (SELECT 1 FROM league_teams lt WHERE lt.team_id = t.id AND lt.league_id = ?) AS is_member,
           EXISTS (
             SELECT 1 FROM league_team_invites i
             WHERE i.team_id = t.id AND i.league_id = ? AND i.status = 'pending'
           ) AS is_invited,
           COALESCE((
             SELECT json_agg(l.name ORDER BY l.name)
             FROM league_teams lt JOIN leagues l ON l.id = lt.league_id
             WHERE lt.team_id = t.id AND (l.is_public = TRUE OR l.id = ?)
           ), '[]'::json) AS leagues
    FROM teams t
    LEFT JOIN organizations o ON o.id = t.organization_id
    WHERE (t.name ILIKE ? OR t.city ILIKE ? OR t.institution ILIKE ?)
      AND (${equipoEnElHomeSql('t')} OR t.league_id = ?)
      AND (t.league_id IS NOT NULL OR ${orgTieneMiembrosSql('o')})
    ORDER BY t.name ASC, t.id ASC
    LIMIT 20
  `).all(req.league.id, req.league.id, req.league.id, req.league.id, patron, patron, patron, req.league.id);

  res.json({ teams: teams.map((t) => ({ ...t, joins_directly: t.joins_directly === true })) });
}));

// Invitarlo. Si es uno suyo que sacó y sigue sin entregar, entra directo: la
// liga que contestaría es ella misma (`alInvitar`).
router.post('/leagues/:leagueId', authRequired, leagueTeamsRequired, asyncHandler(async (req, res) => {
  const teamId = Number(req.body?.team_id);
  if (!Number.isInteger(teamId) || teamId <= 0) return res.status(400).json({ error: 'Falta el equipo a invitar' });

  const team = await db.prepare(`
    SELECT t.id, t.name, t.league_id AS creado_por, t.id AS team_id,
           ${orgTieneMiembrosSql('o')} AS entregado,
           ${equipoEnElHomeSql('t')} AS visible,
           EXISTS (SELECT 1 FROM league_teams lt WHERE lt.team_id = t.id AND lt.league_id = ?) AS es_miembro,
           EXISTS (
             SELECT 1 FROM league_team_invites i
             WHERE i.team_id = t.id AND i.league_id = ? AND i.status = 'pending'
           ) AS pendiente
    FROM teams t
    LEFT JOIN organizations o ON o.id = t.organization_id
    WHERE t.id = ?
  `).get(req.league.id, req.league.id, teamId);

  const decision = alInvitar({ leagueId: req.league.id, ...(team || {}) });
  if (decision.error) return res.status(decision.status).json({ error: decision.error });

  if (decision.accion === 'entrar') {
    await db.prepare(
      'INSERT INTO league_teams (league_id, team_id) VALUES (?, ?) ON CONFLICT (league_id, team_id) DO NOTHING'
    ).run(req.league.id, team.id);
    await enlazarPartidosDelEquipo(team, { leagueId: req.league.id });
    return res.status(201).json({ joined: true, team: { id: team.id, name: team.name } });
  }

  // El índice único de las pendientes decide si dos personas de la liga invitan
  // a la vez: la segunda no crea otra, y lee lo mismo que si llegara tarde.
  const invite = await db.prepare(`
    INSERT INTO league_team_invites (league_id, team_id, invited_by_user_id)
    VALUES (?, ?, ?)
    ON CONFLICT (league_id, team_id) WHERE status = 'pending' DO NOTHING
    RETURNING id, created_at
  `).get(req.league.id, team.id, req.user.id);
  if (!invite) return res.status(409).json({ error: 'Ya lo invitaste. Falta que conteste.' });

  // A quien le toca contestar: el equipo, o la liga que lo creó si todavía no
  // lo entrega.
  const { tipo, id } = decision.contesta;
  await db.prepare(`
    INSERT INTO notifications (recipient_type, recipient_id, type, title, body, data)
    VALUES (?, ?, 'league_team_invite', ?, ?, ?)
  `).run(
    tipo, id,
    `${req.league.name} invitó a ${team.name} a jugar en su liga`,
    tipo === 'team'
      ? 'Contesta desde el panel de tu equipo. Si aceptas, la liga lo puede inscribir en sus torneos; no edita tu perfil ni ve tu padrón.'
      : 'Todavía no le entregas su perfil, así que contestas tú, en Equipos.',
    JSON.stringify({
      invite_id: invite.id, league_id: req.league.id, team_id: team.id,
      url: tipo === 'team' ? `/panel/equipo/${team.id}` : PANEL_DE_EQUIPOS(id),
    })
  );

  res.status(201).json({ joined: false, invite: { id: invite.id, created_at: invite.created_at }, team: { id: team.id, name: team.name } });
}));

// La liga se arrepiente antes de que contesten. El aviso que ya mandó se queda:
// al abrirlo, el panel ya no tiene nada que contestar.
router.delete('/leagues/:leagueId/:inviteId', authRequired, leagueTeamsRequired, asyncHandler(async (req, res) => {
  const { changes } = await db.prepare(`
    UPDATE league_team_invites
       SET status = 'cancelled', answered_by_user_id = ?, answered_at = NOW()
     WHERE id = ? AND league_id = ? AND status = 'pending'
  `).run(req.user.id, Number(req.params.inviteId) || 0, req.league.id);
  if (changes === 0) return res.status(409).json({ error: 'Esa invitación ya se contestó o ya se canceló' });
  res.json({ ok: true });
}));

// Las que un equipo tiene por contestar.
router.get('/teams/:id', authRequired, teamParticipationRequired, asyncHandler(async (req, res) => {
  const filas = await db.prepare(`
    SELECT i.id, i.created_at, l.id AS league_id, l.name, l.slug, l.logo_url, l.is_public
    FROM league_team_invites i
    JOIN leagues l ON l.id = i.league_id
    WHERE i.team_id = ? AND i.status = 'pending'
    ORDER BY i.created_at DESC, i.id DESC
  `).all(req.team.id);

  res.json({
    invites: filas.map(({ id, created_at: createdAt, league_id: leagueId, ...league }) => ({
      id, created_at: createdAt, league: { id: leagueId, ...league },
    })),
  });
}));

// Contestar, sí o no. Quién puede se resuelve aquí y no al invitar: el equipo si
// ya se administra solo y, si no, la liga que lo creó.
const contestar = (acepta) => asyncHandler(async (req, res) => {
  const invite = await db.prepare(`
    SELECT i.id, i.status, i.league_id, i.team_id, l.name AS league_name
    FROM league_team_invites i JOIN leagues l ON l.id = i.league_id
    WHERE i.id = ?
  `).get(Number(req.params.inviteId) || 0);
  if (!invite) return res.status(404).json({ error: 'Esa invitación no existe' });

  const team = await db.prepare('SELECT * FROM teams WHERE id = ?').get(invite.team_id);
  const { puede } = await puedeEnEquipo(req.user, team, 'participacion', 'participacion');
  if (!puede) return res.status(403).json({ error: 'Solo quien administra a este equipo puede contestar' });

  // Una sola sentencia: contestar y entrar a la liga en dos viajes podría dejar
  // una invitación aceptada sin equipo adentro. Si alguien ya la contestó, o la
  // liga la canceló mientras tanto, no hay fila que devolver y no entra nadie.
  const hecho = await db.prepare(`
    WITH contestada AS (
      UPDATE league_team_invites
         SET status = ?, answered_by_user_id = ?, answered_at = NOW()
       WHERE id = ? AND status = 'pending'
      RETURNING league_id, team_id
    ),
    alta AS (
      INSERT INTO league_teams (league_id, team_id)
      SELECT league_id, team_id FROM contestada WHERE ?::boolean
      ON CONFLICT (league_id, team_id) DO NOTHING
      RETURNING 1
    )
    SELECT league_id FROM contestada
  `).get(acepta ? 'accepted' : 'declined', req.user.id, invite.id, acepta);
  if (!hecho) return res.status(409).json({ error: 'Esa invitación ya se contestó, o la liga la canceló' });

  // Los partidos de la liga que ya lo nombraban en texto quedan enlazados, igual
  // que al crear un equipo en ella (utils/enlaceDeEquipos.js).
  const enlazados = acepta ? await enlazarPartidosDelEquipo(team, { leagueId: invite.league_id }) : 0;

  await db.prepare(`
    INSERT INTO notifications (recipient_type, recipient_id, type, title, body, data)
    VALUES ('league', ?, 'league_team_answer', ?, ?, ?)
  `).run(
    invite.league_id,
    acepta ? `${team.name} ya juega en ${invite.league_name}` : `${team.name} no aceptó la invitación`,
    acepta
      ? 'Aceptó tu invitación. Ya sale en Equipos, y lo puedes inscribir en tus ramas.'
      : `No va a jugar en ${invite.league_name}. Sigue sin salir en tu lista de equipos.`,
    JSON.stringify({ league_id: invite.league_id, team_id: team.id, accepted: acepta, url: PANEL_DE_EQUIPOS(invite.league_id) })
  );

  res.json({ ok: true, accepted: acepta, league: { id: invite.league_id, name: invite.league_name }, linked_matches: enlazados });
});

router.post('/:inviteId/accept', authRequired, contestar(true));
router.post('/:inviteId/decline', authRequired, contestar(false));

// Lo que el panel de una liga enseña arriba de su tabla de Equipos: las que
// mandó y siguen sin contestar, y las que le toca contestar por un equipo suyo
// que todavía no entrega. Lo usa `GET /leagues/:leagueId/tree`.
export async function invitacionesDeLaLiga(leagueId) {
  const filas = await db.prepare(`
    SELECT i.id, i.created_at, i.league_id, l.name AS league_name, l.logo_url AS league_logo_url,
           t.id AS team_id, t.name AS team_name, t.logo_url AS team_logo_url,
           t.league_id AS creado_por, cl.name AS creado_por_nombre,
           ${orgTieneMiembrosSql('o')} AS entregado
    FROM league_team_invites i
    JOIN leagues l ON l.id = i.league_id
    JOIN teams t   ON t.id = i.team_id
    LEFT JOIN organizations o ON o.id = t.organization_id
    LEFT JOIN leagues cl      ON cl.id = t.league_id
    WHERE i.status = 'pending' AND (i.league_id = ? OR t.league_id = ?)
    ORDER BY i.created_at DESC, i.id DESC
  `).all(leagueId, leagueId);

  const sent = [];
  const received = [];
  for (const f of filas) {
    const contesta = quienContesta(f);
    const team = { id: f.team_id, name: f.team_name, logo_url: f.team_logo_url };
    if (f.league_id === leagueId) {
      sent.push({
        id: f.id, created_at: f.created_at, team,
        answered_by: contesta?.tipo === 'league' ? f.creado_por_nombre : f.team_name,
      });
    } else if (contesta?.tipo === 'league' && contesta.id === leagueId) {
      received.push({
        id: f.id, created_at: f.created_at, team,
        league: { id: f.league_id, name: f.league_name, logo_url: f.league_logo_url },
      });
    }
  }
  return { sent, received };
}

export default router;
