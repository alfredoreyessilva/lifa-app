// La ficha de un equipo: crearlo desde una liga o por su cuenta, editarlo y
// eliminarlo. En qué rama juega se dice en structure.js.
import express from 'express';
import db from '../../config/db.js';
import { authRequired } from '../../middleware/auth.js';
import { leagueOwnerRequired, teamOwnerRequired } from '../../middleware/ownership.js';
import { isValidEmail, isValidUrl, isValidGoogleMapsUrl, isNonEmptyString } from '../../utils/validation.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { orgTieneMiembros } from '../../utils/orgMembers.js';
import { enlazarPartidosDelEquipo } from '../../utils/enlaceDeEquipos.js';
import { toNull, toLinksJson, validateLinksList } from './shared.js';

const router = express.Router();

// Igual que toNull pero para un id numérico: un <select> vacío manda '', no
// undefined, y '' en una columna INTEGER truena la consulta completa
// (22P02, "invalid input syntax for type integer"). Vacío aquí significa "no
// lo toques", igual que undefined, porque estas columnas se escriben con
// COALESCE(?, col).
function toId(value) {
  if (value === undefined || value === null || value === '') return null;
  return value;
}

function validateTeamFields({ contact_email, maps_url, facebook_url, instagram_url, twitter_url, website_url, logo_url, away_logo_url, cover_url, home_stream_links, away_stream_links, home_ticket_links, away_ticket_links }) {
  if (contact_email && !isValidEmail(contact_email)) return 'El correo de contacto no tiene un formato válido';
  if (maps_url      && !isValidGoogleMapsUrl(maps_url)) return 'El link de Google Maps no es válido (debe ser un link como https://maps.app.goo.gl/… o https://www.google.com/maps/…)';
  if (facebook_url  && !isValidUrl(facebook_url))    return 'El enlace de Facebook no es una dirección web válida';
  if (instagram_url && !isValidUrl(instagram_url))   return 'El enlace de Instagram no es una dirección web válida';
  if (twitter_url   && !isValidUrl(twitter_url))     return 'El enlace de X / Twitter no es una dirección web válida';
  if (website_url   && !isValidUrl(website_url))     return 'El sitio web no es una dirección web válida';
  if (logo_url      && !isValidUrl(logo_url))        return 'El logo no es una dirección web válida';
  if (away_logo_url && !isValidUrl(away_logo_url))   return 'El logo de visitante no es una dirección web válida';
  if (cover_url     && !isValidUrl(cover_url))       return 'La imagen de portada no es una dirección web válida';
  const homeStreamError = validateLinksList(home_stream_links, 'transmisión en casa');
  if (homeStreamError) return homeStreamError;
  const awayStreamError = validateLinksList(away_stream_links, 'transmisión de visita');
  if (awayStreamError) return awayStreamError;
  const homeTicketError = validateLinksList(home_ticket_links, 'boletos en casa');
  if (homeTicketError) return homeTicketError;
  const awayTicketError = validateLinksList(away_ticket_links, 'boletos de visita');
  if (awayTicketError) return awayTicketError;
  return null;
}

// slugify simple, mismo patrón que routes/leagues.js y routes/organizations.js.
function slugify(str) {
  return str
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

// Crea la fila de "organizations" (identidad/verificación, ver
// organizations.is_verified) que le corresponde a un equipo — mismo shape
// que el backfill de config/schema/, pero al crear el equipo, no hasta el próximo
// arranque del servidor. El slug no se usa para navegación pública todavía,
// solo cumple la restricción UNIQUE de organizations.slug.
async function createTeamOrganization(name, { country_id, logo_url, description, website_url } = {}) {
  let slug = slugify(name);
  const existing = await db.prepare('SELECT id FROM organizations WHERE slug = ?').get(slug);
  if (existing) slug = `${slug}-${Date.now().toString().slice(-5)}`;

  return db.prepare(`
    INSERT INTO organizations (name, slug, type, country_id, logo_url, description, website_url, status)
    VALUES (?, ?, 'team', ?, ?, ?, ?, 'active')
    RETURNING *
  `).get(name, slug, country_id || null, logo_url || null, description || null, website_url || null);
}

// Mismo equipo, con country_id/description/is_verified pegados desde su
// organización — esos tres campos viven en "organizations" (la capa de
// identidad común), no se duplican en "teams".
async function getTeamWithOrgFields(id) {
  return db.prepare(`
    SELECT t.*, o.country_id AS country_id, o.description AS description, o.is_verified AS is_verified
    FROM teams t
    LEFT JOIN organizations o ON o.id = t.organization_id
    WHERE t.id = ?
  `).get(id);
}

router.post('/leagues/:leagueId/teams', authRequired, leagueOwnerRequired, asyncHandler(async (req, res) => {
  const {
    name, logo_url, away_logo_url, cover_url, city, institution, maps_url, contact_email, contact_phone,
    facebook_url, instagram_url, twitter_url, website_url, sort_order,
    home_stream_links, away_stream_links, home_ticket_links, away_ticket_links,
  } = req.body;

  if (!isNonEmptyString(name)) return res.status(400).json({ error: 'El nombre del equipo es obligatorio' });

  const validationError = validateTeamFields({ contact_email, maps_url, facebook_url, instagram_url, twitter_url, website_url, logo_url, away_logo_url, cover_url, home_stream_links, away_stream_links, home_ticket_links, away_ticket_links });
  if (validationError) return res.status(400).json({ error: validationError });

  const result = await db.prepare(`
    INSERT INTO teams (league_id, name, logo_url, away_logo_url, cover_url, city, institution, maps_url, contact_email, contact_phone, facebook_url, instagram_url, twitter_url, website_url, sort_order, home_stream_links, away_stream_links, home_ticket_links, away_ticket_links)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    req.league.id, name.trim().toUpperCase(),
    logo_url      || null,
    away_logo_url || null,
    cover_url     || null,
    city          ? city.trim().toUpperCase()          : null,
    institution   ? institution.trim().toUpperCase()   : null,
    // El link no se pasa a mayúsculas: el corto de "Compartir"
    // (maps.app.goo.gl/…) distingue mayúsculas y dejaría de abrir.
    maps_url      ? maps_url.trim()                    : null,
    contact_email || null,
    contact_phone ? contact_phone.trim().toUpperCase() : null,
    facebook_url  || null,
    instagram_url || null,
    twitter_url   || null,
    website_url   || null,
    sort_order    || 0,
    JSON.stringify(Array.isArray(home_stream_links) ? home_stream_links.filter((u) => u && u.trim()) : []),
    JSON.stringify(Array.isArray(away_stream_links) ? away_stream_links.filter((u) => u && u.trim()) : []),
    JSON.stringify(Array.isArray(home_ticket_links) ? home_ticket_links.filter((u) => u && u.trim()) : []),
    JSON.stringify(Array.isArray(away_ticket_links) ? away_ticket_links.filter((u) => u && u.trim()) : []),
  );

  // Y lo da de alta en el roster de la liga (`league_teams`), que es la tabla
  // que contesta "¿este equipo es de esta liga?" en el modelo nuevo — la que
  // usa la cobranza, y la que permite que un equipo esté en varias ligas.
  // `teams.league_id` de arriba dice otra cosa: qué liga lo creó, que es quien
  // lo administra mientras no lo entregue (README, "Un equipo vive en varias
  // ligas").
  //
  // Sin esta línea, la fila de league_teams solo aparecía en el SIGUIENTE
  // arranque del servidor, por el backfill de initSchema(): un equipo recién
  // creado no era cobrable hasta el próximo deploy. No se notaba mientras la
  // cobranza validaba con la columna vieja.
  await db.prepare(
    'INSERT INTO league_teams (league_id, team_id) VALUES (?, ?) ON CONFLICT (league_id, team_id) DO NOTHING'
  ).run(req.league.id, result.lastInsertRowid);

  // Le crea su organización de identidad de una vez (antes solo se generaba
  // en el backfill del próximo arranque del servidor, ver initSchema en
  // config/schema/) — así el equipo ya es verificable desde /admin sin esperar un
  // redeploy, igual que un equipo independiente recién registrado.
  const newTeam = await db.prepare('SELECT * FROM teams WHERE id = ?').get(result.lastInsertRowid);
  const org = await createTeamOrganization(newTeam.name, { logo_url: newTeam.logo_url, website_url: newTeam.website_url });
  await db.prepare('UPDATE teams SET organization_id = ? WHERE id = ?').run(org.id, newTeam.id);

  // Los partidos de la liga que ya lo nombraban en texto —los que se
  // capturaron antes de que el equipo existiera— quedan enlazados ahora,
  // igual que cuando uno que ya existía acepta la invitación (PD-50). Así
  // entró ONEFA 2025: Borregos Querétaro no existía, sus 10 partidos se
  // cargaron con su nombre, y crearlo no los enlazó.
  await enlazarPartidosDelEquipo(newTeam, { leagueId: req.league.id });

  res.status(201).json(await getTeamWithOrgFields(newTeam.id));
}));

// Registro de un equipo INDEPENDIENTE: sin liga, con el mismo mecanismo de
// identidad/verificación que cualquier otra organización (ver
// organizations.is_verified y PUT /admin/organizations/:id/verify). Quien
// lo registra queda como 'owner' de inmediato — a diferencia de un equipo
// creado por una liga (arriba), que nace sin representante hasta que
// alguien reclama una invitación (ver routes/invites.js).
router.post('/teams', authRequired, asyncHandler(async (req, res) => {
  const {
    name, logo_url, away_logo_url, cover_url, city, institution, maps_url, contact_email, contact_phone,
    facebook_url, instagram_url, twitter_url, website_url, sort_order,
    home_stream_links, away_stream_links, home_ticket_links, away_ticket_links,
    country_id, description, show_on_platform,
  } = req.body;

  if (!isNonEmptyString(name)) return res.status(400).json({ error: 'El nombre del equipo es obligatorio' });

  const validationError = validateTeamFields({ contact_email, maps_url, facebook_url, instagram_url, twitter_url, website_url, logo_url, away_logo_url, cover_url, home_stream_links, away_stream_links, home_ticket_links, away_ticket_links });
  if (validationError) return res.status(400).json({ error: validationError });

  if (country_id) {
    const country = await db.prepare('SELECT id FROM countries WHERE id = ?').get(country_id);
    if (!country) return res.status(400).json({ error: 'El país seleccionado no es válido' });
  }

  const trimmedName = name.trim().toUpperCase();
  const org = await createTeamOrganization(trimmedName, { country_id, logo_url, description, website_url });

  const result = await db.prepare(`
    INSERT INTO teams (
      league_id, organization_id, owner_user_id, name, logo_url, away_logo_url, cover_url, city, institution, maps_url,
      contact_email, contact_phone, facebook_url, instagram_url, twitter_url, website_url, sort_order,
      home_stream_links, away_stream_links, home_ticket_links, away_ticket_links, show_on_platform
    )
    VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    org.id, req.user.id, trimmedName,
    logo_url      || null,
    away_logo_url || null,
    cover_url     || null,
    city          ? city.trim().toUpperCase()          : null,
    institution   ? institution.trim().toUpperCase()   : null,
    maps_url      ? maps_url.trim()                    : null,
    contact_email || null,
    contact_phone ? contact_phone.trim().toUpperCase() : null,
    facebook_url  || null,
    instagram_url || null,
    twitter_url   || null,
    website_url   || null,
    sort_order    || 0,
    JSON.stringify(Array.isArray(home_stream_links) ? home_stream_links.filter((u) => u && u.trim()) : []),
    JSON.stringify(Array.isArray(away_stream_links) ? away_stream_links.filter((u) => u && u.trim()) : []),
    JSON.stringify(Array.isArray(home_ticket_links) ? home_ticket_links.filter((u) => u && u.trim()) : []),
    JSON.stringify(Array.isArray(away_ticket_links) ? away_ticket_links.filter((u) => u && u.trim()) : []),
    show_on_platform ? true : false,
  );

  await db.prepare(`
    INSERT INTO organization_members (organization_id, user_id, role)
    VALUES (?, ?, 'owner')
  `).run(org.id, req.user.id);

  res.status(201).json(await getTeamWithOrgFields(result.lastInsertRowid));
}));

router.put('/teams/:id', authRequired, teamOwnerRequired, asyncHandler(async (req, res) => {
  const {
    name, logo_url, away_logo_url, cover_url, city, institution, maps_url, contact_email, contact_phone,
    facebook_url, instagram_url, twitter_url, website_url, sort_order,
    home_stream_links, away_stream_links, home_ticket_links, away_ticket_links,
    country_id, description, show_on_platform, brand_color,
  } = req.body;
  const t = req.team;

  const resolved = {
    contact_email: contact_email ?? t.contact_email,
    maps_url:      maps_url      ?? t.maps_url,
    facebook_url:  facebook_url  ?? t.facebook_url,
    instagram_url: instagram_url ?? t.instagram_url,
    twitter_url:   twitter_url   ?? t.twitter_url,
    website_url:   website_url   ?? t.website_url,
    logo_url:      logo_url      ?? t.logo_url,
    away_logo_url: away_logo_url ?? t.away_logo_url,
    cover_url:     cover_url     ?? t.cover_url,
    home_stream_links, away_stream_links, home_ticket_links, away_ticket_links,
  };
  const validationError = validateTeamFields(resolved);
  if (validationError) return res.status(400).json({ error: validationError });

  if (country_id) {
    const country = await db.prepare('SELECT id FROM countries WHERE id = ?').get(country_id);
    if (!country) return res.status(400).json({ error: 'El país seleccionado no es válido' });
  }

  // brand_color se revisa aquí, con lo demás y antes de escribir nada. Hasta el
  // 2026-12-06 se revisaba después del UPDATE de arriba: un color mal escrito
  // ("verde", en el campo de texto junto al selector) contestaba 400 con el
  // nombre y los links ya guardados, y quien lo veía creía que no se había
  // guardado nada (PD-15).
  const traeColor = Object.prototype.hasOwnProperty.call(req.body, 'brand_color');
  const color = traeColor && isNonEmptyString(brand_color) ? brand_color.trim() : null;
  if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) {
    return res.status(400).json({ error: 'El color del club debe ser un hexadecimal tipo #1B5E20' });
  }

  // Son hasta tres escrituras y se guardan juntas o ninguna (PD-15): si una
  // falla, las anteriores se deshacen y la ficha queda como estaba.
  await db.transaction(async (tx) => {
    await tx.prepare(`
      UPDATE teams SET
        name              = COALESCE(?, name),
        logo_url          = COALESCE(?, logo_url),
        away_logo_url     = COALESCE(?, away_logo_url),
        cover_url         = COALESCE(?, cover_url),
        city              = COALESCE(?, city),
        institution       = COALESCE(?, institution),
        maps_url          = COALESCE(?, maps_url),
        contact_email     = COALESCE(?, contact_email),
        contact_phone     = COALESCE(?, contact_phone),
        facebook_url      = COALESCE(?, facebook_url),
        instagram_url     = COALESCE(?, instagram_url),
        twitter_url       = COALESCE(?, twitter_url),
        website_url       = COALESCE(?, website_url),
        sort_order        = COALESCE(?, sort_order),
        home_stream_links = COALESCE(?, home_stream_links),
        away_stream_links = COALESCE(?, away_stream_links),
        home_ticket_links = COALESCE(?, home_ticket_links),
        away_ticket_links = COALESCE(?, away_ticket_links),
        show_on_platform  = COALESCE(?, show_on_platform)
      WHERE id = ?
    `).run(
      toNull(name),          toNull(logo_url),      toNull(away_logo_url), toNull(cover_url),
      toNull(city),          toNull(institution),   toNull(maps_url),
      toNull(contact_email), toNull(contact_phone),
      toNull(facebook_url),  toNull(instagram_url), toNull(twitter_url),
      toNull(website_url),   toNull(sort_order),
      toLinksJson(home_stream_links), toLinksJson(away_stream_links),
      toLinksJson(home_ticket_links), toLinksJson(away_ticket_links),
      toNull(show_on_platform),
      t.id,
    );

    // brand_color va aparte del UPDATE de arriba porque ese usa COALESCE(?, col)
    // en todas sus columnas — con ese patrón un campo nunca se puede vaciar, y
    // aquí sí hace falta: el botón "Quitar" del selector de color manda null
    // para que el panel regrese al amarillo de CFBAMX. Solo se toca si la clave
    // viene en el cuerpo, así que un PUT que no la mencione no borra el color.
    if (traeColor) {
      await tx.prepare('UPDATE teams SET brand_color = ? WHERE id = ?').run(color, t.id);
    }

    // country_id/description viven en la organización del equipo (la capa de
    // identidad común), no en "teams" — solo se tocan si el equipo ya tiene
    // una (todo equipo nuevo desde ahora la tiene; uno viejo la recibe en el
    // próximo arranque del servidor, ver backfill en config/schema/).
    if (t.organization_id && (country_id !== undefined || description !== undefined)) {
      await tx.prepare(`
        UPDATE organizations SET
          country_id  = COALESCE(?, country_id),
          description = COALESCE(?, description)
        WHERE id = ?
      `).run(toId(country_id), toNull(description), t.organization_id);
    }
  });

  // Guardar la ficha ya no escribe en ningún partido. Hasta el 2026-12-03,
  // syncTeamLinksToMatches() copiaba aquí los links del equipo a sus partidos
  // sin terminar, reemplazando la lista completa: borraba los que la liga
  // había pegado, y en ONEFA "sin terminar" eran 138 partidos ya jugados que
  // nadie marcó. Ahora la página del partido los lee de la ficha al abrirse
  // (README, "Cómo verlo: los links de la liga y los de cada equipo").
  const updatedTeam = await getTeamWithOrgFields(t.id);
  res.json(updatedTeam);
}));

// Eliminar un equipo, y el único candado que tiene: que no lo administre nadie
// más. Ver README, "Quién puede eliminar un equipo, y por qué ese candado y no
// otro".
//
// El `DELETE FROM teams` encadena a los DOS libros de dinero —
// `team_ledger_entries` por `team_id`, y `club_ledger_entries` vía
// `club_members` — que la regla 5 de CLAUDE.md declara inborrables. Mientras el
// equipo sea solo de la liga eso está bien: el único historial que se destruye
// es el de la liga misma, sobre un equipo que ella creó, y nadie más tiene nada
// que perder ahí. En cuanto hay otra persona administrando, lo que cuelga del
// equipo —padrón del club, cuotas de las familias, el acceso de sus dueños—
// dejó de ser suyo, y ya no lo puede borrar.
//
// El candado NO es "¿ya tiene movimientos?", a propósito: eso le prohibiría a
// la liga deshacer un equipo que creó por error y al que ya le cargó algo, que
// es justo el caso donde solo se daña a sí misma.
//
// `orgTieneMiembros()` es la MISMA pregunta que contesta "¿se administra solo?"
// en el resto del modelo — no hay un segundo estado que pueda contradecirla. Y
// es de una sola vía sin guardar nada: una organización con miembros no puede
// volver a quedar vacía, porque `DELETE /organizations/:id/members/:userId`
// rechaza quitar a la última persona (400) y al último dueño (409).
//
// Y desde el 2026-12-29 hay un segundo candado, porque el equipo puede jugar en
// varias ligas: si ya está en la lista de otra, inscrito en una de sus ramas o
// con movimientos en su cuenta, borrarlo se llevaría lo de esa otra —también su
// libro, que la regla 5 declara inborrable—, y eso ya no es dañarse a sí misma.
router.delete('/teams/:id', authRequired, teamOwnerRequired, asyncHandler(async (req, res) => {
  if (await orgTieneMiembros(req.team.organization_id)) {
    return res.status(409).json({
      error: 'Este equipo ya tiene su propia administración, así que no se puede eliminar. Si ya no participa, sácalo de tu liga o de un torneo.',
    });
  }

  const { id, league_id: creadoPor } = req.team;
  const { en_otra: enOtra } = await db.prepare(`
    SELECT (
      EXISTS (SELECT 1 FROM league_teams WHERE team_id = ? AND league_id IS DISTINCT FROM ?)
      OR EXISTS (SELECT 1 FROM team_ledger_entries WHERE team_id = ? AND league_id IS DISTINCT FROM ?)
      OR EXISTS (
        SELECT 1 FROM branch_teams bt
        JOIN branches b   ON b.id = bt.branch_id
        JOIN categories c ON c.id = b.category_id
        WHERE bt.team_id = ? AND c.league_id IS DISTINCT FROM ?
      )
    ) AS en_otra
  `).get(id, creadoPor, id, creadoPor, id, creadoPor);
  if (enOtra) {
    return res.status(409).json({
      error: 'Este equipo también juega en otra liga, así que no se puede eliminar: se llevaría su cuenta y sus rosters allá. Si ya no participa en la tuya, sácalo de tu liga.',
    });
  }

  await db.prepare('DELETE FROM teams WHERE id = ?').run(id);
  res.json({ ok: true });
}));

export default router;
