// Calcula el estado "real" de un partido para mostrarlo en pantalla.
//
// Regla principal (nueva): si el organizador ya decidió el estado a mano
// (dándole clic a "Iniciar" o "Finalizar"), ese valor se respeta tal cual,
// para siempre — el reloj deja de opinar sobre ese partido.
//
// Solo cuando el partido sigue en "scheduled" (nadie lo ha tocado) entra en
// juego el sistema automático, y SOLO si la categoría a la que pertenece lo
// tiene activado (auto_status_enabled). Si esa categoría no lo activó, el
// partido se queda en "scheduled" indefinidamente, sin límite de tiempo,
// esperando a que alguien lo inicie o finalice a mano.
//
// match.auto_status_enabled y match.auto_status_window_hours deben venir
// incluidos en el partido (heredados de su categoría) para que esto
// funcione — si no vienen, se asume "apagado" por seguridad (nunca se activa
// solo un cálculo que nadie pidió).

// `now` es opcional: solo lo pasan las pruebas y el bracket (utils/bracketFormat.js),
// que necesitan fijar la hora; todos los demás usan el reloj.
export function getMatchStatus(match, now = Date.now()) {
  // Estado decidido a mano: se respeta sin cuestionarlo.
  if (match.status === 'live' || match.status === 'finished') {
    return match.status;
  }

  // Todavía en automático (nadie lo ha tocado) — pero solo calculamos algo
  // si esa categoría activó el sistema automático.
  if (!match.auto_status_enabled) {
    return 'scheduled';
  }

  // Fecha por definir: no hay hora contra la cual medir la ventana. Se queda
  // programado hasta que le pongan fecha o lo marquen a mano. Sin esto,
  // `new Date(null)` es 1970 y el partido salía "Finalizado".
  if (!match.match_date) return 'scheduled';

  const hours     = match.auto_status_window_hours || 3; // resguardo, no debería faltar
  const matchTime = new Date(match.match_date).getTime();
  const endTime   = matchTime + hours * 60 * 60 * 1000;

  if (now < matchTime) return 'scheduled'; // aún no empieza
  if (now < endTime)   return 'live';      // dentro de la ventana automática
  return 'finished';                        // ya pasó la ventana automática
}

// Si este partido todavía se puede votar. Es el candado del backend,
// MATCH_VOTING_CLOSED_SQL (backend/src/utils/scoring.js), que también decide
// hasta cuándo una tienda pone o retira un premio: se cierra en cuanto pasa su
// hora, o cuando lo marcan En vivo o Finalizado. Uno con fecha por definir sigue
// abierto hasta que lo marquen.
//
// No es lo mismo que "programado". En una categoría sin estado automático un
// partido se queda programado después de su hora, hasta que alguien lo marca,
// y mientras tanto la tarjeta y la página ofrecían votar —y prometían el premio
// "si aciertas"— cuando el backend ya no aceptaba el voto. La prueba compara
// esta regla con el SQL, para que no se separen.
export function votacionAbierta(match, now = Date.now()) {
  if (match.status === 'live' || match.status === 'finished') return false;
  if (!match.match_date) return true;
  return new Date(match.match_date).getTime() > now;
}

// El primero que falta por jugarse. Uno programado con fecha pasada no cuenta: en
// una categoría sin estado automático se queda así para siempre, y "Próximo"
// saldría en un partido de hace semanas.
export function partidoProximo(matches, now = Date.now()) {
  return matches.find((m) => m.match_date
    && getMatchStatus(m, now) === 'scheduled'
    && new Date(m.match_date).getTime() > now) || null;
}

// A dónde lleva el botón del calendario: lo que se está jugando y, si no hay nada,
// lo que sigue.
export function partidoSiguiente(matches, now = Date.now()) {
  return matches.find((m) => getMatchStatus(m, now) === 'live') || partidoProximo(matches, now);
}

// Sin fecha, ni pasó ni arrancó.
export function isMatchPast(match) {
  if (!match.match_date) return false;
  return Date.now() > new Date(match.match_date).getTime();
}

export function isMatchLiveOrPast(match) {
  if (!match.match_date) return false;
  return Date.now() >= new Date(match.match_date).getTime();
}
