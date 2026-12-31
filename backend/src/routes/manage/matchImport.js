// Los partidos que entran por Excel: el de una categoría y el de un torneo
// completo. Uno por uno, en matches.js.
import express from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import db from '../../config/db.js';
import { authRequired } from '../../middleware/auth.js';
import { categoryOwnerRequired, tournamentOwnerRequired } from '../../middleware/ownership.js';
import { isValidUrl } from '../../utils/validation.js';
import { isValidTimezone } from '../../utils/timezones.js';
import { fechaDeFilaDelExcel } from '../../utils/fechaPorDefinir.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { equipoElegible, COLUMNAS_PARA_IMPORTAR } from '../../utils/enlaceDeEquipos.js';

const router = express.Router();

// El link de una fila de los dos Excel, con la misma regla que la ventana del
// partido (`isValidUrl`: solo http o https). Antes bastaba con que `new URL()`
// lo entendiera, y eso deja pasar `javascript:…`, que la página del partido
// pinta tal cual en el href de "Ver partido en…". Uno que no sirve no frena
// la fila: se deja vacío y se avisa.
function linkDeLaFila(valor, tipo, rowN, warnings) {
  if (!valor) return '';
  if (isValidUrl(valor)) return valor;
  warnings.push({ row: rowN, reason: `El link de ${tipo} "${valor}" no es una dirección web válida (debe empezar con http:// o https://) — se dejó vacío` });
  return '';
}

// Misma lógica que frontend/src/utils/matchStatus.js: el estado depende
// exclusivamente del horario (fecha + ventana de 3h) — el marcador NUNCA
// determina el estado, solo es un dato que se guarda aparte.
const LIVE_WINDOW_MS = 3 * 60 * 60 * 1000;

function computeMatchStatus(matchDateIso) {
  if (!matchDateIso) return 'scheduled';
  const now       = Date.now();
  const matchTime = new Date(matchDateIso).getTime();
  const endTime   = matchTime + LIVE_WINDOW_MS;
  if (now < matchTime) return 'scheduled';
  if (now < endTime)   return 'live';
  return 'finished';
}

// Busca (o crea, la primera vez) la categoría "Sin clasificar" de un
// torneo — donde caen los partidos del Excel cuya Categoría no coincidió
// con nada real. Se crea junto con su propia rama "Sin clasificar", para
// que el partido siempre tenga a dónde caer sin inventar datos sueltos.
async function getOrCreatePlaceholderCategory(tournamentId, leagueId) {
  const existing = await db.prepare(
    'SELECT * FROM categories WHERE tournament_id = ? AND is_placeholder = TRUE'
  ).get(tournamentId);
  if (existing) return existing;

  const result = await db.prepare(`
    INSERT INTO categories (league_id, tournament_id, name, is_placeholder)
    VALUES (?, ?, 'Sin clasificar', TRUE)
  `).run(leagueId, tournamentId);
  const category = await db.prepare('SELECT * FROM categories WHERE id = ?').get(result.lastInsertRowid);
  await getOrCreatePlaceholderBranch(category.id);
  return category;
}

// Busca (o crea) la rama "Sin clasificar" DENTRO de una categoría
// específica — se usa tanto para la categoría "Sin clasificar" general
// como para una rama que no coincidió dentro de una categoría real.
async function getOrCreatePlaceholderBranch(categoryId) {
  const existing = await db.prepare(
    'SELECT * FROM branches WHERE category_id = ? AND is_placeholder = TRUE'
  ).get(categoryId);
  if (existing) return existing;

  const result = await db.prepare(`
    INSERT INTO branches (category_id, name, is_placeholder)
    VALUES (?, 'Sin clasificar', TRUE)
  `).run(categoryId);
  return db.prepare('SELECT * FROM branches WHERE id = ?').get(result.lastInsertRowid);
}

const xlsxUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.(xlsx|xls)$/.test(file.originalname.toLowerCase());
    if (ok) cb(null, true);
    else cb(new Error('Solo se permiten archivos .xlsx o .xls'));
  },
});

/* ── IMPORTACIÓN MASIVA DESDE EXCEL ── */
router.post(
  '/categories/:categoryId/matches/import',
  authRequired,
  categoryOwnerRequired,
  xlsxUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No se recibió ningún archivo' });

    const workbook = XLSX.read(req.file.buffer, { type: 'buffer', cellDates: true });
    const sheet    = workbook.Sheets[workbook.SheetNames[0]];
    const rows     = XLSX.utils.sheet_to_json(sheet, { defval: '' });

    if (rows.length === 0) {
      return res.status(400).json({ error: 'El archivo está vacío o no tiene filas de datos' });
    }

    // Opcional: importar a una Rama concreta de esta categoría (modelo nuevo).
    // Si viene, cada partido nace con branch_id, y los grupos se buscan en el
    // ámbito de la rama (directos + los de sus conferencias) en vez de la
    // categoría entera.
    let branchId = null;
    if (req.body.branch_id) {
      const branch = await db.prepare('SELECT * FROM branches WHERE id = ? AND category_id = ?')
        .get(req.body.branch_id, req.category.id);
      if (!branch) return res.status(400).json({ error: 'La rama indicada no pertenece a esta categoría' });
      branchId = branch.id;
    }

    // Sedes reales de esta liga, y grupos de esta categoría (o de la rama, si
    // se indicó una), para intentar hacer coincidir el texto del Excel contra
    // ellos (sin importar mayúsculas/minúsculas) y así no reintroducir
    // duplicados por texto libre.
    //
    // Los equipos no salen de aquí: cada nombre se busca con la misma
    // consulta que al crear un partido a mano (utils/enlaceDeEquipos.js).
    // Antes era `teams.league_id`, y un equipo invitado al torneo desde otra
    // liga se importaba sin enlazar. Un Excel repite cada equipo en varias
    // filas, así que cada nombre se busca una sola vez.
    const equiposPorNombre = new Map();
    async function findTeam(name) {
      const clave = name.trim().toUpperCase();
      if (!equiposPorNombre.has(clave)) {
        equiposPorNombre.set(clave, await equipoElegible(req.category, name, COLUMNAS_PARA_IMPORTAR));
      }
      return equiposPorNombre.get(clave);
    }
    const registeredVenues = await db.prepare('SELECT id, name FROM venues WHERE league_id = ?').all(req.league.id);
    const registeredGroups = branchId
      ? await db.prepare(`
          SELECT id, name FROM groups
          WHERE branch_id = ? OR conference_id IN (SELECT id FROM conferences WHERE branch_id = ?)
        `).all(branchId, branchId)
      : await db.prepare('SELECT id, name FROM groups WHERE category_id = ?').all(req.category.id);

    function findVenue(name) {
      return registeredVenues.find((v) => v.name.toLowerCase() === name.toLowerCase());
    }
    function findGroup(name) {
      return registeredGroups.find((g) => g.name.toLowerCase() === name.toLowerCase());
    }

    const imported = [];
    const skipped  = [];
    const warnings = [];

    for (let i = 0; i < rows.length; i++) {
      const row  = rows[i];
      const rowN = i + 2;

      try {
        const get = (keys) => {
          for (const k of keys) {
            const found = Object.keys(row).find(
              (rk) => rk.trim().toLowerCase() === k.toLowerCase()
            );
            if (found !== undefined) return String(row[found] ?? '').trim();
          }
          return '';
        };

        const fechaRaw     = get(['Fecha', 'fecha', 'FECHA']);
        const horaRaw      = get(['Hora', 'hora', 'HORA']);
        const homeTeamRaw  = get(['Equipo Local', 'equipo local', 'local', 'home']);
        const awayTeamRaw  = get(['Equipo Visitante', 'equipo visitante', 'visitante', 'away']);
        const venueRaw     = get(['Sede', 'sede', 'SEDE']);
        const groupRaw     = get(['Grupo', 'grupo', 'GRUPO']);
        const group2Raw    = get(['Grupo 2', 'grupo 2', 'GRUPO 2', 'grupo2']);
        const weekLabel    = get(['Jornada', 'jornada', 'JORNADA', 'Week', 'week']);
        const streamUrl    = get(['Link de transmisión', 'link de transmision', 'stream', 'url', 'transmision']);
        const ticketsUrl   = get(['Link de boletos', 'link de boletos', 'boletos', 'tickets']);
        const timezoneRaw  = get(['Zona horaria', 'zona horaria', 'zona horaria (código)', 'timezone']);
        const homeScoreRaw = get(['Marcador Local', 'marcador local', 'home score']);
        const awayScoreRaw = get(['Marcador Visitante', 'marcador visitante', 'away score']);

        if (!homeTeamRaw || !awayTeamRaw) {
          skipped.push({ row: rowN, reason: 'Faltan equipos local o visitante' });
          continue;
        }

        if (homeTeamRaw.toLowerCase() === awayTeamRaw.toLowerCase()) {
          skipped.push({ row: rowN, reason: 'El equipo local y visitante son iguales' });
          continue;
        }

        // Equipos: si coincide con uno registrado se usa su nombre exacto;
        // si no, se importa igual con el texto tal cual y se avisa.
        const homeTeamMatch = await findTeam(homeTeamRaw);
        const awayTeamMatch = await findTeam(awayTeamRaw);
        const homeTeam = homeTeamMatch ? homeTeamMatch.name : homeTeamRaw.toUpperCase();
        const awayTeam = awayTeamMatch ? awayTeamMatch.name : awayTeamRaw.toUpperCase();
        if (!homeTeamMatch) warnings.push({ row: rowN, reason: `El equipo local "${homeTeamRaw}" no coincide con ningún equipo registrado — se importó tal cual escrito` });
        if (!awayTeamMatch) warnings.push({ row: rowN, reason: `El equipo visitante "${awayTeamRaw}" no coincide con ningún equipo registrado — se importó tal cual escrito` });

        // Sede: si coincide con una registrada, el partido queda conectado a
        // ella (venue_id); si no, se guarda solo el texto como respaldo.
        let venueId = null;
        if (venueRaw) {
          const venueMatch = findVenue(venueRaw);
          if (venueMatch) {
            venueId = venueMatch.id;
          } else {
            warnings.push({ row: rowN, reason: `La sede "${venueRaw}" no coincide con ninguna sede registrada — se guardó como texto sin conectar` });
          }
        }

        // Grupo: si coincide con uno registrado en esta categoría, el
        // partido queda conectado a él; si no, se importa sin grupo (el
        // texto libre de grupo no se guarda en ningún lado, a diferencia de
        // sede, porque grupo no tiene un campo de respaldo en texto).
        let groupId = null;
        if (groupRaw) {
          const groupMatch = findGroup(groupRaw);
          if (groupMatch) {
            groupId = groupMatch.id;
          } else {
            warnings.push({ row: rowN, reason: `El grupo "${groupRaw}" no coincide con ningún grupo registrado en esta categoría — el partido se importó sin grupo` });
          }
        }

        // Grupo 2: solo para partidos interconferencia (cruce entre dos
        // grupos). Se ignora si coincide con el mismo grupo que "Grupo".
        let groupId2 = null;
        if (group2Raw) {
          const group2Match = findGroup(group2Raw);
          if (!group2Match) {
            warnings.push({ row: rowN, reason: `El grupo 2 "${group2Raw}" no coincide con ningún grupo registrado en esta categoría — el partido se importó sin ese segundo grupo` });
          } else if (groupId && group2Match.id === groupId) {
            warnings.push({ row: rowN, reason: `El grupo 2 "${group2Raw}" es igual al grupo 1 — se ignoró (debe ser un grupo distinto)` });
          } else {
            groupId2 = group2Match.id;
          }
        }

        // Zona horaria: solo se usa si es un código válido; si no, el partido
        // usa la zona de la liga por defecto (igual que si se dejara vacía).
        let timezone = null;
        if (timezoneRaw) {
          if (isValidTimezone(timezoneRaw)) {
            timezone = timezoneRaw;
          } else {
            warnings.push({ row: rowN, reason: `La zona horaria "${timezoneRaw}" no es válida — se usó la zona de la liga por defecto` });
          }
        }

        // Link de boletos: se ignora si no es una URL válida (no bloquea la fila).
        const validTicketsUrl = linkDeLaFila(ticketsUrl, 'boletos', rowN, warnings);

        // Marcador: solo se guarda si ambos vienen y son números válidos —
        // es solo un dato, NO determina el estado del partido (eso lo decide
        // exclusivamente el horario, ver computeMatchStatus más abajo).
        let homeScore = null;
        let awayScore = null;
        if (homeScoreRaw !== '' && awayScoreRaw !== '') {
          const hs = Number(homeScoreRaw);
          const as = Number(awayScoreRaw);
          if (Number.isInteger(hs) && hs >= 0 && Number.isInteger(as) && as >= 0) {
            homeScore = hs;
            awayScore = as;
          } else {
            warnings.push({ row: rowN, reason: 'El marcador no son números válidos — se importó el partido sin marcador' });
          }
        }

        // Sin fecha —celda vacía, "por definir" o un texto que no se entiende—
        // el partido se importa con fecha por definir (match_date en NULL), y
        // el aviso dice qué se descartó (README, "Partidos con fecha por
        // definir"). La hora se convierte con la zona de LA FILA, o la de la
        // liga como respaldo — nunca con la del servidor (UTC en Render).
        const rawFechaKey = Object.keys(row).find(k => k.trim().toLowerCase() === 'fecha');
        const { matchDate, aviso: avisoDeFecha } = fechaDeFilaDelExcel({
          fechaRaw,
          horaRaw,
          celdaFecha: rawFechaKey ? row[rawFechaKey] : null,
          timezone: timezone || req.league.timezone || 'America/Mexico_City',
        });
        if (avisoDeFecha) warnings.push({ row: rowN, reason: avisoDeFecha });

        const validStream = linkDeLaFila(streamUrl, 'transmisión', rowN, warnings);

        // El link de la fila es de la liga, y es lo único que se guarda en el
        // partido. Los predeterminados de cada equipo ya no se le suman: la
        // página del partido los lee de su ficha, y copiados aquí se quedaban
        // aunque el equipo los cambiara (README, "Cómo verlo: los links de la
        // liga y los de cada equipo").
        const finalStreamLinks = validStream ? [validStream] : [];
        const finalTicketLinks = validTicketsUrl ? [validTicketsUrl] : [];

        const status = computeMatchStatus(matchDate);

        // OJO: se guarda en stream_links/ticket_links (arreglos JSONB), NO en
        // las columnas viejas stream_url/tickets_url. El resto de la app
        // (botón "Ver partido", edición manual) solo lee las columnas nuevas
        // — guardar aquí en las viejas dejaba el link invisible para todo lo
        // demás, aunque sí quedara guardado en la base de datos.
        // home_team_id/away_team_id: el importador guardaba SOLO el nombre en
        // texto, así que un partido importado no sabía contra qué fila de
        // `teams` corresponde. Eso dejaba fuera de la derivación de
        // conferencia (utils/matchScope.js) a todo calendario cargado por
        // Excel — justo el camino por el que entran los calendarios grandes.
        // Cuando el nombre no coincide con ningún equipo registrado queda en
        // null, igual que antes, y el partido se importa de todos modos (ya
        // se avisa de eso en `warnings`).
        const result = await db.prepare(`
          INSERT INTO matches (category_id, branch_id, home_team, away_team, home_team_id, away_team_id, match_date, venue, venue_id, group_id, group_id_2, stream_links, ticket_links, week_label, status, home_score, away_score, timezone)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          req.category.id,
          branchId,
          homeTeam,
          awayTeam,
          homeTeamMatch ? homeTeamMatch.id : null,
          awayTeamMatch ? awayTeamMatch.id : null,
          matchDate     || null,
          venueRaw      ? venueRaw.toUpperCase() : null,
          venueId,
          groupId,
          groupId2,
          JSON.stringify(finalStreamLinks),
          JSON.stringify(finalTicketLinks),
          weekLabel     ? weekLabel.toUpperCase() : null,
          status,
          homeScore,
          awayScore,
          timezone,
        );

        imported.push(result.lastInsertRowid);
      } catch (err) {
        skipped.push({ row: rowN, reason: err.message });
      }
    }

    res.status(201).json({
      imported:    imported.length,
      skipped:     skipped.length,
      skippedRows: skipped,
      warnings:    warnings.length,
      warningRows: warnings,
    });
  })
);

/* ── IMPORTACIÓN MASIVA DESDE EXCEL, A NIVEL TORNEO ──
   A diferencia de la importación por categoría (de arriba), aquí cada fila
   trae su propia Categoría y Rama — y las dos son OBLIGATORIAS: si no
   coinciden con algo que ya exista en este torneo, la fila se rechaza (no
   se "adivina" ni se crea nada solo). Todo lo que sí se importa nace como
   BORRADOR (is_draft = true) — nada se hace público hasta que alguien lo
   revise y publique desde "Partidos del Torneo".
   Conferencia y grupo no se capturan aquí: salen de los equipos al leer
   (utils/matchScope.js), y para eso el partido entra con sus dos ids. */
router.post(
  '/tournaments/:tournamentId/matches/import',
  authRequired,
  tournamentOwnerRequired,
  xlsxUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No se recibió ningún archivo' });

    const workbook = XLSX.read(req.file.buffer, { type: 'buffer', cellDates: true });
    const sheet    = workbook.Sheets[workbook.SheetNames[0]];
    const rows     = XLSX.utils.sheet_to_json(sheet, { defval: '' });

    if (rows.length === 0) {
      return res.status(400).json({ error: 'El archivo está vacío o no tiene filas de datos' });
    }

    const registeredCategories = await db.prepare(
      'SELECT id, name FROM categories WHERE tournament_id = ?'
    ).all(req.tournament.id);
    const registeredBranches = await db.prepare(`
      SELECT b.id, b.name, b.category_id
      FROM branches b
      JOIN categories c ON c.id = b.category_id
      WHERE c.tournament_id = ?
    `).all(req.tournament.id);
    const registeredVenues = await db.prepare('SELECT id, name FROM venues WHERE league_id = ?').all(req.league.id);

    function findCategory(name) {
      return registeredCategories.find((c) => c.name.toLowerCase() === name.toLowerCase());
    }
    function findBranch(categoryId, name) {
      return registeredBranches.find((b) => b.category_id === categoryId && b.name.toLowerCase() === name.toLowerCase());
    }
    // Igual que en el Excel de una categoría: cada nombre, con la consulta de
    // utils/enlaceDeEquipos.js y una sola vez por categoría. Aquí la
    // categoría cambia de fila en fila, y con ella la respuesta puede cambiar
    // (la de "Sin clasificar" también es del torneo, así que busca igual).
    const equiposPorNombre = new Map();
    async function findTeam(category, name) {
      const clave = `${category.id}|${name.trim().toUpperCase()}`;
      if (!equiposPorNombre.has(clave)) {
        equiposPorNombre.set(clave, await equipoElegible(category, name, COLUMNAS_PARA_IMPORTAR));
      }
      return equiposPorNombre.get(clave);
    }
    function findVenue(name) {
      return registeredVenues.find((v) => v.name.toLowerCase() === name.toLowerCase());
    }

    const imported = [];
    const skipped  = [];
    const warnings = [];

    for (let i = 0; i < rows.length; i++) {
      const row  = rows[i];
      const rowN = i + 2;

      try {
        const get = (keys) => {
          for (const k of keys) {
            const found = Object.keys(row).find(
              (rk) => rk.trim().toLowerCase() === k.toLowerCase()
            );
            if (found !== undefined) return String(row[found] ?? '').trim();
          }
          return '';
        };

        const categoriaRaw = get(['Categoría', 'categoria', 'CATEGORÍA', 'CATEGORIA']);
        const ramaRaw      = get(['Rama', 'rama', 'RAMA']);
        const fechaRaw     = get(['Fecha', 'fecha', 'FECHA']);
        const horaRaw      = get(['Hora', 'hora', 'HORA']);
        const homeTeamRaw  = get(['Equipo Local', 'equipo local', 'local', 'home']);
        const awayTeamRaw  = get(['Equipo Visitante', 'equipo visitante', 'visitante', 'away']);
        const venueRaw     = get(['Sede', 'sede', 'SEDE']);
        const weekLabel    = get(['Jornada', 'jornada', 'JORNADA', 'Week', 'week']);
        const streamUrl    = get(['Link de transmisión', 'link de transmision', 'stream', 'url', 'transmision']);
        const ticketsUrl   = get(['Link de boletos', 'link de boletos', 'boletos', 'tickets']);
        const timezoneRaw  = get(['Zona horaria', 'zona horaria', 'zona horaria (código)', 'timezone']);
        const homeScoreRaw = get(['Marcador Local', 'marcador local', 'home score']);
        const awayScoreRaw = get(['Marcador Visitante', 'marcador visitante', 'away score']);

        // Categoría y Rama: si no coinciden con algo real, el partido cae
        // en "Sin clasificar" (se crea sola la primera vez) — nunca se
        // rechaza la fila. Ese partido simplemente no se podrá publicar
        // hasta que alguien lo edite y le asigne una categoría/rama real.
        let category = categoriaRaw ? findCategory(categoriaRaw) : null;
        if (!category) {
          if (categoriaRaw) {
            warnings.push({ row: rowN, reason: `La categoría "${categoriaRaw}" no existe en este torneo — el partido se subió a "Sin clasificar"` });
          } else {
            warnings.push({ row: rowN, reason: 'Falta la columna Categoría — el partido se subió a "Sin clasificar"' });
          }
          category = await getOrCreatePlaceholderCategory(req.tournament.id, req.league.id);
        }

        let branch = (!category.is_placeholder && ramaRaw) ? findBranch(category.id, ramaRaw) : null;
        if (!branch) {
          if (!category.is_placeholder && ramaRaw) {
            warnings.push({ row: rowN, reason: `La rama "${ramaRaw}" no existe dentro de la categoría "${categoriaRaw}" — el partido se subió a su "Sin clasificar"` });
          } else if (!category.is_placeholder) {
            warnings.push({ row: rowN, reason: 'Falta la columna Rama — el partido se subió a "Sin clasificar"' });
          }
          branch = await getOrCreatePlaceholderBranch(category.id);
        }

        if (!homeTeamRaw || !awayTeamRaw) {
          skipped.push({ row: rowN, reason: 'Faltan equipos local o visitante' });
          continue;
        }
        if (homeTeamRaw.toLowerCase() === awayTeamRaw.toLowerCase()) {
          skipped.push({ row: rowN, reason: 'El equipo local y visitante son iguales' });
          continue;
        }

        const homeTeamMatch = await findTeam(category, homeTeamRaw);
        const awayTeamMatch = await findTeam(category, awayTeamRaw);
        const homeTeam = homeTeamMatch ? homeTeamMatch.name : homeTeamRaw.toUpperCase();
        const awayTeam = awayTeamMatch ? awayTeamMatch.name : awayTeamRaw.toUpperCase();
        if (!homeTeamMatch) warnings.push({ row: rowN, reason: `El equipo local "${homeTeamRaw}" no coincide con ningún equipo registrado — se importó tal cual escrito` });
        if (!awayTeamMatch) warnings.push({ row: rowN, reason: `El equipo visitante "${awayTeamRaw}" no coincide con ningún equipo registrado — se importó tal cual escrito` });

        let venueId = null;
        if (venueRaw) {
          const venueMatch = findVenue(venueRaw);
          if (venueMatch) {
            venueId = venueMatch.id;
          } else {
            warnings.push({ row: rowN, reason: `La sede "${venueRaw}" no coincide con ninguna sede registrada — se guardó como texto sin conectar` });
          }
        }

        let timezone = null;
        if (timezoneRaw) {
          if (isValidTimezone(timezoneRaw)) {
            timezone = timezoneRaw;
          } else {
            warnings.push({ row: rowN, reason: `La zona horaria "${timezoneRaw}" no es válida — se usó la zona de la liga por defecto` });
          }
        }

        const validTicketsUrl = linkDeLaFila(ticketsUrl, 'boletos', rowN, warnings);

        let homeScore = null;
        let awayScore = null;
        if (homeScoreRaw !== '' && awayScoreRaw !== '') {
          const hs = Number(homeScoreRaw);
          const as = Number(awayScoreRaw);
          if (Number.isInteger(hs) && hs >= 0 && Number.isInteger(as) && as >= 0) {
            homeScore = hs;
            awayScore = as;
          } else {
            warnings.push({ row: rowN, reason: 'El marcador no son números válidos — se importó el partido sin marcador' });
          }
        }

        // Igual que en el importador de una categoría: sin fecha, el partido
        // entra con fecha por definir y el aviso dice qué se descartó.
        const rawFechaKey = Object.keys(row).find((k) => k.trim().toLowerCase() === 'fecha');
        const { matchDate, aviso: avisoDeFecha } = fechaDeFilaDelExcel({
          fechaRaw,
          horaRaw,
          celdaFecha: rawFechaKey ? row[rawFechaKey] : null,
          timezone: timezone || req.league.timezone || 'America/Mexico_City',
        });
        if (avisoDeFecha) warnings.push({ row: rowN, reason: avisoDeFecha });

        const validStream = linkDeLaFila(streamUrl, 'transmisión', rowN, warnings);

        // Solo el link de la fila, que es de la liga: los del equipo se leen
        // de su ficha al abrir el partido (igual que en el Excel de una
        // categoría, arriba).
        const finalStreamLinks = validStream ? [validStream] : [];
        const finalTicketLinks = validTicketsUrl ? [validTicketsUrl] : [];

        // Nace siempre "scheduled" y como borrador — nunca se calcula
        // live/finished al importar (ese cálculo ya no vive aquí, ver
        // matchStatus.js del lado del organizador una vez publicado).
        //
        // Con sus dos ids desde que entra (PD-34): antes guardaba solo el
        // nombre, y un partido que se publicaba con "Publicar todos" quedaba
        // fuera de la tabla de posiciones y sin logos en el calendario del
        // torneo. Un nombre que no coincide sigue entrando en texto, con su
        // aviso, y se enlaza solo cuando ese equipo se da de alta.
        const result = await db.prepare(`
          INSERT INTO matches (category_id, branch_id, home_team, away_team, home_team_id, away_team_id, match_date, venue, venue_id, stream_links, ticket_links, week_label, status, home_score, away_score, timezone, is_draft)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, TRUE)
        `).run(
          category.id,
          branch.id,
          homeTeam,
          awayTeam,
          homeTeamMatch ? homeTeamMatch.id : null,
          awayTeamMatch ? awayTeamMatch.id : null,
          matchDate || null,
          venueRaw ? venueRaw.toUpperCase() : null,
          venueId,
          JSON.stringify(finalStreamLinks),
          JSON.stringify(finalTicketLinks),
          weekLabel ? weekLabel.toUpperCase() : null,
          homeScore,
          awayScore,
          timezone,
        );

        imported.push(result.lastInsertRowid);
      } catch (err) {
        skipped.push({ row: rowN, reason: err.message });
      }
    }

    res.status(201).json({
      imported:    imported.length,
      skipped:     skipped.length,
      skippedRows: skipped,
      warnings:    warnings.length,
      warningRows: warnings,
    });
  })
);

export default router;
