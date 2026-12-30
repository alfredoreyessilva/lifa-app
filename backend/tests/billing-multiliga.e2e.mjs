// Un equipo que juega en DOS ligas, y las dos le cobran — README, "Un equipo
// puede deberle a varias ligas" y "Un equipo vive en varias ligas".
//
// Las secciones 3 y 10 a 15 son la segunda mitad (PD-07, 2026-12-29): cómo entra
// a otra liga —lo invitan y acepta—, qué deja de poder la que lo creó cuando lo
// entrega, que nadie borre un equipo que ya juega en otra, y que el que decidió
// salir en el home siga saliendo aunque entre a una liga sin publicar.
//
// Por qué existe y no bastaban las unitarias: todo lo que aquí se prueba es una
// consulta contra Postgres. Que la membresía sea `league_teams` y no
// `teams.league_id`, que los dos libros no se mezclen, y que una deuda no se
// esconda cuando la liga saca al equipo de su roster — nada de eso se puede
// tocar con una función pura.
//
// Se crea sus propios datos y se puede correr varias veces. Instrucciones en
// tests/README.md (backend en :4100 con la DATABASE_URL de una rama de Neon).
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

const crearLiga = async (token, nombre) => {
  const r = await call('/leagues', { method: 'POST', token, body: { name: nombre, state: 'CIUDAD DE MEXICO' } });
  return r.data.league?.id ?? r.data.id;
};
const cargar = (token, ligaId, teamId, monto, concepto) => call(`/billing/leagues/${ligaId}/charges`, {
  method: 'POST', token,
  body: { category: 'inscripcion', concept: concepto, due_date: '2026-12-31', items: [{ team_id: teamId, amount: monto }] },
});

console.log('\n=== 1. Dos ligas distintas y un equipo de la primera ===');
const A = await alta('LigaA');
const B = await alta('LigaB');
const REP = await alta('RepEq');

const LIGA_A = await crearLiga(A, `Liga A ${stamp}`);
const LIGA_B = await crearLiga(B, `Liga B ${stamp}`);
const tm = await call(`/manage/leagues/${LIGA_A}/teams`, { method: 'POST', token: A, body: { name: `Equipo Dos Ligas ${stamp}` } });
const TEAM = tm.data.team?.id ?? tm.data.id;
ok(!!LIGA_A && !!LIGA_B && !!TEAM, 'dos ligas y un equipo', `A=${LIGA_A} B=${LIGA_B} T=${TEAM}`);

// La pieza que antes no existía: crear el equipo lo da de alta en league_teams
// de una vez, sin esperar al backfill del próximo arranque del servidor.
const { rows: membresias } = await pool.query('SELECT league_id FROM league_teams WHERE team_id=$1', [TEAM]);
ok(membresias.length === 1 && membresias[0].league_id === LIGA_A,
  'crear el equipo ya lo dejó en league_teams, sin reiniciar el servidor', JSON.stringify(membresias));

console.log('\n=== 2. La liga B no le puede cobrar a un equipo que no es suyo ===');
const ajeno = await cargar(B, LIGA_B, TEAM, 999, 'Cargo indebido');
ok(ajeno.status === 400, 'la B recibe 400: el equipo no está en su roster', `=${ajeno.status}`);

console.log('\n=== 3. El equipo entra también a la liga B: lo invita, y contesta quien lo administra ===');
const invitar = (token, ligaId, teamId) => call(`/league-invites/leagues/${ligaId}`, { method: 'POST', token, body: { team_id: teamId } });
const contestar = (token, id, que) => call(`/league-invites/${id}/${que}`, { method: 'POST', token });
const buscar = (token, ligaId, q) => call(`/league-invites/leagues/${ligaId}/teams?q=${encodeURIComponent(q)}`, { token });
const arbol = async (token, ligaId) => (await call(`/leagues/${ligaId}/tree`, { token })).data;
const publicar = (ligaId, si) => pool.query('UPDATE leagues SET is_public = $2 WHERE id = $1', [ligaId, si]);
const membresiasDe = async (teamId) => (await pool.query(
  'SELECT league_id FROM league_teams WHERE team_id=$1 ORDER BY league_id', [teamId])).rows.map((r) => r.league_id);
const avisos = async (tipo, id, clase) => (await pool.query(
  'SELECT title, body, data FROM notifications WHERE recipient_type=$1 AND recipient_id=$2 AND type=$3 ORDER BY id', [tipo, id, clase])).rows;

const aLaFuerza = await call(`/leagues/${LIGA_B}/roster`, { method: 'POST', token: B, body: { team_id: TEAM } });
ok(aLaFuerza.status === 404, 'agregarlo sin preguntarle ya no se puede: la ruta no existe', `=${aLaFuerza.status}`);
const buscadorViejo = await call(`/manage/teams/search?q=Equipo Dos`, { token: B });
ok(buscadorViejo.status === 404, 'ni buscar a cualquier equipo con todos sus datos', `=${buscadorViejo.status}`);

// La liga A está sin publicar: para la B, su equipo no existe.
const aCiegas = await buscar(B, LIGA_B, `dos ligas ${stamp}`);
const invAciegas = await invitar(B, LIGA_B, TEAM);
ok(aCiegas.data.teams?.length === 0 && invAciegas.status === 404,
  'un equipo de una liga sin publicar no sale en la búsqueda, y por su id contesta 404', `=${JSON.stringify(aCiegas.data)} ${invAciegas.status}`);

await publicar(LIGA_A, true);
const hallado = (await buscar(B, LIGA_B, `dos ligas ${stamp}`)).data.teams?.[0];
ok(hallado?.id === TEAM && hallado.leagues.join().toUpperCase() === `LIGA A ${stamp}`,
  'publicada, la B lo encuentra y lee en qué liga juega', JSON.stringify(hallado));
ok(Object.keys(hallado || {}).sort().join() === 'city,id,institution,is_invited,is_member,joins_directly,leagues,logo_url,name,self_managed',
  'y nada más: ni contacto, ni links, ni quién es su dueño', Object.keys(hallado || {}).join());
const ajenoInvita = await invitar(REP, LIGA_B, TEAM);
ok(ajenoInvita.status === 403, 'quien no es de la liga no invita en su nombre', `=${ajenoInvita.status}`);

const inv1 = await invitar(B, LIGA_B, TEAM);
ok(inv1.status === 201 && inv1.data.joined === false && !!inv1.data.invite?.id, 'la B lo invita', `=${inv1.status} ${JSON.stringify(inv1.data)}`);
ok((await membresiasDe(TEAM)).join() === String(LIGA_A), 'y todavía no es de la B: falta que contesten');
const dosVeces = await invitar(B, LIGA_B, TEAM);
ok(dosVeces.status === 409, 'no se manda otra mientras no contesten', `=${dosVeces.status}`);
ok((await buscar(B, LIGA_B, `dos ligas ${stamp}`)).data.teams?.[0]?.is_invited === true, 'y la búsqueda lo dice');

// Sin entregar, contesta la liga que lo creó.
const avisoA = await avisos('league', LIGA_A, 'league_team_invite');
ok(avisoA.length === 1 && avisoA[0].data.url === `/panel/liga/${LIGA_A}/estructura?seccion=equipos` && (await avisos('team', TEAM, 'league_team_invite')).length === 0,
  'el aviso le llega a la A, que lo administra, y lleva a Equipos', JSON.stringify(avisoA));
const panelA = (await arbol(A, LIGA_A)).team_invites, panelB = (await arbol(B, LIGA_B)).team_invites;
ok(panelA?.received.length === 1 && panelA.received[0].id === inv1.data.invite.id && panelA.received[0].league.id === LIGA_B && panelA.sent.length === 0,
  'el panel de la A la enseña por contestar', JSON.stringify(panelA));
ok(panelB?.sent.length === 1 && panelB.sent[0].team.id === TEAM && panelB.received.length === 0, 'y el de la B, como enviada', JSON.stringify(panelB));
ok((await contestar(B, inv1.data.invite.id, 'accept')).status === 403, 'la B no se puede contestar sola');
ok((await contestar(REP, inv1.data.invite.id, 'accept')).status === 403, 'ni alguien que no administra al equipo');

const siA = await contestar(A, inv1.data.invite.id, 'accept');
ok(siA.status === 200 && siA.data.accepted === true, 'la A acepta por su equipo', `=${siA.status} ${JSON.stringify(siA.data)}`);
ok((await membresiasDe(TEAM)).join() === [LIGA_A, LIGA_B].sort((x, y) => x - y).join(), 'ahora es miembro de las dos');
ok((await contestar(A, inv1.data.invite.id, 'decline')).status === 409, 'una invitación se contesta una sola vez');
const respuestaB = await avisos('league', LIGA_B, 'league_team_answer');
ok(respuestaB.length === 1 && respuestaB[0].data.accepted === true, 'a la B le llega la respuesta', JSON.stringify(respuestaB));

const filaB = (await arbol(B, LIGA_B)).teams.find((t) => t.id === TEAM);
const filaA = (await arbol(A, LIGA_A)).teams.find((t) => t.id === TEAM);
ok(filaA?.managed_here === true && filaA.self_managed === false && filaA.managed_by_league_name === null, 'en el panel de la A, lo administra ella', JSON.stringify([filaA?.managed_here, filaA?.self_managed]));
ok(filaB?.managed_here === false && filaB.self_managed === false && /liga a/i.test(filaB.managed_by_league_name || ''), 'en el de la B, lo administra la A', JSON.stringify([filaB?.managed_here, filaB?.managed_by_league_name]));
ok((await call(`/manage/teams/${TEAM}`, { method: 'PUT', token: B, body: { city: 'Tijuana' } })).status === 403, 'y la B no le edita el perfil');
ok((await call(`/manage/teams/${TEAM}`, { method: 'PUT', token: A, body: { city: 'Puebla' } })).status === 200, 'la A sí, mientras no lo entregue');

console.log('\n=== 4. Las dos le cobran, y los libros no se mezclan ===');
ok((await cargar(A, LIGA_A, TEAM, 1000, 'Inscripción A')).status === 201, 'la A le carga 1000');
ok((await cargar(B, LIGA_B, TEAM, 300, 'Inscripción B')).status === 201, 'la B le carga 300');

// Entregar el equipo para que su representante sea quien lo consulte: es el
// caso real, el tesorero del equipo mirando sus dos cuentas.
const inv = await call(`/invites/teams/${TEAM}`, { method: 'POST', token: A });
await call(`/invites/${inv.data.token}/claim`, { method: 'POST', token: REP });

const lista = await call(`/billing/teams/${TEAM}/leagues`, { token: REP });
ok(lista.status === 200 && lista.data.leagues.length === 2, 'el equipo ve SUS DOS ligas', JSON.stringify(lista.data.leagues?.map((l) => l.name)));
const sA = lista.data.leagues.find((l) => l.id === LIGA_A);
const sB = lista.data.leagues.find((l) => l.id === LIGA_B);
ok(Number(sA.balance) === -1000, 'debe 1000 a la A', `=${sA.balance}`);
ok(Number(sB.balance) === -300, 'y 300 a la B — cada libro por su lado', `=${sB.balance}`);

console.log('\n=== 4b. Entregado, la liga que lo creó ya no lo administra ===');
const perfilA = await call(`/manage/teams/${TEAM}`, { method: 'PUT', token: A, body: { city: 'Toluca' } });
ok(perfilA.status === 403 && /se administra solo/.test(perfilA.data.error || ''), 'la A ya no edita su perfil, y la respuesta dice por qué', `=${perfilA.status} ${JSON.stringify(perfilA.data)}`);
const cuentasA = await call(`/billing/teams/${TEAM}/leagues`, { token: A });
ok(cuentasA.status === 403, 'ni ve lo que el equipo le debe a la B', `=${cuentasA.status}`);
const pagoDeA = await call(`/billing/teams/${TEAM}/report-payment`, { method: 'POST', token: A, body: { league_id: LIGA_B, amount: 1, payment_method: 'efectivo' } });
ok(pagoDeA.status === 403, 'ni reporta pagos en su nombre', `=${pagoDeA.status}`);
ok((await call(`/billing/leagues/${LIGA_A}/overview`, { token: A })).data.teams?.some((t) => (t.team_id ?? t.id) === TEAM), 'su propia cuenta con él la sigue viendo en Cobranza');
ok((await call(`/manage/teams/${TEAM}`, { method: 'PUT', token: REP, body: { city: 'Mérida' } })).status === 200, 'el equipo edita el suyo');
const yo = (await call('/auth/me', { token: REP })).data.teams?.find((t) => t.id === TEAM);
ok(yo?.leagues.map((l) => l.id).sort((x, y) => x - y).join() === [LIGA_A, LIGA_B].sort((x, y) => x - y).join() && yo.has_league_account === true,
  '"Mi panel" le dice sus dos ligas', JSON.stringify(yo?.leagues));
ok(yo?.my_permissions.includes('participacion'), 'y que puede contestar invitaciones');

console.log('\n=== 5. Con dos ligas, no se adivina cuál ===');
const sinDecir = await call(`/billing/teams/${TEAM}/statement`, { token: REP });
ok(sinDecir.status === 400, 'el estado de cuenta sin league_id da 400, no una liga al azar', `=${sinDecir.status}`);
const conA = await call(`/billing/teams/${TEAM}/statement?league_id=${LIGA_A}`, { token: REP });
ok(conA.status === 200 && Number(conA.data.balance) === -1000, 'con league_id sí responde, y es el de esa liga', `=${conA.data.balance}`);
ok(conA.data.entries.length === 1 && Number(conA.data.entries[0].amount) === 1000,
  'y solo trae los movimientos de la A', JSON.stringify(conA.data.entries.map((e) => e.amount)));
const ajena = await call(`/billing/teams/${TEAM}/statement?league_id=999999`, { token: REP });
ok(ajena.status === 404, 'una liga con la que no tiene cuenta da 404', `=${ajena.status}`);

console.log('\n=== 6. Un pendiente a la vez POR LIGA, no por equipo ===');
const pagoA = await call(`/billing/teams/${TEAM}/report-payment`, {
  method: 'POST', token: REP, body: { league_id: LIGA_A, amount: 500, payment_method: 'transferencia' },
});
ok(pagoA.status === 201, 'reporta un pago a la A', `=${pagoA.status}`);
const repetirA = await call(`/billing/teams/${TEAM}/report-payment`, {
  method: 'POST', token: REP, body: { league_id: LIGA_A, amount: 100, payment_method: 'efectivo' },
});
ok(repetirA.status === 409, 'un segundo pago a la MISMA liga da 409', `=${repetirA.status}`);
const pagoB = await call(`/billing/teams/${TEAM}/report-payment`, {
  method: 'POST', token: REP, body: { league_id: LIGA_B, amount: 300, payment_method: 'efectivo' },
});
ok(pagoB.status === 201, 'pero a la OTRA liga sí puede — la bandeja es de cada quien', `=${pagoB.status}`);

console.log('\n=== 7. Retirar un pago retira el de SU liga, no el de la otra ===');
const retirarA = await call(`/billing/teams/${TEAM}/withdraw-payment`, { method: 'POST', token: REP, body: { league_id: LIGA_A } });
ok(retirarA.status === 200, 'retira el de la A', `=${retirarA.status}`);
const { rows: pendientes } = await pool.query(
  "SELECT league_id, status FROM team_ledger_entries WHERE team_id=$1 AND kind='payment' ORDER BY id", [TEAM]
);
const enA = pendientes.filter((r) => r.league_id === LIGA_A);
const enB = pendientes.filter((r) => r.league_id === LIGA_B);
ok(enA.length > 0 && enA.every((r) => r.status === 'withdrawn'), 'el de la A quedó retirado', JSON.stringify(enA));
ok(enB.length === 1 && enB[0].status === 'pending',
  'y el de la B SIGUE pendiente — este era el bug latente', JSON.stringify(enB));

console.log('\n=== 8. Sacarlo del roster no le esconde la deuda ===');
const sacar = await call(`/leagues/${LIGA_B}/roster/${TEAM}`, { method: 'DELETE', token: B });
ok(sacar.status === 200, 'la B lo saca de su roster', `=${sacar.status}`);
const { rows: unaSola } = await pool.query('SELECT league_id FROM league_teams WHERE team_id=$1', [TEAM]);
ok(unaSola.length === 1, 'ya no es miembro de la B', JSON.stringify(unaSola.map((r) => r.league_id)));

const despues = await call(`/billing/teams/${TEAM}/leagues`, { token: REP });
const bDespues = despues.data.leagues.find((l) => l.id === LIGA_B);
ok(!!bDespues, 'pero la B SIGUE en su lista de cuentas: la deuda no se esconde', JSON.stringify(despues.data.leagues?.map((l) => l.name)));
ok(bDespues && bDespues.is_member === false, 'marcada como "ya no eres miembro"', JSON.stringify({ is_member: bDespues?.is_member }));
ok(bDespues && Number(bDespues.balance) === -300, 'y con su saldo intacto', `=${bDespues?.balance}`);

console.log('\n=== 9. Pero ya no recibe cargos nuevos de esa liga ===');
const nuevoCargo = await cargar(B, LIGA_B, TEAM, 50, 'Cargo tardío');
ok(nuevoCargo.status === 400, 'la B ya no le puede cargar nada', `=${nuevoCargo.status}`);

console.log('\n=== 10. De regreso a la B: entregado, contesta el equipo ===');
const rama = async (token, ligaId) => {
  const t = await call(`/leagues/${ligaId}/tournaments`, { method: 'POST', token, body: { name: `Torneo ${stamp}`, year: 2026 } });
  const c = await call(`/leagues/tournaments/${t.data.id}/categories`, { method: 'POST', token, body: { name: `Mayor ${stamp}` } });
  const b = await call(`/manage/categories/${c.data.id}/branches`, { method: 'POST', token, body: { name: 'Varonil' } });
  return b.data.branch?.id ?? b.data.id;
};
const RAMA_B = await rama(B, LIGA_B);
const inscribirB = (teamId) => call(`/manage/branches/${RAMA_B}/teams`, { method: 'POST', token: B, body: { team_id: teamId } });
const sinPermiso = await inscribirB(TEAM);
ok(sinPermiso.status === 409, 'fuera de la liga, la B no lo puede inscribir en una rama', `=${sinPermiso.status} ${JSON.stringify(sinPermiso.data)}`);

const inv2 = await invitar(B, LIGA_B, TEAM);
ok(inv2.status === 201 && (await avisos('team', TEAM, 'league_team_invite')).length === 1, 'la B lo vuelve a invitar, y ahora el aviso le llega al equipo', `=${inv2.status}`);
const pendientesDe = (token) => call(`/league-invites/teams/${TEAM}`, { token });
const suyas = await pendientesDe(REP);
ok(suyas.status === 200 && suyas.data.invites?.length === 1 && suyas.data.invites[0].league.id === LIGA_B, 'el equipo la ve en su panel', JSON.stringify(suyas.data));
ok((await pendientesDe(A)).status === 403, 'la A ya no ve quién más lo invita');
ok((await contestar(A, inv2.data.invite.id, 'accept')).status === 403, 'ni contesta por él');
const cancela = await call(`/league-invites/leagues/${LIGA_B}/${inv2.data.invite.id}`, { method: 'DELETE', token: B });
ok(cancela.status === 200 && (await pendientesDe(REP)).data.invites?.length === 0, 'la B la cancela y desaparece del panel del equipo', `=${cancela.status}`);
ok((await contestar(REP, inv2.data.invite.id, 'accept')).status === 409, 'y ya no se puede aceptar');

const inv3 = await invitar(B, LIGA_B, TEAM);
const no = await contestar(REP, inv3.data.invite?.id, 'decline');
ok(no.status === 200 && no.data.accepted === false && !(await membresiasDe(TEAM)).includes(LIGA_B), 'el equipo dice que no, y no entra', `=${no.status}`);
const inv4 = await invitar(B, LIGA_B, TEAM);
const si = await contestar(REP, inv4.data.invite?.id, 'accept');
ok(si.status === 200 && (await membresiasDe(TEAM)).includes(LIGA_B), 'invitado otra vez, acepta y entra', `=${si.status}`);
ok((await avisos('league', LIGA_B, 'league_team_answer')).length === 3, 'la B recibió sus tres respuestas');
ok((await inscribirB(TEAM)).status === 201, 'y ahora sí lo inscribe en su rama');

console.log('\n=== 11. El roster es de cada liga ===');
const rosterB = `/players/branches/${RAMA_B}/teams/${TEAM}/roster`;
ok((await call(rosterB, { method: 'POST', token: B, body: { first_name: 'Rosa', last_name: `De${stamp}`, curp: 'XEXX010101MNEXXXA8' } })).status === 201, 'la B captura en el roster de su rama');
const loVeElEquipo = await call(rosterB, { token: REP });
ok(loVeElEquipo.status === 200 && JSON.stringify(loVeElEquipo.data).includes('XEXX010101'), 'el equipo lo ve completo', `=${loVeElEquipo.status}`);
ok((await call(rosterB, { token: A })).status === 403, 'la A no ve el roster que el equipo tiene en la B');
const ramasDelEquipo = await call(`/players/teams/${TEAM}/branches`, { token: REP });
ok(ramasDelEquipo.data.branches?.length === 1 && ramasDelEquipo.data.branches[0].league_id === LIGA_B, 'y el equipo lee de qué liga es cada roster', JSON.stringify(ramasDelEquipo.data));

// Los ajustes de las cuotas del club viven en la fila del equipo, y por eso le
// llegaban a la liga con lo demás: si cobra mensualidad, qué día y desde cuándo.
const cobra = await call(`/player-billing/teams/${TEAM}/settings`, { method: 'PATCH', token: REP, body: { monthly_charge_enabled: true, monthly_charge_day: 5 } });
const loQueRecibe = async (token, liga) => {
  const lecturas = await Promise.all([`/leagues/${liga}/tree`, `/leagues/${liga}/roster`, `/manage/leagues/${liga}/manage`].map((ruta) => call(ruta, { token })));
  const filas = lecturas.map(({ data }) => (Array.isArray(data) ? data : data.teams ?? []).find((t) => t.id === TEAM));
  return { esta: filas.every(Boolean), ajustes: filas.flatMap((f) => Object.keys(f ?? {})).filter((c) => /monthly_charge|player_billing/.test(c)) };
};
const recibeA = await loQueRecibe(A, LIGA_A);
const recibeB = await loQueRecibe(B, LIGA_B);
ok(cobra.status === 200 && recibeA.esta && recibeB.esta && recibeA.ajustes.length === 0 && recibeB.ajustes.length === 0,
  'el club cobra una mensualidad y ninguna de sus ligas se entera', `=${cobra.status} ${JSON.stringify({ recibeA, recibeB })}`);

console.log('\n=== 12. La liga que lo creó regresa a uno suyo sin preguntar ===');
const nuevoDeA = async (nombre) => {
  const r = await call(`/manage/leagues/${LIGA_A}/teams`, { method: 'POST', token: A, body: { name: `${nombre} ${stamp}` } });
  return r.data.team?.id ?? r.data.id;
};
const PROPIO = await nuevoDeA('Propio');
await call(`/leagues/${LIGA_A}/roster/${PROPIO}`, { method: 'DELETE', token: A });
const suyo = (await buscar(A, LIGA_A, `propio ${stamp}`)).data.teams?.[0];
ok(suyo?.id === PROPIO && suyo.joins_directly === true && suyo.is_member === false, 'sacado de su liga, lo encuentra ella', JSON.stringify(suyo));
ok((await buscar(B, LIGA_B, `propio ${stamp}`)).data.teams?.length === 0, 'y la B no');
const regresa = await invitar(A, LIGA_A, PROPIO);
ok(regresa.status === 201 && regresa.data.joined === true && (await membresiasDe(PROPIO)).join() === String(LIGA_A), 'entra directo, sin invitación', JSON.stringify(regresa.data));

console.log('\n=== 13. Entregarlo con una invitación pendiente: contesta el equipo ===');
const inv5 = await invitar(B, LIGA_B, PROPIO);
const entrega = await call(`/invites/teams/${PROPIO}`, { method: 'POST', token: A });
await call(`/invites/${entrega.data.token}/claim`, { method: 'POST', token: REP });
ok((await contestar(A, inv5.data.invite.id, 'accept')).status === 403, 'la A ya no puede contestar por él');
ok((await arbol(A, LIGA_A)).team_invites?.received.length === 0, 'y ya no le sale por contestar');
ok((await contestar(REP, inv5.data.invite.id, 'accept')).status === 200, 'contesta el equipo, que ya se administra solo');

console.log('\n=== 14. Nadie borra un equipo que ya juega en otra liga ===');
const COMPARTIDO = await nuevoDeA('Compartido');
const inv6 = await invitar(B, LIGA_B, COMPARTIDO);
await contestar(A, inv6.data.invite.id, 'accept');
await cargar(B, LIGA_B, COMPARTIDO, 700, 'Inscripción B');
const borrar = (id) => call(`/manage/teams/${id}`, { method: 'DELETE', token: A });
const noSeBorra = await borrar(COMPARTIDO);
ok(noSeBorra.status === 409 && /otra liga/.test(noSeBorra.data.error || ''), 'la A no puede eliminar uno sin entregar que ya juega en la B', `=${noSeBorra.status} ${JSON.stringify(noSeBorra.data)}`);
await call(`/leagues/${LIGA_B}/roster/${COMPARTIDO}`, { method: 'DELETE', token: B });
ok((await borrar(COMPARTIDO)).status === 409, 'ni cuando la B ya lo sacó: su cuenta con ella sigue abierta');
const { rows: [{ n: cargosB }] } = await pool.query('SELECT COUNT(*)::int AS n FROM team_ledger_entries WHERE team_id=$1 AND league_id=$2', [COMPARTIDO, LIGA_B]);
ok(cargosB === 1, 'el libro de la B quedó intacto', `=${cargosB}`);
const SOLO_DE_A = await nuevoDeA('Solo');
await cargar(A, LIGA_A, SOLO_DE_A, 10, 'Cargo propio');
ok((await borrar(SOLO_DE_A)).status === 200, 'uno que solo es suyo sí se elimina, aunque tenga movimientos');
await publicar(LIGA_A, false);

console.log('\n=== 15. El que decidió salir en el home sigue saliendo aunque entre a una liga sin publicar ===');
const nace = await call('/manage/teams', { method: 'POST', token: REP, body: { name: `Independiente ${stamp}`, show_on_platform: true } });
const INDEP = nace.data.team?.id ?? nace.data.id;
const enElHome = async (id) => (await call('/leagues/all-teams')).data.find((t) => t.id === id);
const mostrar = (si) => call(`/manage/teams/${INDEP}`, { method: 'PUT', token: REP, body: { show_on_platform: si } });
ok(!!(await enElHome(INDEP)), 'uno independiente que se muestra sale en el home', `=${nace.status}`);
const inv7 = await invitar(B, LIGA_B, INDEP);
await contestar(REP, inv7.data.invite?.id, 'accept');
const trasEntrar = await enElHome(INDEP);
ok((await membresiasDe(INDEP)).join() === String(LIGA_B) && !!trasEntrar, 'acepta la invitación de la B, que no está publicada, y no desaparece', JSON.stringify(trasEntrar));
ok(trasEntrar?.league_id === null, 'y el home no dice que juega en ella', `=${trasEntrar?.league_id}`);
const enSuPanel = (await call('/auth/me', { token: REP })).data.teams?.find((t) => t.id === INDEP);
ok(enSuPanel?.leagues?.length === 1 && enSuPanel.leagues[0].is_public === false, 'su panel sabe que esa liga no está publicada: la decisión sigue siendo suya', JSON.stringify(enSuPanel?.leagues));
await mostrar(false);
ok(!(await enElHome(INDEP)), 'se quita del home y deja de salir');
await publicar(LIGA_B, true);
ok((await enElHome(INDEP))?.league_id === LIGA_B, 'publicada la liga, sale por ella aunque él no se muestre');
await publicar(LIGA_B, false);
ok(!(await enElHome(INDEP)) && !(await enElHome(TEAM)), 'y sin publicar, los que no decidieron mostrarse no salen');
await mostrar(true);
ok(!!(await enElHome(INDEP)), 'vuelve a mostrarse, ya jugando en ella');

console.log(`\n========  ${pass} ok, ${fail} fallas  ========`);
await pool.end();
process.exit(fail ? 1 : 0);
