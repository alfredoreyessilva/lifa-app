// Funciones para mostrar fecha/hora, zona horaria, jornadas e iniciales de equipo.
// Se usan tanto en el calendario (CalendarPage) como en el detalle de partido (MatchPage).

import { matchScopeLabel } from './matchScope.js';

export const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
export const DEFAULT_TZ = 'America/Mexico_City';

export const TZ_LABELS = {
  'America/Tijuana':                'Hora Pacífico MX',
  'America/Hermosillo':             'Hora Sonora',
  'America/Mazatlan':               'Hora Pacífico MX',
  'America/Chihuahua':              'Hora Chihuahua',
  'America/Mexico_City':            'Hora Centro MX',
  'America/Merida':                 'Hora Centro MX',
  'America/Cancun':                 'Hora Cancún',
  'America/Los_Angeles':            'Hora Pacífico EE.UU.',
  'America/Denver':                 'Hora Montaña EE.UU.',
  'America/Chicago':                'Hora Centro EE.UU.',
  'America/New_York':               'Hora Este EE.UU.',
  'America/Vancouver':              'Hora Pacífico CA',
  'America/Edmonton':               'Hora Montaña CA',
  'America/Winnipeg':               'Hora Centro CA',
  'America/Toronto':                'Hora Este CA',
  'America/Halifax':                'Hora Atlántico CA',
  'America/Guatemala':              'Hora Guatemala',
  'America/Belize':                 'Hora Belice',
  'America/Tegucigalpa':            'Hora Honduras',
  'America/Managua':                'Hora Nicaragua',
  'America/Costa_Rica':             'Hora Costa Rica',
  'America/Panama':                 'Hora Panamá',
  'America/Havana':                 'Hora Cuba',
  'America/Santo_Domingo':          'Hora R. Dominicana',
  'America/Puerto_Rico':            'Hora Puerto Rico',
  'America/Bogota':                 'Hora Colombia',
  'America/Lima':                   'Hora Perú',
  'America/Caracas':                'Hora Venezuela',
  'America/Guayaquil':              'Hora Ecuador',
  'America/La_Paz':                 'Hora Bolivia',
  'America/Santiago':               'Hora Chile',
  'America/Argentina/Buenos_Aires': 'Hora Argentina',
  'America/Montevideo':             'Hora Uruguay',
  'America/Asuncion':               'Hora Paraguay',
  'America/Sao_Paulo':              'Hora Brasil',
};

// Armar un Intl.DateTimeFormat es lo más caro de pintar una tarjeta, y
// toLocaleString() arma uno nuevo en cada llamada: el calendario de ONEFA son 145
// tarjetas que además se repintan cada 30 s. Aquí se arma uno solo por idioma,
// zona y opciones (README, "El calendario").
const formatos = new Map();
function formato(idioma, opciones) {
  const llave = `${idioma} ${JSON.stringify(opciones)}`;
  let armado = formatos.get(llave);
  if (!armado) {
    armado = new Intl.DateTimeFormat(idioma, opciones);
    formatos.set(llave, armado);
  }
  return armado;
}

// Sin fecha (match_date en null) es "fecha por definir" (README, "Partidos con
// fecha por definir"): se devuelven las partes vacías con `porDefinir`, y cada
// pantalla lo dice a su manera. `new Date(null)` daría el 31 de diciembre de
// 1969, que es lo que se veía si alguien se saltaba esta revisión.
export function getMatchParts(isoString, tz) {
  if (!isoString) return { day: '', month: '', time: '', tzLabel: '', porDefinir: true };
  const zone       = tz || DEFAULT_TZ;
  const date       = new Date(isoString);
  const dayStr     = formato('es-MX', { timeZone: zone, day: 'numeric' }).format(date);
  const monthIndex = Number(formato('en-US', { timeZone: zone, month: 'numeric' }).format(date)) - 1;
  const time       = formato('es-MX', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(date);
  const tzLabel    = TZ_LABELS[zone] || zone;
  return { day: dayStr, month: MESES[monthIndex], time, tzLabel, porDefinir: false };
}

// El orden del calendario cuando hay partidos con fecha por definir (README,
// "Partidos con fecha por definir"). Los que tienen fecha se quedan como
// llegan —el backend ya los manda en orden de fecha—, y cada uno sin fecha va
// justo después del último con fecha de su jornada. Si su jornada no tiene
// ninguno con fecha, o no tiene jornada, va al final: por número de jornada y
// luego por id, así que un calendario todo sin fechas sale en orden de jornada.
//
// Las flechas de partido anterior y siguiente (GET /leagues/matches/:id)
// hacen lo mismo en SQL; si cambia aquí, cambia allá.
export function ordenarCalendario(matches) {
  if (!matches.some((m) => !m.match_date)) return matches;

  const ultimoDeJornada = new Map();
  for (const m of matches) {
    if (!m.match_date || !m.week_label) continue;
    const prev = ultimoDeJornada.get(m.week_label);
    if (!prev || m.match_date > prev) ultimoDeJornada.set(m.week_label, m.match_date);
  }
  const clave = (m) => m.match_date || (m.week_label && ultimoDeJornada.get(m.week_label)) || null;
  const numero = (m) => (/^\d+$/.test(m.week_label || '') ? Number(m.week_label) : Infinity);

  // sort es estable: dos con fecha a la misma hora se quedan como llegaron.
  return [...matches].sort((a, b) => {
    const ka = clave(a);
    const kb = clave(b);
    if (ka !== kb) {
      if (ka == null) return 1;
      if (kb == null) return -1;
      return ka < kb ? -1 : 1;
    }
    if (!a.match_date !== !b.match_date) return a.match_date ? -1 : 1;
    if (a.match_date) return 0;
    const porNumero = numero(a) - numero(b);
    return (Number.isNaN(porNumero) ? 0 : porNumero) || a.id - b.id;
  });
}

// "3" → "Jornada 3"; "SEMIFINAL" se queda como está. Un partido sin jornada
// solo llega aquí cuando la lista mezcla partidos con y sin ella.
export function jornadaLabel(weekLabel) {
  if (!weekLabel) return 'Sin jornada';
  if (/^\d+$/.test(weekLabel)) return `Jornada ${weekLabel}`;
  // ONEFA llama playoffs a sus tres rondas: la jornada dice la etapa, no la ronda.
  return String(weekLabel).trim().toUpperCase() === 'PLAYOFF' ? 'PLAYOFFS' : weekLabel;
}

// Parte el calendario en tramos consecutivos de la misma jornada, para que
// en la cuadrícula de dos columnas el último partido de una jornada no quede
// junto al primero de la siguiente. NO reordena: la lista llega en orden de
// fecha y así se queda, porque es como la afición busca "qué sigue". Si un
// partido reprogramado cae entre otras jornadas, forma su propio tramo con su
// etiqueta — la misma jornada puede aparecer dos veces, y es cierto.
export function groupByJornada(matches) {
  const groups = [];
  for (const m of acomodarEmpates(matches)) {
    const week = m.week_label || null;
    const last = groups[groups.length - 1];
    if (last && last.week === week) last.matches.push(m);
    else groups.push({ key: `${groups.length}-${week ?? ''}`, week, label: jornadaLabel(week), matches: [m] });
  }
  return groups;
}

// Partidos a la misma hora exacta no tienen orden entre sí (el backend ordena
// solo por fecha y el empate sale como caiga), así que dentro del empate va
// primero el que sigue la jornada de antes y al final el que abre la de
// después. Sin esto, el último de la Jornada 2 de ONEFA y un scrimmage a la
// misma hora partían la jornada en dos tramos.
function acomodarEmpates(matches) {
  const week = (m) => m?.week_label || null;
  // Sin fecha no empata con nadie (NaN !== NaN): su lugar ya lo decidió
  // ordenarCalendario.
  const time = (m) => (m.match_date ? new Date(m.match_date).getTime() : NaN);
  const out = [];
  let i = 0;
  while (i < matches.length) {
    let j = i + 1;
    while (j < matches.length && time(matches[j]) === time(matches[i])) j++;
    const prev = out.length ? week(out[out.length - 1]) : undefined;
    const next = j < matches.length ? week(matches[j]) : undefined;
    const rank = (m) => (week(m) === prev ? 0 : week(m) === next ? 2 : 1);
    // sort es estable: los que no se mueven conservan su orden.
    const tie = matches.slice(i, j).sort((a, b) =>
      rank(a) - rank(b) || (rank(a) === 1 ? String(week(a)).localeCompare(String(week(b))) : 0));
    out.push(...tie);
    i = j;
  }
  return out;
}

// "12–14 SEP", "30 AGO – 2 SEP" o "12 SEP" si todo es el mismo día. Cada
// partido se lee en su propia zona horaria, igual que en su tarjeta. Los de
// fecha por definir no mueven el rango; si ninguno tiene fecha, lo dice.
export function jornadaDateRange(allMatches) {
  if (allMatches.length === 0) return '';
  const matches = allMatches.filter((m) => m.match_date);
  if (matches.length === 0) return 'Fecha por definir';
  let first = matches[0];
  let last  = matches[0];
  for (const m of matches) {
    if (new Date(m.match_date) < new Date(first.match_date)) first = m;
    if (new Date(m.match_date) > new Date(last.match_date)) last = m;
  }
  const a = getMatchParts(first.match_date, first.timezone);
  const b = getMatchParts(last.match_date, last.timezone);
  if (a.month !== b.month) return `${a.day} ${a.month} – ${b.day} ${b.month}`;
  if (a.day !== b.day) return `${a.day}–${b.day} ${a.month}`;
  return `${a.day} ${a.month}`;
}

// "Viernes 6 de noviembre", en la zona del partido, como en su tarjeta. El año
// solo se dice si no es el de hoy: la LFA tiene temporadas cargadas de años
// pasados, y ahí "Domingo 7 de junio" no alcanza.
export function fechaLarga(isoString, tz, ahora = Date.now()) {
  if (!isoString) return '';
  const timeZone = tz || DEFAULT_TZ;
  const partes = formato('es-MX', {
    timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).formatToParts(new Date(isoString));
  const de = (tipo) => partes.find((p) => p.type === tipo)?.value || '';
  const dia = de('weekday');
  const fecha = `${dia.charAt(0).toUpperCase()}${dia.slice(1)} ${de('day')} de ${de('month')}`;
  const anioDeHoy = formato('es-MX', { timeZone, year: 'numeric' }).format(new Date(ahora));
  return de('year') === anioDeHoy ? fecha : `${fecha} de ${de('year')}`;
}

// "Sáb 7 nov": la fecha de la tarjeta del calendario, en la zona del partido. En
// una tarjeta no cabe "Miércoles 30 de septiembre", y sin el día de la semana un
// calendario no dice lo que más se le pregunta: si es sábado o domingo. Sin año:
// el calendario es de una temporada y su año ya está en el encabezado.
export function fechaCorta(isoString, tz) {
  if (!isoString) return '';
  const timeZone = tz || DEFAULT_TZ;
  const { day, month } = getMatchParts(isoString, timeZone);
  const dia = formato('es-MX', { timeZone, weekday: 'short' })
    .format(new Date(isoString))
    .replace('.', '');
  return `${dia.charAt(0).toUpperCase()}${dia.slice(1)} ${day} ${month.toLowerCase()}`;
}

// Qué partido es dentro de la competencia. Casi siempre, su jornada. La fase
// solo manda cuando el partido no tiene jornada. Un "PLAYOFF" se queda como
// PLAYOFFS aunque su fase se llame "Cuartos de final": así lo pidió ONEFA el
// 2026-11-08, que llama playoffs a las tres rondas.
export function rondaDelPartido(match) {
  const etiqueta = (match.week_label || '').trim();
  if (!etiqueta && match.phase_name && match.phase_type === 'single_elimination') return match.phase_name;
  return etiqueta ? jornadaLabel(etiqueta) : (match.phase_name || '');
}

// "6:00 p.m." → la cifra y el resto, para que la hora se escriba grande como un
// marcador sin que el "p.m." pese lo mismo.
export function partirHora(time) {
  const m = /^(\d{1,2}:\d{2})\s*(.*)$/.exec(time || '');
  return m ? { cifra: m[1], sufijo: m[2] } : { cifra: time || '', sufijo: '' };
}

// Lo que sigue es lo que dice la portada de un partido. Lo comparten la página
// (MatchHero.jsx) y su imagen para compartir (matchShareCard.js): la imagen
// circula sin la página al lado, pero no puede decir otra cosa.

// "14 GRANDES, COLEGIAL UNIVERSITARIO Varonil". Con coma y no con un separador:
// en un teléfono esta línea se parte, y una rayita o un punto quedarían sueltos
// al principio del renglón.
export function detalleDelPartido(match) {
  return [
    matchScopeLabel(match),
    [match.category_name, match.branch_name].filter(Boolean).join(' '),
  ].filter(Boolean).join(', ');
}

export function torneoDelPartido(match) {
  return [match.tournament_name, match.tournament_year].filter(Boolean).join(' ');
}

// Sin sede registrada se usa el texto libre del partido: es lo único que tiene
// la LFA.
export function sedeDelPartido(match) {
  return [match.venue_name || match.venue, match.venue_city].filter(Boolean).join(', ');
}

// El centro de la cancha cambia con el momento del partido: antes es la hora,
// durante y después es el marcador.
export function centroDelPartido(match, status, parts) {
  const fecha = fechaLarga(match.match_date, match.timezone || match.league_timezone);
  const hayMarcador = match.home_score !== null && match.home_score !== undefined
    && match.away_score !== null && match.away_score !== undefined;

  if (status === 'live' || status === 'finished') return { momento: status, fecha, hayMarcador };
  if (parts.porDefinir) return { momento: 'porDefinir', fecha: 'Fecha por definir' };
  return { momento: 'hora', fecha, ...partirHora(parts.time), zona: parts.tzLabel };
}

// Cuánto falta para que empiece, o null si ya pasó la hora o no hay fecha.
export function cuentaRegresiva(isoString, ahora = Date.now()) {
  if (!isoString) return null;
  const faltan = new Date(isoString).getTime() - ahora;
  if (!(faltan > 0)) return null;
  const segundos = Math.floor(faltan / 1000);
  return {
    dias: Math.floor(segundos / 86400),
    horas: Math.floor(segundos / 3600) % 24,
    minutos: Math.floor(segundos / 60) % 60,
    segundos: segundos % 60,
  };
}

const PLATAFORMAS = [
  [/(^|\.)youtube\.com$|^youtu\.be$/, 'YouTube'],
  [/(^|\.)facebook\.com$|^fb\.watch$/, 'Facebook'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)twitch\.tv$/, 'Twitch'],
  [/^(x|twitter)\.com$/, 'X'],
  [/(^|\.)eventbrite\.[a-z.]+$/, 'Eventbrite'],
];

// Dónde abre un link de transmisión, para que el botón lo diga: "Ver partido en
// YouTube". Lo que no se reconoce se nombra por su dominio.
export function plataformaDe(url) {
  let host;
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'link';
  }
  const conocida = PLATAFORMAS.find(([patron]) => patron.test(host));
  return conocida ? conocida[1] : host;
}

// Un link que se puede poner en un botón: solo http o https. Desde la ventana
// nadie puede guardar otro, pero los dos Excel dejaban pasar `javascript:…`
// hasta el 2026-12-03, y lo que haya quedado guardado así no se pinta.
function esLinkWeb(url) {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

// Los links de un partido y de quién es cada uno (README, "Cómo verlo: los
// links de la liga y los de cada equipo"). Los de la liga son los del partido
// (`stream_links`, `ticket_links`); los de cada equipo llegan dentro de
// `home_team_details` y `away_team_details`, leídos de su ficha: el local trae
// los de "en casa" y el visitante los "de visita". Van en ese orden —liga,
// local, visitante—, y un link que pusieron dos sale una vez, a nombre del
// primero.
//
// Con un backend de antes de ese día los equipos no traen links y la lista de
// la liga trae la mezcla de siempre, así que sale lo mismo que antes.
export function linksDelPartido(match) {
  const duenos = [
    { de: match.league_name, ver: match.stream_links, boletos: match.ticket_links },
    {
      de: match.home_team_details?.name || match.home_team,
      ver: match.home_team_details?.stream_links,
      boletos: match.home_team_details?.ticket_links,
    },
    {
      de: match.away_team_details?.name || match.away_team,
      ver: match.away_team_details?.stream_links,
      boletos: match.away_team_details?.ticket_links,
    },
  ];
  const juntar = (tipo) => {
    const vistos = new Set();
    const lista = [];
    for (const dueno of duenos) {
      for (const crudo of Array.isArray(dueno[tipo]) ? dueno[tipo] : []) {
        const url = typeof crudo === 'string' ? crudo.trim() : '';
        if (!url || vistos.has(url) || !esLinkWeb(url)) continue;
        vistos.add(url);
        lista.push({ url, de: dueno.de || null });
      }
    }
    return lista;
  };
  return { ver: juntar('ver'), boletos: juntar('boletos') };
}

// Los botones de la portada que salen de esos links. Uno de ver dice "Ver
// partido en YouTube"; si los botones vienen de dos dueños o más, cada uno dice
// además de quién es ("· ONEFA", "· LEONES UAMN"): casi todo es YouTube, y dos
// botones iguales no dicen cuál es cuál. Boletos igual: "Comprar boletos" si es
// uno, con su plataforma si son varios y con su dueño si son de varios; y ya no
// se ofrecen cuando el partido terminó.
export function botonesDeLinks(match, status) {
  const { ver, boletos } = linksDelPartido(match);
  const verbo = status === 'live' ? 'Ver en vivo por'
    : status === 'finished' ? 'Ver repetición en'
    : 'Ver partido en';
  const deQuien = (lista) => {
    const variosDuenos = new Set(lista.map((l) => l.de)).size > 1;
    return (de) => (variosDuenos && de ? ` · ${de}` : '');
  };
  const verDe = deQuien(ver);
  const boletosDe = deQuien(boletos);
  return [
    ...ver.map(({ url, de }) => ({
      key: `ver-${url}`,
      tipo: 'ver',
      href: url,
      texto: `${verbo} ${plataformaDe(url)}${verDe(de)}`,
    })),
    ...(status === 'finished' ? [] : boletos.map(({ url, de }) => ({
      key: `boletos-${url}`,
      tipo: 'boletos',
      href: url,
      texto: boletos.length > 1 ? `Comprar boletos en ${plataformaDe(url)}${boletosDe(de)}` : 'Comprar boletos',
    }))),
  ];
}

export function initials(name) {
  return (name || '')
    .split(' ')
    .filter((w) => w.length > 2 || /^[A-ZÁÉÍÓÚÑ]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

// Arma el texto que acompaña a la imagen del partido al compartir (botón
// "Generar imagen" → "Compartir"). Incluye lo que ya tenga cargado el
// partido — nada se inventa — y omite cualquier dato que no exista.
//
// Reglas de contenido (acordadas en conversación de producto):
// - Si el partido ya finalizó y tiene marcador, se muestra el resultado.
// - Si tiene links de transmisión, se listan TODOS: los de la liga y los de
//   cada equipo, sin repetir (`linksDelPartido`), sin decir de quién es cada
//   uno. Un texto copiado no tiene botones que distinguir.
// - Siempre cierra con el link a la ficha del partido dentro de la app.
export function buildMatchShareText(match, dateParts, status) {
  const lines = [];

  lines.push(`${match.home_team} vs ${match.away_team} — CFBAMX`);
  lines.push(dateParts.porDefinir
    ? '📅 Fecha por definir'
    : `📅 ${dateParts.day} ${dateParts.month} · ${dateParts.time} (${dateParts.tzLabel})`);

  const metaParts = [];
  if (match.league_name) metaParts.push(match.league_name);
  if (match.tournament_name) metaParts.push(match.tournament_name);
  if (match.week_label) {
    metaParts.push(/^\d+$/.test(match.week_label) ? `Jornada ${match.week_label}` : match.week_label);
  }
  if (match.venue_name) metaParts.push(match.venue_name);
  if (metaParts.length) lines.push(`🏈 ${metaParts.join(' · ')}`);

  const hasScore = status === 'finished' && match.home_score != null && match.away_score != null;
  if (hasScore) {
    lines.push('');
    lines.push(`Resultado final: ${match.home_team} ${match.home_score} - ${match.away_score} ${match.away_team}`);
  }

  const transmisiones = linksDelPartido(match).ver;
  if (transmisiones.length > 0) {
    lines.push('');
    if (status === 'live') lines.push('🔴 En vivo ahora:');
    else if (status === 'finished') lines.push('📺 Repetición:');
    else lines.push('📺 Míralo aquí:');
    for (const { url } of transmisiones) lines.push(url);
  }

  lines.push('');
  lines.push('Más detalles del partido:');
  lines.push(`${window.location.origin}/partidos/${match.id}`);

  return lines.join('\n');
}