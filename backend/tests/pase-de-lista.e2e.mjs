// Recorrido del PASE DE LISTA contra un backend vivo — README, "Roster público
// y pase de lista" (PD-25).
//
// Sus rutas se probaron a mano el 2026-09-20 (los cinco casos del PUT y las
// cuatro fronteras de permiso, en el CHANGELOG), pero nada de eso corría solo.
// Lo que aquí se prueba es justo lo que no se puede leer en el código:
//
//   · Que el PUT reciba la lista COMPLETA de un equipo: el mismo envío dos
//     veces no deja filas de más, quien no viene vuelve a "sin pasar lista" y
//     una lista vacía borra lo que había. Vive en UNA sentencia con dos CTE que
//     escriben la misma tabla, y solo Postgres dice si no se pisan.
//   · Que la cola sin señal no tumbe un envío viejo: un jugador que ya no está
//     en el roster, o uno del rival, se ignora y lo demás se guarda.
//   · Quién estaba ESE día: la baja se corta por fecha en hora de México, y
//     quien ya tiene marca en un partido sigue en esa lista aunque se haya ido.
//   · Las fronteras: la liga marca (dueño y visor; el tesorero no), el equipo
//     solo lee lo suyo y nunca lo del rival, y nada de esto sale en público.
//   · Que un roster sea un documento y no un perfil: la ruta que movía a un
//     jugador de un equipo a otro ya no existe, y nadie anota por su id a uno
//     que no es de los suyos (README, "Un roster es un documento, no un perfil").
//   · Que el acumulado se sume y no se guarde, con las tres cifras separadas y
//     sin porcentaje (regla 10), y que cuente lo mismo que enseñan las listas
//     de cada partido.
//
// Se crea sus propios datos y se puede correr varias veces. Da de alta seis
// cuentas y no entra con ninguna. Instrucciones en tests/README.md (backend en
// :4100 con la DATABASE_URL de una rama de Neon).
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

const alta = async (quien) => (await call('/auth/register', {
  method: 'POST',
  body: { name: quien, email: `${quien.toLowerCase()}${stamp}@example.com`, password: 'prueba123' },
})).data.token;

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: true } });

// ── Atajos ────────────────────────────────────────────────────────────────

const lista = (matchId, token) => call(`/players/matches/${matchId}/attendance`, { token });
const pasar = (matchId, teamId, entries, token) => call(`/players/matches/${matchId}/attendance`, {
  method: 'PUT', token, body: { team_id: teamId, entries },
});
const deEquipo = (resp, teamId) => resp.data.teams?.find((t) => t.team_id === teamId);
const renglon = (equipo, playerId) => equipo?.roster?.find((p) => p.id === playerId);
const idsDe = (equipo) => (equipo?.roster || []).map((p) => p.id);
const filas = async (matchId, teamId) => (await pool.query(
  'SELECT id, player_id, status, marked_by_user_id FROM match_attendance WHERE match_id=$1 AND team_id=$2 ORDER BY player_id',
  [matchId, teamId],
)).rows;
const resumen = (s) => s ? `${s.convocables}/${s.presentes}/${s.ausentes}/${s.sin_marcar}` : String(s);
const P = (player_id) => ({ player_id, status: 'present' });
const A = (player_id) => ({ player_id, status: 'absent' });

// ── 0. Montaje ────────────────────────────────────────────────────────────

console.log('\n=== 0. Una liga con su visor y su tesorero, y un equipo con su coach ===');
const LIGA = await alta('LigaLista');
const VISOR = await alta('VisorLista');
const TESORERO = await alta('TesoreroLista');
const COACH = await alta('CoachLista');
const AJENO = await alta('AjenoLista');
const OTRA = await alta('OtraLigaLista');
ok([LIGA, VISOR, TESORERO, COACH, AJENO, OTRA].every(Boolean), 'seis cuentas dadas de alta');

const lg = await call('/leagues', { method: 'POST', token: LIGA, body: { name: `Liga Lista ${stamp}`, state: 'CIUDAD DE MEXICO' } });
const LEAGUE = lg.data.league?.id ?? lg.data.id;
// La categoría publica su roster: así se puede probar que, aun con todo
// encendido, la asistencia no sale por la ruta pública.
const ct = await call(`/leagues/${LEAGUE}/categories`, {
  method: 'POST', token: LIGA, body: { name: `Juvenil ${stamp}`, season: 'Otoño', year: 2026, roster_public: true },
});
const CAT = ct.data.category?.id ?? ct.data.id;
const br = await call(`/manage/categories/${CAT}/branches`, { method: 'POST', token: LIGA, body: { name: 'Varonil' } });
const BRANCH = br.data.branch?.id ?? br.data.id;
ok(!!LEAGUE && !!CAT && !!BRANCH, 'liga, categoría (roster público) y rama', JSON.stringify(br.data).slice(0, 140));

// Los nombres se guardan en MAYÚSCULAS y así hay que nombrarlos en el partido.
const NOMBRE_A = `HALCONES ${stamp}`;
const NOMBRE_B = `LOBOS ${stamp}`;
const NOMBRE_C = `TOROS ${stamp}`;
const equipoNuevo = async (nombre) => {
  const t = await call(`/manage/leagues/${LEAGUE}/teams`, { method: 'POST', token: LIGA, body: { name: nombre } });
  const id = t.data.team?.id ?? t.data.id;
  await call(`/manage/branches/${BRANCH}/teams`, { method: 'POST', token: LIGA, body: { team_id: id } });
  return id;
};
const TEAM_A = await equipoNuevo(NOMBRE_A);
const TEAM_B = await equipoNuevo(NOMBRE_B);
const TEAM_C = await equipoNuevo(NOMBRE_C);
ok(!!TEAM_A && !!TEAM_B && !!TEAM_C, 'tres equipos creados e inscritos en la rama');

const nuevoJugador = async (teamId, nombre, numero) => (await call(
  `/players/branches/${BRANCH}/teams/${teamId}/roster`,
  { method: 'POST', token: LIGA, body: { first_name: nombre, last_name: `De${stamp}`, jersey_number: numero, position: 'WR' } },
)).data.player?.id;

// Siete en el equipo A, cada uno con su papel en la historia:
const T1 = await nuevoJugador(TEAM_A, 'Toño', 1);
const T2 = await nuevoJugador(TEAM_A, 'Beto', 2);
const T3 = await nuevoJugador(TEAM_A, 'Chuy', 3);
const VUELVE = await nuevoJugador(TEAM_A, 'Rafa', 20);  // se da de baja hoy y vuelve a darse de alta
const SE_VA = await nuevoJugador(TEAM_A, 'Memo', 21);   // se da de baja hoy, con marca en el partido de mañana
const FUERA = await nuevoJugador(TEAM_A, 'Nacho', 22);  // se da de baja hoy, sin marcas después
const ERROR = await nuevoJugador(TEAM_A, 'Equivocado', 99); // alta mal hecha: se borra del todo
const R1 = await nuevoJugador(TEAM_B, 'Lalo', 50);
const R2 = await nuevoJugador(TEAM_B, 'Pepe', 51);
const C1 = await nuevoJugador(TEAM_C, 'Iker', 70);
const DEL_A = [T1, T2, T3, VUELVE, SE_VA, FUERA, ERROR];
ok([...DEL_A, R1, R2, C1].every(Boolean), 'siete jugadores en el equipo A, dos en el B y uno en el C');

// Hoy y mañana en México, de la base: el reloj de esta PC no es el de Neon, y
// la baja se fecha con HOY_MX.
const { rows: [{ hoy, manana }] } = await pool.query(`
  SELECT ((NOW() AT TIME ZONE 'America/Mexico_City')::date)::text AS hoy,
         ((NOW() AT TIME ZONE 'America/Mexico_City')::date + 1)::text AS manana
`);

const partido = async (local, visita, fecha, extra = {}, token = LIGA, cat = CAT) => {
  const r = await call(`/manage/categories/${cat}/matches`, {
    method: 'POST', token,
    body: { home_team: local, away_team: visita, match_date_local: fecha, branch_id: BRANCH, ...extra },
  });
  return r.data.match?.id ?? r.data.id;
};
const M1 = await partido(NOMBRE_A, NOMBRE_B, '2026-10-04T12:00', { status: 'finished', home_score: 21, away_score: 14 });
const M_SOLO = await partido(NOMBRE_A, `FANTASMAS ${stamp}`, '2026-10-11T12:00');
const M_NOCHE = await partido(NOMBRE_B, NOMBRE_A, `${hoy}T20:00`);
const M_MANANA = await partido(NOMBRE_A, NOMBRE_B, `${manana}T12:00`);
const M_BORRADOR = await partido(NOMBRE_A, NOMBRE_B, '2026-10-18T12:00');
const M_RIVALES = await partido(NOMBRE_B, NOMBRE_C, '2026-10-18T12:00');
const M_SIN_RAMA = await partido(NOMBRE_A, NOMBRE_B, '2026-10-25T12:00', { branch_id: null });
await pool.query('UPDATE matches SET is_draft = TRUE WHERE id = $1', [M_BORRADOR]);
ok([M1, M_SOLO, M_NOCHE, M_MANANA, M_BORRADOR, M_RIVALES, M_SIN_RAMA].every(Boolean), 'siete partidos de la liga');

// Un partido de OTRA liga, con su propio dueño.
const lg2 = await call('/leagues', { method: 'POST', token: OTRA, body: { name: `Liga Vecina ${stamp}`, state: 'JALISCO' } });
const LEAGUE2 = lg2.data.league?.id ?? lg2.data.id;
const ct2 = await call(`/leagues/${LEAGUE2}/categories`, { method: 'POST', token: OTRA, body: { name: `Mayor ${stamp}`, season: 'Otoño', year: 2026 } });
const CAT2 = ct2.data.category?.id ?? ct2.data.id;
const br2 = await call(`/manage/categories/${CAT2}/branches`, { method: 'POST', token: OTRA, body: { name: 'Varonil' } });
const BRANCH2 = br2.data.branch?.id ?? br2.data.id;
const t2 = await call(`/manage/leagues/${LEAGUE2}/teams`, { method: 'POST', token: OTRA, body: { name: `JAGUARES ${stamp}` } });
const TEAM_OTRA = t2.data.team?.id ?? t2.data.id;
await call(`/manage/branches/${BRANCH2}/teams`, { method: 'POST', token: OTRA, body: { team_id: TEAM_OTRA } });
const mOtra = await call(`/manage/categories/${CAT2}/matches`, {
  method: 'POST', token: OTRA,
  body: { home_team: `JAGUARES ${stamp}`, away_team: `PANTERAS ${stamp}`, match_date_local: '2026-10-04T12:00', branch_id: BRANCH2 },
});
const M_OTRA = mOtra.data.match?.id ?? mOtra.data.id;
ok(!!M_OTRA && !!TEAM_OTRA, 'y un partido de una liga vecina, con su equipo enlazado');

// Los roles se dan de alta por la base: las invitaciones tienen su propia suite
// (`invites-roles.e2e.mjs`), y aquí solo hace falta que existan.
const idDe = async (token) => (await call('/auth/me', { token })).data.user;
const visor = await idDe(VISOR);
const liga = await idDe(LIGA);
const { rows: [{ organization_id: ORG_LIGA }] } = await pool.query('SELECT organization_id FROM leagues WHERE id=$1', [LEAGUE]);
const { rows: [{ organization_id: ORG_A }] } = await pool.query('SELECT organization_id FROM teams WHERE id=$1', [TEAM_A]);
const miembro = (org, token, rol) => idDe(token).then((u) => pool.query(
  "INSERT INTO organization_members (organization_id, user_id, role, status) VALUES ($1,$2,$3,'active')", [org, u.id, rol]));
await miembro(ORG_LIGA, VISOR, 'editor');
await miembro(ORG_LIGA, TESORERO, 'treasurer');
await miembro(ORG_A, COACH, 'coach');
ok(!!ORG_LIGA && !!ORG_A, 'visor y tesorero en la liga, coach en el equipo A');

// ── 1. Quién lo ve ────────────────────────────────────────────────────────

console.log('\n=== 1. Leerlo: la liga los dos equipos, el equipo solo el suyo ===');
const sinSesion = await lista(M1);
ok(sinSesion.status === 401, 'sin sesión no se lee: la asistencia nunca es pública', `=${sinSesion.status}`);
const delAjeno = await lista(M1, AJENO);
ok(delAjeno.status === 403, 'quien no es de la liga ni de los equipos recibe 403', `=${delAjeno.status}`);
const delTesorero = await lista(M1, TESORERO);
ok(delTesorero.status === 403, 'el tesorero de la liga tampoco: su permiso es la cobranza, no la cancha', `=${delTesorero.status}`);

const deLaLiga = await lista(M1, LIGA);
ok(deLaLiga.status === 200 && deLaLiga.data.teams?.length === 2 && deLaLiga.data.can_mark === true,
  'el dueño de la liga ve los dos equipos y puede marcar, sin "actuar como visor"',
  `=${deLaLiga.status} ${deLaLiga.data.teams?.length} ${deLaLiga.data.can_mark}`);
const delVisor = await lista(M1, VISOR);
ok(delVisor.status === 200 && delVisor.data.teams?.length === 2 && delVisor.data.can_mark === true,
  'el visor también: para eso existe ese rol', `=${delVisor.status} ${delVisor.data.can_mark}`);

const nuevoA = deEquipo(delVisor, TEAM_A);
ok(nuevoA?.side === 'home' && nuevoA.roster.length === 7, 'el equipo A es local y trae a sus siete', `=${nuevoA?.side} ${nuevoA?.roster.length}`);
ok(nuevoA?.roster.every((p) => p.status === null), 'nadie tiene marca todavía: sin pasar lista es la ausencia de fila');
ok(resumen(nuevoA?.summary) === '7/0/0/7', 'y el resumen lo dice como "sin marcar", no como faltas', `=${resumen(nuevoA?.summary)}`);

const delCoach = await lista(M1, COACH);
ok(delCoach.status === 200 && delCoach.data.teams?.length === 1 && delCoach.data.teams[0].team_id === TEAM_A,
  'el coach ve SOLO a su equipo, nunca la lista del rival', JSON.stringify(delCoach.data.teams?.map((t) => t.team_id)));
ok(delCoach.data.can_mark === false, 'y sin botones: el equipo lee, no marca');

const coachAjeno = await lista(M_RIVALES, COACH);
ok(coachAjeno.status === 403, 'un partido donde su equipo no juega le da 403 al coach', `=${coachAjeno.status}`);
const visorOtraLiga = await lista(M_OTRA, VISOR);
const duenoOtraLiga = await lista(M_OTRA, LIGA);
ok(visorOtraLiga.status === 403 && duenoOtraLiga.status === 403,
  'el visor y el dueño de una liga no leen el partido de la liga vecina', `=${visorOtraLiga.status} ${duenoOtraLiga.status}`);
const noExiste = await lista(99999999, LIGA);
ok(noExiste.status === 404, 'un partido que no existe es 404', `=${noExiste.status}`);

// ── 2. Quién marca ────────────────────────────────────────────────────────

console.log('\n=== 2. Marcarlo es de la liga y de nadie más ===');
const coachMarca = await pasar(M1, TEAM_A, [P(T1)], COACH);
ok(coachMarca.status === 403 && /liga/i.test(coachMarca.data.error || ''),
  'el coach recibe 403: un equipo que se marca presente a sí mismo no es un registro', `=${coachMarca.status} ${coachMarca.data.error}`);
const tesoreroMarca = await pasar(M1, TEAM_A, [P(T1)], TESORERO);
ok(tesoreroMarca.status === 403, 'el tesorero tampoco marca', `=${tesoreroMarca.status}`);
const ajenoMarca = await pasar(M1, TEAM_A, [P(T1)], AJENO);
ok(ajenoMarca.status === 403, 'ni quien no es de la liga', `=${ajenoMarca.status}`);
const vecinaMarca = await pasar(M1, TEAM_A, [P(T1)], OTRA);
ok(vecinaMarca.status === 403, 'ni el dueño de la liga vecina en un partido que no es suyo', `=${vecinaMarca.status}`);
const visorEnVecina = await pasar(M_OTRA, TEAM_OTRA, [], VISOR);
ok(visorEnVecina.status === 403, 'ni nuestro visor en el partido de la vecina', `=${visorEnVecina.status}`);
ok((await filas(M1, TEAM_A)).length === 0, 'y ninguno de esos intentos dejó una fila');

// ── 3. Los cinco casos del PUT ────────────────────────────────────────────

console.log('\n=== 3. La lista completa: marcar, repetir, corregir, ignorar, desmarcar, vaciar ===');
const PRIMERA = [P(T1), P(T2), A(T3), P(VUELVE), P(SE_VA), P(FUERA)];
const marcar = await pasar(M1, TEAM_A, PRIMERA, VISOR);
ok(marcar.status === 200 && marcar.data.guardadas === 6 && marcar.data.desmarcadas === 0 && marcar.data.ignoradas === 0,
  'marcar: seis guardadas, nada desmarcado ni ignorado', JSON.stringify({ g: marcar.data.guardadas, d: marcar.data.desmarcadas, i: marcar.data.ignoradas }));
ok(resumen(marcar.data.summary) === '7/5/1/1',
  'la respuesta trae la lista releída: 5 presentes, 1 ausente y 1 sin marcar', `=${resumen(marcar.data.summary)}`);
ok(renglon(marcar.data, T3)?.status === 'absent' && renglon(marcar.data, T3)?.marked_by === visor.name,
  'cada renglón dice quién lo marcó', JSON.stringify(renglon(marcar.data, T3)));
ok(renglon(marcar.data, ERROR)?.status === null, 'y quien no venía en la lista sigue sin pasar lista');
const trasMarcar = await filas(M1, TEAM_A);
ok(trasMarcar.length === 6 && trasMarcar.every((f) => f.marked_by_user_id === visor.id),
  'en la base, seis filas a nombre del visor', `=${trasMarcar.length}`);

// Lo que hace la cola sin señal cuando el internet del campo va y viene.
const repetir = await pasar(M1, TEAM_A, PRIMERA, VISOR);
const trasRepetir = await filas(M1, TEAM_A);
ok(repetir.status === 200 && repetir.data.desmarcadas === 0, 'repetir el mismo envío contesta 200', `=${repetir.status}`);
ok(trasRepetir.length === 6 && trasRepetir.map((f) => f.id).join() === trasMarcar.map((f) => f.id).join(),
  'y en la base siguen las MISMAS seis filas: ni una de más, ni una recreada', `=${trasRepetir.map((f) => f.id).join()}`);

// Corregir es sobrescribir (no es dinero, no es append-only), y quien corrige
// queda como quien lo marcó.
const corregir = await pasar(M1, TEAM_A, [P(T1), P(T2), P(T3), P(VUELVE), P(SE_VA), P(FUERA)], LIGA);
ok(renglon(corregir.data, T3)?.status === 'present' && renglon(corregir.data, T3)?.marked_by === liga.name,
  'corregir: el ausente pasa a presente y queda a nombre de quien corrigió', JSON.stringify(renglon(corregir.data, T3)));
ok(resumen(corregir.data.summary) === '7/6/0/1', 'y el resumen se mueve con él', `=${resumen(corregir.data.summary)}`);

const conRival = await pasar(M1, TEAM_A, [P(T1), P(T2), P(T3), P(VUELVE), P(SE_VA), P(FUERA), P(R1)], VISOR);
ok(conRival.status === 200 && conRival.data.ignoradas === 1 && conRival.data.guardadas === 6,
  'un jugador del rival en la lista se ignora y lo demás se guarda', JSON.stringify({ g: conRival.data.guardadas, i: conRival.data.ignoradas }));
const { rows: [{ n: delRival }] } = await pool.query('SELECT COUNT(*)::int AS n FROM match_attendance WHERE match_id=$1 AND player_id=$2', [M1, R1]);
ok(delRival === 0, 'y el rival no quedó marcado por el equipo A', `=${delRival}`);

const desmarcar = await pasar(M1, TEAM_A, [P(T1), P(T2), P(T3), P(VUELVE), P(FUERA)], VISOR);
ok(desmarcar.data.desmarcadas === 1 && renglon(desmarcar.data, SE_VA)?.status === null,
  'quien no viene en la lista vuelve a "sin pasar lista": así se desmarca', JSON.stringify({ d: desmarcar.data.desmarcadas, s: renglon(desmarcar.data, SE_VA)?.status }));
ok(resumen(desmarcar.data.summary) === '7/5/0/2', 'y cuenta como sin marcar, no como falta', `=${resumen(desmarcar.data.summary)}`);

const vaciar = await pasar(M1, TEAM_A, [], VISOR);
ok(vaciar.status === 200 && vaciar.data.desmarcadas === 5, 'una lista vacía es válida y borra lo que había', JSON.stringify({ s: vaciar.status, d: vaciar.data.desmarcadas }));
ok((await filas(M1, TEAM_A)).length === 0 && resumen(vaciar.data.summary) === '7/0/0/7',
  'cero filas: el partido queda como si nadie hubiera pasado lista', `=${resumen(vaciar.data.summary)}`);

console.log('\n=== 3b. Lo que se rechaza entero, y lo que no ===');
await pasar(M1, TEAM_A, [P(T1), A(T2)], VISOR);
const antes = JSON.stringify(await filas(M1, TEAM_A));
const rechazos = [
  ['un estado que no existe ("tarde")', { team_id: TEAM_A, entries: [P(T1), { player_id: T2, status: 'tarde' }] }],
  ['sin la lista (entries)', { team_id: TEAM_A }],
  ['entries que no es una lista', { team_id: TEAM_A, entries: { player_id: T1, status: 'present' } }],
  ['un player_id que no es número', { team_id: TEAM_A, entries: [{ player_id: 'abc', status: 'present' }] }],
  ['sin team_id', { entries: [P(T1)] }],
  ['un equipo que no juega este partido', { team_id: TEAM_C, entries: [P(C1)] }],
];
for (const [que, body] of rechazos) {
  const r = await call(`/players/matches/${M1}/attendance`, { method: 'PUT', token: VISOR, body });
  ok(r.status === 400 && !!r.data.error, `400 con ${que}`, `=${r.status} ${r.data.error || ''}`);
}
ok(JSON.stringify(await filas(M1, TEAM_A)) === antes,
  'y ninguno tocó una fila: un estado desconocido no se guarda como "ausente"');

const duplicado = await pasar(M1, TEAM_A, [P(T1), A(T2), A(T1)], VISOR);
ok(duplicado.status === 200 && renglon(duplicado.data, T1)?.status === 'absent' && duplicado.data.guardadas === 2,
  'el mismo jugador dos veces no tumba el envío: gana el último', JSON.stringify({ s: duplicado.status, t1: renglon(duplicado.data, T1)?.status, g: duplicado.data.guardadas }));

const delB = await pasar(M1, TEAM_B, [P(R1), A(R2)], VISOR);
ok(delB.status === 200 && delB.data.side === 'away' && delB.data.guardadas === 2, 'el equipo B se marca aparte', `=${delB.status} ${delB.data.side}`);
await pasar(M1, TEAM_B, [], VISOR);
ok((await filas(M1, TEAM_B)).length === 0 && (await filas(M1, TEAM_A)).length === 2,
  'y vaciar la lista del B no toca la del A: cada envío es de UN equipo');

// ── 4. Medio conectado y sin rama ─────────────────────────────────────────

console.log('\n=== 4. Un partido a medio conectar funciona a medias; uno sin rama lo dice ===');
const solo = await lista(M_SOLO, VISOR);
ok(solo.status === 200 && JSON.stringify(solo.data.unlinked) === '["away"]' && solo.data.teams?.length === 1,
  'si el visitante no coincide con ningún equipo, se dice cuál lado falta y el otro se puede usar', JSON.stringify({ u: solo.data.unlinked, n: solo.data.teams?.length }));
const soloMarca = await pasar(M_SOLO, TEAM_A, [P(T1), A(T2)], VISOR);
ok(soloMarca.status === 200 && soloMarca.data.guardadas === 2, 'y el lado conectado se marca', `=${soloMarca.status}`);
const soloRival = await pasar(M_SOLO, TEAM_B, [P(R1)], VISOR);
ok(soloRival.status === 400, 'un equipo que no está en el partido se rechaza', `=${soloRival.status}`);

const sinRama = await lista(M_SIN_RAMA, VISOR);
ok(sinRama.status === 400 && /rama/i.test(sinRama.data.error || ''),
  'un partido sin rama no tiene roster, y lo dice en vez de enseñar una lista vacía', `=${sinRama.status} ${sinRama.data.error}`);
const sinRamaMarca = await pasar(M_SIN_RAMA, TEAM_A, [P(T1)], VISOR);
ok(sinRamaMarca.status === 400, 'y no se le puede pasar lista', `=${sinRamaMarca.status}`);

// ── 5. Quién estaba ESE día ───────────────────────────────────────────────

console.log('\n=== 5. La lista es la de la fecha del partido, en hora de México ===');
// Antes de la baja, el visor deja marcado a Memo en el partido de mañana.
await pasar(M_MANANA, TEAM_A, [P(SE_VA)], VISOR);

const baja = async (id) => (await call(`/players/branches/${BRANCH}/teams/${TEAM_A}/roster/${id}`, { method: 'DELETE', token: LIGA })).data;
const bajas = [await baja(VUELVE), await baja(SE_VA), await baja(FUERA)];
ok(bajas.every((b) => b.removed === 'membership_closed'), 'tres bajas (no borrados): la membresía se cierra', JSON.stringify(bajas));
const { rows: fechasDeBaja } = await pool.query(
  'SELECT end_date::text AS fin FROM player_team_memberships WHERE player_id = ANY($1) AND team_id=$2', [[VUELVE, SE_VA, FUERA], TEAM_A]);
ok(fechasDeBaja.length === 3 && fechasDeBaja.every((f) => f.fin === hoy), `y las tres quedan con fecha de hoy en México (${hoy})`, JSON.stringify(fechasDeBaja));

const enM1 = idsDe(deEquipo(await lista(M1, VISOR), TEAM_A));
ok([VUELVE, SE_VA, FUERA].every((id) => enM1.includes(id)), 'en el partido de octubre los tres siguen: estaban ese día');

const { rows: [{ match_date: utcNoche }] } = await pool.query('SELECT match_date FROM matches WHERE id=$1', [M_NOCHE]);
ok(String(utcNoche).startsWith(manana), `el partido de hoy a las 8 pm se guardó en UTC con fecha de MAÑANA (${utcNoche})`);
const noche = deEquipo(await lista(M_NOCHE, VISOR), TEAM_A);
ok(noche?.side === 'away' && [VUELVE, SE_VA, FUERA].every((id) => idsDe(noche).includes(id)),
  'y aun así quien se dio de baja hoy está en esa lista: la fecha se corta en hora de México', JSON.stringify(idsDe(noche)));

const manana1 = deEquipo(await lista(M_MANANA, VISOR), TEAM_A);
ok(!idsDe(manana1).includes(VUELVE) && !idsDe(manana1).includes(FUERA),
  'en el partido de mañana ya no están quienes se fueron hoy', JSON.stringify(idsDe(manana1)));
ok(renglon(manana1, SE_VA)?.status === 'present',
  'salvo Memo, que ya tenía marca: dar de baja no esconde una marca que sigue en la base', JSON.stringify(renglon(manana1, SE_VA)));
ok(resumen(manana1?.summary) === `${idsDe(manana1).length}/1/0/${idsDe(manana1).length - 1}`,
  'y el resumen del partido cuenta contra esa misma lista', `=${resumen(manana1?.summary)} con ${idsDe(manana1).length}`);

// Hoy volver al roster es un renglón nuevo. Pero la ruta que movía jugadores,
// quitada el 2026-12-29, dejaba a la misma persona con dos membresías, y esas
// filas existen: se escribe aquí como ella la dejaba.
const otraMembresia = (playerId, teamId) => pool.query(`
  INSERT INTO player_team_memberships (player_id, team_id, branch_id, jersey_number, position)
  SELECT id, $2, $3, jersey_number, position FROM players WHERE id = $1`, [playerId, teamId, BRANCH]);
await otraMembresia(VUELVE, TEAM_A);
const { rows: [{ n: membresias }] } = await pool.query(
  'SELECT COUNT(*)::int AS n FROM player_team_memberships WHERE player_id=$1 AND team_id=$2 AND branch_id=$3', [VUELVE, TEAM_A, BRANCH]);
const manana2 = deEquipo(await lista(M_MANANA, VISOR), TEAM_A);
ok(membresias === 2 && idsDe(manana2).filter((id) => id === VUELVE).length === 1,
  'con dos membresías aparece UNA vez, ya en el partido de mañana', `=${membresias} ${idsDe(manana2).filter((id) => id === VUELVE).length}`);

// ── 6. La cola sin señal ──────────────────────────────────────────────────

console.log('\n=== 6. Un envío viejo no se cae entero si el roster cambió ===');
const borrado = await call(`/players/branches/${BRANCH}/teams/${TEAM_A}/roster/${ERROR}?hard=true`, { method: 'DELETE', token: LIGA });
ok(borrado.data.removed === 'membership_deleted', 'el alta equivocada se borra del todo', JSON.stringify(borrado.data));

// La lista que el visor capturó sin señal ANTES de ese borrado.
const viejo = await pasar(M_NOCHE, TEAM_A, [P(T1), P(T2), P(T3), P(ERROR), A(VUELVE)], VISOR);
ok(viejo.status === 200 && viejo.data.guardadas === 4 && viejo.data.ignoradas === 1,
  'el envío llega: cuatro guardadas y el que ya no existe se ignora en silencio', JSON.stringify({ s: viejo.status, g: viejo.data.guardadas, i: viejo.data.ignoradas, e: viejo.data.error }));
ok(!idsDe(viejo.data).includes(ERROR), 'y la lista releída ya no lo trae: la pantalla ve el estado real');

// ── 7. El acumulado ───────────────────────────────────────────────────────

console.log('\n=== 7. El acumulado se suma, en tres cifras, y cuenta lo mismo que las listas ===');
// El estado final de cada partido del equipo A, dicho completo.
await pasar(M1, TEAM_A, [P(T1), P(T2), A(T3), P(VUELVE), A(SE_VA), P(FUERA)], VISOR);
await pasar(M_BORRADOR, TEAM_A, [A(T1), A(T2)], VISOR);

const acumulado = (teamId, token) => call(`/players/branches/${BRANCH}/teams/${teamId}/attendance`, { token });
const acSinSesion = await acumulado(TEAM_A);
const acAjeno = await acumulado(TEAM_A, AJENO);
const acTesorero = await acumulado(TEAM_A, TESORERO);
const acRival = await acumulado(TEAM_B, COACH);
ok(acSinSesion.status === 401 && acAjeno.status === 403 && acTesorero.status === 403,
  'el acumulado tampoco es público, ni del tesorero', `=${acSinSesion.status} ${acAjeno.status} ${acTesorero.status}`);
ok(acRival.status === 403, 'el coach no ve el acumulado del rival', `=${acRival.status}`);

const acCoach = await acumulado(TEAM_A, COACH);
const acVisor = await acumulado(TEAM_A, VISOR);
const ac = await acumulado(TEAM_A, LIGA);
ok(acCoach.status === 200 && acVisor.status === 200 && ac.status === 200,
  'el de su equipo lo ven el coach, el visor y la liga', `=${acCoach.status} ${acVisor.status} ${ac.status}`);
ok(ac.data.matches === 4, 'cuatro partidos del equipo en la rama: el borrador y el que no tiene rama no cuentan', `=${ac.data.matches}`);

const fila = (id) => ac.data.players?.find((p) => p.id === id);
const cifras = (id) => resumen(fila(id));
ok(!fila(ERROR), 'el alta equivocada ya no está en el acumulado');
ok(cifras(T1) === '4/3/0/1', 'Toño: 3 presentes, 0 ausentes (el borrador no cuenta), 1 sin marcar', `=${cifras(T1)}`);
ok(cifras(T2) === '4/2/1/1', 'Beto: 2, 1 y 1', `=${cifras(T2)}`);
ok(cifras(T3) === '4/1/1/2', 'Chuy: 1, 1 y 2', `=${cifras(T3)}`);
ok(cifras(VUELVE) === '4/1/1/2', 'Rafa, que volvió: se mide contra los cuatro', `=${cifras(VUELVE)}`);
ok(cifras(FUERA) === '3/1/0/2',
  'Nacho, que se fue hoy, se mide contra 3: no arrastra el partido de mañana como pendiente', `=${cifras(FUERA)}`);
ok(cifras(SE_VA) === '4/1/1/2',
  'Memo, que se fue hoy pero tiene marca mañana, se mide contra 4: ese partido sí lo enseña en su lista', `=${cifras(SE_VA)}`);

ok(ac.data.players.every((p) => p.presentes + p.ausentes <= p.convocables),
  'nadie tiene más marcas que partidos convocables', JSON.stringify(ac.data.players.map((p) => [p.id, resumen(p)])));
const llavesDeFila = Object.keys(fila(T1) || {}).sort().join();
ok(llavesDeFila === 'ausentes,convocables,first_name,id,jersey_number,last_name,position,presentes,sin_marcar',
  'cada renglón trae las tres cifras y nada más: ni porcentaje ni veredicto (regla 10)', `=${llavesDeFila}`);

// La prueba de fondo: el acumulado tiene que contar lo mismo que las listas de
// cada partido. Son dos consultas que escriben la misma regla dos veces.
const partidosDeA = [M1, M_SOLO, M_NOCHE, M_MANANA];
const listas = [];
for (const id of partidosDeA) listas.push(deEquipo(await lista(id, LIGA), TEAM_A));
const desdeListas = new Map();
for (const l of listas) {
  for (const p of l.roster) {
    const c = desdeListas.get(p.id) || { convocables: 0, presentes: 0, ausentes: 0 };
    c.convocables += 1;
    if (p.status === 'present') c.presentes += 1;
    if (p.status === 'absent') c.ausentes += 1;
    desdeListas.set(p.id, c);
  }
}
const distintos = ac.data.players.filter((p) => {
  const c = desdeListas.get(p.id) || { convocables: 0, presentes: 0, ausentes: 0 };
  return c.convocables !== p.convocables || c.presentes !== p.presentes || c.ausentes !== p.ausentes;
});
ok(distintos.length === 0,
  'por cada jugador, el acumulado dice lo mismo que la suma de las listas de sus cuatro partidos',
  JSON.stringify(distintos.map((p) => ({ id: p.id, acumulado: resumen(p), listas: desdeListas.get(p.id) }))));

await pasar(M1, TEAM_A, [P(T1), P(T2), P(T3), P(VUELVE), A(SE_VA), P(FUERA)], VISOR);
const trasCorregir = await acumulado(TEAM_A, LIGA);
ok(resumen(trasCorregir.data.players?.find((p) => p.id === T3)) === '4/2/0/2',
  'corregir un pase de lista corrige el acumulado solo: no se guarda en ningún lado (regla 4)',
  `=${resumen(trasCorregir.data.players?.find((p) => p.id === T3))}`);

// ── 8. Nada de esto es público ────────────────────────────────────────────

console.log('\n=== 8. El roster publicado y la tarjeta no traen la asistencia ===');
const publico = await call(`/leagues/matches/${M1}/teams/${TEAM_A}/roster`, { token: LIGA });
ok(publico.status === 200 && publico.data.roster?.length > 0,
  'el roster del partido se abre (la categoría lo publica; la liga sin publicar lo ve su dueño)', `=${publico.status}`);
const columnas = [...new Set((publico.data.roster || []).flatMap((p) => Object.keys(p)))].sort().join();
ok(columnas === 'first_name,id,jersey_number,last_name,position',
  'y trae nombre, número y posición, nada más: ni la marca, ni quién la puso, ni cuándo', `=${columnas}`);
const anonimo = await call(`/leagues/matches/${M1}/teams/${TEAM_A}/roster`);
ok(anonimo.status === 404, 'sin sesión, una liga sin publicar no enseña ni el roster', `=${anonimo.status}`);

const llaves = (obj, acc = new Set()) => {
  if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) { acc.add(k); llaves(v, acc); }
  return acc;
};
const DE_ASISTENCIA = ['marked_at', 'marked_by', 'presentes', 'ausentes', 'sin_marcar', 'convocables', 'attendance'];
const tarjeta = await call(`/players/${T3}/card`, { token: LIGA });
const enTarjeta = [...llaves(tarjeta.data)].filter((k) => DE_ASISTENCIA.includes(k));
ok(tarjeta.status === 200 && enTarjeta.length === 0, 'la tarjeta del jugador tampoco la trae', `=${tarjeta.status} ${enTarjeta.join()}`);

// ── 9. La marca es del equipo que la puso ─────────────────────────────────

console.log('\n=== 9. Un jugador con renglón en dos rivales: la marca es del equipo que la puso ===');
// Pablo está de baja en LOBOS desde hoy y activo en TOROS, y mañana se
// enfrentan: así lo dejaba la ruta que movía jugadores. Tiene membresía en los
// dos equipos y una sola fila posible por partido. Contra el código de antes
// del 2026-12-06 esta sección marca 6 fallas (y la 7, otras 2).
const PABLO = await nuevoJugador(TEAM_B, 'Pablo', 30);
await call(`/players/branches/${BRANCH}/teams/${TEAM_B}/roster/${PABLO}`, { method: 'DELETE', token: LIGA });
await otraMembresia(PABLO, TEAM_C);
const M_DUELO = await partido(NOMBRE_B, NOMBRE_C, `${manana}T12:00`);
const antesDelDuelo = await lista(M_DUELO, VISOR);
ok(!idsDe(deEquipo(antesDelDuelo, TEAM_B)).includes(PABLO) && idsDe(deEquipo(antesDelDuelo, TEAM_C)).includes(PABLO),
  'en el partido de mañana está solo en la lista de TOROS');

await pasar(M_DUELO, TEAM_C, [P(PABLO), P(C1)], VISOR);
const trasToros = await lista(M_DUELO, VISOR);
ok(!idsDe(deEquipo(trasToros, TEAM_B)).includes(PABLO),
  'el presente que le puso TOROS no lo regresa a la lista de LOBOS', JSON.stringify(idsDe(deEquipo(trasToros, TEAM_B))));

const vaciaLobos = await pasar(M_DUELO, TEAM_B, [], VISOR);
ok(vaciaLobos.data.desmarcadas === 0, 'la lista vacía de LOBOS no le quita nada a TOROS', `=${vaciaLobos.data.desmarcadas}`);

// La lista que LOBOS capturó sin señal antes de la baja, y que llega después.
const pisa = await pasar(M_DUELO, TEAM_B, [A(PABLO), P(R1)], VISOR);
ok(pisa.status === 200 && pisa.data.guardadas === 1 && pisa.data.ignoradas === 1,
  'una falta de LOBOS no pisa el presente de TOROS: ese renglón se ignora y lo demás se guarda',
  JSON.stringify({ s: pisa.status, g: pisa.data.guardadas, i: pisa.data.ignoradas }));
const { rows: [marcaDePablo] } = await pool.query('SELECT team_id, status FROM match_attendance WHERE match_id=$1 AND player_id=$2', [M_DUELO, PABLO]);
ok(marcaDePablo?.team_id === TEAM_C && marcaDePablo?.status === 'present',
  'en la base sigue siendo presente, y de TOROS', JSON.stringify(marcaDePablo));
ok(renglon(deEquipo(await lista(M_DUELO, VISOR), TEAM_C), PABLO)?.status === 'present', 'y así lo sigue viendo TOROS');

const pabloEn = async (teamId) => (await acumulado(teamId, LIGA)).data.players?.find((p) => p.id === PABLO);
const enToros = await pabloEn(TEAM_C);
const enLobos = await pabloEn(TEAM_B);
ok(enToros?.presentes === 1, 'el acumulado de TOROS le cuenta su presente', `=${resumen(enToros)}`);
ok(enLobos && enLobos.presentes === 0 && enLobos.ausentes === 0,
  'y el de LOBOS no le suma la marca que le puso otro equipo', `=${resumen(enLobos)}`);

// ── 10. Un roster es un documento, no un perfil ───────────────────────────

console.log('\n=== 10. Nadie se lleva a un jugador de otro roster por su id ===');
await pool.query("UPDATE players SET curp = 'XEXX010101HNEXXXA4', birth_date = '2010-01-01' WHERE id = $1", [T1]);
const filasDe = async (id) => (await pool.query(
  'SELECT team_id, branch_id, end_date FROM player_team_memberships WHERE player_id=$1 ORDER BY id', [id])).rows;
const antesDeMover = JSON.stringify(await filasDe(T1));

// La liga vecina, con su equipo y su rama, intenta traerse a Toño: hasta el
// 2026-12-29 esto respondía 201, con su CURP y su fecha de nacimiento.
const seLoLleva = await call(`/players/branches/${BRANCH2}/teams/${TEAM_OTRA}/roster/${T1}/move`, { method: 'POST', token: OTRA, body: {} });
ok(seLoLleva.status === 404 && !JSON.stringify(seLoLleva.data ?? '').includes('XEXX010101'),
  'una liga vecina no puede mover a su equipo a un jugador de otra: la ruta no existe', `=${seLoLleva.status}`);
const nuestraLiga = await call(`/players/branches/${BRANCH}/teams/${TEAM_C}/roster/${T1}/move`, { method: 'POST', token: LIGA, body: {} });
ok(nuestraLiga.status === 404, 'ni su propia liga entre dos equipos suyos: no hay traspasos', `=${nuestraLiga.status}`);
ok(JSON.stringify(await filasDe(T1)) === antesDeMover, 'y Toño sigue en su roster, tal como estaba');

// Anotarle estadísticas por su id hacía que el box score, que es público,
// contestara con su nombre aunque su roster fuera privado.
const anotado = await call(`/players/matches/${M_OTRA}/stats/${T1}`, { method: 'PUT', token: OTRA, body: { team_id: TEAM_OTRA, pass_yards: 10 } });
ok(anotado.status === 404 && !JSON.stringify(anotado.data).includes(`De${stamp}`),
  'la liga vecina no le anota estadísticas en un partido suyo', `=${anotado.status} ${JSON.stringify(anotado.data)}`);
const cuadro = await call(`/plays/matches/${M_OTRA}/box-score`);
ok(cuadro.status === 200 && cuadro.data.players.length === 0, 'y el box score de ese partido no enseña a nadie', `=${cuadro.data.players?.length}`);
const propio = await call(`/players/matches/${M1}/stats/${FUERA}`, { method: 'PUT', token: LIGA, body: { team_id: TEAM_A, pass_yards: 10 } });
ok(propio.status === 200, 'a quien ya salió del roster sí se le anota el partido que jugó', `=${propio.status}`);

console.log(`\n${fail === 0 ? '✅' : '❌'}  ${pass} OK · ${fail} fallas\n`);
await pool.end();
process.exit(fail === 0 ? 0 : 1);
