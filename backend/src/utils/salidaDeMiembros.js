// Quién puede quitar a quién de una organización, quién puede dejar de ser
// dueño, y qué links se cancelan con eso (README, "Salir de una organización",
// 2026-12-30).
//
// Va en un archivo propio y puro —no importa `db`— por la misma razón que
// `utils/accesoSinLink.js`: lo que decide quién se queda con una liga o un
// equipo tiene que poder probarse sin Postgres. Las consultas las hace
// `routes/organizations.js`, con la organización bloqueada, y le pasa aquí las
// filas.
import { etiquetaDeRol, puede, rolesQueReparte } from './orgRoles.js';
import { listaDeNombres } from './accesoSinLink.js';

const esDueno = (m) => m.role === 'owner';

// Qué le falta hacer a una organización con un solo dueño para que ese dueño se
// pueda ir o bajar. Si hay más gente, se nombra a alguien de adentro; si no, hay
// que invitarlo primero.
function comoNombrarOtro(miembros) {
  return miembros.length > 1
    ? 'Primero nombra a otro dueño con «Cambiar rol».'
    : 'Primero invita a otro dueño.';
}

// Lo que se responde cuando esa persona no puede salir, o null si sí puede.
//
//   miembros     las filas activas de la organización: [{ user_id, role }]
//   userId       a quién se quita, o quien se retira
//   quienLlama   { id, puedeDuenos }: su cuenta y si su rol trae `duenos`
export function motivoParaNoSalir({ miembros, userId, quienLlama }) {
  const objetivo = miembros.find((m) => m.user_id === userId);
  if (!objetivo) return { status: 404, error: 'Esa persona no administra esta organización' };
  const esElMismo = userId === quienLlama.id;

  if (esDueno(objetivo)) {
    if (!esElMismo && !quienLlama.puedeDuenos) {
      return { status: 403, error: 'Solo un dueño puede quitar a otro dueño' };
    }
    if (miembros.filter(esDueno).length <= 1) {
      return {
        status: 409,
        error: `${esElMismo ? 'Eres el único dueño, así que no te puedes retirar todavía.' : 'Es el único dueño, así que no se puede quitar.'} `
          + comoNombrarOtro(miembros),
      };
    }
    return null;
  }

  // Una liga se puede haber quedado sin dueño —se borró su cuenta— y con una sola
  // persona adentro. Tampoco se vacía.
  if (miembros.length <= 1) {
    return {
      status: 400,
      error: esElMismo
        ? 'Eres la única persona que administra esto — invita a alguien más antes de retirarte'
        : 'No puedes quitar al único administrador — invita a alguien más antes de quitar este acceso',
    };
  }
  return null;
}

// Lo que se responde cuando a esa persona no se le puede poner ese rol, o null si
// sí. Que el rol exista para el tipo de organización lo revisa antes la ruta.
export function motivoParaNoCambiarRol({ miembros, userId, rol, quienLlama }) {
  const objetivo = miembros.find((m) => m.user_id === userId);
  if (!objetivo) return { status: 404, error: 'Esa persona no administra esta organización' };

  if (esDueno(objetivo)) {
    if (!quienLlama.puedeDuenos) {
      return { status: 403, error: 'Solo un dueño puede cambiarle el rol a otro dueño' };
    }
    if (rol === 'owner') return null;
    // Bajarse uno mismo es un clic que después no puede deshacer.
    if (userId === quienLlama.id) {
      return { status: 409, error: 'Tu rol de dueño lo cambia otro dueño. Si lo que quieres es salirte, usa «Retirarme».' };
    }
    if (miembros.filter(esDueno).length <= 1) {
      return { status: 409, error: `Es el único dueño, así que no se le puede cambiar el rol. ${comoNombrarOtro(miembros)}` };
    }
    return null;
  }

  if (rol === 'owner' && !quienLlama.puedeDuenos) {
    return { status: 403, error: 'Solo un dueño puede nombrar a otro dueño' };
  }
  return null;
}

// De qué roles se cancelan los links sin usar cuando alguien pasa de `antes` a
// `despues`: los que podía ver —y copiar— y ya no. Con `despues` en null, que es
// salir, son todos los que veía.
//
// Es por rol y no por quién generó cada link: la lista de pendientes enseña los de
// todos, así que cualquiera de ellos pudo quedar guardado en su teléfono.
export function rolesDeLinksQueSeCancelan(tipo, antes, despues = null) {
  const sigueViendo = despues ? rolesQueReparte(tipo, despues) : [];
  return rolesQueReparte(tipo, antes).filter((rol) => !sigueViendo.includes(rol));
}

// ¿Deja de poder entregar equipos al pasar de `antes` a `despues` (null es salir)?
// Entonces se cancelan también los links de entrega vivos de su liga, que veía desde
// la fila de cada equipo. En un equipo o una tienda nadie tiene ese permiso.
export function dejaDeEntregar(tipo, antes, despues = null) {
  return puede(tipo, antes, 'entregar_equipos') && !(despues && puede(tipo, despues, 'entregar_equipos'));
}

// El aviso a quienes se quedan (`org_member_left`).
//
//   nombre          de quien salió
//   organizacion    el nombre de la liga o el equipo
//   quien           el nombre de quien le quitó el acceso, o null si se retiró
//   canceladas      cuántas invitaciones se fueron con su salida
//   entregas        los nombres de los equipos cuyo link de entrega se canceló. Van
//                   todos: este aviso es lo único que después dice a quién hay que
//                   mandarle otro
export function avisoDeSalida({ nombre, organizacion, tipo, rol, quien = null, canceladas = 0, entregas = [] }) {
  const frases = [
    quien ? `${quien} le quitó el acceso.` : 'Se retiró por su cuenta.',
    `Su rol era ${etiquetaDeRol(rol, tipo) ?? rol}.`,
  ];
  if (canceladas === 1) frases.push('Se canceló 1 invitación pendiente que pudo copiar.');
  if (canceladas > 1) frases.push(`Se cancelaron ${canceladas} invitaciones pendientes que pudo copiar.`);
  if (entregas.length === 1) {
    frases.push(`Se canceló el link de entrega de ${entregas[0]}: si ya se había mandado, hay que generar otro.`);
  }
  if (entregas.length > 1) {
    frases.push(`Se cancelaron los links de entrega de ${listaDeNombres(entregas)}: si ya se habían mandado, hay que generar otros.`);
  }
  return { titulo: `${nombre} ya no tiene acceso a ${organizacion}`, cuerpo: frases.join(' ') };
}
