// Los partidos, uno por uno: verlos, crearlos, editarlos, publicarlos y a quién se
// le avisa. Los que entran por Excel están en matchImport.js.
import express from 'express';
import db from '../../config/db.js';
import { authRequired } from '../../middleware/auth.js';
import { categoryOwnerRequired, matchOwnerRequired, matchScoreRequired, branchOwnerRequired, tournamentOwnerRequired, ligaPuedePermiso } from '../../middleware/ownership.js';
import { CAMPOS_DE_MARCADORES } from '../../utils/orgRoles.js';
import { isNonEmptyString } from '../../utils/validation.js';
import {
  isValidTimezone,
  zonedTimeToUtcISO,
  localDateTimeStringToUtcISO,
  getLocalPartsInZone,
  parseLocalDateTimeString,
} from '../../utils/timezones.js';
import { sigueSinJugarse } from '../../utils/fechaPorDefinir.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { notifyMatchFollowers, pushEncendido } from '../../utils/pushNotifier.js';
import { lugarDelPartido } from '../../utils/lugarDelPartido.js';
import { idDelEquipo, idAlEditar, ENLAZAR_LOS_QUE_FALTEN } from '../../utils/enlaceDeEquipos.js';
import { toNull, toLinksJson, validateLinksList } from './shared.js';

const router = express.Router();

// Lo que un guardado le avisa a los SEGUIDORES de un partido. Compara la fila
// antes/después y avisa solo por lo que cambió de verdad. Nunca lanza hacia
// afuera (el que llama la envuelve en .catch); pushNotifier además captura sus
// propios errores de red.
//
// Dos canales, y cada uno por su lado (README, "Notificaciones: la bandeja y
// el push"):
//   - La BANDEJA: el marcador final y el cambio de fecha o sede se guardan en
//     `match_events`, que es de donde "Mis notificaciones" los lee. Siempre.
//   - El PUSH: solo con el interruptor encendido (hoy, en pausa). Coordina con
//     el cron a través de las banderas notified_live / notified_final para que
//     un evento no se avise dos veces.
async function avisosDeEdicionDePartido(before, after) {
  if (!after || after.is_draft) return;

  const conPush = pushEncendido();
  const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  const hadScore = num(before.home_score) !== null && num(before.away_score) !== null;
  const hasScore = num(after.home_score)  !== null && num(after.away_score)  !== null;

  // 1. Marcador final: pasó de "sin marcador completo" a "con marcador
  //    completo" y aún no se había avisado. El índice único parcial de
  //    `match_events` es el que garantiza UNA fila aunque dos guardados
  //    lleguen juntos; la bandera sola tiene ventana de carrera.
  if (!before.notified_final && !hadScore && hasScore) {
    await db.prepare(`
      INSERT INTO match_events (match_id, type) VALUES (?, 'final_score')
      ON CONFLICT (match_id) WHERE type = 'final_score' DO NOTHING
    `).run(after.id);
    if (conPush) {
      await notifyMatchFollowers(after.id, {
        eventType: 'final_score',
        title: `🏆 Marcador final — ${after.home_team} vs ${after.away_team}`,
        body:  `Resultado: ${after.home_team} ${after.home_score} · ${after.away_team} ${after.away_score}.`,
        url:   `/partidos/${after.id}`,
      });
    }
    await db.prepare('UPDATE matches SET notified_final = TRUE WHERE id = ?').run(after.id);
  }

  // 1b. Terminó: el estado PASÓ a 'finished'. Es la otra mitad de "cuándo
  //     terminó el partido" (`gradable_at`, utils/scoring.js): el marcador de
  //     arriba se captura a veces a media partida, y `status` no dice desde
  //     cuándo es 'finished'. Solo bandeja; el push no lo usa.
  if (after.status === 'finished' && before.status !== 'finished') {
    await db.prepare(`
      INSERT INTO match_events (match_id, type) VALUES (?, 'finished')
    `).run(after.id);
  }

  // 1c. Se publicó: era borrador y ya no. Es la hora en que el partido
  //     apareció en el calendario, la que usa el aviso de partidos nuevos para
  //     predecir (README, "Partidos nuevos para predecir"); `is_draft` no dice
  //     desde cuándo es falso. Solo bandeja. "Publicar todos" deja el mismo
  //     evento desde su propia ruta.
  if (before.is_draft && !after.is_draft) {
    await db.prepare(`
      INSERT INTO match_events (match_id, type) VALUES (?, 'published')
    `).run(after.id);
  }

  // 2. Arranque manual: el organizador marcó "en vivo" antes de que el cron
  //    lo detectara (o en una categoría sin auto-status). Solo es push: la
  //    bandeja calcula "en vivo" con la hora del partido.
  if (conPush && after.status === 'live' && before.status !== 'live' && !before.notified_live) {
    await notifyMatchFollowers(after.id, {
      eventType: 'live',
      title: `🔴 EN VIVO — ${after.home_team} vs ${after.away_team}`,
      body:  '¡El partido ya comenzó!',
      url:   `/partidos/${after.id}`,
    });
    await db.prepare('UPDATE matches SET notified_live = TRUE WHERE id = ?').run(after.id);
  }

  // 3. Cambio de fecha/hora o de sede en un partido que todavía no ocurre.
  //    Ponerle fecha a uno que no tenía, o quitársela, también es cambio de
  //    fecha; y uno sin fecha "todavía no ocurre" mientras siga programado
  //    (README, "Partidos con fecha por definir").
  const dateChanged  = (before.match_date ?? null) !== (after.match_date ?? null);
  const venueChanged = (before.venue_id || null) !== (after.venue_id || null);
  const isFuture     = sigueSinJugarse(after);
  if (isFuture && (dateChanged || venueChanged)) {
    // Se guarda QUÉ cambió y no el texto: el aviso se arma al leer con la
    // fecha y la sede de hoy, que son las que valen.
    await db.prepare(`
      INSERT INTO match_events (match_id, type, data) VALUES (?, 'schedule_change', ?)
    `).run(after.id, JSON.stringify({ date_changed: dateChanged, venue_changed: venueChanged }));
    if (conPush) {
      const sinFecha = dateChanged && after.match_date == null;
      const body =
        sinFecha && venueChanged    ? 'La fecha de este partido quedó por definir y cambió la sede.'
        : sinFecha                  ? 'La fecha de este partido quedó por definir.'
        : dateChanged && venueChanged ? 'Cambiaron la fecha/hora y la sede de este partido.'
        : dateChanged               ? 'Cambió la fecha u hora de este partido.'
        :                             'Cambió la sede de este partido.';
      await notifyMatchFollowers(after.id, {
        eventType: 'schedule_change',
        title: `📅 Cambio de programación — ${after.home_team} vs ${after.away_team}`,
        body,
        url:   `/partidos/${after.id}`,
      });
    }
  }
}

// Partidos de una Rama con todos los campos que MatchForm.jsx necesita para
// crear/editar un partido de verdad: marcador, sede, links, zona horaria,
// estado, etc.
router.get('/branches/:branchId/matches', authRequired, branchOwnerRequired, asyncHandler(async (req, res) => {
  const matches = await db.prepare(`
    SELECT
      m.*,
      c.auto_status_enabled      AS auto_status_enabled,
      c.auto_status_window_hours AS auto_status_window_hours
    FROM matches m
    JOIN categories c ON c.id = m.category_id
    WHERE m.branch_id = ?
    ORDER BY m.match_date ASC
  `).all(req.branch.id);
  res.json(matches);
}));

// Todos los partidos de un Torneo completo, sin importar de qué Categoría o
// Rama sean — para la pantalla "Partidos del Torneo" (donde también
// aterrizan los que suba un Excel, como borrador). Trae el nombre de la
// categoría y de la rama de cada uno, para poder mostrarlos identificados
// aunque vengan mezclados.
router.get('/tournaments/:tournamentId/matches', authRequired, tournamentOwnerRequired, asyncHandler(async (req, res) => {
  const matches = await db.prepare(`
    SELECT
      m.*,
      c.name AS category_name,
      c.auto_status_enabled      AS auto_status_enabled,
      c.auto_status_window_hours AS auto_status_window_hours,
      b.name AS branch_name,
      c.is_placeholder AS category_needs_review,
      b.is_placeholder AS branch_needs_review
    FROM matches m
    JOIN categories c ON c.id = m.category_id
    LEFT JOIN branches b ON b.id = m.branch_id
    WHERE c.tournament_id = ?
    ORDER BY m.is_draft DESC, m.match_date ASC
  `).all(req.tournament.id);
  res.json(matches);
}));

// Publica de un jalón todos los borradores del torneo que YA se pueden
// publicar (su categoría y su rama, si tiene, no son "Sin clasificar").
// Los que sí necesitan revisión se quedan como borrador — igual que ya
// pasa con el botón "Publicar" individual, aquí nomás en lote.
router.patch('/tournaments/:tournamentId/publish-drafts', authRequired, tournamentOwnerRequired, asyncHandler(async (req, res) => {
  // Cada partido que se publica deja su evento `published`: la hora en que
  // apareció en el calendario (README, "Partidos nuevos para predecir"). En
  // UNA sola sentencia, para que no haya partido publicado sin su hora: del
  // otro lado hay un pooler en modo transacción.
  //
  // Y en la misma sentencia se enlazan los equipos que le falten, como ya lo
  // hacía "Publicar" partido por partido al pasar por PUT /matches/:id
  // (PD-34): publicar todos de una vez dejaba partidos publicados sin sus
  // ids, fuera de la tabla de posiciones.
  const published = await db.prepare(`
    WITH publicados AS (
      UPDATE matches m
      SET is_draft = FALSE,${ENLAZAR_LOS_QUE_FALTEN}
      WHERE m.is_draft = TRUE
        AND m.category_id IN (SELECT id FROM categories WHERE tournament_id = ? AND is_placeholder = FALSE)
        AND (m.branch_id IS NULL OR m.branch_id IN (SELECT id FROM branches WHERE is_placeholder = FALSE))
      RETURNING m.id
    )
    INSERT INTO match_events (match_id, type)
    SELECT id, 'published' FROM publicados
    RETURNING match_id AS id
  `).all(req.tournament.id);

  const stillDraft = await db.prepare(`
    SELECT id FROM matches
    WHERE is_draft = TRUE
      AND category_id IN (SELECT id FROM categories WHERE tournament_id = ?)
  `).all(req.tournament.id);

  res.json({ published: published.length, skipped: stillDraft.length });
}));

function validateMatchFields({ home_team, away_team, stream_links, ticket_links, status, home_score, away_score, timezone, group_id, group_id_2 }) {
  if (home_team && away_team && home_team.trim().toLowerCase() === away_team.trim().toLowerCase()) {
    return 'El equipo local y el equipo visitante no pueden ser el mismo';
  }
  if (group_id && group_id_2 && Number(group_id) === Number(group_id_2)) {
    return 'El segundo grupo debe ser distinto del primero (o déjalo vacío si no es un partido interconferencia)';
  }
  const streamLinksError = validateLinksList(stream_links, 'transmisión');
  if (streamLinksError) return streamLinksError;
  const ticketLinksError = validateLinksList(ticket_links, 'boletos');
  if (ticketLinksError) return ticketLinksError;
  if (timezone && !isValidTimezone(timezone))  return 'La zona horaria seleccionada no es válida';

  // El marcador nunca es obligatorio por el estado del partido — estado y
  // estadísticas son cosas separadas a propósito. Se puede guardar un
  // partido "finalizado" sin marcador (por capturarlo después) o con
  // marcador sin estar "finalizado" (por capturarlo antes/durante).
  if (home_score !== null && home_score !== undefined && home_score !== '' && Number(home_score) < 0) {
    return 'El marcador local no puede ser negativo';
  }
  if (away_score !== null && away_score !== undefined && away_score !== '' && Number(away_score) < 0) {
    return 'El marcador visitante no puede ser negativo';
  }
  return null;
}

router.post('/categories/:categoryId/matches', authRequired, categoryOwnerRequired, asyncHandler(async (req, res) => {
  // match_date_local: string crudo del input <datetime-local> del frontend
  // ("YYYY-MM-DDTHH:mm"), SIN ninguna conversión de zona horaria hecha en el
  // navegador. La única conversión a UTC autoritativa ocurre aquí, en el
  // backend, usando la zona horaria explícita del partido (nunca la zona
  // ambiente del servidor ni la del navegador de quien lo captura).
  //
  // `match_date_local: null` EXPLÍCITO es "fecha por definir" (README,
  // "Partidos con fecha por definir"). La llave ausente o una cadena vacía
  // siguen siendo error: un input que se quedó vacío por descuido no debe
  // publicar un partido sin fecha.
  const { home_team, away_team, match_date_local, stream_links, ticket_links, week_label, status, home_score, away_score, timezone } = req.body;
  const fechaPorDefinir = match_date_local === null;
  if (!isNonEmptyString(home_team) || !isNonEmptyString(away_team) || (!match_date_local && !fechaPorDefinir)) {
    return res.status(400).json({ error: 'Se requieren equipo local, visitante y fecha (o marcar "Fecha por definir")' });
  }

  // La categoría es la de la ruta, que ya pasó la guarda; la que venga en el
  // cuerpo no cuenta. La rama, la sede y lo demás sí llegan ahí, y tienen que
  // ser de esta liga (README, "Un partido no sale de su liga").
  const { lugar, error: lugarError } = await lugarDelPartido(
    req.league, { ...req.body, category_id: undefined }, { category_id: req.category.id },
  );
  if (lugarError) return res.status(400).json({ error: lugarError });

  const resolvedStatus = status || 'scheduled';
  const validationError = validateMatchFields({ home_team, away_team, stream_links, ticket_links, status: resolvedStatus, home_score, away_score, timezone, group_id: lugar.group_id, group_id_2: lugar.group_id_2 });
  if (validationError) return res.status(400).json({ error: validationError });

  // Cadena de respaldo de zona horaria: la del partido -> la de la liga
  // (siempre tiene un valor por el DEFAULT de la columna) -> México Centro.
  const effectiveTimezone = timezone || req.league.timezone || 'America/Mexico_City';
  const matchDateUtc = fechaPorDefinir ? null : localDateTimeStringToUtcISO(match_date_local, effectiveTimezone);
  if (!fechaPorDefinir && !matchDateUtc) return res.status(400).json({ error: 'La fecha y hora no son válidas' });

  const homeTeamId = await idDelEquipo(req.category, home_team);
  const awayTeamId = await idDelEquipo(req.category, away_team);

  const result = await db.prepare(`
    INSERT INTO matches (category_id, branch_id, home_team, away_team, home_team_id, away_team_id, match_date, venue_id, group_id, group_id_2, conference_id, conference_override_id, stream_links, ticket_links, week_label, status, home_score, away_score, timezone, phase_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    lugar.category_id,
    lugar.branch_id,
    home_team.trim().toUpperCase(),
    away_team.trim().toUpperCase(),
    homeTeamId,
    awayTeamId,
    matchDateUtc,
    lugar.venue_id,
    lugar.group_id,
    lugar.group_id_2,
    // Si el partido sí tiene grupo, la conferencia se sabe por ahí — no se
    // guardan las dos cosas a la vez, para no tener dos fuentes de verdad.
    //
    // Normalmente esto ya ni llega: el formulario dejó de mandar conference_id
    // porque la conferencia se deduce de los equipos. Se sigue aceptando para
    // la liga que todavía no le puso conferencia a sus equipos — ahí este
    // valor es el único que hay, y sirve de respaldo (ver utils/matchScope.js).
    lugar.group_id ? null : lugar.conference_id,
    // La excepción explícita: "este partido va en ESTA conferencia aunque sus
    // equipos digan otra". Casi siempre null.
    lugar.conference_override_id,
    JSON.stringify(Array.isArray(stream_links) ? stream_links.filter((u) => u && u.trim()) : []),
    JSON.stringify(Array.isArray(ticket_links) ? ticket_links.filter((u) => u && u.trim()) : []),
    week_label  ? week_label.trim().toUpperCase() : null,
    resolvedStatus,
    home_score === '' || home_score === undefined ? null : home_score,
    away_score === '' || away_score === undefined ? null : away_score,
    // Se guarda SIEMPRE la zona ya resuelta (nunca null), para que el
    // partido nunca quede con una zona horaria ambigua en la base de datos.
    effectiveTimezone,
    // Fase del calendario (temporada regular, playoffs…). En null se deriva
    // de week_label al leer — ver utils/matchPhase.js — así que ninguna liga
    // tiene que capturarla para que su tabla de posiciones salga bien.
    lugar.phase_id,
  );

  res.status(201).json(await db.prepare('SELECT * FROM matches WHERE id = ?').get(result.lastInsertRowid));
}));

// Las sedes a las que se puede mover un partido, para la ventana del visor.
// No salen de `GET /manage/leagues/:leagueId/manage`: esa trae la estructura
// entera de la liga y pide `estructura`, y de la liga esta ventana solo
// necesita la lista de sedes (README, "Los roles").
router.get('/matches/:id/venues', authRequired, matchScoreRequired, asyncHandler(async (req, res) => {
  const venues = await db.prepare(
    'SELECT id, name FROM venues WHERE league_id = ? ORDER BY sort_order ASC, name ASC'
  ).all(req.league.id);
  res.json(venues);
}));

router.put('/matches/:id', authRequired, matchScoreRequired, asyncHandler(async (req, res) => {
  // match_date_local: igual que en creación, el string crudo del input
  // <datetime-local> (o ausente, si esta edición no toca la fecha/hora).
  const { home_team, away_team, match_date_local, stream_links, ticket_links, week_label, status, home_score, away_score, timezone, is_draft } = req.body;
  const m = req.match;

  // El visor tiene `marcadores` y no `partidos`: cambia lo del día del partido
  // y nada más (`CAMPOS_DE_MARCADORES`). Lo que define al partido —equipos,
  // categoría, rama, jornada, grupo, conferencia, fase y publicarlo— es de
  // quien lo puede crear (README, "Los roles"). Se rechaza la petición entera
  // en vez de ignorar lo que sobra: guardar a medias y contestar 200 haría
  // creer que se cambió todo.
  if (!await ligaPuedePermiso(req, req.league, 'partidos')) {
    const ajenos = Object.keys(req.body || {}).filter((campo) => !CAMPOS_DE_MARCADORES.includes(campo));
    if (ajenos.length) {
      return res.status(403).json({ error: 'Tu rol solo cambia el marcador, el estado, la fecha, la hora, la sede y los links del partido' });
    }
  }

  // Dónde queda: la categoría, la rama, la sede, el grupo, la conferencia y la
  // fase que tenía, o las que pide esta edición, que tienen que ser de la liga
  // del partido (README, "Un partido no sale de su liga"). La guarda solo miró el
  // partido, no a dónde lo mandan.
  const { lugar, error: lugarError } = await lugarDelPartido(req.league, req.body, m);
  if (lugarError) return res.status(400).json({ error: lugarError });

  const effectiveCategory = await db.prepare('SELECT * FROM categories WHERE id = ?').get(lugar.category_id);

  // No se puede publicar (is_draft: false) un partido cuya Categoría o Rama
  // efectiva (la nueva, si se está cambiando en esta misma edición, o si no,
  // la que ya tenía) siga siendo la "Sin clasificar" automática.
  if (is_draft === false) {
    const br = lugar.branch_id
      ? await db.prepare('SELECT is_placeholder FROM branches WHERE id = ?').get(lugar.branch_id)
      : null;
    if (effectiveCategory?.is_placeholder || br?.is_placeholder) {
      return res.status(400).json({ error: 'Este partido sigue en "Sin clasificar" — asígnale una categoría y rama reales antes de publicarlo.' });
    }
  }

  const resolved = {
    home_team:   home_team   ?? m.home_team,
    away_team:   away_team   ?? m.away_team,
    stream_links: stream_links ?? m.stream_links,
    ticket_links: ticket_links ?? m.ticket_links,
    status:      status      ?? m.status,
    home_score:  home_score  !== undefined ? home_score : m.home_score,
    away_score:  away_score  !== undefined ? away_score : m.away_score,
    timezone:    timezone    ?? m.timezone,
    group_id:    lugar.group_id,
    group_id_2:  lugar.group_id_2,
  };

  const validationError = validateMatchFields(resolved);
  if (validationError) return res.status(400).json({ error: validationError });

  // Si el partido efectivo termina CON grupo, la conferencia se sabe por
  // ahí (nunca se guardan las dos a la vez, para no tener dos fuentes de
  // verdad) — igual que en creación.
  const effectiveConferenceId = lugar.group_id ? null : lugar.conference_id;

  // La fecha que queda. Se escribe directo, sin COALESCE, porque NULL ya no
  // es "no tocar": es "fecha por definir" (README, "Partidos con fecha por
  // definir"). Por eso el "no tocar" se resuelve aquí, con la fecha que ya
  // tenía:
  //   - match_date_local null  → se borra: queda por definir.
  //   - match_date_local texto → la fecha nueva, en la zona que quede.
  //   - solo cambió la zona    → la misma hora de pared en la zona nueva; si
  //                              no tenía fecha, sigue sin tenerla.
  //   - ninguna de las dos     → la que tenía.
  let matchDateUtc = m.match_date ?? null;
  if (match_date_local === null) {
    matchDateUtc = null;
  } else if (match_date_local !== undefined || timezone !== undefined) {
    const effectiveTimezone = (timezone !== undefined ? timezone : m.timezone) || req.league.timezone || 'America/Mexico_City';

    let localParts = null;
    if (match_date_local !== undefined) {
      // Se editó la fecha/hora (con o sin cambio de zona también): se toma
      // tal cual el string crudo del formulario.
      localParts = parseLocalDateTimeString(match_date_local);
      if (!localParts) return res.status(400).json({ error: 'La fecha y hora no son válidas' });
    } else if (m.match_date) {
      // Solo se cambió la zona horaria, sin tocar la fecha/hora: se
      // RE-interpreta la misma hora de pared (la que ya estaba guardada, leída
      // en su zona anterior) dentro de la nueva zona — en vez de dejar el
      // instante UTC intacto, que dejaría la hora mostrada corrida.
      localParts = getLocalPartsInZone(m.match_date, m.timezone || req.league.timezone || 'America/Mexico_City');
    }

    if (localParts) {
      matchDateUtc = zonedTimeToUtcISO(localParts.year, localParts.month, localParts.day, localParts.hour, localParts.minute, effectiveTimezone);
    }
  }

  // Se guarda siempre la zona ya resuelta cuando se tocó algo de fecha/hora,
  // para que el partido nunca quede con una zona ambigua.
  const resolvedTimezone = (match_date_local !== undefined || timezone !== undefined)
    ? ((timezone !== undefined ? timezone : m.timezone) || req.league.timezone || 'America/Mexico_City')
    : null; // null aquí = "no tocar" para el COALESCE de abajo

  // Un lado que todavía no tenía equipo se busca en cada edición, no solo
  // cuando cambia el nombre. Uno que ya lo tenía se queda con él mientras no le
  // cambien el nombre: capturar un marcador no lo saca de la tabla (idAlEditar).
  const homeTeamId = await idAlEditar(effectiveCategory, resolved.home_team,
    { nombreAnterior: m.home_team, idAnterior: m.home_team_id });
  const awayTeamId = await idAlEditar(effectiveCategory, resolved.away_team,
    { nombreAnterior: m.away_team, idAnterior: m.away_team_id });

  await db.prepare(`
    UPDATE matches SET
      home_team    = COALESCE(?, home_team),
      away_team    = COALESCE(?, away_team),
      home_team_id = ?,
      away_team_id = ?,
      match_date   = CASE WHEN ?::boolean THEN ? ELSE match_date END,
      venue_id     = ?,
      group_id     = ?,
      group_id_2   = ?,
      conference_id = ?,
      conference_override_id = ?,
      branch_id    = ?,
      category_id  = ?,
      is_draft     = COALESCE(?, is_draft),
      stream_links = COALESCE(?, stream_links),
      ticket_links = COALESCE(?, ticket_links),
      week_label   = COALESCE(?, week_label),
      status       = COALESCE(?, status),
      home_score   = COALESCE(?, home_score),
      away_score   = COALESCE(?, away_score),
      timezone     = COALESCE(?, timezone),
      phase_id     = ?
    WHERE id = ?
  `).run(
    toNull(home_team), toNull(away_team),
    homeTeamId, awayTeamId,
    // Ya resuelta arriba: NULL aquí es "fecha por definir", no "no tocar";
    // el "no tocar" es el primer parámetro en false.
    match_date_local !== undefined || timezone !== undefined,
    matchDateUtc,
    lugar.venue_id,
    lugar.group_id,
    lugar.group_id_2,
    effectiveConferenceId,
    lugar.conference_override_id,
    lugar.branch_id,
    lugar.category_id,
    toNull(is_draft),
    toLinksJson(stream_links), toLinksJson(ticket_links), toNull(week_label), toNull(status),
    toNull(home_score), toNull(away_score), toNull(resolvedTimezone),
    // Se escribe directo (sin COALESCE) para poder BORRAR la fase mandando
    // null; con COALESCE, quitarla una vez puesta seria imposible.
    lugar.phase_id,
    m.id
  );

  const updatedMatch = await db.prepare('SELECT * FROM matches WHERE id = ?').get(m.id);
  // No bloqueamos la respuesta con los avisos (el push puede tardar por red).
  // pushNotifier ya captura sus propios errores; aquí solo lo dejamos logueado.
  avisosDeEdicionDePartido(m, updatedMatch).catch((err) =>
    console.error('Error al registrar los avisos de edición de partido:', err)
  );
  res.json(updatedMatch);
}));

// --- Estado manual del partido (nuevo, aislado) ---
// A propósito NO reutiliza el PUT general de arriba (que además exige
// marcador cuando el estado es "finished"). Subir estadísticas nunca debe
// depender de en qué estado esté el partido — son dos cosas separadas — así
// que esta ruta SOLO toca la columna status, sin exigir ni tocar el marcador.
// Los tres valores guardados en la base de datos siguen siendo los mismos de
// siempre (scheduled/live/finished); "Iniciado" es solo el texto que ve el
// organizador para el valor "live" — no se agrega ningún valor nuevo.
router.patch('/matches/:id/status', authRequired, matchScoreRequired, asyncHandler(async (req, res) => {
  const { status } = req.body;
  const VALID_STATUSES = ['scheduled', 'live', 'finished'];
  if (!VALID_STATUSES.includes(status)) {
    return res.status(400).json({ error: 'Estado no válido. Debe ser scheduled, live o finished.' });
  }

  await db.prepare('UPDATE matches SET status = ? WHERE id = ?').run(status, req.match.id);

  const updatedMatch = await db.prepare('SELECT * FROM matches WHERE id = ?').get(req.match.id);
  avisosDeEdicionDePartido(req.match, updatedMatch).catch((err) =>
    console.error('Error al registrar los avisos de cambio de estado de partido:', err)
  );
  res.json(updatedMatch);
}));

router.delete('/matches/:id', authRequired, matchOwnerRequired, asyncHandler(async (req, res) => {
  await db.prepare('DELETE FROM matches WHERE id = ?').run(req.match.id);
  res.json({ ok: true });
}));

export default router;
