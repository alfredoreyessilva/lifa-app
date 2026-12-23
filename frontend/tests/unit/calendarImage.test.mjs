// Pruebas de las dos imágenes del calendario: qué dicen (utils/calendarImageFormat.js)
// y cómo se reparten el alto (weekShareCard.js, seasonShareCard.js). README, "Las
// imágenes del calendario".

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  alcanceDelEquipo, faltaAlgo, filasDeTemporada, momentoDelPartido, nombreDeArchivo,
  partidosPorDia, zonaDeLasHoras,
} from '../../src/utils/calendarImageFormat.js';
import { geometriaDeJornada } from '../../src/utils/weekShareCard.js';
import { geometriaDeTemporada } from '../../src/utils/seasonShareCard.js';
import { centrarEnRenglon } from '../../src/utils/shareCardField.js';
import { FORMATS } from '../../src/utils/shareCardCommon.js';

const AHORA = Date.parse('2026-10-10T12:00:00-06:00');

let id = 0;
const partido = (extra = {}) => ({
  id: id += 1,
  home_team: 'BORREGOS TEC MTY', away_team: 'ÁGUILAS UACH',
  match_date: '2026-10-17T19:00:00-06:00', timezone: 'America/Mexico_City',
  week_label: '7', status: 'scheduled', auto_status_enabled: false,
  home_score: null, away_score: null,
  venue_name: 'ESTADIO BANORTE', venue_city: 'MONTERREY',
  ...extra,
});
const terminado = (local, visita, extra = {}) => partido({
  status: 'finished', match_date: '2026-10-03T19:00:00-06:00', home_score: local, away_score: visita, ...extra,
});

// ── En qué va cada partido ───────────────────────────────────────────────

test('un partido terminado dice cuánto quedó y quién ganó', () => {
  assert.deepEqual(momentoDelPartido(terminado(28, 14), AHORA), { momento: 'final', local: 28, visita: 14, gana: 'home' });
  assert.deepEqual(momentoDelPartido(terminado(0, 1), AHORA), { momento: 'final', local: 0, visita: 1, gana: 'away' });
  assert.deepEqual(momentoDelPartido(terminado(21, 21), AHORA), { momento: 'final', local: 21, visita: 21, gana: null });
});

test('9 no le gana a 10 aunque el marcador llegue como texto', () => {
  assert.equal(momentoDelPartido(terminado('9', '10'), AHORA).gana, 'away');
});

test('terminado sin marcador no inventa un 0 a 0', () => {
  assert.deepEqual(momentoDelPartido(terminado(null, null), AHORA), { momento: 'sinMarcador' });
});

test('en vivo lleva el marcador si alguien lo captura, y no dice quién gana', () => {
  assert.deepEqual(momentoDelPartido(partido({ status: 'live', home_score: 7, away_score: 3 }), AHORA), { momento: 'vivo', local: 7, visita: 3 });
  assert.deepEqual(momentoDelPartido(partido({ status: 'live' }), AHORA), { momento: 'vivo', local: null, visita: null });
});

test('el que falta por jugarse dice su hora en su propia zona, y sin fecha, que está por definir', () => {
  const m = momentoDelPartido(partido({ timezone: 'America/Tijuana' }), AHORA);
  assert.equal(m.momento, 'hora');
  assert.equal(m.cifra, '6:00');
  assert.match(m.sufijo, /p/);
  assert.equal(m.zona, 'Hora Pacífico MX');
  assert.deepEqual(momentoDelPartido(partido({ match_date: null }), AHORA), { momento: 'porDefinir' });
});

// ── Los días de una jornada ──────────────────────────────────────────────

test('los partidos se separan por día, cada uno en su propia zona', () => {
  // La misma hora del mundo: en Cancún ya es domingo y en Tijuana sigue siendo sábado.
  const madrugada = '2026-10-18T05:30:00Z';
  const dias = partidosPorDia([
    partido({ match_date: madrugada, timezone: 'America/Tijuana' }),
    partido({ match_date: madrugada, timezone: 'America/Cancun' }),
  ]);
  assert.deepEqual(dias.map((d) => d.titulo), ['Sábado 17 de octubre', 'Domingo 18 de octubre']);
});

test('un día sale una sola vez aunque sus partidos no vengan seguidos', () => {
  const a = partido();
  const b = partido({ match_date: '2026-10-18T12:00:00-06:00' });
  const c = partido({ match_date: '2026-10-17T21:00:00-06:00' });
  const dias = partidosPorDia([a, b, c]);
  assert.deepEqual(dias.map((d) => d.partidos.map((m) => m.id)), [[a.id, c.id], [b.id]]);
});

test('los de fecha por definir van juntos y al final', () => {
  const sinFecha = [partido({ match_date: null }), partido({ match_date: null })];
  const dias = partidosPorDia([sinFecha[0], partido(), sinFecha[1]]);
  assert.deepEqual(dias.map((d) => d.titulo), ['Sábado 17 de octubre', 'Fecha por definir']);
  assert.equal(dias[1].partidos.length, 2);
});

test('el año se dice solo si se pide y no es el de hoy', () => {
  const viejo = [terminado(1, 0, { match_date: '2024-05-04T19:00:00-06:00' })];
  assert.equal(partidosPorDia(viejo, { now: AHORA })[0].titulo, 'Sábado 4 de mayo');
  assert.equal(partidosPorDia(viejo, { conAnio: true, now: AHORA })[0].titulo, 'Sábado 4 de mayo de 2024');
  assert.equal(partidosPorDia([partido()], { conAnio: true, now: AHORA })[0].titulo, 'Sábado 17 de octubre');
});

test('el mismo día de dos años distintos son dos días', () => {
  assert.equal(partidosPorDia([
    partido({ match_date: '2026-10-17T19:00:00-06:00' }),
    partido({ match_date: '2027-10-17T19:00:00-06:00' }),
  ]).length, 2);
});

// ── Lo que va al pie ─────────────────────────────────────────────────────

test('la zona que se dice al pie es la que más se repite entre los que enseñan su hora', () => {
  const centro = () => partido();
  const cancun = () => partido({ timezone: 'America/Cancun' });
  assert.equal(zonaDeLasHoras([cancun(), centro(), centro()], AHORA), 'Hora Centro MX');
  // Los terminados no enseñan hora: aunque sean más, no cuentan.
  assert.equal(zonaDeLasHoras([cancun(), terminado(7, 0), terminado(7, 0)], AHORA), 'Hora Cancún');
  assert.equal(zonaDeLasHoras([terminado(7, 0), partido({ match_date: null })], AHORA), '');
});

test('Mérida y la Ciudad de México son la misma hora al pie', () => {
  assert.equal(zonaDeLasHoras([
    partido({ timezone: 'America/Cancun' }), partido({ timezone: 'America/Merida' }), partido(),
  ], AHORA), 'Hora Centro MX');
});

test('la fecha de corte solo hace falta mientras algo pueda cambiar', () => {
  assert.equal(faltaAlgo([terminado(7, 0), terminado(3, 3)], AHORA), false);
  assert.equal(faltaAlgo([terminado(7, 0), partido()], AHORA), true);
  assert.equal(faltaAlgo([terminado(null, null)], AHORA), true);
  assert.equal(faltaAlgo([partido({ status: 'live', home_score: 7, away_score: 0 })], AHORA), true);
});

// ── La temporada de un equipo ────────────────────────────────────────────

test('cada renglón se lee desde el equipo: sus puntos primero y si ganó, perdió o empató', () => {
  const [local, visita, empate] = filasDeTemporada('BORREGOS TEC MTY', [
    terminado(28, 14),
    terminado(20, 73, { home_team: 'PUMAS UNAM CU', away_team: 'BORREGOS TEC MTY' }),
    terminado(10, 10),
  ], AHORA);
  assert.deepEqual([local.rival, local.deLocal, local.letra, local.propio, local.ajeno], ['ÁGUILAS UACH', true, 'G', 28, 14]);
  assert.deepEqual([visita.rival, visita.deLocal, visita.letra, visita.propio, visita.ajeno], ['PUMAS UNAM CU', false, 'G', 73, 20]);
  assert.equal(empate.letra, 'E');
  const [desdeElOtro] = filasDeTemporada('PUMAS UNAM CU', [terminado(20, 73, { home_team: 'PUMAS UNAM CU' })], AHORA);
  assert.deepEqual([desdeElOtro.letra, desdeElOtro.propio], ['P', 20]);
});

test('un partido en vivo lleva los puntos del equipo primero, pero todavía no la letra', () => {
  const [f] = filasDeTemporada('ÁGUILAS UACH', [partido({ status: 'live', home_score: 7, away_score: 3 })], AHORA);
  assert.deepEqual([f.propio, f.ajeno, f.letra], [3, 7, undefined]);
});

test('el renglón trae su fecha, su jornada y su sede, y lo que no hay va vacío', () => {
  const [f] = filasDeTemporada('BORREGOS TEC MTY', [partido()], AHORA);
  assert.deepEqual([f.fecha, f.ronda, f.sede], ['Sáb 17 oct', 'Jornada 7', 'ESTADIO BANORTE, MONTERREY']);
  const [pelon] = filasDeTemporada('BORREGOS TEC MTY', [
    partido({ match_date: null, week_label: null, venue_name: null, venue_city: null }),
  ], AHORA);
  assert.deepEqual([pelon.fecha, pelon.ronda, pelon.sede, pelon.momento], ['', '', '', 'porDefinir']);
  assert.equal(filasDeTemporada('BORREGOS TEC MTY', [partido({ week_label: 'PLAYOFF' })], AHORA)[0].ronda, 'PLAYOFFS');
});

test('la conferencia del equipo sale de los partidos que no son un cruce', () => {
  const suyo = () => partido({ conference_name: 'NACIONAL', group_name: 'NORTE' });
  const cruce = () => partido({ conference_name: '14 GRANDES', conference_name_2: 'NACIONAL', group_name: 'NORTE' });
  assert.equal(alcanceDelEquipo([cruce(), cruce(), suyo()]), 'NACIONAL — NORTE');
  assert.equal(alcanceDelEquipo([cruce()]), '');
  assert.equal(alcanceDelEquipo([partido()]), '');
});

// ── El archivo ───────────────────────────────────────────────────────────

test('el archivo se llama como lo que trae, sin acentos ni signos', () => {
  assert.equal(nombreDeArchivo(['Jornada 5', 'LIGA MAYOR'], 'post'), 'jornada-5-liga-mayor-post.png');
  assert.equal(
    nombreDeArchivo(['Temporada de AUTÉNTICOS TIGRES UANL', 'TAZÓN MÉXICO "VIII"'], 'story'),
    'temporada-de-autenticos-tigres-uanl-tazon-mexico-viii-story.png',
  );
  assert.equal(nombreDeArchivo(['FINAL', null], 'post'), 'final-post.png');
});

// ── Las medidas ──────────────────────────────────────────────────────────

const REPARTOS = [[1], [2], [1, 1], [3], [2, 3], [8], [1, 6, 9], [2, 12, 1, 1], [24], Array(10).fill(1), Array(16).fill(1), [40], [5, 5, 5, 5, 5, 5, 5, 5]];

test('en la jornada, end zones, bandas y partidos llenan la imagen sin que sobre ni falte un píxel', () => {
  for (const formato of ['post', 'story']) {
    for (const porDia of REPARTOS) {
      const { height } = FORMATS[formato];
      const g = geometriaDeJornada(formato, height, porDia);
      const n = porDia.reduce((a, b) => a + b, 0);
      const caso = `${formato} ${porDia.join('+')}`;
      assert.equal(g.zonaArriba + g.banda * porDia.length + g.franja * n + g.zonaAbajo, height, caso);
      assert.equal(g.dias[0].y, g.zonaArriba, caso);
      g.dias.forEach((d, i) => {
        assert.equal(d.primera, d.y + g.banda, caso);
        const sigue = g.dias[i + 1]?.y ?? height - g.zonaAbajo;
        assert.equal(d.primera + d.partidos * g.franja, sigue, caso);
      });
      assert.ok(g.franja >= g.banda, `${caso}: la banda de un día (${g.banda}) es más alta que un partido (${g.franja})`);
      assert.ok(g.franja >= 20, `${caso}: franja de ${g.franja}`);
    }
  }
});

test('una jornada sin partidos no truena', () => {
  const g = geometriaDeJornada('post', 1350, []);
  assert.deepEqual(g.dias, []);
  assert.ok(Number.isFinite(g.zonaArriba) && Number.isFinite(g.zonaAbajo));
});

test('en la temporada, end zones, portada y renglones llenan la imagen', () => {
  for (const formato of ['post', 'story']) {
    const { height } = FORMATS[formato];
    for (let n = 0; n <= 30; n += 1) {
      const g = geometriaDeTemporada(formato, height, n);
      const caso = `${formato} ${n}`;
      assert.equal(g.zonaArriba + g.portada + g.renglon * g.franjas + g.zonaAbajo, height, caso);
      assert.equal(g.primera, g.zonaArriba + g.portada, caso);
      assert.equal(g.franjas, Math.max(1, n), caso);
    }
  }
});

test('un nombre y su sede caben en su renglón, con el acento de arriba y la coma de abajo', () => {
  for (let alto = 48; alto <= 160; alto += 1) {
    const altoNombre = alto * 0.42 * 0.86;
    const altoChica = alto * 0.26 * 0.81;
    const hueco = alto * 0.12;
    for (const acento of [0, alto * 0.42 * 0.25]) {
      const { altoChico, arriba } = centrarEnRenglon(alto, { altoNombre, acento, hueco, altoChica });
      for (const chico of [altoChica, altoChico]) {
        const y = arriba(altoNombre + hueco + chico);
        assert.ok(y - acento >= 0, `alto ${alto}: el acento se sale por arriba`);
        // La línea de yarda ocupa los dos últimos píxeles, y una coma baja 0.18.
        assert.ok(y + altoNombre + hueco + chico + altoChica * 0.18 <= alto - 2, `alto ${alto}: la sede pisa la línea`);
      }
    }
  }
});
