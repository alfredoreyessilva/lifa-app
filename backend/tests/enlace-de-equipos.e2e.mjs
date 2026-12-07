// Recorrido de UN PARTIDO Y SUS EQUIPOS — README, "Un partido y sus equipos".
//
// Un partido guarda a sus equipos dos veces: el nombre en texto y el id. El
// id es lo que cuenta en la tabla de posiciones, la conferencia, los logos,
// el roster y el pase de lista, y hay siete momentos en que se llena: crear y
// editar un partido, el Excel de una categoría y el del torneo, "Publicar
// todos", y dar de alta, invitar o inscribir un equipo. Dos de esos caminos
// no lo llenaban (PD-34 y PD-50) y nadie lo notó hasta que ONEFA 2025 entró
// con un equipo que todavía no existía.
//
// Las secciones 10 y 11 son los links del partido (README, "Cómo verlo: los
// links de la liga y los de cada equipo"): los de la liga se guardan en el
// partido y los de cada equipo se leen de su ficha, con el mismo equipo que
// esta suite enlaza, y ninguno pisa al otro.
//
// Por qué una suite y no bastan las unitarias: todo el enlace es SQL —una
// subconsulta que se pega dentro de otras sentencias— y lo único que puede
// fallar en silencio es el viaje completo: el Excel subido de verdad, la
// sentencia de "Publicar todos" con su evento, y que crear un equipo siga
// contestando 201 después de enlazar.
//
// Se crea sus propios datos y se puede correr varias veces. Da de alta UNA
// cuenta. Instrucciones en tests/README.md (backend en :4100 con la
// DATABASE_URL de una rama de Neon).
import * as XLSX from 'xlsx';
import pg from 'pg';

const API = 'http://localhost:4100/api';
const stamp = Date.now();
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

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: true } });
const partido = async (id) => (await pool.query(
  'SELECT id, home_team, away_team, home_team_id, away_team_id, is_draft FROM matches WHERE id = $1', [id]
)).rows[0];
const lados = (m) => JSON.stringify(m && { local: [m.home_team, m.home_team_id], visita: [m.away_team, m.away_team_id] });

// Un Excel de verdad, armado con la misma librería que lo lee el backend.
async function subirExcel(token, ruta, filas, campos = {}) {
  const hoja = XLSX.utils.json_to_sheet(filas);
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, 'Partidos');
  const bytes = XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) form.append(k, String(v));
  form.append('file', new Blob([bytes]), 'calendario.xlsx');
  const res = await fetch(`${API}${ruta}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

// Los nombres van con el sello de la corrida para que dos corridas no se
// encuentren entre sí. La app guarda el nombre de un equipo en MAYÚSCULAS.
const N = (base) => `${base} ${stamp}`;
const AGUILAS = N('Aguilas'), BORREGOS = N('Borregos'), XOLOS = N('Xolos');
const YAQUIS = N('Yaquis'), ZORROS = N('Zorros'), FANTASMA = N('Fantasma'), ESPECTRO = N('Espectro');

console.log('\n=== 0. Dos ligas, tres torneos, y los equipos que ya existen ===');
const LIGA = (await call('/auth/register', {
  method: 'POST',
  body: { name: `LigaEnlace ${stamp}`, email: `ligaenlace${stamp}@example.com`, password: 'prueba123' },
})).data.token;
ok(!!LIGA, 'una cuenta de liga (la única alta de la suite)');

async function liga(nombre) {
  const r = await call('/leagues', { method: 'POST', token: LIGA, body: { name: `${nombre} ${stamp}`, state: 'CIUDAD DE MEXICO' } });
  return r.data.league?.id ?? r.data.id;
}
async function torneo(leagueId, nombre) {
  return (await call(`/leagues/${leagueId}/tournaments`, { method: 'POST', token: LIGA, body: { name: `${nombre} ${stamp}`, year: 2026 } })).data.id;
}
async function categoria(tournamentId, nombre) {
  return (await call(`/leagues/tournaments/${tournamentId}/categories`, { method: 'POST', token: LIGA, body: { name: `${nombre} ${stamp}` } })).data.id;
}
async function rama(categoryId) {
  const r = await call(`/manage/categories/${categoryId}/branches`, { method: 'POST', token: LIGA, body: { name: 'Varonil' } });
  return r.data.branch?.id ?? r.data.id;
}
async function equipo(leagueId, nombre) {
  const r = await call(`/manage/leagues/${leagueId}/teams`, { method: 'POST', token: LIGA, body: { name: nombre } });
  return { status: r.status, ...r.data };
}
async function aMano(categoryId, branchId, local, visita, extra = {}) {
  const r = await call(`/manage/categories/${categoryId}/matches`, {
    method: 'POST', token: LIGA,
    body: { home_team: local, away_team: visita, match_date_local: '2026-12-19T18:00', week_label: '1', branch_id: branchId, ...extra },
  });
  return r.data.match?.id ?? r.data.id;
}

const L1 = await liga('Liga Enlace');
const L2 = await liga('Liga Vecina');
const T1 = await torneo(L1, 'Torneo Uno');
const T2 = await torneo(L1, 'Torneo Dos');
const T3 = await torneo(L2, 'Torneo Vecino');
const C1 = await categoria(T1, 'Mayor');
const C2 = await categoria(T2, 'Mayor Dos');
const C3 = await categoria(T3, 'Mayor Vecina');
const B1 = await rama(C1), B2 = await rama(C2), B3 = await rama(C3);
ok([L1, L2, T1, T2, T3, C1, C2, C3, B1, B2, B3].every(Boolean), 'liga, una vecina, tres torneos con su categoría y su rama',
  JSON.stringify({ L1, L2, T1, T2, T3, C1, C2, C3, B1, B2, B3 }));

const A = await equipo(L1, AGUILAS);
const X = await equipo(L2, XOLOS);   // de la liga vecina: entra a T1 por invitación
const Y = await equipo(L2, YAQUIS);  // de la liga vecina: entra a L1 por su roster
const Z = await equipo(L2, ZORROS);  // de la liga vecina: nunca es elegible en L1
ok([A, X, Y, Z].every((t) => t.status === 201 && t.id), 'Águilas en la liga; Xolos, Yaquis y Zorros en la vecina',
  JSON.stringify([A, X, Y, Z].map((t) => [t.status, t.id, t.name])));

console.log('\n=== 1. El Excel del torneo guarda los ids desde que entra (PD-34) ===');
const fila = (local, visita) => ({
  'Categoría': `Mayor ${stamp}`, Rama: 'Varonil', Fecha: '19/12/2026', Hora: '18:00',
  'Equipo Local': local, 'Equipo Visitante': visita, Jornada: '1',
});
const excel = await subirExcel(LIGA, `/manage/tournaments/${T1}/matches/import`, [
  fila(AGUILAS, BORREGOS),               // Borregos todavía no existe
  fila(BORREGOS.toLowerCase(), AGUILAS), // escrito en minúsculas
  fila(XOLOS, AGUILAS),                  // Xolos existe, pero en otra liga y sin invitación
  fila(FANTASMA, ESPECTRO),              // ninguno va a existir nunca
]);
ok(excel.status === 201 && excel.data.imported === 4 && excel.data.skipped === 0, 'se importan las cuatro filas', JSON.stringify(excel.data));
const avisosDeEquipo = (excel.data.warningRows || []).filter((w) => /no coincide con ningún equipo/.test(w.reason));
ok(avisosDeEquipo.length === 5, 'y avisa de los cinco nombres que no encontró (Borregos ×2, Xolos, Fantasma, Espectro)',
  JSON.stringify(avisosDeEquipo));
const importados = (await pool.query(
  `SELECT m.id FROM matches m JOIN categories c ON c.id = m.category_id WHERE c.tournament_id = $1 ORDER BY m.id`, [T1]
)).rows.map((r) => r.id);
const [E1, E2, E3, E4] = importados;
let e1 = await partido(E1), e2 = await partido(E2), e3 = await partido(E3), e4 = await partido(E4);
ok(importados.length === 4 && [e1, e2, e3, e4].every((m) => m.is_draft === true), 'los cuatro entran como borrador', JSON.stringify(importados));
ok(e1.home_team_id === A.id && e1.away_team_id === null, 'Águilas queda enlazado desde el Excel; Borregos, en texto', lados(e1));
ok(e2.home_team_id === null && e2.away_team_id === A.id, 'también de visitante', lados(e2));
ok(e3.home_team_id === null && e3.away_team_id === A.id, 'Xolos no: no es de la liga ni está invitado', lados(e3));
ok(e4.home_team_id === null && e4.away_team_id === null, 'y los que no existen se quedan en texto', lados(e4));

// Partidos capturados a mano con nombres que todavía no son de la liga: uno
// en el otro torneo de la misma liga, y uno en la liga vecina con el mismo
// nombre que el equipo que se va a crear.
const M_T2 = await aMano(C2, B2, BORREGOS, YAQUIS);
const M_T2X = await aMano(C2, B2, XOLOS, FANTASMA);
const M_L2 = await aMano(C3, B3, BORREGOS, ZORROS);
let mT2 = await partido(M_T2), mL2 = await partido(M_L2);
ok(mT2.home_team_id === null && mT2.away_team_id === null, 'a mano, en el otro torneo: Borregos y Yaquis todavía en texto', lados(mT2));
ok(mL2.home_team_id === null && mL2.away_team_id === Z.id, 'y en la liga vecina, un Borregos que no es el de esta liga', lados(mL2));

console.log('\n=== 2. Crear el equipo en la liga enlaza sus partidos (PD-50) ===');
const B = await equipo(L1, BORREGOS);
ok(B.status === 201 && B.id && B.name === BORREGOS.toUpperCase(), 'crear Borregos en la liga sigue contestando 201 con el equipo', JSON.stringify([B.status, B.id, B.name]));
e1 = await partido(E1); e2 = await partido(E2);
ok(e1.away_team_id === B.id && e1.home_team_id === A.id, 'el borrador del Excel queda enlazado de visitante', lados(e1));
ok(e2.home_team_id === B.id, 'y el que se escribió en minúsculas, de local', lados(e2));
mT2 = await partido(M_T2);
ok(mT2.home_team_id === B.id && mT2.away_team_id === null, 'también en el otro torneo de la liga; Yaquis sigue en texto', lados(mT2));
mL2 = await partido(M_L2);
ok(mL2.home_team_id === null, 'pero no el Borregos de la liga vecina, aunque se llame igual', lados(mL2));

console.log('\n=== 3. Invitarlo a un torneo enlaza ese torneo, y nada más ===');
const inv = await call(`/leagues/tournaments/${T1}/teams`, { method: 'POST', token: LIGA, body: { team_id: X.id } });
ok(inv.status === 201, 'la liga invita a Xolos al torneo uno', `=${inv.status} ${JSON.stringify(inv.data)}`);
e3 = await partido(E3);
ok(e3.home_team_id === X.id, 'su partido del torneo uno queda enlazado', lados(e3));
const mT2X = await partido(M_T2X);
ok(mT2X.home_team_id === null, 'el del torneo dos no: ahí no está invitado', lados(mT2X));

console.log('\n=== 4. Agregar a la liga un equipo que ya existía ===');
const rost = await call(`/leagues/${L1}/roster`, { method: 'POST', token: LIGA, body: { team_id: Y.id } });
ok(rost.status === 201, 'la liga agrega a Yaquis, de la vecina, a su roster', `=${rost.status} ${JSON.stringify(rost.data)}`);
mT2 = await partido(M_T2);
ok(mT2.away_team_id === Y.id && mT2.home_team_id === B.id, 'su partido queda enlazado sin tocar el otro lado', lados(mT2));

console.log('\n=== 5. Inscribirlo en una rama enlaza sus partidos de ese torneo ===');
// Un partido de antes de este cambio, que se quedó sin id con un equipo que
// ya era de la liga: se simula en la base, con el nombre en minúsculas.
const M_VIEJO = await aMano(C1, B1, AGUILAS, ESPECTRO);
await pool.query('UPDATE matches SET home_team_id = NULL, home_team = LOWER(home_team) WHERE id = $1', [M_VIEJO]);
let viejo = await partido(M_VIEJO);
ok(viejo.home_team_id === null && viejo.home_team === AGUILAS.toLowerCase(), 'un partido viejo de Águilas, sin id y en minúsculas', lados(viejo));
const insc = await call(`/manage/branches/${B1}/teams`, { method: 'POST', token: LIGA, body: { team_id: A.id } });
ok(insc.status === 201, 'la liga inscribe a Águilas en la rama', `=${insc.status} ${JSON.stringify(insc.data)}`);
viejo = await partido(M_VIEJO);
ok(viejo.home_team_id === A.id, 'y el partido viejo queda enlazado', lados(viejo));
// Zorros no es de la liga ni está invitado. La pantalla solo ofrece equipos
// de la liga, pero la ruta acepta cualquiera: aun así, no se le enlaza un
// partido donde no es elegible, o editarlo después lo desenlazaría.
const M_Z = await aMano(C1, B1, ZORROS, ESPECTRO);
const inscZ = await call(`/manage/branches/${B1}/teams`, { method: 'POST', token: LIGA, body: { team_id: Z.id } });
const mZ = await partido(M_Z);
ok(inscZ.status === 201 && mZ.home_team_id === null, 'un equipo que no es elegible no se enlaza aunque lo inscriban', `=${inscZ.status} ${lados(mZ)}`);

console.log('\n=== 6. "Publicar todos" enlaza lo que falte, en la misma sentencia (PD-34) ===');
// Un borrador que se quedó sin id con su equipo ya en la liga: el caso que
// "Publicar" uno por uno ya arreglaba al pasar por PUT y "Publicar todos" no.
await pool.query('UPDATE matches SET away_team_id = NULL WHERE id = $1', [E1]);
ok((await partido(E1)).away_team_id === null, 'un borrador de Borregos se queda sin su id');
const todos = await call(`/manage/tournaments/${T1}/publish-drafts`, { method: 'PATCH', token: LIGA });
ok(todos.status === 200 && todos.data.published === 4 && todos.data.skipped === 0, 'publica los cuatro y los cuenta como antes', JSON.stringify(todos.data));
e1 = await partido(E1); e4 = await partido(E4);
ok(e1.is_draft === false && e1.away_team_id === B.id && e1.home_team_id === A.id, 'el de Borregos sale publicado y enlazado', lados(e1));
ok(e4.is_draft === false && e4.home_team_id === null && e4.away_team_id === null,
  'el que no coincide con nadie se publica igual, como con "Publicar"', lados(e4));
const eventos = (await pool.query(
  `SELECT COUNT(*)::int AS n FROM match_events WHERE type = 'published' AND match_id = ANY($1::int[])`, [importados]
)).rows[0].n;
ok(eventos === 4, 'y cada uno deja su evento published', `=${eventos}`);

console.log('\n=== 7. El Excel de una categoría encuentra a un invitado ===');
// Antes buscaba solo en teams.league_id: Xolos, de la liga vecina pero
// invitado al torneo, entraba en texto.
const excelCat = await subirExcel(LIGA, `/manage/categories/${C1}/matches/import`, [
  { Fecha: '20/12/2026', Hora: '12:00', 'Equipo Local': XOLOS.toLowerCase(), 'Equipo Visitante': AGUILAS, Jornada: '2' },
], { branch_id: B1 });
ok(excelCat.status === 201 && excelCat.data.imported === 1, 'se importa la fila', JSON.stringify(excelCat.data));
ok(!(excelCat.data.warningRows || []).some((w) => /no coincide con ningún equipo/.test(w.reason)), 'sin avisos de equipo', JSON.stringify(excelCat.data.warningRows));
const mCat = (await pool.query(
  `SELECT id, home_team, away_team, home_team_id, away_team_id FROM matches WHERE category_id = $1 AND week_label = '2'`, [C1]
)).rows[0];
ok(mCat?.home_team_id === X.id && mCat?.away_team_id === A.id && mCat?.home_team === XOLOS.toUpperCase(),
  'Xolos queda enlazado y con su nombre exacto', lados(mCat));

console.log('\n=== 8. Crear y editar a mano siguen igual ===');
const M_MANO = await aMano(C1, B1, AGUILAS.toLowerCase(), FANTASMA);
let mano = await partido(M_MANO);
ok(mano.home_team_id === A.id && mano.away_team_id === null, 'crear: Águilas en minúsculas se enlaza; Fantasma no', lados(mano));
await call(`/manage/matches/${M_MANO}`, { method: 'PUT', token: LIGA, body: { away_team: BORREGOS } });
mano = await partido(M_MANO);
ok(mano.away_team_id === B.id, 'editar: elegir a Borregos lo enlaza', lados(mano));
await call(`/manage/matches/${M_MANO}`, { method: 'PUT', token: LIGA, body: { home_team: FANTASMA } });
mano = await partido(M_MANO);
ok(mano.home_team_id === null && mano.away_team_id === B.id, 'editar vuelve a resolver los dos: cambiar a un nombre que no existe lo desenlaza', lados(mano));

console.log('\n=== 9. Lo que se fue y lo que se dice ===');
const viejoBoton = await call(`/leagues/${L1}/roster/sync-matches`, { method: 'PATCH', token: LIGA });
ok(viejoBoton.status === 404, 'la ruta del botón "Conectar equipos con sus partidos" ya no existe', `=${viejoBoton.status}`);
const lista = await call(`/players/matches/${E4}/attendance`, { token: LIGA });
ok(lista.status === 400 && /edita el partido y elige a sus dos equipos/.test(lista.data.error || '') && !/Sincron/.test(lista.data.error || ''),
  'el pase de lista de un partido sin equipos dice cómo se conecta, sin mandar a un botón', `=${lista.status} ${JSON.stringify(lista.data)}`);

console.log('\n=== 10. Los links de la liga y los de cada equipo no se pisan ===');
// README, "Cómo verlo: los links de la liga y los de cada equipo". Hasta el
// 2026-12-03, guardar la ficha de un equipo reescribía la lista de links de
// cada partido suyo sin terminar con los suyos, y borraba lo que la liga había
// pegado ahí. Ahora el partido guarda solo los de la liga, y la página lee los
// del equipo de su ficha: el local, los "en casa"; el visitante, los "de visita".
const VIDEO = `https://www.youtube.com/watch?v=liga${stamp}`;
const VIDEO_2 = `https://www.youtube.com/watch?v=otro${stamp}`;
const BOLETO_LIGA = `https://boletos.example.com/final-${stamp}`;
const CANAL_A = `https://www.youtube.com/@aguilas${stamp}/streams`;
const CANAL_A_NUEVO = `https://live.example.com/aguilas-${stamp}`;
const BOLETO_A = `https://www.eventbrite.com.mx/e/aguilas-${stamp}`;
const CASA_B = `https://www.youtube.com/@borregos${stamp}`;
const VISITA_B = `https://www.facebook.com/borregos${stamp}/live`;
const VISITA_B_NUEVO = `https://www.facebook.com/borregos${stamp}/videos`;
const json = (v) => JSON.stringify(v);

const fichaA = await call(`/manage/teams/${A.id}`, { method: 'PUT', token: LIGA,
  body: { home_stream_links: [CANAL_A], away_stream_links: [CANAL_A_NUEVO], home_ticket_links: [BOLETO_A] } });
const fichaB = await call(`/manage/teams/${B.id}`, { method: 'PUT', token: LIGA,
  body: { home_stream_links: [CASA_B], away_stream_links: [VISITA_B] } });
ok(fichaA.status === 200 && fichaB.status === 200, 'Águilas y Borregos guardan sus links en su ficha', `=${fichaA.status} ${fichaB.status}`);

const M_LINKS = await aMano(C1, B1, AGUILAS, BORREGOS, { stream_links: [VIDEO], ticket_links: [BOLETO_LIGA] });
const guardados = async (id) => (await pool.query('SELECT stream_links, ticket_links FROM matches WHERE id = $1', [id])).rows[0];
const publico = async (id) => (await call(`/leagues/matches/${id}`)).data;
const deLaLiga = json({ stream_links: [VIDEO], ticket_links: [BOLETO_LIGA] });

let g = await guardados(M_LINKS);
ok(json(g) === deLaLiga, 'el partido nuevo guarda solo los links de la liga', json(g));
let pub = await publico(M_LINKS);
ok(json(pub.stream_links) === json([VIDEO]) && json(pub.ticket_links) === json([BOLETO_LIGA]),
  'la página del partido trae los de la liga', json([pub.stream_links, pub.ticket_links]));
ok(json(pub.home_team_details?.stream_links) === json([CANAL_A]) && json(pub.home_team_details?.ticket_links) === json([BOLETO_A]),
  'y los del local: los "en casa" de su ficha', json(pub.home_team_details));
ok(json(pub.away_team_details?.stream_links) === json([VISITA_B]) && json(pub.away_team_details?.ticket_links) === '[]',
  'y los del visitante: los "de visita" de la suya, no los de casa', json(pub.away_team_details));

await call(`/manage/teams/${A.id}`, { method: 'PUT', token: LIGA, body: { home_stream_links: [CANAL_A_NUEVO] } });
g = await guardados(M_LINKS); pub = await publico(M_LINKS);
ok(json(g) === deLaLiga, 'el equipo cambia su link y los de la liga siguen en el partido', json(g));
ok(json(pub.home_team_details?.stream_links) === json([CANAL_A_NUEVO]), 'y la página ya trae el nuevo del equipo', json(pub.home_team_details?.stream_links));

await call(`/manage/teams/${A.id}`, { method: 'PUT', token: LIGA, body: { home_stream_links: [], home_ticket_links: [] } });
g = await guardados(M_LINKS); pub = await publico(M_LINKS);
ok(json(g) === deLaLiga, 'el equipo borra sus links y los de la liga siguen', json(g));
ok(json(pub.home_team_details?.stream_links) === '[]' && json(pub.home_team_details?.ticket_links) === '[]',
  'y los del equipo ya no salen en la página', json(pub.home_team_details));

const editado = await call(`/manage/matches/${M_LINKS}`, { method: 'PUT', token: LIGA, body: { stream_links: [VIDEO_2] } });
pub = await publico(M_LINKS);
ok(editado.status === 200 && json(pub.stream_links) === json([VIDEO_2]) && json(pub.away_team_details?.stream_links) === json([VISITA_B]),
  'la liga cambia el suyo y el del visitante no se mueve', `=${editado.status} ${json([pub.stream_links, pub.away_team_details?.stream_links])}`);

// Antes, un partido finalizado se quedaba con lo que tenía al terminar. Ahora
// se lee la ficha de hoy también ahí (README: ese estado no es confiable).
const fin = await call(`/manage/matches/${M_LINKS}/status`, { method: 'PATCH', token: LIGA, body: { status: 'finished' } });
await call(`/manage/teams/${B.id}`, { method: 'PUT', token: LIGA, body: { away_stream_links: [VISITA_B_NUEVO] } });
pub = await publico(M_LINKS);
ok(fin.status === 200 && json(pub.away_team_details?.stream_links) === json([VISITA_B_NUEVO]) && json(pub.stream_links) === json([VIDEO_2]),
  'en un partido terminado también: la ficha de hoy del equipo, y los de la liga intactos', `=${fin.status} ${json(pub)}`.slice(0, 300));

// Un partido sin equipo enlazado no trae links de equipo: no hay de quién.
const M_SIN = await aMano(C1, B1, FANTASMA, ESPECTRO, { stream_links: [VIDEO] });
pub = await publico(M_SIN);
ok(pub.home_team_details == null && pub.away_team_details == null && json(pub.stream_links) === json([VIDEO]),
  'un partido sin equipos enlazados trae solo los de la liga', json([pub.home_team_details, pub.away_team_details, pub.stream_links]));

console.log('\n=== 11. Los Excel: su link es de la liga, y solo http o https ===');
await call(`/manage/teams/${A.id}`, { method: 'PUT', token: LIGA, body: { home_stream_links: [CANAL_A], home_ticket_links: [BOLETO_A] } });
const filaLink = (jornada, extra = {}) => ({
  Fecha: '21/12/2026', Hora: '12:00', 'Equipo Local': AGUILAS, 'Equipo Visitante': BORREGOS, Jornada: jornada, ...extra,
});
const excelLinks = await subirExcel(LIGA, `/manage/categories/${C1}/matches/import`, [
  filaLink('3', { 'Link de transmisión': VIDEO }),
  filaLink('4', { 'Link de transmisión': 'javascript:alert(document.cookie)', 'Link de boletos': 'javascript:alert(1)' }),
], { branch_id: B1 });
ok(excelLinks.status === 201 && excelLinks.data.imported === 2, 'el Excel de una categoría importa las dos filas', json(excelLinks.data));
const deJornada = async (categoria, jornadas) => (await pool.query(
  `SELECT week_label, stream_links, ticket_links FROM matches WHERE category_id = $1 AND week_label = ANY($2::text[]) ORDER BY week_label`,
  [categoria, jornadas],
)).rows;
let filas = await deJornada(C1, ['3', '4']);
ok(json(filas[0]?.stream_links) === json([VIDEO]) && json(filas[0]?.ticket_links) === '[]',
  'guarda el link de la fila y ya no le suma los de Águilas', json(filas[0]));
ok(json(filas[1]?.stream_links) === '[]' && json(filas[1]?.ticket_links) === '[]', 'un link javascript: se deja vacío, el de ver y el de boletos', json(filas[1]));
let avisosDeLink = (excelLinks.data.warningRows || []).filter((w) => /no es una dirección web válida/.test(w.reason));
ok(avisosDeLink.length === 2 && avisosDeLink.every((w) => w.row === 3), 'y avisa de los dos en su fila', json(excelLinks.data.warningRows));

const excelTorneo = await subirExcel(LIGA, `/manage/tournaments/${T1}/matches/import`, [
  { ...fila(AGUILAS, BORREGOS), Jornada: '5', 'Link de transmisión': VIDEO_2 },
  { ...fila(AGUILAS, BORREGOS), Jornada: '6', 'Link de transmisión': 'javascript:alert(3)' },
]);
ok(excelTorneo.status === 201 && excelTorneo.data.imported === 2, 'el Excel del torneo importa las dos filas', json(excelTorneo.data));
filas = await deJornada(C1, ['5', '6']);
ok(json(filas[0]?.stream_links) === json([VIDEO_2]) && json(filas[0]?.ticket_links) === '[]',
  'también guarda solo el de la fila, sin los del equipo', json(filas[0]));
avisosDeLink = (excelTorneo.data.warningRows || []).filter((w) => /no es una dirección web válida/.test(w.reason));
ok(json(filas[1]?.stream_links) === '[]' && avisosDeLink.length === 1, 'y deja vacío el javascript:, con su aviso', json([filas[1], excelTorneo.data.warningRows]));

// PD-15: la ficha son hasta tres escrituras (el equipo, su color y su
// organización) y van en una transacción de verdad, db.transaction. Hasta el
// 2026-12-06 el color se revisaba después de guardar lo demás: "verde"
// contestaba 400 con el nombre ya cambiado.
console.log('\n=== 12. Guardar la ficha de un equipo es todo o nada (PD-15) ===');
const ficha = async (id) => (await pool.query(
  `SELECT t.name, t.city, t.brand_color, o.country_id, o.description
     FROM teams t LEFT JOIN organizations o ON o.id = t.organization_id WHERE t.id = $1`, [id],
)).rows[0];
const PAISES = (await pool.query('SELECT id FROM countries ORDER BY id LIMIT 2')).rows.map((r) => r.id);
const antes = await ficha(A.id);
ok(!!antes && antes.description == null, 'Águilas tiene organización y todavía sin descripción', json(antes));

const conVerde = await call(`/manage/teams/${A.id}`, { method: 'PUT', token: LIGA,
  body: { name: N('Aguilas Reales'), city: 'Puebla', description: `Fundado en ${stamp}`, brand_color: 'verde' } });
ok(conVerde.status === 400 && /hexadecimal/.test(conVerde.data.error || ''), 'un color mal escrito contesta 400', `=${conVerde.status} ${json(conVerde.data)}`);
ok(json(await ficha(A.id)) === json(antes), 'y no guarda nada: ni el nombre, ni la ciudad, ni la descripción', json(await ficha(A.id)));

const completa = await call(`/manage/teams/${A.id}`, { method: 'PUT', token: LIGA,
  body: { name: N('Aguilas Reales'), city: 'Puebla', description: `Fundado en ${stamp}`, country_id: PAISES.at(-1), brand_color: ' #1b5e20 ' } });
let ahora = await ficha(A.id);
ok(completa.status === 200 && ahora.name.toUpperCase() === N('Aguilas Reales').toUpperCase() && ahora.city === 'Puebla'
  && ahora.brand_color === '#1b5e20' && ahora.description === `Fundado en ${stamp}` && ahora.country_id === PAISES.at(-1),
  'con el color bien, guarda las tres cosas: el equipo, su color y su organización', `=${completa.status} ${json(ahora)}`);
ok(completa.data.brand_color === '#1b5e20' && completa.data.description === `Fundado en ${stamp}`,
  'y la respuesta ya trae la ficha guardada', json({ color: completa.data.brand_color, descripcion: completa.data.description }));

await call(`/manage/teams/${A.id}`, { method: 'PUT', token: LIGA, body: { city: 'Tlaxcala' } });
ahora = await ficha(A.id);
ok(ahora.city === 'Tlaxcala' && ahora.brand_color === '#1b5e20', 'un PUT que no menciona el color no lo borra', json(ahora));

const quitar = await call(`/manage/teams/${A.id}`, { method: 'PUT', token: LIGA, body: { brand_color: null } });
ahora = await ficha(A.id);
ok(quitar.status === 200 && ahora.brand_color === null && ahora.city === 'Tlaxcala', '"Quitar" el color lo deja vacío y no toca lo demás', json(ahora));

await pool.end();
console.log(`\n${pass} OK, ${fail} FALLAS`);
process.exit(fail ? 1 : 0);
