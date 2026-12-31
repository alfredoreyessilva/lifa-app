import express from 'express';
import db from '../config/db.js';
import { authRequired, optionalAuth } from '../middleware/auth.js';
import { isValidUrl, isValidEmail, isNonEmptyString } from '../utils/validation.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { administraOrganizacion, entregaVivaSql, isOrgMember, puedeVerOrganizacion } from '../utils/orgMembers.js';
import { camposDeFichaSql, organizacionParaQuienLaVe } from '../utils/orgVisibility.js';
import { organizationAdminRequired } from '../middleware/ownership.js';
import { rolesDeTipo, etiquetaDeRol, puede, esRolValido, rolesQueReparte } from '../utils/orgRoles.js';
import { vigenteSql } from '../utils/invitaciones.js';
import {
  avisoDeSalida, dejaDeEntregar, motivoParaNoCambiarRol, motivoParaNoSalir, rolesDeLinksQueSeCancelan,
} from '../utils/salidaDeMiembros.js';

const router = express.Router();

function slugify(str) {
  return str
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

// Tipos que se registran por este endpoint genérico. "league" y "team"
// quedan fuera a propósito — esos siguen su flujo especializado de siempre
// (POST /leagues, POST /manage/leagues/:id/teams para un equipo de liga,
// POST /manage/teams para un equipo independiente sin liga), con sus
// propios campos (venues, torneos, categorías...) que no tiene sentido
// generalizar. Este endpoint es solo para los tipos de organización
// nuevos, que no necesitan nada de esa estructura deportiva. Los tres
// flujos de equipo/liga terminan creando la misma fila en "organizations"
// por debajo (type='team'/'league'), así que comparten el mismo mecanismo
// de verificación (is_verified) que estos tipos genéricos.
const REGISTERABLE_TYPES = ['media', 'store', 'clinic', 'brand'];

router.get('/types', (req, res) => {
  res.json({
    types: [
      { value: 'media', label: 'Medio de comunicación' },
      { value: 'store', label: 'Tienda / proveedor deportivo' },
      { value: 'clinic', label: 'Clínica de rehabilitación / medicina deportiva' },
      { value: 'brand', label: 'Marca / patrocinador' },
    ],
  });
});

// Catálogo de países para el selector del formulario de registro. Público,
// sin authRequired — es información de referencia, no de una cuenta.
router.get('/countries', asyncHandler(async (req, res) => {
  const countries = await db.prepare('SELECT id, code, name FROM countries ORDER BY name').all();
  res.json({ countries });
}));

// Directorio público de organizaciones — lo que alimenta las secciones
// "Medios de comunicación" y "Tiendas y proveedores" del home. Solo trae las
// PUBLICADAS: desde el 2026-10-29 eso es `is_public`, y `is_verified` viaja
// aparte para la palomita (README, "Organizaciones: publicar y verificar").
// Hasta ese día el filtro era `is_verified`, que hacía las dos cosas.
//
// Liga y equipo nunca salen de aquí, ni pidiéndolos con `type`: tienen su
// propio directorio, y `is_public` no se lee para ellos.
//
// Trae todo lo de la ficha (CAMPOS_DE_FICHA): tocar un medio en el home la
// abre con estos datos, sin pedir nada más.
router.get('/', asyncHandler(async (req, res) => {
  const { type } = req.query;
  const params = [];
  let sql = `
    SELECT o.id, o.name, o.slug, o.type, o.logo_url, o.is_verified,
           ${camposDeFichaSql('o')},
           c.name AS country_name
    FROM organizations o
    LEFT JOIN countries c ON c.id = o.country_id
    WHERE o.is_public = TRUE AND o.status = 'active'
      AND o.type NOT IN ('league', 'team')
  `;
  if (type) {
    sql += ' AND o.type = ?';
    params.push(type);
  }
  sql += ' ORDER BY o.name';
  const organizations = await db.prepare(sql).all(...params);
  res.json({ organizations });
}));

router.post('/', authRequired, asyncHandler(async (req, res) => {
  const { type, name, country_id, logo_url, description, website_url } = req.body;

  if (!REGISTERABLE_TYPES.includes(type)) {
    return res.status(400).json({ error: `Tipo inválido. Debe ser uno de: ${REGISTERABLE_TYPES.join(', ')}` });
  }
  if (!isNonEmptyString(name)) return res.status(400).json({ error: 'El nombre es obligatorio' });
  if (logo_url && !isValidUrl(logo_url)) return res.status(400).json({ error: 'El logo no es una dirección web válida' });
  if (website_url && !isValidUrl(website_url)) return res.status(400).json({ error: 'El sitio web no es válido' });

  let slug = slugify(name);
  const existing = await db.prepare('SELECT id FROM organizations WHERE slug = ?').get(slug);
  if (existing) slug = `${slug}-${Date.now().toString().slice(-5)}`;

  const org = await db.prepare(`
    INSERT INTO organizations (name, slug, type, country_id, logo_url, description, website_url, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active')
    RETURNING *
  `).get(name.trim(), slug, type, country_id || null, logo_url || null, description || null, website_url || null);

  // Quien la registra queda como owner — mismo patrón que leagues.owner_user_id,
  // pero aquí directo en organization_members porque este tipo de
  // organización no tiene una tabla propia (leagues/teams) por debajo.
  await db.prepare(`
    INSERT INTO organization_members (organization_id, user_id, role)
    VALUES (?, ?, 'owner')
  `).run(org.id, req.user.id);

  res.status(201).json(organizacionParaQuienLaVe(org, { administra: true }));
}));

// Público, sin authRequired — mismo criterio que la tarjeta del jugador:
// el perfil de un medio/proveedor/tienda/clínica debe poder verse sin
// necesitar sesión, igual que cualquier liga o equipo hoy.
//
// Salvo si es privada (2026-10-29): entonces no existe para el público, igual
// que una liga oculta, y responde el mismo 404 que una que no existe. La siguen
// viendo quienes la administran y el admin de la plataforma — esta misma página
// es su panel —, por eso `optionalAuth`.
//
// La fila se lee entera, pero no se responde entera (PD-46): al público le
// llega lo de la página y, si la tienda lleva el botón de WhatsApp, solo el
// número; el plan, su vencimiento y si está publicada, solo a quien la
// administra. README, "Lo que enseña su página".
router.get('/:id', optionalAuth, asyncHandler(async (req, res) => {
  const org = await db.prepare(`
    SELECT o.*, c.name AS country_name
    FROM organizations o
    LEFT JOIN countries c ON c.id = o.country_id
    WHERE o.id = ?
  `).get(req.params.id);
  if (!org || !(await puedeVerOrganizacion(req.user, org))) {
    return res.status(404).json({ error: 'Organización no encontrada' });
  }
  const administra = await administraOrganizacion(req.user, org);
  res.json(organizacionParaQuienLaVe(org, { administra }));
}));

router.put('/:id', authRequired, asyncHandler(async (req, res) => {
  const org = await db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.params.id);
  if (!org) return res.status(404).json({ error: 'Organización no encontrada' });

  // league y team NO se editan aquí — tienen su propio endpoint
  // especializado (PUT /leagues/:id, PUT /manage/teams/:id) con su propia
  // validación de campos deportivos. Editarlos por aquí duplicaría lógica
  // y podría dejarlos inconsistentes con esas rutas.
  if (org.type === 'league' || org.type === 'team') {
    return res.status(400).json({ error: 'Las ligas y equipos se editan desde su propio panel, no aquí' });
  }

  const isMember = await isOrgMember(req.user.id, org.id, ['owner', 'admin']);
  if (req.user.role !== 'admin' && !isMember) {
    return res.status(403).json({ error: 'No tienes permiso sobre esta organización' });
  }

  const {
    name, country_id, logo_url, description, website_url,
    cover_url, facebook_url, instagram_url, youtube_url, tiktok_url, contact_email, contact_phone,
  } = req.body;
  if (name !== undefined && !isNonEmptyString(name)) return res.status(400).json({ error: 'El nombre no puede estar vacío' });
  if (logo_url && !isValidUrl(logo_url)) return res.status(400).json({ error: 'El logo no es una dirección web válida' });
  if (website_url && !isValidUrl(website_url)) return res.status(400).json({ error: 'El sitio web no es válido' });
  if (cover_url && !isValidUrl(cover_url)) return res.status(400).json({ error: 'La foto de portada no es una dirección web válida' });
  if (facebook_url && !isValidUrl(facebook_url)) return res.status(400).json({ error: 'El enlace de Facebook no es una dirección web válida' });
  if (instagram_url && !isValidUrl(instagram_url)) return res.status(400).json({ error: 'El enlace de Instagram no es una dirección web válida' });
  if (youtube_url && !isValidUrl(youtube_url)) return res.status(400).json({ error: 'El enlace de YouTube no es una dirección web válida' });
  if (tiktok_url && !isValidUrl(tiktok_url)) return res.status(400).json({ error: 'El enlace de TikTok no es una dirección web válida' });
  if (contact_email && !isValidEmail(contact_email)) return res.status(400).json({ error: 'El correo de contacto no tiene un formato válido' });

  const updated = await db.prepare(`
    UPDATE organizations SET
      name = ?, country_id = ?, logo_url = ?, description = ?, website_url = ?,
      cover_url = ?, facebook_url = ?, instagram_url = ?, youtube_url = ?, tiktok_url = ?,
      contact_email = ?, contact_phone = ?
    WHERE id = ?
    RETURNING *
  `).get(
    name !== undefined ? name.trim() : org.name,
    country_id !== undefined ? country_id : org.country_id,
    logo_url !== undefined ? logo_url : org.logo_url,
    description !== undefined ? description : org.description,
    website_url !== undefined ? website_url : org.website_url,
    cover_url !== undefined ? cover_url : org.cover_url,
    facebook_url !== undefined ? facebook_url : org.facebook_url,
    instagram_url !== undefined ? instagram_url : org.instagram_url,
    youtube_url !== undefined ? youtube_url : org.youtube_url,
    tiktok_url !== undefined ? tiktok_url : org.tiktok_url,
    contact_email !== undefined ? contact_email : org.contact_email,
    contact_phone !== undefined ? contact_phone : org.contact_phone,
    org.id
  );

  // Con la misma forma que el GET: el panel de la tienda reemplaza con esto lo
  // que tenía, y sin `storefront_whatsapp` diría que el botón se apagó.
  res.json(organizacionParaQuienLaVe(updated, { administra: true }));
}));

/* ===================== ADMINISTRADORES DE LA ORGANIZACIÓN ===================== */
// Los roles que se pueden repartir en ESTA organización — lo que el selector
// de "invitar" necesita saber y no puede deducir solo.
//
// Sale del catálogo y viaja por la API en vez de vivir repetido en el
// frontend, por la regla 6: los roles válidos dependen del tipo de
// organización y sus etiquetas también (un `treasurer` se lee "Tesorero de
// liga" en una liga y "Tesorero" en un equipo). Dos listas separadas se
// separan, y la que se desactualizaría es la que no toca la base.
//
// `grantable` es por quien pregunta, no por la organización: un administrador
// ve el rol de dueño en la lista —tiene que poder leer que existe— pero no lo
// puede repartir. Es la misma regla que aplica POST /invites/organizations/:id/admins,
// y se manda ya resuelta para que el selector no tenga que volver a deducirla.
router.get('/:id/roles', authRequired, organizationAdminRequired, asyncHandler(async (req, res) => {
  const reparte = rolesQueReparte(req.organization.type, req.orgRole);
  const roles = rolesDeTipo(req.organization.type).map((value) => ({
    value,
    label: etiquetaDeRol(value, req.organization.type),
    grantable: reparte.includes(value),
    // De qué roles ve los links quien tenga este, y si ve los de entrega: la ventana
    // de "Cambiar rol" dice con esto qué se cancela al bajar a alguien.
    invite_roles: rolesQueReparte(req.organization.type, value),
    hands_over_teams: puede(req.organization.type, value, 'entregar_equipos'),
  }));
  res.json({ roles });
}));

// Quiénes tienen acceso hoy al panel de esta liga/equipo/organización, vía
// organization_members. Mismo permiso que para invitar a uno nuevo: cualquier
// administrador actual puede ver la lista, no hace falta ser el owner.
router.get('/:id/members', authRequired, organizationAdminRequired, asyncHandler(async (req, res) => {
  const members = await db.prepare(`
    SELECT om.id, om.user_id, om.role, om.created_at, u.name, u.email
    FROM organization_members om
    JOIN users u ON u.id = om.user_id
    WHERE om.organization_id = ? AND om.status = 'active'
    ORDER BY om.created_at ASC
  `).all(req.organization.id);

  // Quién conectó el Mercado Pago de una tienda. Si esa persona se va, los cobros
  // siguen llegando a su cuenta hasta que un dueño la cambie, y la ventana lo dice.
  const cobros = req.organization.type === 'store'
    ? await db.prepare(
      'SELECT connected_by_user_id FROM store_payment_accounts WHERE organization_id = ? AND disconnected_at IS NULL'
    ).get(req.organization.id)
    : null;

  // La etiqueta la arma el backend por la misma razón que en las
  // invitaciones: `editor` no se lee nunca "editor" a secas y `treasurer`
  // cambia de nombre según el tipo. `role` crudo se sigue mandando porque es
  // lo que identifica la fila; la etiqueta es para pintarla.
  //
  // `invite_roles` son los roles cuyos links esta persona ve en la lista de
  // pendientes, y `hands_over_teams`, si ve los de entrega de los equipos de la
  // liga: con eso la pantalla dice qué se cancela al quitarla.
  res.json({
    members: members.map((m) => ({
      ...m,
      role_label: etiquetaDeRol(m.role, req.organization.type),
      invite_roles: rolesQueReparte(req.organization.type, m.role),
      hands_over_teams: puede(req.organization.type, m.role, 'entregar_equipos'),
      ...(cobros ? { connected_payments: cobros.connected_by_user_id === m.user_id } : {}),
    })),
  });
}));

// Corre `trabajo(tx, miembros)` con la organización bloqueada y sus miembros
// activos leídos DESPUÉS de tomar el candado (README, "Salir de una
// organización"). La regla es que siempre quede al menos un dueño, y revisarla
// suelta no alcanza: dos dueños que se retiran al mismo tiempo se verían el uno
// al otro y se irían los dos.
//
// `FOR NO KEY UPDATE` y no `FOR UPDATE`: el segundo haría esperar a cualquiera
// que esté insertando una fila que apunta a esta organización, y aquí nadie le
// cambia el id.
function conMiembrosBloqueados(organizationId, trabajo) {
  return db.transaction(async (tx) => {
    await tx.prepare('SELECT id FROM organizations WHERE id = ? FOR NO KEY UPDATE').get(organizationId);
    const miembros = await tx.prepare(`
      SELECT om.user_id, om.role, u.name
      FROM organization_members om
      JOIN users u ON u.id = om.user_id
      WHERE om.organization_id = ? AND om.status = 'active'
    `).all(organizationId);
    return trabajo(tx, miembros);
  });
}

// Lo que se hace siempre que alguien deja de ser dueño o sale, después de tocar
// su fila:
//
//   1. Si era quien está en `owner_user_id`, esa columna pasa al dueño más
//      antiguo que quede. No es un detalle: las guardas siguen autorizando a esa
//      persona (middleware/ownership.js), y `config/schema/` la vuelve a dar de alta como
//      dueña en cada arranque. Sin moverla, quien se fue regresaría sola. Una
//      organización es de una liga o de un equipo: la otra toca cero filas.
//   2. Se cancelan los links que se piden, si siguen vivos: los de los roles en
//      `rolesDeLinks` —los viejos sin rol valen 'admin' (utils/orgRoles.js,
//      `rolDeInvitacion`)— y, con `entregas`, los de entrega de los equipos de esta
//      liga. Si alguien está usando uno en este instante, el DELETE lo espera y ya no
//      lo cuenta: la entrega ganó.
//
// Devuelve cuántas invitaciones canceló y de qué equipos era cada entrega.
async function soltarPuestoYLinks(tx, organizationId, userId, { rolesDeLinks, entregas }) {
  for (const tabla of ['leagues', 'teams']) {
    await tx.prepare(`
      UPDATE ${tabla} SET owner_user_id = (
        SELECT om.user_id FROM organization_members om
         WHERE om.organization_id = ${tabla}.organization_id AND om.user_id <> ?
           AND om.status = 'active' AND om.role = 'owner'
         ORDER BY om.created_at, om.id
         LIMIT 1
      )
      WHERE organization_id = ? AND owner_user_id = ?
    `).run(userId, organizationId, userId);
  }
  const canceladas = rolesDeLinks.length === 0 ? 0 : (await tx.prepare(`
    DELETE FROM invites
     WHERE organization_id = ? AND type = 'org_admin' AND used_at IS NULL
       AND ${vigenteSql('invites')} AND COALESCE(role, 'admin') = ANY(?)
  `).run(organizationId, rolesDeLinks)).changes;

  // Por equipo y no por link: un doble clic en "Entregar perfil" deja dos.
  const equipos = !entregas ? [] : await tx.prepare(`
    WITH canceladas AS (
      DELETE FROM invites i
       USING teams t
        JOIN leagues l ON l.id = t.league_id
        LEFT JOIN organizations o ON o.id = t.organization_id
       WHERE i.team_id = t.id AND l.organization_id = ? AND ${entregaVivaSql('i', 'o')}
      RETURNING t.id, t.name
    )
    SELECT DISTINCT id, name FROM canceladas
  `).all(organizationId);
  return { canceladas, entregas: equipos.map((e) => e.name).sort(enEspanol) };
}

// En JavaScript y no con ORDER BY: la base manda los acentos al final, y "Águilas"
// saldría después de "Zorros".
const enEspanol = (a, b) => a.localeCompare(b, 'es');

const NADA_CANCELADO = { canceladas: 0, entregas: [] };

// Qué links se cancelan cuando alguien pasa de un rol a otro, o sale.
const linksDe = (type, antes, despues = null) => ({
  rolesDeLinks: rolesDeLinksQueSeCancelan(type, antes, despues),
  entregas: dejaDeEntregar(type, antes, despues),
});

const quienLlama = (req) => ({
  id: req.user.id,
  puedeDuenos: puede(req.organization.type, req.orgRole, 'duenos'),
});

// Quita a alguien, o te retiras tú: es el mismo endpoint, la diferencia la hace
// el userId. Quién puede y quién no, en utils/salidaDeMiembros.js.
//
// Al quitar a alguien se cancelan los links que pudo copiar; al retirarse uno
// mismo, no: nadie lo está sacando.
router.delete('/:id/members/:userId', authRequired, organizationAdminRequired, asyncHandler(async (req, res) => {
  const targetUserId = Number(req.params.userId);
  const { id: organizationId, type } = req.organization;
  const esYoMismo = targetUserId === req.user.id;

  const r = await conMiembrosBloqueados(organizationId, async (tx, miembros) => {
    const motivo = motivoParaNoSalir({ miembros, userId: targetUserId, quienLlama: quienLlama(req) });
    if (motivo) return { motivo };

    const objetivo = miembros.find((m) => m.user_id === targetUserId);
    await tx.prepare('DELETE FROM organization_members WHERE organization_id = ? AND user_id = ?')
      .run(organizationId, targetUserId);
    const cancelado = await soltarPuestoYLinks(
      tx, organizationId, targetUserId,
      esYoMismo ? { rolesDeLinks: [], entregas: false } : linksDe(type, objetivo.role)
    );
    return { objetivo, ...cancelado, llamaDesdeAdentro: miembros.some((m) => m.user_id === req.user.id) };
  });
  if (r.motivo) return res.status(r.motivo.status).json({ error: r.motivo.error });

  // A quienes se quedan. Va después y aparte, igual que el aviso de quién entra
  // (routes/invites.js): si fallara, la persona ya salió, que es lo que importa. A
  // un medio o una tienda no les llega nada: la bandeja solo recibe avisos de
  // ligas y equipos.
  const league = await db.prepare('SELECT id, name FROM leagues WHERE organization_id = ?').get(organizationId);
  const team = league ? null : await db.prepare('SELECT id, name FROM teams WHERE organization_id = ?').get(organizationId);
  if (league || team) {
    // El admin de la plataforma que no es parte de la organización firma como
    // CFBAMX, igual que cuando agrega a alguien sin link.
    const firma = req.user.role === 'admin' && !r.llamaDesdeAdentro ? 'CFBAMX' : req.user.name;
    const { titulo, cuerpo } = avisoDeSalida({
      nombre: r.objetivo.name,
      organizacion: (league ?? team).name,
      tipo: type,
      rol: r.objetivo.role,
      quien: esYoMismo ? null : firma,
      canceladas: r.canceladas,
      entregas: r.entregas,
    });
    await db.prepare(`
      INSERT INTO notifications (recipient_type, recipient_id, type, title, body, data)
      VALUES (?, ?, 'org_member_left', ?, ?, ?)
    `).run(
      league ? 'league' : 'team',
      (league ?? team).id,
      titulo,
      cuerpo,
      JSON.stringify({ organization_id: organizationId, user_id: targetUserId, user_name: r.objetivo.name, role: r.objetivo.role })
    );
  }

  res.json({ ok: true, canceled_invites: r.canceladas, canceled_handovers: r.entregas });
}));

// Cambia el rol de alguien que ya está adentro (2026-09-23). Hasta aquí la
// única forma de cambiar un rol era mandarle a esa persona una invitación
// nueva, y por eso el claim reescribía el rol de quien ya era miembro. Desde
// que un link es para alguien que todavía no está (README, "Dos links
// distintos: la entrega y la invitación con rol"), esa puerta se cerró y esta
// es la que la reemplaza.
//
// Pide lo mismo que invitar: el permiso `miembros` (lo revisa la guarda), y
// nombrar dueños es solo de quien tiene `duenos`. Desde el 2026-12-30 también
// sirve con un dueño, y lo hace otro dueño: es la forma de dejar de serlo sin
// salirse (README, "Salir de una organización").
router.patch('/:id/members/:userId', authRequired, organizationAdminRequired, asyncHandler(async (req, res) => {
  const targetUserId = Number(req.params.userId);
  const { id: organizationId, type } = req.organization;
  const role = req.body?.role;

  if (!esRolValido(type, role)) {
    return res.status(400).json({
      error: 'Ese rol no existe para este tipo de organización',
      roles: rolesDeTipo(type),
    });
  }

  const r = await conMiembrosBloqueados(organizationId, async (tx, miembros) => {
    const motivo = motivoParaNoCambiarRol({ miembros, userId: targetUserId, rol: role, quienLlama: quienLlama(req) });
    if (motivo) return { motivo };

    const { role: antes } = miembros.find((m) => m.user_id === targetUserId);
    if (antes === role) return NADA_CANCELADO;
    await tx.prepare(`
      UPDATE organization_members SET role = ?
       WHERE organization_id = ? AND user_id = ? AND status = 'active'
    `).run(role, organizationId, targetUserId);
    if (role === 'owner') return NADA_CANCELADO;
    return soltarPuestoYLinks(tx, organizationId, targetUserId, linksDe(type, antes, role));
  });
  if (r.motivo) return res.status(r.motivo.status).json({ error: r.motivo.error });

  res.json({
    ok: true,
    user_id: targetUserId,
    role,
    role_label: etiquetaDeRol(role, type),
    canceled_invites: r.canceladas,
    canceled_handovers: r.entregas,
  });
}));

export default router;
