// Qué se puede hacer con cada persona en "Quién tiene acceso" (README, "Salir de
// una organización"). Es para no enseñar un botón que el servidor va a negar:
// quien decide de verdad es él (backend/src/utils/salidaDeMiembros.js).

// `yo` es el id de quien mira; `puedeInvitar` y `puedeTocarDuenos`, sus permisos
// `miembros` y `duenos`. Devuelve:
//
//   cambiarRol  si se ofrece "Cambiar rol"
//   salida      'retire' (Retirarme), 'remove' (Quitar) o null
//   nota        qué decir en lugar del botón cuando el único dueño es quien mira
export function accionesDeMiembro({ member, members, yo, puedeInvitar, puedeTocarDuenos }) {
  const soyYo = member.user_id === yo;
  const esDueno = member.role === 'owner';
  const ultimoDueno = esDueno && members.filter((m) => m.role === 'owner').length <= 1;
  const solo = members.length <= 1;

  // Una sola persona, o el único dueño: nadie sale hasta que haya otro.
  const atorado = solo || ultimoDueno;
  const puedeConEl = esDueno ? puedeTocarDuenos : puedeInvitar;

  let salida = null;
  if (!atorado && (soyYo || puedeConEl)) salida = soyYo ? 'retire' : 'remove';

  let nota = null;
  if (atorado && soyYo) {
    if (!solo) nota = 'Para poder retirarte, nombra a otro dueño con «Cambiar rol»';
    // Una liga se puede quedar con un solo administrador y sin dueño, y ese no
    // puede invitar dueños.
    else nota = `Para poder retirarte, invita a ${esDueno ? 'otro dueño' : 'alguien más'}`;
  }

  return {
    // Sobre uno mismo no se ofrece: bajarse el rol por un clic deja a esa persona
    // sin poder volver a subirlo.
    cambiarRol: !soyYo && puedeConEl && !ultimoDueno,
    salida,
    nota,
  };
}

// Cuántas invitaciones pendientes se cancelan cuando alguien deja de poder verlas:
// las de los roles que ve hoy (`antes`) y ya no va a ver (`despues`, vacío si sale).
// Las dos listas vienen del servidor (`invite_roles`). Si no vienen —los minutos
// entre el despliegue de Vercel y el de Render—, no se promete nada.
export function linksQueSeCancelan(pendientes, antes, despues = []) {
  if (!pendientes || !antes) return 0;
  return pendientes.filter((inv) => antes.includes(inv.role) && !despues.includes(inv.role)).length;
}

// De qué equipos se cancela el link de entrega: todos los que lo tienen vivo si esa
// persona podía entregar equipos (`antes`) y ya no va a poder (`despues`), y ninguno
// si no. Son nombres y no una cuenta, porque a cada representante hay que mandarle
// otro. Lo que no venga del servidor cuenta como que no: tampoco aquí se promete nada.
export function entregasQueSeCancelan(entregas, antes, despues = false) {
  if (!entregas || !antes || despues) return [];
  return entregas.map((e) => e.team_name);
}
