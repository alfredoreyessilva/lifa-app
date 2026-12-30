import db from '../config/db.js';

// Dónde va un partido: su categoría, su rama, su sede, y el grupo, la
// conferencia y la fase que traiga puestos a mano. Todo eso llega por id en la
// petición, y **un partido no sale de su liga** (README, "Un partido no sale de
// su liga").
//
// La guarda de la ruta no alcanza para saberlo: mira la categoría o el partido
// de la URL, que sí son de quien pregunta, y no lo que viene en el cuerpo.
// Hasta el 2026-12-29 nadie lo miraba, y una liga podía publicar un partido en
// el calendario de otra (PD-56).
//
// Las dos rutas que reciben esos ids —crear y editar un partido— preguntan
// aquí y escriben lo que esta función devuelve, nunca el valor crudo: así no
// hay forma de que se revise una cosa y se guarde otra.

const NOMBRES = {
  category_id:            'La categoría',
  branch_id:              'La rama',
  venue_id:               'La sede',
  group_id:               'El grupo',
  group_id_2:             'El segundo grupo',
  conference_id:          'La conferencia',
  conference_override_id: 'La conferencia elegida para este partido',
  phase_id:               'La fase',
};

export const CAMPOS = Object.keys(NOMBRES);

// El mismo texto si es de otra liga, si no existe o si ni siquiera es un id: a
// quien pregunta no se le contesta qué hay en una liga ajena.
const noEsDeAqui = (campo) =>
  `${NOMBRES[campo]} no es de esta ${campo === 'branch_id' ? 'categoría' : 'liga'} o ya no existe`;

// El tope de una columna INTEGER: arriba de eso Postgres truena la consulta.
const ID_MAXIMO = 2147483647;

// Un id tal como puede llegar: número, o texto si salió de un <select>.
//   undefined → no vino: no se toca.
//   null      → "ninguno" (también '', que es lo que manda un <select> vacío).
//   NaN       → no es un id. Un arreglo o un booleano caen aquí, aunque
//               `Number([5])` diga 5.
export function leerId(valor) {
  if (valor === undefined) return undefined;
  if (valor === null || valor === '' || valor === 0) return null;
  const id = typeof valor === 'number' ? valor
    : typeof valor === 'string' && /^\d+$/.test(valor.trim()) ? Number(valor)
    : NaN;
  return Number.isInteger(id) && id > 0 && id <= ID_MAXIMO ? id : NaN;
}

// Dónde quedaría el partido: lo que pide la petición sobre lo que ya tenía. La
// categoría es la única que no se puede quitar.
export function lugarPedido(cuerpo, antes) {
  const lugar = {};
  for (const campo of CAMPOS) {
    const id = leerId(cuerpo?.[campo]);
    if (Number.isNaN(id)) return { error: noEsDeAqui(campo) };
    lugar[campo] = id === undefined ? (antes[campo] ?? null) : id;
  }
  lugar.category_id ??= antes.category_id;
  return { lugar };
}

// **Solo se revisa lo que cambia.** Lo que el partido ya traía no lo está
// poniendo esta petición, y frenar por eso dejaría sin poder capturar el
// marcador a quien no hizo nada. La rama es la excepción: también se revisa si
// lo que cambió fue la categoría, porque la que era suya deja de serlo.
const cambia = (campo, lugar, antes) => lugar[campo] !== null && lugar[campo] !== (antes[campo] ?? null);

export function hayQueRevisar(lugar, antes) {
  return CAMPOS.some((campo) => cambia(campo, lugar, antes));
}

// `duenos` dice de quién es cada cosa: la rama contesta con su categoría y las
// demás con su liga; null es que no existe.
export function loQueNoCabe({ lugar, antes, leagueId, duenos }) {
  if (cambia('category_id', lugar, antes) && duenos.category_id !== leagueId) {
    return noEsDeAqui('category_id');
  }
  if (lugar.branch_id !== null
    && (cambia('branch_id', lugar, antes) || cambia('category_id', lugar, antes))
    && duenos.branch_id !== lugar.category_id) {
    return noEsDeAqui('branch_id');
  }
  for (const campo of CAMPOS) {
    if (campo === 'category_id' || campo === 'branch_id') continue;
    if (cambia(campo, lugar, antes) && duenos[campo] !== leagueId) {
      return noEsDeAqui(campo);
    }
  }
  return null;
}

const LIGA_DE_UN_GRUPO = `
  SELECT c.league_id FROM groups g JOIN categories c ON c.id = g.category_id WHERE g.id = ?`;
const LIGA_DE_UNA_CONFERENCIA = `
  SELECT c.league_id FROM conferences cf
  JOIN branches b ON b.id = cf.branch_id JOIN categories c ON c.id = b.category_id WHERE cf.id = ?`;

// Una sola consulta para las ocho, en el orden de NOMBRES. Un id en null no
// encuentra nada y contesta null, que aquí nadie lee.
export const DUENOS_SQL = `
  SELECT
    (SELECT league_id FROM categories WHERE id = ?)  AS category_id,
    (SELECT category_id FROM branches WHERE id = ?)  AS branch_id,
    (SELECT league_id FROM venues WHERE id = ?)      AS venue_id,
    (${LIGA_DE_UN_GRUPO})                            AS group_id,
    (${LIGA_DE_UN_GRUPO})                            AS group_id_2,
    (${LIGA_DE_UNA_CONFERENCIA})                     AS conference_id,
    (${LIGA_DE_UNA_CONFERENCIA})                     AS conference_override_id,
    (SELECT c.league_id FROM phases ph
     JOIN branches b ON b.id = ph.branch_id JOIN categories c ON c.id = b.category_id
     WHERE ph.id = ?)                                AS phase_id`;

// Lo que usan las rutas. `antes` es el partido que se edita, o la categoría
// sola si se está creando. Devuelve { error } o { lugar }, con los ocho ids
// listos para guardarse.
export async function lugarDelPartido(league, cuerpo, antes) {
  const { lugar, error } = lugarPedido(cuerpo, antes);
  if (error) return { error };
  if (!hayQueRevisar(lugar, antes)) return { lugar };

  const duenos = await db.prepare(DUENOS_SQL).get(...CAMPOS.map((campo) => lugar[campo]));
  const noCabe = loQueNoCabe({ lugar, antes, leagueId: league.id, duenos });
  return noCabe ? { error: noCabe } : { lugar };
}
