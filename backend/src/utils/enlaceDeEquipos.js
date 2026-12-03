import db from '../config/db.js';

// Un partido guarda a sus equipos dos veces: el nombre en texto
// (`home_team`/`away_team`), que es lo que se lee, y el id
// (`home_team_id`/`away_team_id`), que es lo que cuenta — la tabla de
// posiciones, la conferencia y el grupo, los logos del calendario del torneo,
// el roster, el pase de lista y las estadísticas. Un partido sin ids se
// publica igual, pero no cuenta en nada de eso.
//
// Este archivo es la única respuesta a "¿qué equipo es este nombre en esta
// categoría?" (README, "Un partido y sus equipos"). La usan los siete
// momentos en que se enlaza: crear y editar un partido, los dos Excel,
// publicar, y dar de alta, invitar o inscribir un equipo. Antes cada camino
// tenía su búsqueda, y dos de los siete no tenían ninguna (PD-34, PD-50).

// El equipo elegible para un partido de esa categoría que se llama así, sin
// distinguir mayúsculas, en este orden:
//   1. Miembro de la liga dueña del torneo (`league_teams`): elegible en
//      cualquiera de sus torneos, presente o futuro, sin inscribirse aparte.
//   2. Invitado a ESE torneo (`tournament_teams`), aunque sea de otra liga.
//   3. La columna vieja, `teams.league_id`: el único camino de una categoría
//      sin torneo, y el respaldo de siempre en las demás.
// Con dos del mismo nombre en el mismo nivel gana el de id menor, para que la
// misma pregunta dé siempre la misma respuesta.
//
// Devuelve el TEXTO de una subconsulta. `categoria` y `nombre` son
// expresiones SQL: dos signos de parámetro para un nombre que llega en una
// petición —en ese orden, primero la categoría y luego el nombre—, o las
// columnas del partido ('m.category_id', 'm.home_team') para resolverlo
// dentro de un UPDATE sobre `matches m`.
export function equipoElegibleSql(categoria, nombre, columnas = 't.id') {
  return `
    SELECT ${columnas}
    FROM categories c
    CROSS JOIN teams t
    LEFT JOIN league_teams lt
           ON c.tournament_id IS NOT NULL AND lt.league_id = c.league_id AND lt.team_id = t.id
    LEFT JOIN tournament_teams tt
           ON tt.tournament_id = c.tournament_id AND tt.team_id = t.id
    WHERE c.id = ${categoria}
      AND UPPER(t.name) = UPPER(TRIM(${nombre}))
      AND (lt.team_id IS NOT NULL OR tt.team_id IS NOT NULL OR t.league_id = c.league_id)
    ORDER BY CASE WHEN lt.team_id IS NOT NULL THEN 1 WHEN tt.team_id IS NOT NULL THEN 2 ELSE 3 END, t.id
    LIMIT 1`;
}

// Las columnas que un Excel necesita del equipo: su id y su nombre exacto. Sus
// links predeterminados ya no: hasta el 2026-12-03 se le sumaban al partido, y
// ahora la página del partido los lee de su ficha (README, "Cómo verlo: los
// links de la liga y los de cada equipo").
export const COLUMNAS_PARA_IMPORTAR = 't.id, t.name';

// Para un nombre que llega en una petición: crear o editar un partido, y cada
// fila de los dos Excel. Devuelve el equipo, con las columnas que se pidan, o
// null si ningún equipo elegible se llama así.
export async function equipoElegible(category, nombre, columnas = 't.id') {
  const limpio = typeof nombre === 'string' ? nombre.trim() : '';
  if (!category?.id || !limpio) return null;
  return (await db.prepare(equipoElegibleSql('?', '?', columnas)).get(category.id, limpio)) || null;
}

export async function idDelEquipo(category, nombre) {
  return (await equipoElegible(category, nombre))?.id ?? null;
}

// Los dos lados de un partido, resueltos dentro de un UPDATE sobre
// `matches m`: llena el que falte y deja el que ya estaba. Nunca desenlaza;
// eso solo pasa al editar el partido, que vuelve a resolver los dos.
export const ENLAZAR_LOS_QUE_FALTEN = `
      home_team_id = COALESCE(m.home_team_id, (${equipoElegibleSql('m.category_id', 'm.home_team')})),
      away_team_id = COALESCE(m.away_team_id, (${equipoElegibleSql('m.category_id', 'm.away_team')}))`;

// Al volverse elegible un equipo —crearlo en la liga, agregarlo a la liga,
// invitarlo a un torneo o inscribirlo en una rama— se enlazan los partidos
// que ya lo nombraban en texto y todavía no lo tenían por id: los que se
// capturaron antes de que el equipo existiera, o de que fuera de esa liga.
//
// Cada partido se resuelve con la misma consulta de arriba, no con "este
// equipo": así un partido queda igual que si alguien lo editara, y un equipo
// que no es elegible en ese torneo no se enlaza ahí aunque se llame igual.
// Solo se tocan los partidos que de verdad ganan un id.
//
// El alcance es lo que la acción abarca: `leagueId`, todas las categorías de
// la liga; `tournamentId`, las de ese torneo; `categoryId`, una categoría
// sin torneo. Devuelve cuántos partidos quedaron enlazados.
export async function enlazarPartidosDelEquipo(team, { leagueId, tournamentId, categoryId }) {
  const [alcance, valor] =
    leagueId     ? ['m.category_id IN (SELECT id FROM categories WHERE league_id = ?)', leagueId]
    : tournamentId ? ['m.category_id IN (SELECT id FROM categories WHERE tournament_id = ?)', tournamentId]
    : categoryId   ? ['m.category_id = ?', categoryId]
    : [null, null];
  if (!alcance || !team?.name) return 0;

  const { changes } = await db.prepare(`
    UPDATE matches m SET ${ENLAZAR_LOS_QUE_FALTEN}
    WHERE (
        (m.home_team_id IS NULL AND UPPER(TRIM(m.home_team)) = UPPER(?)
          AND (${equipoElegibleSql('m.category_id', 'm.home_team')}) IS NOT NULL)
     OR (m.away_team_id IS NULL AND UPPER(TRIM(m.away_team)) = UPPER(?)
          AND (${equipoElegibleSql('m.category_id', 'm.away_team')}) IS NOT NULL)
    )
      AND ${alcance}
  `).run(team.name, team.name, valor);
  return changes;
}
