// La invitación de una liga a un equipo que ya existe: qué estados tiene, quién
// la contesta y qué pasa al mandarla. README, "Un equipo vive en varias ligas".
//
// Va en un archivo propio y sin importar `db`, como `orgRoles.js`: de aquí
// cuelga quién decide dónde juega un equipo, y esa regla tiene que poder
// probarse sin Postgres, que es lo único que el CI alcanza a correr. Es también
// de donde `config/schema/` saca la lista del CHECK (regla 6 de CLAUDE.md).

export const ESTADOS_DE_INVITACION = ['pending', 'accepted', 'declined', 'cancelled'];

// Quién administra a este equipo, que es quien contesta por él: sus miembros si
// ya se entregó y, si no, la liga que lo creó. Se pregunta al contestar y no al
// invitar, así que un equipo que se entrega con una invitación pendiente la
// contesta él.
//
// `null` es un equipo que nadie administra: sin entregar, y cuya liga ya no
// existe. No hay quién acepte, así que no se le invita.
export function quienContesta({ entregado, creado_por: creadoPor, team_id: teamId }) {
  if (entregado) return { tipo: 'team', id: teamId };
  if (creadoPor) return { tipo: 'league', id: creadoPor };
  return null;
}

// Qué pasa cuando esta liga quiere a este equipo. Devuelve `{ accion }` o
// `{ status, error }`, con lo que la ruta contesta.
//
//   'entrar'   la liga que lo creó regresa a uno que sacó y que sigue sin
//              entregar: ella es quien contestaría, así que no se invita sola.
//   'invitar'  todos los demás, aunque quien lo pida administre los dos lados:
//              se decide por la liga y no por la persona, para que el equipo
//              siempre tenga una invitación que leer.
//
// Un equipo que esta liga no puede encontrar contesta 404, igual que uno que no
// existe: decirle "existe pero es privado" sería publicar qué equipos tiene una
// liga que no se ha publicado.
export function alInvitar({ leagueId, visible, es_miembro: esMiembro, pendiente, ...equipo }) {
  const suyo = equipo.creado_por != null && equipo.creado_por === leagueId;
  const contesta = quienContesta(equipo);
  if (!contesta || (!visible && !suyo)) {
    return { status: 404, error: 'No encontramos ese equipo. Si no sale en la búsqueda, pídele que se muestre en el home.' };
  }
  if (esMiembro) return { status: 409, error: 'Ese equipo ya está en tu liga' };
  if (contesta.tipo === 'league' && suyo) return { accion: 'entrar' };
  if (pendiente) return { status: 409, error: 'Ya lo invitaste. Falta que conteste.' };
  return { accion: 'invitar', contesta };
}

// ¿Este equipo se ve en el home? Juega en una liga publicada, o decidió
// mostrarse. Es la única respuesta a esa pregunta: con ella contestan
// `GET /leagues/all-teams` y la lista de organizaciones del admin, y es también
// lo que una liga puede buscar para invitar, así que nadie averigua aquí qué
// equipos hay fuera de lo que ya es público. `alias` es el de `teams` en la
// consulta de afuera.
//
// Lo que decidió vale aunque juegue en una liga sin publicar. Hasta el 2026-12-29
// solo contaba si no jugaba en ninguna, y con eso un equipo que ya salía en el
// home desaparecía al aceptar la invitación de una liga privada.
export function equipoEnElHomeSql(alias = 't') {
  return `(${alias}.show_on_platform = TRUE OR EXISTS (
    SELECT 1 FROM league_teams hlt JOIN leagues hl ON hl.id = hlt.league_id
    WHERE hlt.team_id = ${alias}.id AND hl.is_public = TRUE
  ))`;
}

// Los ajustes de las cuotas del club: si cobra mensualidad, qué día, desde cuándo
// y si le recuerda a las familias. Viven en `teams`, y son del club igual que su
// padrón: la liga no los ve en ningún estado del equipo. Hasta el 2026-12-29 le
// llegaban con el resto de la fila, sin que ninguna pantalla los usara.
export const AJUSTES_DEL_CLUB = [
  'player_billing_reminders_enabled', 'monthly_charge_enabled', 'monthly_charge_day', 'monthly_charge_started_on',
];

// Un equipo como lo recibe una liga en su panel.
export function equipoParaLaLiga(team) {
  return Object.fromEntries(Object.entries(team).filter(([columna]) => !AJUSTES_DEL_CLUB.includes(columna)));
}

// Lo que alguien teclea en un buscador, listo para un ILIKE: `%` y `_` son
// comodines, y "100%" tiene que buscar ese texto.
export function patronDeBusqueda(texto) {
  return `%${String(texto ?? '').trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
