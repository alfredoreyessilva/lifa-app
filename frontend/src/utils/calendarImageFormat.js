// Qué dicen las dos imágenes del calendario: la de una jornada completa
// (weekShareCard.js) y la de la temporada completa de un equipo (seasonShareCard.js).
// README, "Las imágenes del calendario".
//
// Funciones PURAS, sin DOM ni canvas, para probarlas con node --test. Ninguna decide
// nada por su cuenta: en qué va un partido, su jornada, su hora, su sede y su
// conferencia salen de las mismas funciones que pintan la tarjeta del calendario
// (MatchCard.jsx). La imagen circula sin la página al lado, pero no puede decir otra
// cosa.

import {
  centroDelPartido, fechaCorta, fechaLarga, getMatchParts, rondaDelPartido, sedeDelPartido,
} from './matchDisplay.js';
import { matchScopeLabel } from './matchScope.js';
import { getMatchStatus } from './matchStatus.js';

// En qué va un partido, igual que en el centro de su tarjeta:
//
//   final        { local, visita, gana }  `gana` es 'home', 'away' o null si empataron
//   sinMarcador  ya terminó y nadie ha capturado cuánto quedó
//   vivo         { local, visita }, o los dos en null si nadie lleva el marcador
//   hora         { cifra, sufijo, zona }
//   porDefinir   todavía no tiene fecha
export function momentoDelPartido(match, now = Date.now()) {
  const centro = centroDelPartido(match, getMatchStatus(match, now), getMatchParts(match.match_date, match.timezone));
  const local = centro.hayMarcador ? Number(match.home_score) : null;
  const visita = centro.hayMarcador ? Number(match.away_score) : null;

  if (centro.momento === 'live') return { momento: 'vivo', local, visita };
  if (centro.momento === 'finished') {
    if (!centro.hayMarcador) return { momento: 'sinMarcador' };
    return { momento: 'final', local, visita, gana: local === visita ? null : local > visita ? 'home' : 'away' };
  }
  if (centro.momento === 'porDefinir') return { momento: 'porDefinir' };
  return { momento: 'hora', cifra: centro.cifra, sufijo: centro.sufijo, zona: centro.zona };
}

// Los partidos de una jornada, por día: "Sábado 3 de octubre". Cada uno se lee en su
// propia zona, como en su tarjeta, y los de fecha por definir van al final, que es
// donde ya los deja ordenarCalendario(). El año solo se dice con `conAnio`: casi
// siempre está en el encabezado de la imagen.
export function partidosPorDia(matches, { conAnio = false, now = Date.now() } = {}) {
  const dias = new Map();
  for (const m of matches) {
    // Contra 1970 la fecha siempre trae su año: así dos días iguales de años
    // distintos no caen en la misma llave.
    const llave = m.match_date ? fechaLarga(m.match_date, m.timezone, 0) : '';
    if (!dias.has(llave)) {
      const titulo = m.match_date
        ? fechaLarga(m.match_date, m.timezone, conAnio ? now : m.match_date)
        : 'Fecha por definir';
      dias.set(llave, { titulo, partidos: [] });
    }
    dias.get(llave).partidos.push(m);
  }
  const sinFecha = dias.get('');
  dias.delete('');
  return sinFecha ? [...dias.values(), sinFecha] : [...dias.values()];
}

// El que más se repite, o '' si no hay ninguno; entre dos parejos, el primero.
function elMasRepetido(valores) {
  const cuenta = new Map();
  for (const v of valores) if (v) cuenta.set(v, (cuenta.get(v) || 0) + 1);
  let mejor = '';
  for (const [v, n] of cuenta) if (!mejor || n > cuenta.get(mejor)) mejor = v;
  return mejor;
}

// En qué hora están las horas de la imagen: "Hora Centro MX" se dice una vez, al pie,
// y no dieciséis. Solo cuentan los partidos que enseñan su hora: una jornada ya jugada
// no lleva zona. El que se juega en otra lo dice en su renglón.
export function zonaDeLasHoras(matches, now = Date.now()) {
  return elMasRepetido(matches.map((m) => momentoDelPartido(m, now).zona));
}

// La imagen lleva su fecha de corte mientras algo pueda cambiar. Con todos los
// marcadores finales ya no dice nada: "Al 23 de diciembre" en una jornada de octubre
// solo haría dudar de cuándo se jugó.
export function faltaAlgo(matches, now = Date.now()) {
  return matches.some((m) => momentoDelPartido(m, now).momento !== 'final');
}

// La conferencia y el grupo de un equipo, sacados de sus partidos: el de los que no son
// un cruce, donde el del partido es el de los dos. Un cruce no dice cuál de los dos es
// el suyo.
export function alcanceDelEquipo(matches) {
  return elMasRepetido(matches
    .filter((m) => !m.conference_name_2 && !m.group_name_2)
    .map(matchScopeLabel));
}

// Un renglón por partido, visto desde un equipo: contra quién, si va de local, dónde y
// cómo quedó, con sus puntos primero. La letra es la de los resultados recientes de la
// página de un partido: G, P o E.
export function filasDeTemporada(equipo, matches, now = Date.now()) {
  return matches.map((m) => {
    const deLocal = m.home_team === equipo;
    const centro = momentoDelPartido(m, now);
    const fila = {
      id: m.id,
      ronda: rondaDelPartido(m),
      fecha: fechaCorta(m.match_date, m.timezone),
      rival: deLocal ? m.away_team : m.home_team,
      deLocal,
      sede: sedeDelPartido(m),
      ...centro,
    };
    if (centro.momento === 'final') {
      fila.letra = centro.gana === null ? 'E' : (centro.gana === 'home') === deLocal ? 'G' : 'P';
    }
    if (centro.local !== undefined) {
      fila.propio = deLocal ? centro.local : centro.visita;
      fila.ajeno = deLocal ? centro.visita : centro.local;
    }
    return fila;
  });
}

// "jornada-5-liga-mayor-post.png"
export function nombreDeArchivo(partes, formato) {
  const slug = partes
    .filter(Boolean).join('-')
    .toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${slug}-${formato}.png`;
}
