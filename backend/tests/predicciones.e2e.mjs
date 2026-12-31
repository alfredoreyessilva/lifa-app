// Recorrido de los AVISOS DE TUS PREDICCIONES en "Mis notificaciones" —
// README, "Los avisos de tus predicciones" y "Cuándo terminó un partido".
//
// Por qué una suite y no bastan las unitarias: los avisos se calculan al leer
// y no dejan rastro en la base, así que lo único que puede fallar en silencio
// es el viaje completo — que la hora de "terminó" salga de los eventos que de
// verdad guarda manage/matches.js, que los puntos sean los de utils/scoring.js y que
// el ranking del aviso sea el mismo número que la pestaña Ranking. Hasta aquí
// las predicciones, lo único con uso real (el concurso de ONEFA), no tenían
// ninguna prueba de punta a punta.
//
// Se crea sus propios datos y se puede correr varias veces. Instrucciones en
// tests/README.md (backend en :4100 con la DATABASE_URL de una rama de Neon).
//
// La sección 10 corre scripts/mandar-mensaje.mjs de verdad, contra la misma
// base: un mensaje de CFBAMX a una persona también llega a esta bandeja.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const API = 'http://localhost:4100/api';
const stamp = Date.now();
// La fecha de los partidos que se votan: siempre por venir, una semana después
// de hoy, que cabe en los 30 días de la lista donde una tienda pone un premio.
// Hasta el 2026-12-06 era una fecha fija ('2026-12-05T18:00'), y ese día la
// suite dejó de poder votar: "Ya no se puede votar, el partido ya empezó".
const EN_UNA_SEMANA = `${new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)}T18:00`;
let pass = 0, fail = 0;
const ok = (c, l, e = '') => { if (c) { console.log(`  OK    ${l}`); pass++; } else { console.log(`  FALLA ${l} ${e}`); fail++; } };

async function call(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 429) {
    console.log('\n  !! ' + path + ' recibió 429: limitador de peticiones. Reinicia el backend y repite.\n');
    process.exit(2);
  }
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

const alta = async (quien) => (await call('/auth/register', {
  method: 'POST',
  body: { name: `${quien} ${stamp}`, email: `${quien.toLowerCase()}${stamp}@example.com`, password: 'prueba123' },
})).data.token;

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: true } });
const idDe = async (quien) => (await pool.query(
  'SELECT id FROM users WHERE email=$1', [`${quien.toLowerCase()}${stamp}@example.com`]
)).rows[0]?.id;

// Mover un partido en el tiempo, con la hora de la BASE: el reloj de esta
// máquina puede ir atrasado contra Neon, y los avisos se calculan con NOW().
const moverA = (matchId, intervalo) => pool.query(
  `UPDATE matches SET match_date = to_char((NOW() + $2::interval) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
   WHERE id = $1`, [matchId, intervalo]);

// Los avisos del guardado se registran después de responder; se espera a que
// aparezca la fila.
async function esperarEvento(matchId, tipo) {
  for (let i = 0; i < 20; i++) {
    const { rows } = await pool.query('SELECT id FROM match_events WHERE match_id=$1 AND type=$2', [matchId, tipo]);
    if (rows.length > 0) return rows.length;
    await new Promise((r) => setTimeout(r, 150));
  }
  return 0;
}

const bandeja = async (token) => (await call('/notifications/mine', { token })).data.items || [];
const deTipo = (items, tipo) => items.filter((i) => i.type === tipo);

console.log('\n=== 1. Un calendario con dos jornadas, y tres aficionados que votan ===');
const LIGA = await alta('LigaPred');
const lg = await call('/leagues', { method: 'POST', token: LIGA, body: { name: `Liga Pred ${stamp}`, state: 'CIUDAD DE MEXICO' } });
const LEAGUE = lg.data.league?.id ?? lg.data.id;
const ct = await call(`/leagues/${LEAGUE}/categories`, { method: 'POST', token: LIGA, body: { name: `Pred ${stamp}` } });
const CAT = ct.data.category?.id ?? ct.data.id;
const br = await call(`/manage/categories/${CAT}/branches`, { method: 'POST', token: LIGA, body: { name: 'Varonil' } });
const BRANCH = br.data.branch?.id ?? br.data.id;
ok(!!LEAGUE && !!CAT && !!BRANCH, 'liga, categoría (sin auto-status) y rama', JSON.stringify({ LEAGUE, CAT, BRANCH }));

const crear = async (local, visita, week_label) => {
  const r = await call(`/manage/categories/${CAT}/matches`, {
    method: 'POST', token: LIGA,
    body: { home_team: `${local} ${stamp}`, away_team: `${visita} ${stamp}`, match_date_local: EN_UNA_SEMANA, week_label, branch_id: BRANCH },
  });
  return r.data.match?.id ?? r.data.id;
};
const M1 = await crear('Halcones', 'Tigres', '1');
const M2 = await crear('Aguilas', 'Lobos', '1');
const M3 = await crear('Osos', 'Pumas', '2');
const M4 = await crear('Toros', 'Zorros', '2');
ok([M1, M2, M3, M4].every(Boolean), 'cuatro partidos, dos por jornada', JSON.stringify([M1, M2, M3, M4]));

const F1 = await alta('FanUno');
const F2 = await alta('FanDos');
const F3 = await alta('FanTres');
const [ID1, ID2, ID3] = [await idDe('FanUno'), await idDe('FanDos'), await idDe('FanTres')];

const votar = (token, match_id, pick) => call('/predictions', { method: 'POST', token, body: { match_id, pick } });
// Jornada 1: F1 acierta las dos; F2 y F3, una cada uno.
for (const [token, m, pick] of [
  [F1, M1, 'home'], [F2, M1, 'away'], [F3, M1, 'home'],
  [F1, M2, 'home'], [F2, M2, 'home'], [F3, M2, 'away'],
  // F2 ya votó la jornada 2; F1 no.
  [F2, M3, 'home'], [F2, M4, 'home'],
]) {
  const v = await votar(token, m, pick);
  if (v.status !== 201) ok(false, `votar ${m}`, `=${v.status} ${JSON.stringify(v.data)}`);
}
ok(true, 'ocho votos, antes de que empiece cualquier partido');

// F1 además sigue el partido 1: debe recibir UN solo aviso de él.
const sigue = await call('/notifications/subscribe', { method: 'POST', token: F1, body: { match_id: M1, preferences: { notify_final: true } } });
ok(sigue.status === 201, 'F1 también sigue el partido 1', `=${sigue.status}`);

// Una quiniela entre F1 y F2.
const quiniela = await call('/pools', { method: 'POST', token: F1, body: { name: `Los del trabajo ${stamp}` } });
const CODE = quiniela.data.join_code;
ok((await call(`/pools/${CODE}/join`, { method: 'POST', token: F2 })).status === 200, 'F2 se une a la quiniela de F1');

console.log('\n=== 2. Se juega la jornada 1: el marcador parcial no califica a nadie ===');
await moverA(M1, '-5 hours');
await moverA(M2, '-4 hours');
const parcial = await call(`/manage/matches/${M1}`, { method: 'PUT', token: LIGA, body: { home_score: 7, away_score: 0 } });
ok(parcial.status === 200, 'la liga sube el 7–0 del primer cuarto', `=${parcial.status}`);
ok((await esperarEvento(M1, 'final_score')) === 1, 'queda la hora del marcador (final_score), como siempre');
let deF1 = await bandeja(F1);
ok(deTipo(deF1, 'prediction_result').length === 0, 'pero no llega ningún "acertaste"', JSON.stringify(deTipo(deF1, 'prediction_result')));
ok(!deF1.some((i) => i.type === 'final_score' && i.match?.id === M1), 'ni "marcador final" a quien lo sigue');

console.log('\n=== 3. Termina la jornada 1 ===');
await call(`/manage/matches/${M1}`, { method: 'PUT', token: LIGA, body: { home_score: 21, away_score: 14 } });
await call(`/manage/matches/${M2}`, { method: 'PUT', token: LIGA, body: { home_score: 10, away_score: 3 } });
for (const m of [M1, M2]) {
  const fin = await call(`/manage/matches/${m}/status`, { method: 'PATCH', token: LIGA, body: { status: 'finished' } });
  if (fin.status !== 200) ok(false, `finalizar ${m}`, `=${fin.status}`);
}
ok((await esperarEvento(M1, 'finished')) === 1 && (await esperarEvento(M2, 'finished')) === 1,
  'finalizar deja la hora en que terminó cada partido');

deF1 = await bandeja(F1);
const resultados = deTipo(deF1, 'prediction_result');
const delM1 = resultados.find((i) => i.match?.id === M1);
ok(resultados.length === 2 && delM1?.data?.correct === true && delM1?.data?.points === 1,
  'F1 recibe el resultado de sus dos predicciones: acertó', JSON.stringify(resultados.map((i) => i.data)));
ok(delM1?.match?.home_score === 21 && delM1?.is_new === true && delM1?.origin === 'prediction',
  'con el marcador final (no el parcial) y como nuevo', JSON.stringify(delM1).slice(0, 200));
ok(delM1?.data?.votes === 3 && delM1?.data?.same_pct === 67, 'y cuánta gente votó como él', JSON.stringify(delM1?.data));
ok(!deF1.some((i) => i.type === 'final_score' && i.match?.id === M1),
  'sigue el partido Y lo predijo: llega un solo aviso, el de su predicción');

const cierreDe = async (token) => deTipo(await bandeja(token), 'prediction_round')[0];
const c1 = await cierreDe(F1);
ok(c1?.data?.position === 1 && c1?.data?.participants === 3 && c1?.data?.milestone === 'first',
  'F1 cierra la jornada 1 en el 1.º de 3, con su hito', JSON.stringify(c1?.data));
ok(c1?.data?.correct === 2 && c1?.data?.graded === 2 && c1?.data?.points === 2, 'y su jornada: 2 de 2, +2', JSON.stringify(c1?.data));
ok(c1?.url === `/categorias/${CAT}/calendario?tab=ranking`, 'con link al ranking de su calendario', c1?.url);
const q1 = c1?.data?.pools?.[0];
ok(c1?.data?.pools?.length === 1 && q1.position === 1 && q1.members === 2,
  'y su lugar en la quiniela: 1.º de 2', JSON.stringify(c1?.data?.pools));

const c2 = await cierreDe(F2);
const c3 = await cierreDe(F3);
ok(c2?.data?.position === 2 && c3?.data?.position === 3,
  'F2 2.º (mismos aciertos que F3, pero más predicciones) y F3 3.º', JSON.stringify([c2?.data?.position, c3?.data?.position]));

const ranking = await call(`/predictions/ranking?matchIds=${[M1, M2, M3, M4].join(',')}`);
const lugarPublico = (id) => ranking.data.find((r) => r.userId === id)?.position;
ok(lugarPublico(ID1) === 1 && lugarPublico(ID2) === 2 && lugarPublico(ID3) === 3,
  'la pestaña Ranking dice exactamente los mismos lugares', JSON.stringify(ranking.data.map((r) => [r.userId, r.position])));

console.log('\n=== 4. Te falta votar ===');
await moverA(M3, '20 hours');
await moverA(M4, '26 hours');
let recordatorio = deTipo(await bandeja(F1), 'prediction_reminder')[0];
ok(recordatorio?.data?.missing === 2 && recordatorio?.match?.id === M3,
  'a 20 horas de la jornada 2, a F1 le faltan dos', JSON.stringify(recordatorio?.data));
ok(recordatorio?.url === `/categorias/${CAT}/calendario?view=jornada&sel=2`, 'con link a esa jornada', recordatorio?.url);
ok(deTipo(await bandeja(F2), 'prediction_reminder').length === 0, 'F2 ya votó todo: no le llega');
await votar(F1, M3, 'away');
recordatorio = deTipo(await bandeja(F1), 'prediction_reminder')[0];
ok(recordatorio?.data?.missing === 1, 'F1 vota uno: ahora le falta uno', JSON.stringify(recordatorio?.data));
await votar(F1, M4, 'away');
ok(deTipo(await bandeja(F1), 'prediction_reminder').length === 0, 'vota el otro: el recordatorio se quita solo');

console.log('\n=== 5. El balón ===');
const nuevas = async (token) => (await call('/notifications/mine/unread', { token })).data.unread;
ok((await nuevas(F1)) >= 3, 'el balón de F1 cuenta sus dos resultados y el cierre', `=${await nuevas(F1)}`);
await call('/notifications/mine/seen', { method: 'POST', token: F1 });
ok((await nuevas(F1)) === 0, 'y se pone en cero al abrir la bandeja', `=${await nuevas(F1)}`);
ok((await nuevas(F3)) >= 2, 'solo para F1: lo visto es de cada persona', `=${await nuevas(F3)}`);

console.log('\n=== 6. Un aviso que nace con hora del pasado también prende el balón ===');
// README, "Lo nuevo y el numerito del balón". Una jornada detenida por un
// partido jugado y sin marcador se destraba al posponerlo, y cierra con la
// hora de su último partido calificado: ANTES de que F1 abriera su bandeja.
// Con la marca sola, el balón lo daba por visto (el top 10 de ONEFA del
// 2026-09-28 se perdió igual, al desplegar los avisos de predicciones).
await moverA(M3, '-5 hours');
await moverA(M4, '-4 hours');
await call(`/manage/matches/${M3}`, { method: 'PUT', token: LIGA, body: { home_score: 3, away_score: 0 } });
const finM3 = await call(`/manage/matches/${M3}/status`, { method: 'PATCH', token: LIGA, body: { status: 'finished' } });
ok(finM3.status === 200 && (await esperarEvento(M3, 'finished')) === 1,
  'termina el partido 3; el 4 ya se jugó y no tiene marcador');
ok(!deTipo(await bandeja(F1), 'prediction_round').some((i) => i.data?.jornada?.week_label === '2'),
  'la jornada 2 no cierra: la detiene el partido 4');
const vista = await call('/notifications/mine/seen', { method: 'POST', token: F1 });
ok((await nuevas(F1)) === 0, 'F1 abre su bandeja: el balón en cero', `=${await nuevas(F1)}`);

await moverA(M4, '3 days');
const cierre2 = deTipo(await bandeja(F1), 'prediction_round').find((i) => i.data?.jornada?.week_label === '2');
ok(!!cierre2 && new Date(cierre2.at) < new Date(vista.data.seen_at),
  'la liga pospone el 4: la jornada 2 cierra con una hora anterior a la marca de F1',
  JSON.stringify({ at: cierre2?.at, seen_at: vista.data.seen_at }));
ok(cierre2?.is_new === true, 'y la bandeja lo pinta como nuevo', JSON.stringify(cierre2).slice(0, 200));
ok((await nuevas(F1)) === 1, 'el balón lo cuenta, y solo a él: el resultado del 3 ya estaba', `=${await nuevas(F1)}`);
await call('/notifications/mine/seen', { method: 'POST', token: F1 });
ok((await nuevas(F1)) === 0, 'al abrir la bandeja otra vez, vuelve a cero', `=${await nuevas(F1)}`);

console.log('\n=== 7. Un partido con fecha por definir ===');
// README, "Partidos con fecha por definir". Sin fecha es match_date en NULL;
// se puede votar mientras siga programado, y cierra al marcarlo En vivo.
const crearSinFecha = (body) => call(`/manage/categories/${CAT}/matches`, {
  method: 'POST', token: LIGA,
  body: { home_team: `Cuervos ${stamp}`, away_team: `Linces ${stamp}`, branch_id: BRANCH, ...body },
});
const sinFecha = await crearSinFecha({ match_date_local: null, week_label: '3' });
const M5 = sinFecha.data.id;
ok(sinFecha.status === 201 && sinFecha.data.match_date === null, 'la liga crea un partido con fecha por definir', `=${sinFecha.status} ${JSON.stringify(sinFecha.data).slice(0, 120)}`);
ok((await crearSinFecha({ match_date_local: '' })).status === 400, 'una fecha vacía sigue siendo error (no es "por definir")');
ok((await crearSinFecha({})).status === 400, 'y también no mandar la fecha');

const detalle5 = (await call(`/leagues/matches/${M5}`)).data;
ok(detalle5.match_date === null && detalle5.prev_match_id === M4 && detalle5.next_match_id === null,
  'en las flechas va al final: su jornada no tiene ningún partido con fecha', JSON.stringify({ prev: detalle5.prev_match_id, next: detalle5.next_match_id }));
// Uno de la jornada 1 sin fecha va detrás del último de la jornada 1 que sí la tiene.
const M6 = (await crearSinFecha({ match_date_local: null, week_label: '1' })).data.id;
const detalle6 = (await call(`/leagues/matches/${M6}`)).data;
ok(detalle6.prev_match_id === M2 && detalle6.next_match_id === M4,
  'otro de la jornada 1 sin fecha va justo después del último de la jornada 1', JSON.stringify({ prev: detalle6.prev_match_id, next: detalle6.next_match_id }));

ok((await votar(F1, M5, 'home')).status === 201, 'sin fecha se puede votar');
ok((await call('/notifications/mine', { token: F1 })).status === 200, 'y la bandeja de quien lo votó sigue respondiendo');

// Una fecha por venir: de un partido que ya se jugó no se avisa. Era fija
// (el 12 de diciembre de 2026) y al día siguiente esta sección empezó a fallar.
const conFecha = await call(`/manage/matches/${M5}`, { method: 'PUT', token: LIGA, body: { match_date_local: EN_UNA_SEMANA } });
const enUTC = new Date(Date.parse(`${EN_UNA_SEMANA}Z`) + 6 * 36e5).toISOString(); // 18:00 del Centro
ok(conFecha.status === 200 && conFecha.data.match_date === enUTC, 'al editar se le pone fecha', JSON.stringify([conFecha.data.match_date, enUTC]));
const otraVez = await call(`/manage/matches/${M5}`, { method: 'PUT', token: LIGA, body: { match_date_local: null } });
ok(otraVez.status === 200 && otraVez.data.match_date === null, 'y se le puede volver a quitar', JSON.stringify(otraVez.data.match_date));
// Los dos avisos se escriben después de responder: se espera a que estén los dos.
let cambios = 0;
for (let i = 0; i < 20 && cambios < 2; i++) {
  cambios = (await pool.query(`SELECT COUNT(*)::int AS n FROM match_events WHERE match_id=$1 AND type='schedule_change'`, [M5])).rows[0].n;
  if (cambios < 2) await new Promise((r) => setTimeout(r, 150));
}
ok(cambios === 2, 'ponerle y quitarle la fecha deja un aviso de cambio de programación cada uno', `=${cambios}`);
const sinTocar = await call(`/manage/matches/${M5}`, { method: 'PUT', token: LIGA, body: { home_score: 0, away_score: 0 } });
ok(sinTocar.status === 200 && sinTocar.data.match_date === null, 'una edición que no manda la fecha no se la inventa', JSON.stringify(sinTocar.data.match_date));
const soloZona = await call(`/manage/matches/${M5}`, { method: 'PUT', token: LIGA, body: { timezone: 'America/Tijuana' } });
ok(soloZona.status === 200 && soloZona.data.match_date === null && soloZona.data.timezone === 'America/Tijuana',
  'cambiar solo la zona tampoco', JSON.stringify([soloZona.status, soloZona.data.match_date, soloZona.data.timezone]));

const enVivo = await call(`/manage/matches/${M5}/status`, { method: 'PATCH', token: LIGA, body: { status: 'live' } });
const tarde = await votar(F2, M5, 'away');
ok(enVivo.status === 200 && tarde.status === 400, 'en cuanto lo marcan En vivo, ya no se vota aunque no tenga fecha', `=${tarde.status} ${JSON.stringify(tarde.data)}`);

console.log('\n=== 8. Un acierto en fase final vale doble, y la fila lo dice ===');
// README, "La fila dice aciertos": la fracción son aciertos, no puntos, y el
// conteo de fase final tiene que salir igual en el ranking público y en la
// quiniela, porque los dos pintan la misma fila.
const M7 = await crear('Jaguares', 'Coyotes', 'PLAYOFF');
ok((await votar(F1, M7, 'home')).status === 201 && (await votar(F2, M7, 'away')).status === 201,
  'F1 y F2 votan un partido de playoff, cada uno por un lado');
await moverA(M7, '-5 hours');
await call(`/manage/matches/${M7}`, { method: 'PUT', token: LIGA, body: { home_score: 28, away_score: 7 } });
const finM7 = await call(`/manage/matches/${M7}/status`, { method: 'PATCH', token: LIGA, body: { status: 'finished' } });
ok(finM7.status === 200, 'termina el playoff: gana el local', `=${finM7.status}`);

const conPlayoff = [M1, M2, M3, M4, M7];
const publico = (await call(`/predictions/ranking?matchIds=${conPlayoff.join(',')}`)).data;
const filaDe = (filas, id) => filas.find((r) => r.userId === id);
const pub1 = filaDe(publico, ID1);
const pub2 = filaDe(publico, ID2);
ok(pub1?.correct === 3 && pub1?.graded === 4 && pub1?.points === 4 && pub1?.correctFinalPhase === 1,
  'F1 acertó el playoff: 3 de 4 aciertos, 4 puntos, 1 en fase final', JSON.stringify(pub1));
ok(pub2?.correct === 2 && pub2?.graded === 4 && pub2?.points === 2 && pub2?.correctFinalPhase === 0,
  'F2 lo falló: sus puntos siguen siendo sus aciertos, y 0 en fase final', JSON.stringify(pub2));
ok(publico.every((r) => r.points === r.correct + r.correctFinalPhase),
  'en todas las filas, los puntos son los aciertos más los de fase final', JSON.stringify(publico.map((r) => [r.points, r.correct, r.correctFinalPhase])));

const enQuiniela = (await call(`/pools/${CODE}/ranking?matchIds=${conPlayoff.join(',')}`, { token: F1 })).data.ranking;
const qui1 = filaDe(enQuiniela, ID1);
const qui2 = filaDe(enQuiniela, ID2);
ok(qui1?.correctFinalPhase === 1 && qui1?.points === pub1.points && qui1?.correct === pub1.correct,
  'la quiniela dice lo mismo de F1', JSON.stringify(qui1));
ok(qui2?.correctFinalPhase === 0 && qui2?.points === pub2.points && qui2?.correct === pub2.correct,
  'y lo mismo de F2', JSON.stringify(qui2));
const sinPartidos = (await call(`/pools/${CODE}/ranking`, { token: F1 })).data.ranking;
ok(sinPartidos.length === 2 && sinPartidos.every((r) => r.correctFinalPhase === 0),
  'una quiniela sin partidos todavía manda el conteo en 0, no vacío', JSON.stringify(sinPartidos));

console.log('\n=== 9. Partidos nuevos para predecir ===');
// README, "Partidos nuevos para predecir". En un calendario aparte, la rama
// Femenil, para contar solo lo de esta sección: en la Varonil, F3 ya tiene
// partidos nuevos de las secciones 7 y 8 (el de la jornada 1 sin fecha).
const br2 = await call(`/manage/categories/${CAT}/branches`, { method: 'POST', token: LIGA, body: { name: 'Femenil' } });
const BRANCH2 = br2.data.branch?.id ?? br2.data.id;
const crearEn2 = async (local, visita, week_label, match_date_local = EN_UNA_SEMANA) => {
  const r = await call(`/manage/categories/${CAT}/matches`, {
    method: 'POST', token: LIGA,
    body: { home_team: `${local} ${stamp}`, away_team: `${visita} ${stamp}`, match_date_local, week_label, branch_id: BRANCH2 },
  });
  return r.data.match?.id ?? r.data.id;
};
const nuevosDe = async (token) => deTipo(await bandeja(token), 'prediction_new_matches')
  .filter((i) => i.key.startsWith(`new-rama-${BRANCH2}-`));

const P1 = await crearEn2('Panteras', 'Leonas', '1');
ok(!!BRANCH2 && !!P1 && (await votar(F3, P1, 'home')).status === 201, 'F3 vota su primer partido en la rama Femenil');
ok((await nuevosDe(F3)).length === 0, 'lo que ya estaba cuando votó no es nuevo');

const P2 = await crearEn2('Gacelas', 'Osas', 'SEMIFINAL');
const P3 = await crearEn2('Cobras', 'Abejas', 'SEMIFINAL', null);
let nuevo = (await nuevosDe(F3))[0];
ok(nuevo?.data?.added === 2 && nuevo?.data?.missing === 2 && nuevo?.match?.id === P2,
  'la liga agrega dos semifinales, una sin fecha: a F3 le llega UN aviso con las dos, empezando por la que tiene fecha',
  JSON.stringify({ data: nuevo?.data, match: nuevo?.match?.id }));
ok(nuevo?.key === `new-rama-${BRANCH2}-${P2}` && nuevo?.is_new === true && nuevo?.origin === 'prediction',
  'nombrado por el primero de la tanda, y como nuevo', JSON.stringify({ key: nuevo?.key, is_new: nuevo?.is_new }));
ok(nuevo?.url === `/categorias/${CAT}/calendario?view=jornada&sel=SEMIFINAL`, 'con link a esa jornada', nuevo?.url);
ok((await nuevosDe(F1)).length === 0, 'F1 nunca votó en la rama Femenil: no le llega');

await call('/notifications/mine/seen', { method: 'POST', token: F3 });
ok((await nuevas(F3)) === 0, 'F3 abre su bandeja: el balón en cero', `=${await nuevas(F3)}`);
const P4 = await crearEn2('Halconas', 'Lobas', '2');
nuevo = (await nuevosDe(F3))[0];
ok(nuevo?.key === `new-rama-${BRANCH2}-${P2}` && nuevo?.data?.added === 3 && nuevo?.data?.missing === 3,
  'la liga agrega otro dentro de las 3 horas: el mismo aviso, ahora con tres', JSON.stringify({ key: nuevo?.key, data: nuevo?.data }));
ok(nuevo?.is_new === true && (await nuevas(F3)) === 1, 'y vuelve a prender el balón', `=${await nuevas(F3)}`);

await votar(F3, P2, 'home');
nuevo = (await nuevosDe(F3))[0];
ok(nuevo?.data?.missing === 2 && nuevo?.data?.added === 3, 'F3 vota uno: le faltan dos', JSON.stringify(nuevo?.data));
await votar(F3, P3, 'away');
await votar(F3, P4, 'home');
ok((await nuevosDe(F3)).length === 0, 'vota los otros dos: el aviso se quita solo');

// Un borrador aparece cuando se publica, no cuando se capturó: el Excel a
// nivel torneo importa borradores y la liga los publica días después. Su hora
// de captura se mueve 40 días atrás —fuera de la ventana de la bandeja y antes
// del primer voto de F3—, así que solo el evento `published` lo puede traer.
const P5 = await crearEn2('Venadas', 'Tigresas', '2');
const aBorrador = await call(`/manage/matches/${P5}`, { method: 'PUT', token: LIGA, body: { is_draft: true } });
ok(aBorrador.status === 200 && aBorrador.data.is_draft === true, 'la liga regresa un partido a borrador', `=${aBorrador.status}`);
await pool.query(`UPDATE matches SET created_at = created_at - INTERVAL '40 days' WHERE id = $1`, [P5]);
ok((await nuevosDe(F3)).length === 0, 'un borrador no es un partido nuevo: nadie lo ve');
const publicar = await call(`/manage/matches/${P5}`, { method: 'PUT', token: LIGA, body: { is_draft: false } });
ok(publicar.status === 200 && (await esperarEvento(P5, 'published')) === 1, '"Publicar" deja la hora en que apareció (published)', `=${publicar.status}`);
nuevo = (await nuevosDe(F3))[0];
ok(nuevo?.match?.id === P5 && nuevo?.data?.missing === 1,
  'y le llega a F3 como partido nuevo, aunque se capturó hace 40 días', JSON.stringify({ match: nuevo?.match?.id, data: nuevo?.data }));
const editar = await call(`/manage/matches/${P5}`, { method: 'PUT', token: LIGA, body: { home_score: null } });
ok(editar.status === 200 && (await pool.query(`SELECT COUNT(*)::int AS n FROM match_events WHERE match_id = $1 AND type = 'published'`, [P5])).rows[0].n === 1,
  'editarlo ya publicado no deja otro evento');

// "Publicar todos" deja el mismo evento, en la misma sentencia que publica.
const trnP = await call(`/leagues/${LEAGUE}/tournaments`, { method: 'POST', token: LIGA, body: { name: `Torneo Pred ${stamp}`, year: 2026 } });
const TRNP = trnP.data.id;
const catP = await call(`/leagues/tournaments/${TRNP}/categories`, { method: 'POST', token: LIGA, body: { name: `Pred Torneo ${stamp}` } });
const CATP = catP.data.id;
const brP = await call(`/manage/categories/${CATP}/branches`, { method: 'POST', token: LIGA, body: { name: 'Varonil' } });
const BRP = brP.data.branch?.id ?? brP.data.id;
const mP = await call(`/manage/categories/${CATP}/matches`, {
  method: 'POST', token: LIGA,
  body: { home_team: `Rayos ${stamp}`, away_team: `Truenos ${stamp}`, match_date_local: EN_UNA_SEMANA, week_label: '1', branch_id: BRP },
});
const MP = mP.data.match?.id ?? mP.data.id;
const borradorP = await call(`/manage/matches/${MP}`, { method: 'PUT', token: LIGA, body: { is_draft: true } });
ok(!!TRNP && !!CATP && !!BRP && !!MP && borradorP.data.is_draft === true, 'un torneo con un borrador', JSON.stringify({ TRNP, CATP, BRP, MP }));
const todos = await call(`/manage/tournaments/${TRNP}/publish-drafts`, { method: 'PATCH', token: LIGA });
ok(todos.status === 200 && todos.data.published === 1 && todos.data.skipped === 0,
  '"Publicar todos" lo publica y lo cuenta como antes', JSON.stringify(todos.data));
const filaP = (await pool.query(
  `SELECT m.is_draft, (SELECT COUNT(*)::int FROM match_events e WHERE e.match_id = m.id AND e.type = 'published') AS eventos
   FROM matches m WHERE m.id = $1`, [MP])).rows[0];
ok(filaP?.is_draft === false && filaP?.eventos === 1, 'y deja su evento published', JSON.stringify(filaP));
const otraVezTodos = await call(`/manage/tournaments/${TRNP}/publish-drafts`, { method: 'PATCH', token: LIGA });
ok(otraVezTodos.status === 200 && otraVezTodos.data.published === 0, 'sin borradores no publica nada ni deja eventos', JSON.stringify(otraVezTodos.data));

console.log('\n=== 10. Un mensaje de CFBAMX a una persona ===');
// README, "Un mensaje de CFBAMX a una persona". No lo manda la app sino
// scripts/mandar-mensaje.mjs, y aquí se corre el script de verdad, contra la
// misma base que el backend. Va en esta suite porque es la bandeja del
// aficionado: le llega a quien predice, que no administra nada.
const SCRIPT = fileURLToPath(new URL('../scripts/mandar-mensaje.mjs', import.meta.url));
const BACKEND = fileURLToPath(new URL('..', import.meta.url));
const archivos = [];
const mensajeJson = (cambios = {}) => {
  const ruta = path.join(os.tmpdir(), `mensaje-e2e-${stamp}-${archivos.length}.json`);
  fs.writeFileSync(ruta, JSON.stringify({
    clave: `prueba-${stamp}`,
    icono: '🏆',
    titulo: '¡Felicidades! Ganaste el ranking',
    cuerpo: 'Te llevas el premio.\n\nEscríbenos por WhatsApp.',
    boton: { texto: 'Escribir por WhatsApp →', url: 'https://wa.me/5215512345678?text=Hola' },
    ...cambios,
  }));
  archivos.push(ruta);
  return ruta;
};
const mandar = (ruta, ...flags) => spawnSync(process.execPath, [SCRIPT, ruta, ...flags], {
  cwd: BACKEND, env: process.env, encoding: 'utf8',
});
const filasDe = async (id) => (await pool.query(
  `SELECT id, title, created_at FROM notifications WHERE recipient_type = 'user' AND recipient_id = $1 ORDER BY id`, [id]
)).rows;
const mensajesEn = async (token) => deTipo(await bandeja(token), 'platform_message');

// Una cuenta de admin, para el catálogo y para borrar una cuenta: la de la
// liga de la suite, que al final regresa a su rol.
const ID_LIGA = await idDe('LigaPred');
const rolDeLaLiga = (await pool.query('SELECT role FROM users WHERE id = $1', [ID_LIGA])).rows[0]?.role;
await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [ID_LIGA]);
const ADMIN = (await call('/auth/login', {
  method: 'POST', body: { email: `ligapred${stamp}@example.com`, password: 'prueba123' },
})).data.token;
ok(!!ADMIN, 'una cuenta de admin de la plataforma, solo en esta rama');

const MSJ = mensajeJson();
let corrida = mandar(MSJ, '--para', String(ID1));
ok(corrida.status === 0 && /SIMULACIÓN/.test(corrida.stdout) && (await filasDe(ID1)).length === 0,
  'sin --apply el script simula y no escribe nada', `${corrida.status} ${corrida.stderr}`);

await call('/notifications/mine/seen', { method: 'POST', token: F1 });
ok((await nuevas(F1)) === 0, 'F1 abre su bandeja: el balón en cero', `=${await nuevas(F1)}`);

corrida = mandar(MSJ, '--para', String(ID1), '--apply');
ok(corrida.status === 0 && (await filasDe(ID1)).length === 1, 'con --apply se lo manda a F1', `${corrida.status} ${corrida.stderr}`);
let mensaje = (await mensajesEn(F1))[0];
ok(mensaje?.origin === 'platform' && mensaje?.title === '¡Felicidades! Ganaste el ranking'
  && mensaje?.body === 'Te llevas el premio.\n\nEscríbenos por WhatsApp.',
  'le llega a su bandeja, de CFBAMX y con su texto', JSON.stringify(mensaje));
ok(mensaje?.icon === '🏆' && mensaje?.url === 'https://wa.me/5215512345678?text=Hola' && mensaje?.cta === 'Escribir por WhatsApp →',
  'con su ícono y su botón de WhatsApp', JSON.stringify(mensaje));
ok(mensaje?.is_new === true && (await nuevas(F1)) === 1, 'como nuevo, y prende el balón', `=${await nuevas(F1)}`);
ok((await mensajesEn(F2)).length === 0 && (await mensajesEn(LIGA)).length === 0 && (await mensajesEn(ADMIN)).length === 0,
  'a nadie más le llega: ni a otro aficionado, ni a una liga, ni al admin');

const catalogo = await call('/admin/notifications', { token: ADMIN });
const enCatalogo = catalogo.data.avisos?.find((a) => a.tipo === 'platform_message');
ok(enCatalogo?.envios?.ultimos_30 >= 1 && !catalogo.data.desconocidos?.some((d) => d.tipo === 'platform_message'),
  'Panel Admin → Notificaciones lo conoce y lo cuenta', JSON.stringify(enCatalogo?.envios));

await call('/notifications/mine/seen', { method: 'POST', token: F1 });
const antes = (await filasDe(ID1))[0];
corrida = mandar(mensajeJson({ titulo: '¡Felicidades! Eres la campeona' }), '--para', String(ID1), '--apply');
const despues = await filasDe(ID1);
ok(corrida.status === 0 && despues.length === 1 && despues[0].id === antes.id && despues[0].title === '¡Felicidades! Eres la campeona',
  'la misma clave corrige el texto: el mismo aviso, no otro', JSON.stringify(despues));
ok(despues[0].created_at.getTime() === antes.created_at.getTime() && (await nuevas(F1)) === 0,
  'con su fecha de antes: no vuelve a salir como nuevo', `=${await nuevas(F1)}`);

for (const [cambios, flags, que] of [
  [{ boton: { texto: 'Abrir', url: 'javascript:alert(1)' } }, ['--para', String(ID1), '--apply'], 'un botón con javascript:'],
  [{ usuario: ID1 }, ['--para', String(ID1), '--apply'], 'la cuenta dentro del .json'],
  [{}, ['--para', '999999999', '--apply'], 'una cuenta que no existe'],
]) {
  const fallo = mandar(mensajeJson({ clave: `otra-${stamp}`, ...cambios }), ...flags);
  ok(fallo.status === 1, `no manda nada con ${que}`, `${fallo.status} ${fallo.stdout}`);
}
ok((await filasDe(ID1)).length === 1, 'y ninguno de esos tres escribió nada');

corrida = mandar(MSJ, '--para', String(ID1), '--quitar');
ok(corrida.status === 0 && (await filasDe(ID1)).length === 1, '--quitar sin --apply solo simula', `${corrida.status} ${corrida.stderr}`);
corrida = mandar(MSJ, '--para', String(ID1), '--quitar', '--apply');
ok(corrida.status === 0 && (await filasDe(ID1)).length === 0 && (await mensajesEn(F1)).length === 0,
  'con --apply lo quita, y sale de su bandeja', `${corrida.status} ${corrida.stderr}`);

// Borrar una cuenta se lleva sus mensajes: `recipient_id` no tiene llave
// foránea, y sin esto se quedarían huérfanos con datos personales.
corrida = mandar(MSJ, '--para', String(ID3), '--apply');
ok(corrida.status === 0 && (await filasDe(ID3)).length === 1, 'el mismo mensaje a F3', `${corrida.status} ${corrida.stderr}`);
const borrada = await call(`/admin/users/${ID3}`, { method: 'DELETE', token: ADMIN });
ok(borrada.status === 200 && (await filasDe(ID3)).length === 0, 'borrar la cuenta de F3 se lleva su mensaje',
  `=${borrada.status} ${JSON.stringify(borrada.data)}`);

await pool.query('UPDATE users SET role = $2 WHERE id = $1', [ID_LIGA, rolDeLaLiga ?? 'user']);
for (const ruta of archivos) fs.rmSync(ruta, { force: true });

console.log(`\n========  ${pass} ok, ${fail} fallas  ========`);
await pool.end();
process.exit(fail ? 1 : 0);
