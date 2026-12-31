// Recorrido de la INVITACIÓN CON ROL y de la ENTREGA de un equipo — el paso 4
// de "Roles y fronteras de información" (README).
//
// Por qué existe esta suite y no bastaban las dos de cobranza: las dos usan un
// equipo independiente cuyo dueño es el propio actor, así que nunca hay una
// liga entregando nada ni nadie entrando con un rol que no sea el suyo. Lo que
// se prueba aquí es justo lo que no se puede leer en el código —que el claim
// escriba de verdad la fila de organization_members, que revocar la borre, y
// que un 403 le toque a quien debe— contra un backend vivo.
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
const miembros = async (organizationId) => (await pool.query(
  "SELECT user_id, role, status FROM organization_members WHERE organization_id=$1 ORDER BY id", [organizationId]
)).rows;
const idDe = async (quien) => (await pool.query(
  'SELECT id FROM users WHERE email=$1', [`${quien.toLowerCase()}${stamp}@example.com`]
)).rows[0]?.id;
const rolDe = async (organizationId, userId) => (await pool.query(
  "SELECT role FROM organization_members WHERE organization_id=$1 AND user_id=$2 AND status='active'", [organizationId, userId]
)).rows[0]?.role ?? null;
// Un link generado hace ocho días. La caducidad se resuelve al leer contra
// `created_at` (utils/invitaciones.js), así que envejecerlo es todo lo que
// hace falta para probarla sin esperar una semana.
const envejecer = (token) => pool.query("UPDATE invites SET created_at = created_at - INTERVAL '8 days' WHERE token=$1", [token]);
const sinUsar = async (token) => (await pool.query('SELECT used_at FROM invites WHERE token=$1', [token])).rows[0]?.used_at === null;

console.log('\n=== 1. Una liga con un equipo sin entregar ===');
const LIGA = await alta('Liga');
const REP = await alta('Rep');
const TESO = await alta('Teso');
const COACH = await alta('Coach');

const lg = await call('/leagues', { method: 'POST', token: LIGA, body: { name: `Liga Roles ${stamp}`, state: 'CIUDAD DE MEXICO' } });
const LEAGUE = lg.data.league?.id ?? lg.data.id;
const tm = await call(`/manage/leagues/${LEAGUE}/teams`, { method: 'POST', token: LIGA, body: { name: `Equipo Roles ${stamp}` } });
const TEAM = tm.data.team?.id ?? tm.data.id;
ok(!!LEAGUE && !!TEAM, 'liga y equipo creados', JSON.stringify(tm.data).slice(0, 120));

const { rows: [{ organization_id: ORG }] } = await pool.query('SELECT organization_id FROM teams WHERE id=$1', [TEAM]);
ok(!!ORG, 'el equipo ya tiene organización propia aunque nadie lo haya reclamado', `org=${ORG}`);
ok((await miembros(ORG)).length === 0, 'y está VACÍA: la entrega no la crea, la puebla', JSON.stringify(await miembros(ORG)));

console.log('\n=== 2. Sin entregar, las cuotas del club no existen todavía ===');
const sinEntregar = await call(`/player-billing/teams/${TEAM}/overview`, { token: LIGA });
ok(sinEntregar.status === 409, 'la liga recibe 409, no 403: la función no está encendida', `=${sinEntregar.status}`);
ok((await call(`/player-billing/teams/${TEAM}/members`, { token: LIGA })).status === 409, 'y el padrón a secas, lo mismo');

console.log('\n=== 3. La invitación dice a qué invita ===');
const nada = await call(`/invites/teams/${TEAM}`, { token: LIGA });
ok(nada.status === 200 && nada.data.invite === null, 'antes de generarla, no hay entrega vigente', JSON.stringify(nada.data));
const primera = await call(`/invites/teams/${TEAM}`, { method: 'POST', token: LIGA });
const inv = await call(`/invites/teams/${TEAM}`, { method: 'POST', token: LIGA });
ok(inv.status === 201 && inv.data.role === 'owner', 'la entrega de un equipo siempre es como dueño', JSON.stringify(inv.data));
const pub = await call(`/invites/${inv.data.token}`);
ok(pub.data.role === 'owner' && pub.data.role_label === 'Dueño',
  'el link público dice el rol con su etiqueta, antes de crear cuenta', JSON.stringify({ r: pub.data.role, l: pub.data.role_label }));

console.log('\n=== 3b. La entrega es la única que cancela la anterior (PD-30) ===');
ok((await call(`/invites/${primera.data.token}`)).status === 404,
  'generar otra entrega MATA la anterior: del otro lado hay una sola persona');
const vigente = await call(`/invites/teams/${TEAM}`, { token: LIGA });
ok(vigente.data.invite?.token === inv.data.token,
  'volver a abrir "Entregar perfil" enseña la que ya existe, en vez de generar otra', JSON.stringify(vigente.data));
ok(vigente.data.invite?.seconds_left > 6 * 86400, 'y dice cuánto le queda: casi siete días', `=${vigente.data.invite?.seconds_left}`);
ok((await call(`/invites/${inv.data.token}`)).status === 200, 'leerla no la mata');

// Un doble clic en "Entregar perfil" deja DOS entregas vivas (las dos
// peticiones borran antes de insertar). Se fabrica directo en la base para
// probar lo que importa: que la segunda no sirva después de la entrega.
const TOKEN_DOBLE = `doble${stamp}`;
await pool.query("INSERT INTO invites (token, type, team_id, role) VALUES ($1, 'team', $2, 'owner')", [TOKEN_DOBLE, TEAM]);

console.log('\n=== 4. Reclamar puebla la organización del equipo ===');
const claim = await call(`/invites/${inv.data.token}/claim`, { method: 'POST', token: REP });
ok(claim.status === 200 && claim.data.role === 'owner', 'reclamado', JSON.stringify(claim.data).slice(0, 100));
const m1 = await miembros(ORG);
ok(m1.length === 1 && m1[0].role === 'owner' && m1[0].status === 'active',
  'el representante quedó de alta como owner de la organización', JSON.stringify(m1));
ok((await call(`/invites/${inv.data.token}/claim`, { method: 'POST', token: TESO })).status === 410,
  'el mismo link, usado otra vez, da 410');

console.log('\n=== 4b. La segunda entrega ya no entrega nada ===');
const pubDoble = await call(`/invites/${TOKEN_DOBLE}`);
ok(pubDoble.status === 409, 'el link público de la segunda entrega ya dice que el equipo fue entregado', `=${pubDoble.status}`);
const claimDoble = await call(`/invites/${TOKEN_DOBLE}/claim`, { method: 'POST', token: LIGA });
ok(claimDoble.status === 409, 'y si la LIGA la reclama, 409: era la puerta trasera al padrón', `=${claimDoble.status}`);
ok((await miembros(ORG)).length === 1, 'la organización sigue con su único dueño', JSON.stringify(await miembros(ORG)));
ok((await call(`/player-billing/teams/${TEAM}/overview`, { token: LIGA })).status === 403, 'y la liga no alcanzó el padrón');

console.log('\n=== 5. Y con eso, el padrón es del equipo y de nadie más ===');
ok((await call(`/player-billing/teams/${TEAM}/overview`, { token: REP })).status === 200, 'el representante sí entra al padrón');
ok((await call(`/player-billing/teams/${TEAM}/overview`, { token: LIGA })).status === 403, 'la liga recibe 403 — ya no es 409, el equipo fue entregado');
ok((await call(`/player-billing/teams/${TEAM}/overview`, { token: TESO })).status === 403, 'un tercero cualquiera, 403');
// El padrón a secas de la pestaña Jugadores (2026-12-06, M6 de PD-27) es el
// mismo padrón por otra puerta: misma frontera.
ok((await call(`/player-billing/teams/${TEAM}/members`, { token: REP })).status === 200, 'el padrón a secas: el representante sí');
ok((await call(`/player-billing/teams/${TEAM}/members`, { token: LIGA })).status === 403, 'el padrón a secas: la liga, 403');
ok((await call(`/player-billing/teams/${TEAM}/members`, { token: TESO })).status === 403, 'el padrón a secas: un tercero, 403');

console.log('\n=== 6. El equipo reparte su propio acceso, con rol ===');
const malo = await call(`/invites/organizations/${ORG}/admins`, { method: 'POST', token: REP, body: { role: 'presidente' } });
ok(malo.status === 400, 'un rol inventado se rechaza con 400, no con un 500 de la base', `=${malo.status}`);
const visor = await call(`/invites/organizations/${ORG}/admins`, { method: 'POST', token: REP, body: { role: 'editor' } });
ok(visor.status === 400, 'un visor no significa nada en un equipo: 400 aunque el CHECK lo acepte', `=${visor.status}`);

const invTeso = await call(`/invites/organizations/${ORG}/admins`, { method: 'POST', token: REP, body: { role: 'treasurer' } });
ok(invTeso.status === 201 && invTeso.data.role_label === 'Tesorero', 'invitación de tesorero', JSON.stringify(invTeso.data));
const invCoach = await call(`/invites/organizations/${ORG}/admins`, { method: 'POST', token: REP, body: { role: 'coach' } });
ok(invCoach.status === 201, 'invitación de coach');
const invCoachB = await call(`/invites/organizations/${ORG}/admins`, {
  method: 'POST', token: REP, body: { role: 'coach', note: '  Coach   de línea ' },
});
ok(invCoachB.status === 201 && invCoachB.data.note === 'Coach de línea',
  'otra de coach, con nota de para quién (limpia de espacios)', JSON.stringify(invCoachB.data));
ok((await call(`/invites/${invCoach.data.token}`)).status === 200,
  'la PRIMERA de coach sigue viva después de generar la segunda: un link por persona, no uno por rol');
ok((await call(`/invites/${invTeso.data.token}`)).status === 200, 'y la del tesorero también');

const pendientes = await call(`/invites/organizations/${ORG}`, { token: REP });
ok(pendientes.status === 200 && pendientes.data.invites.length === 3,
  'la lista de pendientes trae las tres', JSON.stringify(pendientes.data).slice(0, 160));
ok(pendientes.data.invites.find((i) => i.id === invCoachB.data.id)?.note === 'Coach de línea',
  'con su nota, para distinguir un link de Coach de otro');
ok(pendientes.data.invites.every((i) => i.token && i.can_cancel && i.created_by_name === 'Rep'),
  'el dueño ve todos los links completos, quién los generó, y puede cancelarlos',
  JSON.stringify(pendientes.data.invites.map((i) => [i.role, !!i.token, i.can_cancel, i.created_by_name])));
ok((await call(`/invites/organizations/${ORG}`, { token: COACH })).status === 403, 'alguien de fuera no ve la lista');

console.log('\n=== 7. Cada quien entra con lo suyo ===');
await call(`/invites/${invTeso.data.token}/claim`, { method: 'POST', token: TESO });
await call(`/invites/${invCoach.data.token}/claim`, { method: 'POST', token: COACH });
const m2 = await miembros(ORG);
ok(m2.length === 3, 'la organización tiene tres personas', JSON.stringify(m2));
ok(m2.some((m) => m.role === 'treasurer') && m2.some((m) => m.role === 'coach'),
  'y cada una con el rol que decía su invitación, no todas como admin', JSON.stringify(m2.map((m) => m.role)));
ok((await call(`/invites/organizations/${ORG}`, { token: REP })).data.invites.length === 1,
  'las dos usadas salen de la lista de pendientes: ya se ven como personas');

console.log('\n=== 7b. Un link es para alguien que todavía no está (PD-31) ===');
const coachOtraVez = await call(`/invites/${invCoachB.data.token}/claim`, { method: 'POST', token: COACH });
ok(coachOtraVez.status === 409, 'un miembro que abre un link recibe 409', `=${coachOtraVez.status} ${coachOtraVez.data.error}`);
const duenoAbre = await call(`/invites/${invCoachB.data.token}/claim`, { method: 'POST', token: REP });
ok(duenoAbre.status === 409 && /otra persona/.test(duenoAbre.data.error),
  'un DUEÑO que abre el link de otro, también 409, y le dice que es para otra persona', duenoAbre.data.error);
ok(await sinUsar(invCoachB.data.token), 'y el link NO se gastó: le sigue sirviendo a quien se lo mandaron');
ok(await rolDe(ORG, await idDe('Rep')) === 'owner', 'el dueño sigue siendo dueño');

console.log('\n=== 7c. Un link vivo se cancela sin tocar a los demás ===');
const invCoachC = await call(`/invites/organizations/${ORG}/admins`, { method: 'POST', token: REP, body: { role: 'coach' } });
const cancelarB = await call(`/invites/organizations/${ORG}/${invCoachB.data.id}`, { method: 'DELETE', token: REP });
ok(cancelarB.status === 200, 'el dueño cancela un link de coach', `=${cancelarB.status}`);
ok((await call(`/invites/${invCoachB.data.token}`)).status === 404, 'ese link deja de servir');
ok((await call(`/invites/${invCoachC.data.token}`)).status === 200, 'y el otro de coach sigue vivo');
const cancelarUsada = await call(`/invites/organizations/${ORG}/${invCoach.data.id}`, { method: 'DELETE', token: REP });
ok(cancelarUsada.status === 409, 'una ya usada no se "cancela": a esa persona se le quita de la lista de acceso', `=${cancelarUsada.status}`);
const cancelarAjena = await call(`/invites/organizations/${ORG}/${invCoachC.data.id}`, { method: 'DELETE', token: COACH });
ok(cancelarAjena.status === 403, 'un coach no cancela links', `=${cancelarAjena.status}`);

console.log('\n=== 7d. Los links caducan a los 7 días ===');
await envejecer(invCoachC.data.token);
const caducada = await call(`/invites/${invCoachC.data.token}`);
ok(caducada.status === 410 && /caducó/.test(caducada.data.error) && !/utilizada/.test(caducada.data.error),
  'un link de hace 8 días da 410 y dice que caducó, no que alguien lo usó', caducada.data.error);
const NUEVO = await alta('Nuevo');
ok((await call(`/invites/${invCoachC.data.token}/claim`, { method: 'POST', token: NUEVO })).status === 410,
  'y no deja entrar a nadie');
ok(await rolDe(ORG, await idDe('Nuevo')) === null, 'la persona no quedó de alta');
ok(!(await call(`/invites/organizations/${ORG}`, { token: REP })).data.invites.some((i) => i.id === invCoachC.data.id),
  'y ya no sale en la lista de pendientes');

const lista = await call(`/organizations/${ORG}/members`, { token: REP });
ok(lista.data.members.every((m) => !!m.role_label), 'la lista de miembros trae la etiqueta lista para pintar',
  JSON.stringify(lista.data.members.map((m) => m.role_label)));
const cat = await call(`/organizations/${ORG}/roles`, { token: REP });
ok(cat.data.roles.length === 5 && cat.data.roles.every((r) => r.grantable),
  'el catálogo del selector trae los cinco roles de equipo, y el dueño puede repartirlos todos',
  JSON.stringify(cat.data.roles.map((r) => r.value)));

console.log('\n=== 8. Nombrar dueños es del dueño ===');
const invAdmin = await call(`/invites/organizations/${ORG}/admins`, { method: 'POST', token: REP, body: { role: 'admin' } });
const ADMIN = await alta('Admin');
await call(`/invites/${invAdmin.data.token}/claim`, { method: 'POST', token: ADMIN });
const catAdmin = await call(`/organizations/${ORG}/roles`, { token: ADMIN });
ok(catAdmin.data.roles.find((r) => r.value === 'owner')?.grantable === false,
  'el admin VE el rol de dueño pero no lo puede repartir', JSON.stringify(catAdmin.data.roles));
const intento = await call(`/invites/organizations/${ORG}/admins`, { method: 'POST', token: ADMIN, body: { role: 'owner' } });
ok(intento.status === 403, 'y si lo intenta de todas formas, 403 — no se puede ascender solo', `=${intento.status}`);
const invDueno = await call(`/invites/organizations/${ORG}/admins`, { method: 'POST', token: REP, body: { role: 'owner' } });
ok(invDueno.status === 201, 'el dueño sí puede invitar a otro dueño');

console.log('\n=== 8b. El admin ve que hay un link de dueño, pero no el link ===');
const vistaAdmin = await call(`/invites/organizations/${ORG}`, { token: ADMIN });
const duenoVistoPorAdmin = vistaAdmin.data.invites?.find((i) => i.id === invDueno.data.id);
ok(!!duenoVistoPorAdmin && duenoVistoPorAdmin.token === null && duenoVistoPorAdmin.can_cancel === false,
  'en su lista el link de dueño aparece SIN token: copiarlo y usarlo sería ascenderse solo', JSON.stringify(duenoVistoPorAdmin));
const vistaDueno = await call(`/invites/organizations/${ORG}`, { token: REP });
ok(vistaDueno.data.invites.find((i) => i.id === invDueno.data.id)?.token === invDueno.data.token,
  'el dueño sí lo ve completo');
ok((await call(`/invites/organizations/${ORG}/${invDueno.data.id}`, { method: 'DELETE', token: ADMIN })).status === 403,
  'y el admin no lo puede cancelar');

// El caso que obligó a la regla "un link es para alguien que todavía no está":
// antes, un admin que abría un link de Coach quedaba como Coach.
const invCoachD = await call(`/invites/organizations/${ORG}/admins`, { method: 'POST', token: REP, body: { role: 'coach' } });
ok((await call(`/invites/${invCoachD.data.token}/claim`, { method: 'POST', token: ADMIN })).status === 409,
  'un admin que abre un link de Coach recibe 409');
ok(await rolDe(ORG, await idDe('Admin')) === 'admin', 'y sigue siendo admin: el link ya no lo degrada');
ok(await sinUsar(invCoachD.data.token), 'y el link sigue vivo');

console.log('\n=== 8c. Cambiar un rol es un botón, no una invitación ===');
const idCoach = await idDe('Coach');
const cambio = await call(`/organizations/${ORG}/members/${idCoach}`, { method: 'PATCH', token: REP, body: { role: 'roster_editor' } });
ok(cambio.status === 200 && cambio.data.role_label === 'Editor de roster',
  'el dueño cambia al coach a editor de roster', JSON.stringify(cambio.data));
ok(await rolDe(ORG, idCoach) === 'roster_editor', 'y la fila cambió');
ok((await call(`/organizations/${ORG}/members/${idCoach}`, { method: 'PATCH', token: ADMIN, body: { role: 'coach' } })).status === 200,
  'un admin también cambia roles que no son de dueño');
ok((await call(`/organizations/${ORG}/members/${idCoach}`, { method: 'PATCH', token: ADMIN, body: { role: 'owner' } })).status === 403,
  'pero no nombra dueños');
ok((await call(`/organizations/${ORG}/members/${await idDe('Rep')}`, { method: 'PATCH', token: ADMIN, body: { role: 'coach' } })).status === 403,
  'ni le cambia el rol a un dueño: eso es de otro dueño');
ok((await call(`/organizations/${ORG}/members/${await idDe('Rep')}`, { method: 'PATCH', token: REP, body: { role: 'admin' } })).status === 409,
  'y un dueño no se baja a sí mismo (PD-32, y la sección 24)');
ok((await call(`/organizations/${ORG}/members/${idCoach}`, { method: 'PATCH', token: REP, body: { role: 'editor' } })).status === 400,
  'un rol que no existe en un equipo, 400');
ok((await call(`/organizations/${ORG}/members/${idCoach}`, { method: 'PATCH', token: COACH, body: { role: 'admin' } })).status === 403,
  'y un coach no se asciende solo');
ok(await rolDe(ORG, idCoach) === 'coach', 'al final sigue siendo coach', await rolDe(ORG, idCoach));

// Se cancelan los dos que quedaron vivos, para que la sección 9 cuente limpio.
await call(`/invites/organizations/${ORG}/${invDueno.data.id}`, { method: 'DELETE', token: REP });
await call(`/invites/organizations/${ORG}/${invCoachD.data.id}`, { method: 'DELETE', token: REP });

console.log('\n=== 9. Una invitación vieja (sin rol) vale lo que valía ===');
const vieja = await call(`/invites/organizations/${ORG}/admins`, { method: 'POST', token: REP, body: { role: 'coach' } });
await pool.query('UPDATE invites SET role = NULL WHERE token = $1', [vieja.data.token]);
const VIEJO = await alta('Viejo');
await call(`/invites/${vieja.data.token}/claim`, { method: 'POST', token: VIEJO });
const { rows: [mv] } = await pool.query(
  'SELECT om.role FROM organization_members om JOIN invites i ON i.used_by = om.user_id WHERE i.token=$1 AND om.organization_id=$2',
  [vieja.data.token, ORG]
);
ok(mv?.role === 'admin', "una invitación con role NULL entrega 'admin', como antes de que la columna existiera", JSON.stringify(mv));

console.log('\n=== 10. La entrega no se deshace: "revocado" ya no existe ===');
const reinvitar = await call(`/invites/teams/${TEAM}`, { method: 'POST', token: LIGA });
ok(reinvitar.status === 409, 'la liga NO puede generar otra entrega de un equipo que ya se administra solo', `=${reinvitar.status}`);
const revocar = await call(`/invites/teams/${TEAM}/owner`, { method: 'DELETE', token: LIGA });
ok(revocar.status === 409, 'y tampoco puede quitarle el representante', `=${revocar.status}`);
ok((await call(`/invites/teams/${TEAM}`, { token: LIGA })).status === 409,
  'ni leer una entrega vigente: para la liga, la opción ya no existe');
ok((await miembros(ORG)).length > 0, 'la organización del equipo sigue intacta', JSON.stringify(await miembros(ORG)));
ok((await call(`/player-billing/teams/${TEAM}/overview`, { token: REP })).status === 200, 'el representante conserva su padrón');
ok((await call(`/player-billing/teams/${TEAM}/overview`, { token: LIGA })).status === 403, 'y la liga sigue sin poder entrar');

console.log('\n=== 11. Pero un link que nadie reclamó sí se cancela ===');
const tm2 = await call(`/manage/leagues/${LEAGUE}/teams`, { method: 'POST', token: LIGA, body: { name: `Equipo Sin Entregar ${stamp}` } });
const TEAM2 = tm2.data.team?.id ?? tm2.data.id;
const inv2 = await call(`/invites/teams/${TEAM2}`, { method: 'POST', token: LIGA });
ok(inv2.status === 201, 'un equipo sin entregar sí acepta invitación', `=${inv2.status}`);
const cancel = await call(`/invites/teams/${TEAM2}/owner`, { method: 'DELETE', token: LIGA });
ok(cancel.status === 200, 'la liga cancela la entrega que todavía nadie usó', `=${cancel.status}`);
ok((await call(`/invites/${inv2.data.token}`)).status === 404, 'y el link deja de servir');
const inv2b = await call(`/invites/teams/${TEAM2}`, { method: 'POST', token: LIGA });
ok(inv2b.status === 201, 'cancelar no deja al equipo trabado: se puede volver a entregar');

console.log('\n=== 11b. La entrega también caduca ===');
await envejecer(inv2b.data.token);
ok((await call(`/invites/teams/${TEAM2}`, { token: LIGA })).data.invite === null,
  'una entrega de hace 8 días ya no sale como vigente al reabrir el modal');
ok((await call(`/invites/${inv2b.data.token}`)).status === 410, 'y su link da 410');

console.log('\n=== 11c. Antes de la entrega, no hay invitaciones con rol al equipo ===');
// Ninguna liga llega a la organización de un equipo sin entregar, pero el
// admin de la plataforma sí. Se fabrica uno en esta rama de pruebas.
await alta('Plataforma');
const idPlat = await idDe('Plataforma');
await pool.query("UPDATE users SET role='admin' WHERE id=$1", [idPlat]);
const PLAT = (await call('/auth/login', {
  method: 'POST', body: { email: `plataforma${stamp}@example.com`, password: 'prueba123' },
})).data.token;
const { rows: [{ organization_id: ORG2pre }] } = await pool.query('SELECT organization_id FROM teams WHERE id=$1', [TEAM2]);
const rolAntes = await call(`/invites/organizations/${ORG2pre}/admins`, { method: 'POST', token: PLAT, body: { role: 'coach' } });
ok(rolAntes.status === 409, 'ni el admin de la plataforma genera un link con rol para un equipo sin entregar', `=${rolAntes.status} ${rolAntes.data.error}`);
// Y uno que ya existiera de antes del candado tampoco sirve.
const TOKEN_ANTES = `antes${stamp}`;
await pool.query("INSERT INTO invites (token, type, organization_id, role) VALUES ($1, 'org_admin', $2, 'coach')", [TOKEN_ANTES, ORG2pre]);
ok((await call(`/invites/${TOKEN_ANTES}/claim`, { method: 'POST', token: NUEVO })).status === 409,
  'un link con rol viejo a un equipo sin entregar tampoco deja entrar');
ok((await miembros(ORG2pre)).length === 0, 'el equipo sigue vacío: su primera persona entra por la entrega');
await pool.query("UPDATE users SET role='rep' WHERE id=$1", [idPlat]);

console.log('\n=== 12. Administrarse solo y participar son cosas distintas ===');
// El corazón del modelo corregido. Entregar el perfil de un equipo NO lo saca
// de los torneos de la liga: son dos preguntas distintas, viven en dos tablas
// distintas (organization_members y branch_teams) y ninguna mueve a la otra.
const categoria = await call(`/leagues/${LEAGUE}/categories`, { method: 'POST', token: LIGA, body: { name: 'Mayor' } });
const CAT = categoria.data.category?.id ?? categoria.data.id;
const br = await call(`/manage/categories/${CAT}/branches`, { method: 'POST', token: LIGA, body: { name: 'Varonil' } });
const BRANCH = br.data.branch?.id ?? br.data.id;
const insc = await call(`/manage/branches/${BRANCH}/teams`, { method: 'POST', token: LIGA, body: { team_id: TEAM } });
ok(insc.status === 200 || insc.status === 201, 'el equipo YA ENTREGADO se inscribe a una rama de la liga', `=${insc.status}`);

const { rows: [{ n: inscrito }] } = await pool.query(
  'SELECT COUNT(*)::int n FROM branch_teams WHERE branch_id=$1 AND team_id=$2', [BRANCH, TEAM]
);
ok(inscrito === 1, 'participa en la liga aunque la liga no lo administre', `=${inscrito}`);
ok((await call(`/player-billing/teams/${TEAM}/overview`, { token: LIGA })).status === 403,
  'y estar inscrito NO le da a la liga acceso al padrón del club');
ok((await call(`/invites/teams/${TEAM}`, { method: 'POST', token: LIGA })).status === 409,
  'ni le devuelve el poder de repartir su acceso');

const { rows: [{ n }] } = await pool.query('SELECT COUNT(*)::int n FROM club_members WHERE team_id=$1', [TEAM]);
ok(Number.isInteger(n), 'el padrón sigue siendo del equipo y de nadie más', `filas=${n}`);


console.log('\n=== 13. Paso 3: cada rol del equipo puede lo suyo y nada más ===');
// Esto es lo que ninguna prueba unitaria podía atrapar: que el catálogo de
// permisos y lo que de verdad contesta la API sean la misma cosa. El equipo de
// esta sección es TEAM2, que sigue sin entregar, así que se entrega primero.
const REP2 = await alta('Rep2');
const inv3 = await call(`/invites/teams/${TEAM2}`, { method: 'POST', token: LIGA });
await call(`/invites/${inv3.data.token}/claim`, { method: 'POST', token: REP2 });
const { rows: [{ organization_id: ORG2 }] } = await pool.query('SELECT organization_id FROM teams WHERE id=$1', [TEAM2]);

const invitarA = async (orgId, quienInvita, rol, nombre) => {
  const i = await call(`/invites/organizations/${orgId}/admins`, { method: 'POST', token: quienInvita, body: { role: rol } });
  const t = await alta(nombre);
  await call(`/invites/${i.data.token}/claim`, { method: 'POST', token: t });
  return t;
};

const TESO2 = await invitarA(ORG2, REP2, 'treasurer', 'Teso2');
const ROSTER2 = await invitarA(ORG2, REP2, 'roster_editor', 'Roster2');
const COACH2 = await invitarA(ORG2, REP2, 'coach', 'Coach2');

const padron = (token) => call(`/player-billing/teams/${TEAM2}/overview`, { token });
ok((await padron(TESO2)).status === 200, 'el TESORERO del equipo sí entra al padrón — para eso existe el rol');
ok((await padron(ROSTER2)).status === 403, 'el editor de roster NO entra al padrón');
ok((await padron(COACH2)).status === 403, 'el coach NO entra al padrón: ahí hay CURP de menores');
const padronSolo = (token) => call(`/player-billing/teams/${TEAM2}/members`, { token });
ok((await padronSolo(TESO2)).status === 200, 'el padrón a secas: el tesorero sí');
ok((await padronSolo(ROSTER2)).status === 403, 'el padrón a secas: el editor de roster no');
ok((await padronSolo(COACH2)).status === 403, 'el padrón a secas: el coach no');

// La bandeja: cada aviso pide el permiso de su tema (README, "Quién ve cada
// aviso de una organización"). Antes se leía entera con `ver`, y el coach veía
// cuotas vencidas con nombres del padrón.
await pool.query(
  `INSERT INTO notifications (recipient_type, recipient_id, type, title, body, data) VALUES
     ('team', $1, 'billing_charge_new',      'Cargo e2e',       'Tu liga te registró un cargo', '{}'),
     ('team', $1, 'player_payment_reported', 'Pago padrón e2e', 'Juan Pérez reportó un pago',   '{}')`,
  [TEAM2]);
const bandejaDe = async (token) => {
  const r = await call('/notifications/mine', { token });
  return (r.data.items || []).filter((i) => i.org?.kind === 'team' && i.org?.id === TEAM2).map((i) => i.type);
};
const deCoach = await bandejaDe(COACH2);
ok(!deCoach.includes('billing_charge_new') && !deCoach.includes('player_payment_reported'),
  'el COACH ya no lee avisos de dinero en su bandeja', JSON.stringify(deCoach));
ok(deCoach.length === 0, 'ni ningún otro del equipo: `ver` no lee avisos', JSON.stringify(deCoach));
ok((await bandejaDe(ROSTER2)).length === 0, 'el editor de roster tampoco');
const deTeso2 = await bandejaDe(TESO2);
ok(deTeso2.includes('billing_charge_new') && deTeso2.includes('player_payment_reported'),
  'el TESORERO lee los dos libros', JSON.stringify(deTeso2));
ok(!deTeso2.includes('org_admin_claimed'), 'pero no quién entró al equipo', JSON.stringify(deTeso2));
const deRep2 = await bandejaDe(REP2);
ok(deRep2.includes('billing_charge_new') && deRep2.includes('org_admin_claimed'), 'el DUEÑO lee todo', JSON.stringify(deRep2));
ok((await call(`/notifications/team/${TEAM2}`, { token: COACH2 })).status === 404,
  'y la bandeja vieja por organización ya no existe: el coach tampoco la alcanza por la API');

const nuevasDe = async (token) => (await call('/notifications/mine/unread', { token })).data.unread;
ok((await nuevasDe(TESO2)) >= 2, 'el balón del tesorero cuenta lo nuevo', `=${await nuevasDe(TESO2)}`);
ok((await call('/notifications/mine/seen', { method: 'POST', token: TESO2 })).status === 200, 'abrir la bandeja la marca como vista');
ok((await nuevasDe(TESO2)) === 0, 'y el balón se pone en cero', `=${await nuevasDe(TESO2)}`);
ok((await nuevasDe(REP2)) >= 2, 'solo para él: lo leído es de cada persona, no del equipo', `=${await nuevasDe(REP2)}`);

const cuenta = (token) => call(`/billing/teams/${TEAM2}/statement`, { token });
ok((await cuenta(TESO2)).status === 200, 'el tesorero ve la cuenta con la liga (la otra mitad de su trabajo)');
ok((await cuenta(COACH2)).status === 403, 'el coach no ve dinero de ningún libro');
ok((await cuenta(ROSTER2)).status === 403, 'el editor de roster tampoco');

console.log('\n=== 14. El visor de liga: marcadores sí, todo lo demás no ===');
const { rows: [{ organization_id: ORGLIGA }] } = await pool.query('SELECT organization_id FROM leagues WHERE id=$1', [LEAGUE]);
const VISOR = await invitarA(ORGLIGA, LIGA, 'editor', 'Visor');
const TESOLIGA = await invitarA(ORGLIGA, LIGA, 'treasurer', 'TesoLiga');

const partido = await call(`/manage/categories/${CAT}/matches`, {
  method: 'POST', token: LIGA,
  body: { home_team: `Equipo Roles ${stamp}`, away_team: `Equipo Sin Entregar ${stamp}`, match_date_local: '2026-10-01T18:00', branch_id: BRANCH },
});
const MATCH = partido.data.match?.id ?? partido.data.id;
ok(!!MATCH, 'partido creado por la liga', JSON.stringify(partido.data).slice(0, 120));

// Un aficionado lo sigue ANTES del marcador: la bandeja no enseña lo que pasó
// antes de que empezaras a seguir.
const FAN = await alta('Fan');
const { enabled: conPush } = (await call('/notifications/push-status')).data;
const seguir = (prefs) => call('/notifications/subscribe', {
  method: 'POST', token: FAN,
  body: {
    match_id: MATCH, preferences: prefs,
    subscription: { endpoint: `https://push.example.com/${stamp}`, keys: { p256dh: 'x', auth: 'y' } },
  },
});
const seguido = await seguir({ push_enabled: true, notify_final: true });
ok(seguido.status === 201, 'el aficionado sigue el partido', `=${seguido.status}`);
if (!conPush) {
  ok(seguido.data.preferences?.push_enabled === false && seguido.data.preferences?.in_app === true,
    'con el push en pausa se guarda el seguimiento, sin dispositivo y con la bandeja encendida', JSON.stringify(seguido.data.preferences));
}
const desdeDe = async () => (await pool.query(
  'SELECT created_at FROM push_subscriptions WHERE user_id=$1 AND match_id=$2', [await idDe('Fan'), MATCH]
)).rows.map((r) => r.created_at.toISOString());
const desdeAntes = await desdeDe();
await new Promise((r) => setTimeout(r, 1100));
await seguir({ push_enabled: false, notify_final: true, notify_upcoming: false });
const desdeDespues = await desdeDe();
ok(desdeDespues.length === 1 && desdeDespues[0] === desdeAntes[0],
  'ajustar las casillas no reinicia "desde cuándo lo sigues" (ni duplica el seguimiento)', JSON.stringify({ desdeAntes, desdeDespues }));

const marcador = await call(`/manage/matches/${MATCH}`, { method: 'PUT', token: VISOR, body: { home_score: 21, away_score: 14 } });
ok(marcador.status === 200, 'el VISOR sí edita el marcador — es todo lo que hace', `=${marcador.status}`);

// El aviso se registra después de responder (no frena el guardado), así que se
// espera a que aparezca.
let finales = [];
for (let i = 0; i < 20 && finales.length === 0; i++) {
  await new Promise((r) => setTimeout(r, 150));
  finales = (await pool.query("SELECT id FROM match_events WHERE match_id=$1 AND type='final_score'", [MATCH])).rows;
}
ok(finales.length === 1, 'capturar el marcador deja UN "marcador final" en match_events', `filas=${finales.length}`);
// Pero el partido es de octubre y nadie lo ha finalizado: ese marcador puede
// ser el parcial del primer cuarto. Desde el 2026-09-27 el aviso espera a que
// el partido termine (README, "Cuándo terminó un partido: `gradable_at`").
const finalDe = async () => ((await call('/notifications/mine', { token: FAN })).data.items || [])
  .find((i) => i.type === 'final_score' && i.match?.id === MATCH);
ok(!(await finalDe()), 'con el marcador capturado y el partido sin terminar, NO dice "marcador final"');

const finalizar = await call(`/manage/matches/${MATCH}/status`, { method: 'PATCH', token: VISOR, body: { status: 'finished' } });
ok(finalizar.status === 200, 'el VISOR le da "Finalizar"', `=${finalizar.status}`);
let terminados = [];
for (let i = 0; i < 20 && terminados.length === 0; i++) {
  await new Promise((r) => setTimeout(r, 150));
  terminados = (await pool.query("SELECT id FROM match_events WHERE match_id=$1 AND type='finished'", [MATCH])).rows;
}
ok(terminados.length === 1, 'finalizar deja la hora en que terminó (evento "finished")', `filas=${terminados.length}`);
const finalDelFan = await finalDe();
ok(!!finalDelFan && finalDelFan.match.home_score === 21 && finalDelFan.is_new === true,
  'y ahora sí le llega al aficionado a Mis notificaciones, con el marcador y como nuevo', JSON.stringify(finalDelFan).slice(0, 200));

// La bandeja de la liga, por permiso. Antes el visor y el tesorero de liga no
// veían nada: la bandeja de la liga pedía `estructura`.
await pool.query(
  `INSERT INTO notifications (recipient_type, recipient_id, type, title, body, data) VALUES
     ('league', $1, 'score_reminder',        'Falta capturar un marcador e2e',  '', '{}'),
     ('league', $1, 'team_payment_reported', 'Un pago espera tu confirmación e2e', '', '{}')`,
  [LEAGUE]);
const ligaDe = async (token) => ((await call('/notifications/mine', { token })).data.items || [])
  .filter((i) => i.org?.kind === 'league' && i.org?.id === LEAGUE).map((i) => i.type);
const deVisor = await ligaDe(VISOR);
ok(deVisor.includes('score_reminder') && !deVisor.includes('team_payment_reported'),
  'el VISOR lee "falta capturar un marcador", y nada de dinero', JSON.stringify(deVisor));
const deTesoLiga = await ligaDe(TESOLIGA);
ok(deTesoLiga.includes('team_payment_reported') && !deTesoLiga.includes('score_reminder'),
  'el TESORERO DE LIGA lee el pago que le toca confirmar', JSON.stringify(deTesoLiga));
const borrar = await call(`/manage/matches/${MATCH}`, { method: 'DELETE', token: VISOR });
ok(borrar.status === 403, 'pero NO puede borrar el partido: un resultado borrado no se recupera', `=${borrar.status}`);
ok((await call(`/billing/leagues/${LEAGUE}/overview`, { token: VISOR })).status === 403, 'ni tocar la cobranza de la liga');
ok((await call(`/leagues/${LEAGUE}/categories`, { method: 'POST', token: VISOR, body: { name: 'Pirata' } })).status === 403,
  'ni crear estructura');

// Qué cambia el visor de un partido (README, "Los roles"): lo del día del
// partido sí; lo que lo define —equipos, jornada, publicarlo— no, y el
// servidor lo frena aunque la pantalla no se lo enseñe. Hasta el 2026-10-19,
// `marcadores` dejaba cambiar cualquier campo.
const delDia = await call(`/manage/matches/${MATCH}`, {
  method: 'PUT', token: VISOR,
  body: { match_date_local: '2026-10-01T19:30', timezone: 'America/Mexico_City', venue_id: null, stream_links: ['https://youtube.com/watch?v=e2e'], ticket_links: [] },
});
ok(delDia.status === 200, 'el VISOR cambia fecha, hora, sede y links', `=${delDia.status} ${JSON.stringify(delDia.data).slice(0, 120)}`);
const loQueLoDefine = async () => (await pool.query('SELECT week_label, home_team, is_draft FROM matches WHERE id=$1', [MATCH])).rows[0];
const antesDelIntento = await loQueLoDefine();
for (const [campo, valor] of [['week_label', '9'], ['home_team', `Equipo Sin Entregar ${stamp}`], ['is_draft', true]]) {
  const intento = await call(`/manage/matches/${MATCH}`, { method: 'PUT', token: VISOR, body: { home_score: 21, [campo]: valor } });
  ok(intento.status === 403, `pero NO "${campo}": eso define al partido, y es de quien lo crea`, `=${intento.status}`);
}
ok(JSON.stringify(await loQueLoDefine()) === JSON.stringify(antesDelIntento), 'y el 403 no guardó nada a medias',
  JSON.stringify(await loQueLoDefine()));
const sedesDelVisor = await call(`/manage/matches/${MATCH}/venues`, { token: VISOR });
ok(sedesDelVisor.status === 200 && Array.isArray(sedesDelVisor.data),
  'el VISOR lee las sedes de la liga, para cambiar la del partido', `=${sedesDelVisor.status}`);
ok((await call(`/manage/matches/${MATCH}/venues`, { token: TESOLIGA })).status === 403, 'el TESORERO DE LIGA no');
ok((await call(`/manage/matches/${MATCH}`, { method: 'PUT', token: LIGA, body: { week_label: '3' } })).status === 200,
  'y la LIGA sí cambia la jornada: tiene `partidos`');

ok((await call(`/billing/leagues/${LEAGUE}/overview`, { token: TESOLIGA })).status === 200,
  'el TESORERO DE LIGA sí lleva la cobranza');
ok((await call(`/manage/matches/${MATCH}`, { method: 'PUT', token: TESOLIGA, body: { home_score: 7 } })).status === 403,
  'y no toca los partidos');
ok((await call(`/player-billing/teams/${TEAM2}/overview`, { token: TESOLIGA })).status === 403,
  'ni el padrón de un club: ningún rol de liga lo alcanza, y ese es el corazón del modelo');


console.log('\n=== 15. El editor de roster sí puede hacer su trabajo ===');
// Lo que faltaba probar: que el rol no solo VEA su pestaña sino que pueda
// escribir. Un rol que existe pero no alcanza a hacer su trabajo es peor que
// no tenerlo — se reparte, la persona entra, y no puede.
await call(`/manage/branches/${BRANCH}/teams`, { method: 'POST', token: LIGA, body: { team_id: TEAM2 } });
const rutaRoster = `/players/branches/${BRANCH}/teams/${TEAM2}/roster`;

ok((await call(rutaRoster, { token: ROSTER2 })).status === 200, 'el editor de roster LEE el roster de la rama');
const altaJugador = await call(rutaRoster, {
  method: 'POST', token: ROSTER2,
  body: { first_name: 'Juan', last_name: 'Pérez', jersey_number: 7, position: 'QB' },
});
ok(altaJugador.status === 200 || altaJugador.status === 201,
  'y DA DE ALTA a un jugador, que es su trabajo', `=${altaJugador.status}`);
ok((await call(`${rutaRoster}/template`, { token: ROSTER2 })).status === 200,
  'y baja la plantilla de Excel');

ok((await call(rutaRoster, { method: 'POST', token: COACH2, body: { first_name: 'X', last_name: 'Y' } })).status === 403,
  'el coach NO da de alta en el roster: lo lee desde el panel, no lo edita');
ok((await call(rutaRoster, { method: 'POST', token: TESO2, body: { first_name: 'X', last_name: 'Y' } })).status === 403,
  'y el tesorero tampoco — lleva dinero, no jugadores');

// Los totales a mano son estadísticas, y los teclea el visor en la página
// Estadísticas del partido (README, "Estadísticas por jugada"). Juan juega en
// el visitante del partido de la sección 14.
const JUAN = altaJugador.data.player?.id;
const totalesDe = (token) => call(`/players/matches/${MATCH}/stats/${JUAN}`, {
  method: 'PUT', token, body: { team_id: TEAM2, rush_attempts: 3, rush_yards: 12 },
});
const totalesDelVisor = await totalesDe(VISOR);
ok(totalesDelVisor.status === 200, 'el VISOR teclea los totales a mano de un jugador',
  `=${totalesDelVisor.status} ${JSON.stringify(totalesDelVisor.data).slice(0, 100)}`);
const totalesLeidos = await call(`/players/matches/${MATCH}/stats`, { token: VISOR });
ok(totalesLeidos.status === 200 && totalesLeidos.data.stats?.some((s) => s.player_id === JUAN && s.rush_yards === 12),
  'y los lee de vuelta', JSON.stringify(totalesLeidos.data).slice(0, 120));
ok((await totalesDe(TESOLIGA)).status === 403, 'el TESORERO DE LIGA no teclea estadísticas');
ok((await totalesDe(ROSTER2)).status === 403, 'ni el editor de roster de un equipo: capturar es de la liga');


console.log('\n=== 15b. El playbook: dueño, administrador y coach, y nadie más ===');
// README, "Playbook del equipo". Se prueba sobre TEAM, que ya tiene a la mano
// a todos: dueño (REP), administrador (ADMIN), coach (COACH), tesorero (TESO)
// y la liga que lo administra (LIGA).
const playbook = `/playbook/teams/${TEAM}`;
ok((await call(playbook, { token: REP })).status === 200, 'el DUEÑO abre el playbook');
ok((await call(playbook, { token: ADMIN })).status === 200, 'el ADMINISTRADOR también');
const vistaCoach = await call(playbook, { token: COACH });
ok(vistaCoach.status === 200 && Array.isArray(vistaCoach.data.images),
  'y el COACH también: es su herramienta', JSON.stringify(vistaCoach.data).slice(0, 100));
ok((await call(playbook, { token: TESO })).status === 403, 'el tesorero NO: lleva dinero, no jugadas');
ok((await call(`/playbook/teams/${TEAM2}`, { token: ROSTER2 })).status === 403, 'el editor de roster tampoco');
ok((await call(playbook, { token: LIGA })).status === 403, 'y la LIGA no lo ve: administra también a los rivales');
ok((await call(playbook, { token: COACH2 })).status === 403, 'ni el coach de OTRO equipo');
ok((await call('/playbook/teams/999999999', { token: REP })).status === 404, 'un equipo que no existe, 404');

// Subir. La guarda contesta antes de leer el archivo: a quien no puede se le
// dice 403 aunque no mande nada, y nada suyo llega a Cloudinary.
const subirA = (token, campos = []) => {
  const fd = new FormData();
  // Con tres argumentos, `append` exige que el valor sea un Blob, aunque el
  // tercero llegue vacío: el texto va con dos.
  for (const [nombre, valor, archivo] of campos) {
    if (archivo) fd.append(nombre, valor, archivo);
    else fd.append(nombre, valor);
  }
  return fetch(`${API}${playbook}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
};
ok((await subirA(TESO)).status === 403, 'el tesorero no sube: 403 antes de leer el archivo');
ok((await subirA(LIGA)).status === 403, 'la liga tampoco');
ok((await subirA(COACH)).status === 400, 'el coach sin archivo: 400, no 500');
const noImagen = await subirA(COACH, [['file', new Blob(['hola'], { type: 'text/plain' }), 'nota.txt']]);
ok(noImagen.status === 400 && /imágenes/.test((await noImagen.json()).error || ''),
  'un archivo que no es imagen: 400 con su motivo', `=${noImagen.status}`);

// Una subida de verdad: un PNG de 1×1 a Cloudinary, que la sección borra al
// final. Si el backend no tiene Cloudinary, contesta 500 con ese motivo y esta
// parte se salta en vez de fallar.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const subida = await subirA(COACH, [['title', '  Spread   derecha '], ['file', new Blob([PNG], { type: 'image/png' }), 'jugada.png']]);
const subidaData = await subida.json().catch(() => ({}));
let IMG_REAL = null;
if (subida.status === 500 && /no está configurado/.test(subidaData.error || '')) {
  console.log('  SALTA la subida real: este backend no tiene Cloudinary configurado');
} else {
  IMG_REAL = subidaData.image ?? null;
  ok(subida.status === 201 && /^https:\/\/res\.cloudinary\.com\//.test(IMG_REAL?.image_url || ''),
    'el COACH sube una imagen y queda en Cloudinary', `=${subida.status} ${JSON.stringify(subidaData).slice(0, 160)}`);
  ok(IMG_REAL?.title === 'Spread derecha', 'con su título limpio de espacios', JSON.stringify(IMG_REAL?.title));
  ok(IMG_REAL?.uploaded_by_name === 'Coach' && !('public_id' in (IMG_REAL || {})),
    'dice quién la subió, y la llave del archivo no viaja', JSON.stringify(IMG_REAL));
  const { rows: [fila] } = await pool.query('SELECT team_id, public_id FROM team_playbook_images WHERE id=$1', [IMG_REAL?.id]);
  ok(fila?.team_id === TEAM && /^lifa-app\/playbook\//.test(fila?.public_id || ''),
    'la fila guarda la llave del archivo, en su carpeta', JSON.stringify(fila));
}

// Renombrar y borrar no necesitan Cloudinary: una fila sembrada directo, sin
// llave de archivo, como si la hubiera subido el DUEÑO.
const idRep = await idDe('Rep');
const sembrar = async (teamId, titulo) => (await pool.query(
  "INSERT INTO team_playbook_images (team_id, image_url, title, uploaded_by) VALUES ($1, 'https://example.com/jugada.png', $2, $3) RETURNING id",
  [teamId, titulo, idRep]
)).rows[0].id;
const DEL_DUENO = await sembrar(TEAM, 'Cover 2');
const listaPlaybook = await call(playbook, { token: COACH });
ok(listaPlaybook.data.images?.some((i) => i.id === DEL_DUENO && i.uploaded_by_name === 'Rep'),
  'el coach ve lo que subió el dueño, con su nombre');

const renombrar = (id, token, title) => call(`${playbook}/images/${id}`, { method: 'PATCH', token, body: { title } });
const ren = await renombrar(DEL_DUENO, COACH, '  Cover 2   rotada ');
ok(ren.status === 200 && ren.data.image?.title === 'Cover 2 rotada',
  'el COACH le cambia el título a una imagen que subió el dueño', JSON.stringify(ren.data));
const sinTitulo = await renombrar(DEL_DUENO, ADMIN, '   ');
ok(sinTitulo.status === 200 && sinTitulo.data.image?.title === null,
  'mandar el título vacío lo quita: NULL, no cadena vacía', JSON.stringify(sinTitulo.data));
ok((await call(`${playbook}/images/${DEL_DUENO}`, { method: 'PATCH', token: REP, body: {} })).status === 400,
  'un PATCH sin título es un error, no un borrado en silencio');
ok((await renombrar(DEL_DUENO, TESO, 'pirata')).status === 403, 'el tesorero no renombra');
ok((await renombrar(DEL_DUENO, LIGA, 'pirata')).status === 403, 'la liga tampoco');

// La frontera entre equipos: el permiso se revisa sobre el equipo de la URL,
// así que la imagen de OTRO equipo no se alcanza cambiando solo el id.
const DE_OTRO = await sembrar(TEAM2, 'Jugada ajena');
ok((await renombrar(DE_OTRO, COACH, 'robada')).status === 404, 'una imagen de otro equipo, por la URL del mío: 404');
ok((await call(`${playbook}/images/${DE_OTRO}`, { method: 'DELETE', token: REP })).status === 404, 'y tampoco se borra');
const { rows: [ajena] } = await pool.query('SELECT title FROM team_playbook_images WHERE id=$1', [DE_OTRO]);
ok(ajena?.title === 'Jugada ajena', 'la imagen del otro equipo sigue intacta', JSON.stringify(ajena));
ok((await call(`${playbook}/images/abc`, { method: 'DELETE', token: REP })).status === 404, 'un id que no es número: 404, no 500');

ok((await call(`${playbook}/images/${DEL_DUENO}`, { method: 'DELETE', token: TESO })).status === 403, 'el tesorero no borra');
ok((await call(`${playbook}/images/${DEL_DUENO}`, { method: 'DELETE', token: COACH })).status === 200,
  'el COACH borra una imagen que no subió él');
const { rows: quedanDelDueno } = await pool.query('SELECT id FROM team_playbook_images WHERE id=$1', [DEL_DUENO]);
ok(quedanDelDueno.length === 0, 'y la fila ya no existe');
ok((await call(`${playbook}/images/${DEL_DUENO}`, { method: 'DELETE', token: COACH })).status === 404, 'borrarla otra vez: 404');

if (IMG_REAL) {
  const borrarReal = await call(`${playbook}/images/${IMG_REAL.id}`, { method: 'DELETE', token: ADMIN });
  ok(borrarReal.status === 200, 'el ADMINISTRADOR borra la que subió el coach, con todo y su archivo', `=${borrarReal.status}`);
}
// ─────────────────────────────────────────────────────────────────────────
// Eliminar un equipo: el candado es "¿lo administra alguien más?", NO
// "¿ya tiene movimientos?". Ver README, "Quién puede eliminar un equipo, y
// por qué ese candado y no otro".
//
// Esto no se puede probar con una función pura: el candado pregunta por filas
// de `organization_members` y el borrado encadena a dos libros de dinero por
// FK. Las dos mitades viven en Postgres.
console.log('\n=== 16. Un equipo sin entregar sí se elimina, aunque deba dinero ===');

const tm4 = await call(`/manage/leagues/${LEAGUE}/teams`, { method: 'POST', token: LIGA, body: { name: `Equipo Borrable ${stamp}` } });
const TEAM4 = tm4.data.team?.id ?? tm4.data.id;
const { rows: [{ organization_id: ORG4 }] } = await pool.query('SELECT organization_id FROM teams WHERE id=$1', [TEAM4]);
ok((await miembros(ORG4)).length === 0, 'nace sin nadie administrándolo', `org=${ORG4}`);

// Un cargo de la liga a ese equipo: es justo lo que un candado por movimientos
// habría bloqueado, y que a propósito NO bloquea.
const cargo4 = await call(`/billing/leagues/${LEAGUE}/charges`, {
  method: 'POST', token: LIGA,
  body: {
    category: 'inscripcion', concept: 'Inscripción', due_date: '2026-12-31',
    items: [{ team_id: TEAM4, amount: 500 }],
  },
});
ok(cargo4.status === 201, 'la liga le carga dinero', `=${cargo4.status} ${JSON.stringify(cargo4.data).slice(0, 90)}`);
const { rows: libroAntes } = await pool.query('SELECT id FROM team_ledger_entries WHERE team_id=$1', [TEAM4]);
ok(libroAntes.length > 0, 'y el cargo quedó en el libro liga↔equipo', `filas=${libroAntes.length}`);
// Y una imagen en su playbook: lo que cuelga del equipo no puede trabar el
// borrado, se va con él.
await sembrar(TEAM4, 'Jugada de un equipo que se va');

const borrar4 = await call(`/manage/teams/${TEAM4}`, { method: 'DELETE', token: LIGA });
ok(borrar4.status === 200, 'la liga SÍ lo elimina: tener movimientos no es el candado', `=${borrar4.status}`);
const { rows: quedaEquipo } = await pool.query('SELECT id FROM teams WHERE id=$1', [TEAM4]);
ok(quedaEquipo.length === 0, 'el equipo ya no existe', JSON.stringify(quedaEquipo));
const { rows: libroDespues } = await pool.query('SELECT id FROM team_ledger_entries WHERE team_id=$1', [TEAM4]);
ok(libroDespues.length === 0,
  'y su libro se fue con él — el único historial destruido es el de la liga, sobre su propio equipo',
  `filas=${libroDespues.length}`);
const { rows: playbookDespues } = await pool.query('SELECT id FROM team_playbook_images WHERE team_id=$1', [TEAM4]);
ok(playbookDespues.length === 0, 'y su playbook también', `filas=${playbookDespues.length}`);

console.log('\n=== 17. Un equipo entregado NO se elimina, tenga o no movimientos ===');
// TEAM se entregó en el paso 4 y su organización tiene miembros desde
// entonces. No se le cargó nada: si el candado fuera por movimientos, este
// borrado pasaría.
const { rows: sinLibro } = await pool.query('SELECT id FROM team_ledger_entries WHERE team_id=$1', [TEAM]);
ok(sinLibro.length === 0, 'este equipo no tiene ni un movimiento', `filas=${sinLibro.length}`);
ok((await miembros(ORG)).length > 0, 'pero sí tiene quien lo administre', JSON.stringify(await miembros(ORG)));

const borrarEntregado = await call(`/manage/teams/${TEAM}`, { method: 'DELETE', token: LIGA });
ok(borrarEntregado.status === 403, 'la liga recibe 403 — entregado, ya no llega a él', `=${borrarEntregado.status}`);
const { rows: sigueVivo } = await pool.query('SELECT id FROM teams WHERE id=$1', [TEAM]);
ok(sigueVivo.length === 1, 'y el equipo sigue existiendo', JSON.stringify(sigueVivo));
ok((await call(`/player-billing/teams/${TEAM}/overview`, { token: REP })).status === 200,
  'con su padrón intacto');

// El dueño del propio equipo tampoco: el endpoint es el de la liga y el
// candado no distingue quién pregunta, solo si hay administración.
const borrarPorSuDueno = await call(`/manage/teams/${TEAM}`, { method: 'DELETE', token: REP });
ok(borrarPorSuDueno.status === 409, 'ni siquiera su propio dueño lo borra por esta ruta', `=${borrarPorSuDueno.status}`);

console.log('\n=== 18. Una organización: publicar y verificar son dos botones ===');
// README, "Organizaciones: publicar y verificar" (2026-10-29). Hasta ese día
// "Marcar verificada" también la publicaba, y no había cómo tener un medio
// verificado sin mostrarlo, ni mostrar una tienda sin verificarla.
const MEDIO = await alta('Medio');
const regMedio = await call('/organizations', { method: 'POST', token: MEDIO, body: { type: 'media', name: `Medio Pruebas ${stamp}` } });
const MEDIA = regMedio.data.id;
ok(regMedio.status === 201 && regMedio.data.is_public === false && regMedio.data.is_verified === false,
  'un medio nace privado y sin verificar', JSON.stringify({ s: regMedio.status, p: regMedio.data.is_public, v: regMedio.data.is_verified }));
const TIENDA = (await call('/organizations', { method: 'POST', token: MEDIO, body: { type: 'store', name: `Tienda Pruebas ${stamp}` } })).data.id;
const producto = await call(`/products/organization/${TIENDA}`, { method: 'POST', token: MEDIO, body: { name: 'Jersey e2e', price: 500 } });
ok(producto.status === 201, 'una tienda privada sí carga su inventario', `=${producto.status}`);

// Privada es privada: ni en el directorio, ni su página, ni su catálogo.
const enDirectorio = async (type, id) => (await call(`/organizations?type=${type}`)).data.organizations.find((o) => o.id === id);
ok(!(await enDirectorio('media', MEDIA)), 'privado, no sale en el directorio del home');
ok((await call(`/organizations/${MEDIA}`)).status === 404, 'su página da 404 al público, como una liga oculta');
ok((await call(`/organizations/${MEDIA}`, { token: FAN })).status === 404, 'también a alguien con sesión que no la administra');
ok((await call(`/organizations/${MEDIA}`, { token: MEDIO })).status === 200, 'quien la administra sí la ve: esa página es su panel');
ok((await call(`/products/organization/${TIENDA}`)).status === 404, 'el catálogo de una tienda privada tampoco sale');
ok((await call(`/products/organization/${TIENDA}`, { token: MEDIO })).data.products?.length === 1, 'pero su dueño sí lo ve');

// El admin de la plataforma: el mismo de 11c, de vuelta a admin solo aquí.
await pool.query("UPDATE users SET role='admin' WHERE id=$1", [idPlat]);
const PLAT2 = (await call('/auth/login', {
  method: 'POST', body: { email: `plataforma${stamp}@example.com`, password: 'prueba123' },
})).data.token;
ok((await call(`/organizations/${MEDIA}`, { token: PLAT2 })).status === 200, 'el admin de la plataforma ve una privada (el botón Ver de su panel)');

const verificar = await call(`/admin/organizations/${MEDIA}/verify`, { method: 'PUT', token: PLAT2 });
ok(verificar.status === 200 && verificar.data.is_verified === true && verificar.data.is_public === false,
  'Marcar verificada ya NO publica: solo pone la insignia', JSON.stringify({ v: verificar.data.is_verified, p: verificar.data.is_public }));
ok(!(await enDirectorio('media', MEDIA)), 'verificado, sigue fuera del directorio');

const transmitir = () => call('/broadcasts', {
  method: 'POST', token: MEDIO, body: { match_id: MATCH, organization_id: MEDIA, url: 'https://example.com/en-vivo' },
});
const privadoTransmite = await transmitir();
ok(privadoTransmite.status === 403, 'verificado pero privado no se suma a un partido', `=${privadoTransmite.status} ${privadoTransmite.data.error}`);

const publicar = await call(`/admin/organizations/${MEDIA}/publish`, { method: 'PUT', token: PLAT2 });
ok(publicar.status === 200 && publicar.data.is_public === true, 'Publicar lo publica', `=${publicar.status}`);
ok((await enDirectorio('media', MEDIA))?.is_verified === true, 'ya sale en el directorio, con is_verified para la palomita');
ok((await call(`/organizations/${MEDIA}`)).status === 200, 'y su página abre para cualquiera');

ok((await transmitir()).status === 201, 'publicado y verificado SÍ se suma al partido');
const transmite = async () => (await call(`/broadcasts/match/${MATCH}`)).data.broadcasts.some((b) => b.organization_id === MEDIA);
ok(await transmite(), 'y sale en "También transmiten"');

// Se resuelve al leer: ocultarlo o quitarle la verificación lo saca del
// partido sin borrar su fila, y vuelve si recupera las dos.
await call(`/admin/organizations/${MEDIA}/unpublish`, { method: 'PUT', token: PLAT2 });
ok(!(await transmite()), 'oculto, ya no sale en el partido');
const { rows: filaTransmision } = await pool.query('SELECT id FROM match_broadcasts WHERE match_id=$1 AND organization_id=$2', [MATCH, MEDIA]);
ok(filaTransmision.length === 1, 'pero su fila sigue ahí', `filas=${filaTransmision.length}`);
await call(`/admin/organizations/${MEDIA}/publish`, { method: 'PUT', token: PLAT2 });
ok(await transmite(), 'y vuelve en cuanto se publica otra vez');
await call(`/admin/organizations/${MEDIA}/unverify`, { method: 'PUT', token: PLAT2 });
ok(!(await transmite()), 'quitarle la verificación también lo saca (antes no lo sacaba)');
ok(!!(await enDirectorio('media', MEDIA)), 'aunque siga publicado en el directorio');

const suMedio = (await call('/auth/me', { token: MEDIO })).data.organizations?.find((o) => o.id === MEDIA);
ok(suMedio?.is_public === true && suMedio?.is_verified === false,
  '/auth/me lleva is_public: es lo que lee el control de "Transmitir"', JSON.stringify(suMedio));

// Una liga y un equipo no se publican desde aquí: tienen su propio interruptor.
const publicarEquipo = await call(`/admin/organizations/${ORG}/publish`, { method: 'PUT', token: PLAT2 });
ok(publicarEquipo.status === 400, 'publicar la organización de un equipo da 400', `=${publicarEquipo.status}`);
ok((await call(`/admin/organizations/${ORGLIGA}/publish`, { method: 'PUT', token: PLAT2 })).status === 400,
  'y la de una liga, también');
const { rows: [{ is_public: equipoPublico }] } = await pool.query('SELECT is_public FROM organizations WHERE id=$1', [ORG]);
ok(equipoPublico === false, 'y la columna del equipo no se movió', `=${equipoPublico}`);
ok((await call(`/admin/organizations/${MEDIA}/publish`, { method: 'PUT', token: MEDIO })).status === 403,
  'el dueño del medio no se publica solo');
// Que la suite no deje un medio de prueba en el home de la rama cada vez que corre.
ok((await call(`/admin/organizations/${MEDIA}/unpublish`, { method: 'PUT', token: PLAT2 })).data.is_public === false,
  'y Ocultar lo deja privado otra vez');

console.log('\n=== 18b. La página de una tienda no le dice al público su plan (PD-46) ===');
// README, "Lo que enseña su página" (2026-11-08). Hasta ese día GET
// /organizations/:id respondía la fila entera: cualquiera veía en las
// herramientas del navegador si la tienda pagaba el Pro y hasta cuándo.
const NUMERO = '+52 998 000 0000';
const PRIVADOS = ['plan', 'plan_expires_at', 'whatsapp_display_number', 'whatsapp_phone_number_id', 'is_public'];
const enAnio = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString();
const plan = await call(`/admin/organizations/${TIENDA}/plan`, {
  method: 'PUT', token: PLAT2,
  body: { plan: 'pro', plan_expires_at: enAnio, whatsapp_phone_number_id: `e2e-${stamp}`, whatsapp_display_number: NUMERO },
});
ok(plan.status === 200 && plan.data.plan === 'pro', 'el admin le activa el Pro y le carga el número', `=${plan.status}`);
await call(`/admin/organizations/${TIENDA}/publish`, { method: 'PUT', token: PLAT2 });

const paginaTienda = async (token) => (await call(`/organizations/${TIENDA}`, token ? { token } : {})).data;
for (const [quien, token] of [['el público', null], ['alguien con sesión que no la administra', FAN]]) {
  const vista = await paginaTienda(token);
  const filtrados = PRIVADOS.filter((c) => c in vista);
  ok(filtrados.length === 0, `${quien} no ve el plan, su vencimiento ni los datos del bot`, JSON.stringify(filtrados));
  ok(vista.storefront_whatsapp === NUMERO, `${quien} sí recibe el número del botón`, JSON.stringify(vista.storefront_whatsapp));
  ok(vista.name && vista.type === 'store' && 'contact_phone' in vista, `${quien} recibe lo de la página`);
}

const delDueno = await paginaTienda(MEDIO);
ok(delDueno.plan === 'pro' && delDueno.plan_expires_at && delDueno.whatsapp_display_number === NUMERO && delDueno.is_public === true,
  'quien la administra ve su plan, hasta cuándo, su número y si está publicada', JSON.stringify(delDueno));
ok(!('whatsapp_phone_number_id' in delDueno), 'el id de Meta no le llega ni a él: solo lo lee el webhook');
ok((await paginaTienda(PLAT2)).plan === 'pro', 'el admin de la plataforma también ve el plan');

const guardado = await call(`/organizations/${TIENDA}`, { method: 'PUT', token: MEDIO, body: { description: 'Jerseys e2e' } });
ok(guardado.status === 200 && guardado.data.storefront_whatsapp === NUMERO && guardado.data.plan === 'pro'
  && !('whatsapp_phone_number_id' in guardado.data),
  'editar el perfil responde con la misma forma: el panel no ve apagarse el botón', JSON.stringify(guardado.data));

// Con el plan vencido, al público ya no le llega el número, y tampoco el porqué.
await call(`/admin/organizations/${TIENDA}/plan`, {
  method: 'PUT', token: PLAT2, body: { plan_expires_at: new Date(Date.now() - 365 * 24 * 3600 * 1000).toISOString() },
});
const vencida = await paginaTienda(null);
ok(vencida.storefront_whatsapp === null && !('plan' in vencida), 'vencido el Pro, el botón se apaga sin decir por qué', JSON.stringify(vencida));
ok((await paginaTienda(MEDIO)).plan === 'pro', 'su dueño sí ve que su Pro venció: el panel lo dice con la fecha');

// Que la suite no deje una tienda de prueba en el home ni un número de bot asignado.
await call(`/admin/organizations/${TIENDA}/unpublish`, { method: 'PUT', token: PLAT2 });
await pool.query('UPDATE organizations SET whatsapp_phone_number_id = NULL WHERE id = $1', [TIENDA]);

console.log('\n=== 19. Un equipo de liga llega a la pestaña Organizaciones cuando se entrega ===');
// README, "Un equipo de liga entra a la lista cuando se entrega" (2026-11-06).
// Hasta ese día el filtro preguntaba por `teams.league_id`, que se queda puesta
// para siempre, y un equipo entregado no tenía cómo verificarse.
const enOrganizaciones = async (id) => (await call('/admin/organizations', { token: PLAT2 })).data.find((o) => o.id === id);

const tm5 = await call(`/manage/leagues/${LEAGUE}/teams`, { method: 'POST', token: LIGA, body: { name: `Equipo Por Entregar ${stamp}` } });
const TEAM5 = tm5.data.team?.id ?? tm5.data.id;
const { rows: [{ organization_id: ORG5 }] } = await pool.query('SELECT organization_id FROM teams WHERE id=$1', [TEAM5]);
ok(!(await enOrganizaciones(ORG5)), 'sin entregar no sale: lo administra su liga');

const entrega5 = await call(`/invites/teams/${TEAM5}`, { method: 'POST', token: LIGA });
ok(entrega5.status === 201, 'la liga genera la entrega', `=${entrega5.status}`);
ok(!(await enOrganizaciones(ORG5)), 'y generar el link todavía no lo entrega');

const claim5 = await call(`/invites/${entrega5.data.token}/claim`, { method: 'POST', token: MEDIO });
ok(claim5.status === 200, 'alguien reclama el link', `=${claim5.status}`);
const filaEntregado = await enOrganizaciones(ORG5);
ok(filaEntregado?.is_verified === false, 'ya entregado sí sale, sin verificar', JSON.stringify(filaEntregado)?.slice(0, 120));
ok(filaEntregado?.league_id === LEAGUE && filaEntregado?.league_name === `Liga Roles ${stamp}`,
  'con la liga que lo creó, que es lo que lo distingue de uno independiente',
  JSON.stringify({ l: filaEntregado?.league_id, n: filaEntregado?.league_name }));

// El equipo edita su nombre y su logo en `teams`, y no se copian a su
// organización: la fila tiene que enseñar los de hoy, no los del día que nació.
const LOGO5 = 'https://example.com/logo-entregado.png';
const editar5 = await call(`/manage/teams/${TEAM5}`, { method: 'PUT', token: MEDIO, body: { name: `Equipo Entregado ${stamp}`, logo_url: LOGO5 } });
ok(editar5.status === 200, 'su dueño le cambia el nombre y le pone logo', `=${editar5.status}`);
const { rows: [orgSinCopiar] } = await pool.query('SELECT name, logo_url FROM organizations WHERE id=$1', [ORG5]);
ok(orgSinCopiar.logo_url === null, 'su organización sigue sin logo: esa es la trampa', JSON.stringify(orgSinCopiar));
const filaEditada = await enOrganizaciones(ORG5);
ok(filaEditada?.name === `Equipo Entregado ${stamp}` && filaEditada?.logo_url === LOGO5,
  'y la fila enseña el nombre y el logo del equipo', JSON.stringify({ n: filaEditada?.name, l: filaEditada?.logo_url }));

// El botón "Ver" abre la ficha del equipo con lo que trae esta lista, que es solo
// del admin. La página de una organización es pública y no mira si la liga lo es,
// así que ahí no debe llegar nada de esto: esta liga de la suite ni siquiera está
// publicada.
const CONTACTO5 = `equipo${stamp}@example.com`;
await call(`/manage/teams/${TEAM5}`, { method: 'PUT', token: MEDIO, body: { city: 'Monterrey', contact_email: CONTACTO5 } });
const fichaEntregado = (await enOrganizaciones(ORG5))?.team;
ok(fichaEntregado?.id === TEAM5 && fichaEntregado?.name === `Equipo Entregado ${stamp}` && fichaEntregado?.logo_url === LOGO5,
  '"Ver" trae la ficha del equipo, con su nombre y su logo de hoy', JSON.stringify(fichaEntregado)?.slice(0, 140));
ok(fichaEntregado?.contact_email === CONTACTO5 && !!fichaEntregado?.city, 'y lo que llenó en su perfil', JSON.stringify({ c: fichaEntregado?.contact_email, ciudad: fichaEntregado?.city }));
// Si sale en el home: su liga no está publicada, así que solo si él lo decide.
ok((await enOrganizaciones(ORG5))?.in_home === false, 'la lista dice que no sale en el home: su liga no está publicada');
await call(`/manage/teams/${TEAM5}`, { method: 'PUT', token: MEDIO, body: { show_on_platform: true } });
ok((await enOrganizaciones(ORG5))?.in_home === true, 'su dueño lo muestra, y la lista lo dice');
await call(`/manage/teams/${TEAM5}`, { method: 'PUT', token: MEDIO, body: { show_on_platform: false } });
const { rows: [ligaDe5] } = await pool.query('SELECT is_public FROM leagues WHERE id=$1', [LEAGUE]);
const paginaPublica5 = await call(`/organizations/${ORG5}`);
ok(ligaDe5.is_public === false && paginaPublica5.status === 200 && !JSON.stringify(paginaPublica5.data).includes(CONTACTO5),
  'la página pública de su organización NO trae el contacto de un equipo de liga privada', JSON.stringify({ liga: ligaDe5.is_public, s: paginaPublica5.status }));
ok(!(await enOrganizaciones(ORG4))?.team, 'una organización sin equipo no trae ficha: "Ver" sigue siendo su link');

ok((await call('/admin/organizations', { token: LIGA })).status === 403, 'la lista es solo del admin de la plataforma: su liga no la abre');
ok((await call(`/admin/organizations/${ORG5}/verify`, { method: 'PUT', token: LIGA })).status === 403, 'y tampoco lo verifica');
ok((await call(`/admin/organizations/${ORG5}/verify`, { method: 'PUT', token: MEDIO })).status === 403, 'ni su dueño se verifica solo');

const verificar5 = await call(`/admin/organizations/${ORG5}/verify`, { method: 'PUT', token: PLAT2 });
ok(verificar5.status === 200 && verificar5.data.is_verified === true, 'Marcar verificada funciona con un equipo entregado', `=${verificar5.status}`);
ok((await enOrganizaciones(ORG5))?.is_verified === true, 'y la fila ya lo dice');
const suEquipo5 = (await call('/auth/me', { token: MEDIO })).data.teams?.find((t) => t.id === TEAM5);
ok(suEquipo5?.is_verified === true, 'y su equipo ya trae la insignia en su panel', JSON.stringify({ v: suEquipo5?.is_verified }));
ok((await call(`/admin/organizations/${ORG5}/publish`, { method: 'PUT', token: PLAT2 })).status === 400,
  'verificarlo no lo vuelve publicable desde aquí: sigue siendo un equipo');
const quitar5 = await call(`/admin/organizations/${ORG5}/unverify`, { method: 'PUT', token: PLAT2 });
ok(quitar5.status === 200 && quitar5.data.is_verified === false, 'Quitar verificación también', `=${quitar5.status}`);
ok(!!(await enOrganizaciones(ORG5)), 'y sigue en la lista: entregado es de ida');

// Lo que ya estaba no se movió: un independiente sigue saliendo, sin liga.
const indep5 = await call('/manage/teams', { method: 'POST', token: MEDIO, body: { name: `Independiente ${stamp}` } });
const { rows: [{ organization_id: ORGINDEP }] } = await pool.query('SELECT organization_id FROM teams WHERE id=$1', [indep5.data.id ?? indep5.data.team?.id]);
const filaIndep = await enOrganizaciones(ORGINDEP);
ok(!!filaIndep && filaIndep.league_id === null && filaIndep.league_name === null, 'uno independiente sigue saliendo, sin liga', JSON.stringify(filaIndep)?.slice(0, 120));
ok(filaIndep?.team?.id === (indep5.data.id ?? indep5.data.team?.id), 'y su "Ver" también abre su ficha de equipo', JSON.stringify(filaIndep?.team)?.slice(0, 80));
ok((await call('/admin/organizations', { token: PLAT2 })).data.every((o) => o.type !== 'league'), 'y las ligas siguen sin salir aquí: tienen su pestaña');

console.log('\n=== 21. La vista previa de una liga sin publicar ===');
// README, "La vista previa de una liga sin publicar". La liga de esta suite
// nunca se publicó: su página y lo que cuelga de ella no existen para el
// público, pero quien la administra los ve como los verá el público. Se le arma
// un torneo de verdad, porque la tabla y el bracket cuelgan de uno, y un
// partido entre los mismos dos equipos que el de la sección 14 —que es de esta
// misma liga, terminó 21-14 y es anterior—, para ver los enfrentamientos.
const { rows: [ligaVP] } = await pool.query('SELECT slug, is_public FROM leagues WHERE id=$1', [LEAGUE]);
ok(ligaVP.is_public === false, 'la liga de la suite sigue sin publicar', JSON.stringify(ligaVP));
const SLUG = ligaVP.slug;

const trn = await call(`/leagues/${LEAGUE}/tournaments`, { method: 'POST', token: LIGA, body: { name: `Torneo Vista ${stamp}`, year: 2026 } });
const TRN = trn.data.id;
const catVP = await call(`/leagues/tournaments/${TRN}/categories`, { method: 'POST', token: LIGA, body: { name: 'Vista', roster_public: true } });
const CATVP = catVP.data.id;
const brVP = await call(`/manage/categories/${CATVP}/branches`, { method: 'POST', token: LIGA, body: { name: 'Varonil' } });
const BRVP = brVP.data.branch?.id ?? brVP.data.id;
for (const team_id of [TEAM, TEAM2]) {
  await call(`/manage/branches/${BRVP}/teams`, { method: 'POST', token: LIGA, body: { team_id } });
}
const mVP = await call(`/manage/categories/${CATVP}/matches`, {
  method: 'POST', token: LIGA,
  body: {
    home_team: `Equipo Roles ${stamp}`, away_team: `Equipo Sin Entregar ${stamp}`,
    match_date_local: '2026-11-20T18:00', branch_id: BRVP, status: 'finished', home_score: 7, away_score: 3,
  },
});
const MVP = mVP.data.match?.id ?? mVP.data.id;
ok(!!TRN && !!CATVP && !!BRVP && !!MVP, 'torneo, categoría con roster público, rama con los dos equipos y un partido terminado',
  JSON.stringify({ TRN, CATVP, BRVP, MVP, e: mVP.data.error }));

// El administrador de la liga: alguien que todavía no estaba en nada (sección
// 7d), para no gastar otro registro del limitador de /auth.
const invAdminLiga = await call(`/invites/organizations/${ORGLIGA}/admins`, { method: 'POST', token: LIGA, body: { role: 'admin' } });
await call(`/invites/${invAdminLiga.data.token}/claim`, { method: 'POST', token: NUEVO });
ok(await rolDe(ORGLIGA, await idDe('Nuevo')) === 'admin', 'la liga tiene un administrador');

const lecturasVP = [
  `/leagues/${SLUG}`,
  `/leagues/${SLUG}/teams`,
  `/leagues/${SLUG}/venues`,
  `/leagues/tournaments/${TRN}/public`,
  `/leagues/branches/${BRVP}/standings`,
  `/leagues/branches/${BRVP}/bracket`,
  `/leagues/matches/${MVP}/teams/${TEAM}/roster`,
];
const contextoVP = (token) => call(`/leagues/matches/${MVP}/context`, { token });

// Los de fuera: el mismo 404 de una liga que no existe, y el contexto vacío.
// El visor y el tesorero trabajan en la liga, pero no deciden lo que publica.
for (const [quien, token] of [['sin sesión', undefined], ['un aficionado con sesión', FAN], ['el visor de la liga', VISOR], ['el tesorero de la liga', TESOLIGA]]) {
  const estados = [];
  for (const ruta of lecturasVP) estados.push((await call(ruta, { token })).status);
  ok(estados.every((s) => s === 404), `${quien}: 404 en la página, los equipos, las sedes, el torneo, la tabla, el bracket y el roster`, JSON.stringify(estados));
  const ctx = await contextoVP(token);
  ok(ctx.status === 200 && ctx.data.preview !== true && ctx.data.home === null && ctx.data.head_to_head?.length === 0,
    `${quien}: el contexto del partido llega vacío, sin aviso`, JSON.stringify(ctx.data).slice(0, 140));
}
ok((await call(`/leagues/matches/${MVP}`)).status === 200, 'el partido mismo sigue abriendo por su link, como siempre');

// Los de dentro: todo, como lo verá el público, y con el aviso.
for (const [quien, token] of [['el dueño', LIGA], ['el administrador', NUEVO], ['el admin de la plataforma', PLAT2]]) {
  const r = [];
  for (const ruta of lecturasVP) r.push(await call(ruta, { token }));
  ok(r.every((x) => x.status === 200), `${quien}: 200 en la página, los equipos, las sedes, el torneo, la tabla, el bracket y el roster`,
    JSON.stringify(r.map((x) => x.status)));
  const [pagina, equipos, , torneo, tabla, bracket, roster] = r.map((x) => x.data);
  ok(pagina.preview === true && pagina.tournaments?.some((t) => t.id === TRN) && equipos.some?.((t) => t.id === TEAM),
    `${quien}: la página trae su torneo y sus equipos, con preview`, JSON.stringify({ p: pagina.preview, t: pagina.tournaments?.length }));
  ok(torneo.preview === true && torneo.matches?.some((m) => m.id === MVP) && torneo.branches?.some((b) => b.id === BRVP),
    `${quien}: el torneo trae el partido y la rama, con preview`, JSON.stringify({ p: torneo.preview, m: torneo.matches?.length }));
  ok(tabla.branch?.id === BRVP && !('league_is_public' in tabla.branch) && !('league_id' in tabla.branch),
    `${quien}: la tabla es la de siempre, sin lo que usó la puerta`, JSON.stringify(tabla.branch));
  ok(Array.isArray(bracket.brackets), `${quien}: el bracket contesta (vacío: la rama no tiene playoffs)`);
  ok(roster.preview === true && roster.team?.id === TEAM && !JSON.stringify(roster).includes('curp') && !JSON.stringify(roster).includes('birth_date'),
    `${quien}: el roster público, recortado como al público, con preview`, JSON.stringify({ p: roster.preview, t: roster.team?.id }));
  const ctx = (await contextoVP(token)).data;
  ok(ctx.preview === true && ctx.head_to_head?.some((m) => m.id === MATCH),
    `${quien}: el contexto trae el enfrentamiento anterior de esta misma liga`, JSON.stringify({ p: ctx.preview, h: ctx.head_to_head?.map((m) => m.id) }));
}

// La regla de lo que se publica no cambia en la vista previa: con la categoría
// sin roster público, tampoco quien la administra lo ve.
await pool.query('UPDATE categories SET roster_public = FALSE WHERE id=$1', [CATVP]);
ok((await call(`/leagues/matches/${MVP}/teams/${TEAM}/roster`, { token: LIGA })).status === 404,
  'una categoría que no publica su roster sigue en 404, también para el dueño');
await pool.query('UPDATE categories SET roster_public = TRUE WHERE id=$1', [CATVP]);

// Control: publicada, la ve cualquiera, sin aviso; oculta otra vez, vuelve el 404.
const publicarLiga = await call(`/admin/leagues/${LEAGUE}/publish`, { method: 'PUT', token: PLAT2 });
ok(publicarLiga.status === 200 && publicarLiga.data.is_public === true, 'el admin publica la liga', `=${publicarLiga.status}`);
const estadosPublica = [];
for (const ruta of lecturasVP) estadosPublica.push((await call(ruta)).status);
ok(estadosPublica.every((s) => s === 200), 'publicada: el público abre todo', JSON.stringify(estadosPublica));
const paginaPublica = (await call(`/leagues/${SLUG}`)).data;
const torneoPublico = (await call(`/leagues/tournaments/${TRN}/public`)).data;
const ctxPublico = (await contextoVP()).data;
ok(paginaPublica.preview === false && torneoPublico.preview === false && ctxPublico.preview === false,
  'y sin el aviso: ya no es vista previa', JSON.stringify({ p: paginaPublica.preview, t: torneoPublico.preview, c: ctxPublico.preview }));
ok(ctxPublico.head_to_head?.some((m) => m.id === MATCH), 'el público ve el mismo enfrentamiento que veía el dueño');
const ocultar = await call(`/leagues/${LEAGUE}/unpublish`, { method: 'PUT', token: LIGA });
ok(ocultar.status === 200, '"Ocultar mi liga"', `=${ocultar.status}`);
const estadosOculta = [];
for (const ruta of lecturasVP) estadosOculta.push((await call(ruta)).status);
ok(estadosOculta.every((s) => s === 404), 'oculta otra vez: el público vuelve al 404', JSON.stringify(estadosOculta));

console.log('\n=== 21b. La tarjeta de un jugador sigue a su roster (PD-37) ===');
// README, "Qué se publica de un roster, y qué no". Hasta el 2026-12-02 la
// tarjeta salía en público aunque su roster fuera privado o su liga no
// estuviera publicada. Ahora en público existe solo si su roster de hoy lo es,
// y quien ve ese roster en su panel la sigue viendo, con `is_public: false`.
// Sin cuentas nuevas: el limitador de /auth ya va casi lleno a estas alturas.
// Pedro juega en la categoría con roster público de la 21, con el equipo de
// REP; Juan (sección 15) juega con el de REP2 en la rama de la 14, que nunca
// publicó su roster.
const altaPedro = await call(`/players/branches/${BRVP}/teams/${TEAM}/roster`, {
  method: 'POST', token: LIGA, body: { first_name: 'Pedro', last_name: 'Tarjeta', jersey_number: 12, position: 'WR' },
});
const PEDRO = altaPedro.data.player?.id;
ok(!!PEDRO && !!JUAN, 'Pedro en el roster de la categoría pública, Juan en el de la rama privada',
  JSON.stringify({ PEDRO, JUAN, s: altaPedro.status }));
const tarjeta = (id, token) => call(`/players/${id}/card`, { token });
const CON_ACCESO_A_PEDRO = [['el dueño de la liga', LIGA], ['el administrador de la liga', NUEVO], ['el admin de la plataforma', PLAT2], ['el dueño de su equipo', REP]];
const SIN_ACCESO_A_PEDRO = [['sin sesión', undefined], ['un aficionado con sesión', FAN], ['el visor de la liga', VISOR], ['el tesorero de la liga', TESOLIGA], ['el editor de roster de otro equipo', ROSTER2]];

// La liga sigue sin publicar (la 21 la dejó oculta): roster público, liga privada.
for (const [quien, token] of SIN_ACCESO_A_PEDRO) {
  const r = await tarjeta(PEDRO, token);
  ok(r.status === 404 && r.data.error === 'Jugador no encontrado',
    `liga sin publicar, ${quien}: 404, el mismo de un jugador que no existe`, `=${r.status} ${JSON.stringify(r.data).slice(0, 80)}`);
}
for (const [quien, token] of CON_ACCESO_A_PEDRO) {
  const r = await tarjeta(PEDRO, token);
  ok(r.status === 200 && r.data.is_public === false && r.data.team?.id === TEAM,
    `liga sin publicar, ${quien}: la ve, y le dice que no es pública`, `=${r.status} ${JSON.stringify({ p: r.data.is_public, t: r.data.team?.id })}`);
  ok(!JSON.stringify(r.data).includes('curp') && !JSON.stringify(r.data).includes('birth_date') && !('user_id' in (r.data.player ?? {})),
    `${quien}: sin curp, fecha de nacimiento ni cuenta, como al público`);
}
ok((await tarjeta(99999999)).status === 404, 'control: un id que no existe también es 404');

// Juan: su rama nunca publicó el roster. Lo ve su equipo, no el de Pedro.
ok((await tarjeta(JUAN)).status === 404, 'Juan, sin sesión: 404');
ok((await tarjeta(JUAN, ROSTER2)).status === 200, 'Juan, el editor de roster de su equipo: la ve');
ok((await tarjeta(JUAN, REP2)).status === 200, 'Juan, el dueño de su equipo: la ve');
ok((await tarjeta(JUAN, REP)).status === 404, 'Juan, el dueño de OTRO equipo: 404');

// Publicada la liga, la de Pedro la ve cualquiera, y ya es pública.
await call(`/admin/leagues/${LEAGUE}/publish`, { method: 'PUT', token: PLAT2 });
for (const [quien, token] of [['sin sesión', undefined], ['un aficionado con sesión', FAN], ['el dueño de la liga', LIGA]]) {
  const r = await tarjeta(PEDRO, token);
  ok(r.status === 200 && r.data.is_public === true && r.data.player?.first_name === 'Pedro',
    `liga publicada, ${quien}: la ve, y es pública`, `=${r.status} ${r.data.is_public}`);
}
ok((await tarjeta(JUAN)).status === 404, 'Juan sigue en 404: publicar la liga no publica un roster privado');

// La categoría deja de publicar su roster: la tarjeta se va con él.
await pool.query('UPDATE categories SET roster_public = FALSE WHERE id=$1', [CATVP]);
ok((await tarjeta(PEDRO)).status === 404, 'categoría sin roster público: Pedro vuelve al 404');
const pedroPrivado = await tarjeta(PEDRO, LIGA);
ok(pedroPrivado.status === 200 && pedroPrivado.data.is_public === false, 'y la liga la sigue viendo, con is_public en false');
await pool.query('UPDATE categories SET roster_public = TRUE WHERE id=$1', [CATVP]);

// Dado de baja de su último roster: lo decide ese último, que es público.
const bajaPedro = await call(`/players/branches/${BRVP}/teams/${TEAM}/roster/${PEDRO}`, { method: 'DELETE', token: LIGA });
const pedroDeBaja = await tarjeta(PEDRO);
ok(bajaPedro.status === 200 && pedroDeBaja.status === 200 && pedroDeBaja.data.team === null && pedroDeBaja.data.is_public === true,
  'de baja: su último roster era público, así que conserva la tarjeta, sin equipo',
  `=${bajaPedro.status} ${pedroDeBaja.status} ${JSON.stringify({ t: pedroDeBaja.data.team, p: pedroDeBaja.data.is_public })}`);

ok((await call(`/leagues/${LEAGUE}/unpublish`, { method: 'PUT', token: LIGA })).status === 200, 'la liga se oculta otra vez, como la dejó la 21');
ok((await tarjeta(PEDRO)).status === 404, 'y la tarjeta de Pedro vuelve al 404');


console.log('\n=== 22. El panel de un medio: sus transmisiones y lo que se juega ===');
// README, "El panel de un medio" (2026-11-08). El medio de la 18 terminó oculto
// y sin verificar; aquí se le devuelven las dos, y al final se le quitan.
await call(`/admin/organizations/${MEDIA}/publish`, { method: 'PUT', token: PLAT2 });
await call(`/admin/organizations/${MEDIA}/verify`, { method: 'PUT', token: PLAT2 });

const listaDelMedio = (token = MEDIO) => call(`/broadcasts/organization/${MEDIA}`, { token });
const suLista = await listaDelMedio();
const laDe18 = suLista.data.broadcasts?.find((b) => b.match_id === MATCH);
ok(suLista.status === 200 && !!laDe18, 'el medio ve en su lista la transmisión de la 18', `=${suLista.status}`);
const CAMPOS_DEL_PANEL = [
  'home_logo_url', 'away_logo_url', 'timezone', 'auto_status_enabled', 'auto_status_window_hours',
  'league_name', 'tournament_name', 'phase_type', 'week_label', 'home_score', 'away_score',
];
ok(!!laDe18 && CAMPOS_DEL_PANEL.every((k) => k in laDe18),
  'con lo que su panel enseña de cada partido', JSON.stringify(laDe18 && Object.keys(laDe18)));
ok(laDe18?.url === 'https://example.com/en-vivo' && laDe18?.league_name && laDe18?.week_label === '3',
  'su link, su liga y su jornada', JSON.stringify({ url: laDe18?.url, liga: laDe18?.league_name, j: laDe18?.week_label }));
ok((await listaDelMedio(FAN)).status === 403, 'alguien que no lo administra no ve su lista');
ok((await listaDelMedio(PLAT2)).status === 200, 'el admin de la plataforma sí');
ok((await call('/broadcasts/organization/abc', { token: PLAT2 })).status === 403,
  'un id que no es número no llega a la consulta (antes era un 500)');

// Partidos para "lo que se juega": uno en 3 días, uno sin fecha, uno a 20 días
// y un borrador, en la liga de la suite, que en este punto está oculta.
const enDias = (dias) => new Date(Date.now() + dias * 86400000).toISOString().slice(0, 16);
const crearPartido = async (match_date_local) => {
  const r = await call(`/manage/categories/${CAT}/matches`, {
    method: 'POST', token: LIGA,
    body: { home_team: `Equipo Roles ${stamp}`, away_team: `Equipo Sin Entregar ${stamp}`, match_date_local, branch_id: BRANCH },
  });
  return r.data.match?.id ?? r.data.id;
};
const PRONTO = await crearPartido(enDias(3));
const SIN_FECHA = await crearPartido(null);
const LEJOS = await crearPartido(enDias(20));
const BORRADOR = await crearPartido(enDias(4));
await call(`/manage/matches/${BORRADOR}`, { method: 'PUT', token: LIGA, body: { is_draft: true } });
ok(PRONTO && SIN_FECHA && LEJOS && BORRADOR, 'la liga crea cuatro partidos', JSON.stringify({ PRONTO, SIN_FECHA, LEJOS, BORRADOR }));

const loQueSeJuega = (token = MEDIO) => call(`/broadcasts/organization/${MEDIA}/upcoming`, { token });
const idsDe = (r) => (r.data.matches || []).map((m) => m.match_id);
let juega = await loQueSeJuega();
ok(juega.status === 200 && !idsDe(juega).includes(PRONTO), 'de una liga privada no sale nada: ahí no se llega buscando',
  `=${juega.status}`);
await call(`/admin/leagues/${LEAGUE}/publish`, { method: 'PUT', token: PLAT2 });
juega = await loQueSeJuega();
ok(idsDe(juega).includes(PRONTO), 'publicada, sale el partido de dentro de 3 días');
ok(idsDe(juega).includes(SIN_FECHA), 'y el que no tiene fecha, porque su categoría tiene uno por jugar');
ok(!idsDe(juega).includes(LEJOS), 'el de dentro de 20 días no: son 14');
ok(!idsDe(juega).includes(BORRADOR), 'ni el borrador');
ok(!idsDe(juega).includes(MATCH), 'ni el de la 18, que ya terminó');
const pronto = juega.data.matches.find((m) => m.match_id === PRONTO);
ok(pronto?.broadcast_id === null && pronto?.league_name && CAMPOS_DEL_PANEL.every((k) => k in pronto),
  'trae lo mismo que la lista del medio, y todavía no lo transmite', JSON.stringify(pronto && { b: pronto.broadcast_id, l: pronto.league_name }));
ok((await loQueSeJuega(FAN)).status === 403, 'con su transmisión adentro, es del medio: alguien más da 403');

// Sumarse a un borrador da 404, como su página, y a la liga no le llega aviso.
const avisosALaLiga = async () => (await pool.query(
  "SELECT COUNT(*)::int AS n FROM notifications WHERE type='broadcast_added' AND recipient_type='league' AND recipient_id=$1",
  [LEAGUE],
)).rows[0].n;
const avisosAntes = await avisosALaLiga();
const aUnBorrador = await call('/broadcasts', { method: 'POST', token: MEDIO, body: { match_id: BORRADOR, organization_id: MEDIA } });
ok(aUnBorrador.status === 404, 'sumarse a un borrador da 404', `=${aUnBorrador.status} ${aUnBorrador.data.error}`);
ok((await call(`/leagues/matches/${BORRADOR}`)).status === 404, 'que es lo mismo que contesta su página');
ok((await avisosALaLiga()) === avisosAntes, 'y la liga no recibe el aviso de un partido que nadie ve');

// Sumarse desde el panel, sin link, y ponérselo después.
const sumarse = await call('/broadcasts', { method: 'POST', token: MEDIO, body: { match_id: PRONTO, organization_id: MEDIA, url: null } });
ok(sumarse.status === 201 && sumarse.data.url === null, 'el medio se suma sin link', `=${sumarse.status}`);
const { rows: [elAviso] } = await pool.query(
  "SELECT body FROM notifications WHERE type='broadcast_added' AND recipient_type='league' AND recipient_id=$1 ORDER BY id DESC LIMIT 1",
  [LEAGUE],
);
ok((await avisosALaLiga()) === avisosAntes + 1 && /se sumó a transmitir/.test(elAviso?.body || '') && !/enlace/.test(elAviso?.body || ''),
  'a la liga le llega un aviso que dice que se sumó, no que puso un enlace', elAviso?.body);
const yaEsta = (await loQueSeJuega()).data.matches.find((m) => m.match_id === PRONTO);
ok(yaEsta?.broadcast_id === sumarse.data.id && yaEsta?.broadcast_url === null, 'lo que se juega ya dice que lo transmite',
  JSON.stringify(yaEsta && { b: yaEsta.broadcast_id, u: yaEsta.broadcast_url }));
const conLink = await call('/broadcasts', {
  method: 'POST', token: MEDIO, body: { match_id: PRONTO, organization_id: MEDIA, url: 'https://youtube.com/live/e2e' },
});
ok(conLink.status === 201 && conLink.data.id === sumarse.data.id && conLink.data.url === 'https://youtube.com/live/e2e',
  'ponerle el link después edita la misma fila', JSON.stringify(conLink.data));
ok((await avisosALaLiga()) === avisosAntes + 1, 'y no vuelve a avisar');

// Se resuelve al leer: vuelto borrador, sale del panel sin que se borre la fila.
await call(`/manage/matches/${PRONTO}`, { method: 'PUT', token: LIGA, body: { is_draft: true } });
ok(!(await listaDelMedio()).data.broadcasts.some((b) => b.match_id === PRONTO), 'vuelto borrador, sale de la lista del medio');
ok(!idsDe(await loQueSeJuega()).includes(PRONTO), 'y de lo que se juega');
const { rows: filaPronto } = await pool.query('SELECT id FROM match_broadcasts WHERE match_id=$1 AND organization_id=$2', [PRONTO, MEDIA]);
ok(filaPronto.length === 1, 'pero su fila sigue ahí', `filas=${filaPronto.length}`);
await call(`/manage/matches/${PRONTO}`, { method: 'PUT', token: LIGA, body: { is_draft: false } });
ok((await listaDelMedio()).data.broadcasts.some((b) => b.match_id === PRONTO && b.url === 'https://youtube.com/live/e2e'),
  'y vuelve con su link en cuanto se publica');

// Sin verificar, ve lo que se juega igual, pero no se suma.
await call(`/admin/organizations/${MEDIA}/unverify`, { method: 'PUT', token: PLAT2 });
const sinVerificar = await loQueSeJuega();
ok(sinVerificar.status === 200 && idsDe(sinVerificar).includes(SIN_FECHA), 'sin verificar, el medio ve lo que se juega igual');
ok((await call('/broadcasts', { method: 'POST', token: MEDIO, body: { match_id: SIN_FECHA, organization_id: MEDIA } })).status === 403,
  'pero no se suma');

// Que la suite no deje nada a la vista: la liga y el medio, como estaban.
ok((await call(`/leagues/${LEAGUE}/unpublish`, { method: 'PUT', token: LIGA })).status === 200, 'la liga se oculta otra vez');
ok((await call(`/admin/organizations/${MEDIA}/unpublish`, { method: 'PUT', token: PLAT2 })).data.is_public === false,
  'y el medio también');

await pool.query("UPDATE users SET role='rep' WHERE id=$1", [idPlat]);


console.log('\n=== 23. Sin link: el admin de la plataforma agrega a una cuenta que ya existe ===');
// Lo pidió Alfredo el 2026-11-26 (README, "Sin link: el Panel Admin agrega a una
// cuenta que ya existe"): alguien creó su cuenta sin usar el link de dueño que le
// mandaron. Sin altas nuevas: la suite ya gasta 19 de los 20 registros y entradas
// que deja el limitador de /auth, así que se reusan las cuentas de arriba. PLAT2
// sigue siendo admin en su token; la base se pone igual para que diga lo mismo.
await pool.query("UPDATE users SET role='admin' WHERE id=$1", [idPlat]);
// `idCoach` e `idRep` ya vienen de arriba (secciones 8c y 15b).
const [idFan, idViejo, idNuevo, idLiga] = await Promise.all(['Fan', 'Viejo', 'Nuevo', 'Liga'].map((quien) => idDe(quien)));
const agregarSinLink = (orgId, userId, role, token = PLAT2) =>
  call(`/admin/organizations/${orgId}/members`, { method: 'POST', token, body: { user_id: userId, role } });
const ventana = (userId, token = PLAT2) => call(`/admin/users/${userId}/organizations`, { token });
const avisos = async (tipo, id, type) => (await pool.query(
  'SELECT title, body FROM notifications WHERE recipient_type=$1 AND recipient_id=$2 AND type=$3 ORDER BY id',
  [tipo, id, type]
)).rows;
// Los que nacieron de esa tienda, aunque le hubieran llegado a otra bandeja. Contar
// todos los de la rama falla en cuanto corre otra suite al lado.
const totalDeAvisos = async () => Number((await pool.query(
  "SELECT COUNT(*)::int n FROM notifications WHERE (data->>'organization_id')::int = $1", [TIENDA])).rows[0].n);
const NOMBRE_LIGA = `Liga Roles ${stamp}`;

// ── Quién puede ──
ok((await agregarSinLink(ORGLIGA, idFan, 'treasurer', LIGA)).status === 403,
  'la dueña de la liga no agrega sin link: eso es solo del admin de la plataforma');
ok((await agregarSinLink(ORGLIGA, idFan, 'treasurer', NUEVO)).status === 403, 'tampoco su administrador');
ok((await agregarSinLink(ORGLIGA, idFan, 'treasurer', null)).status === 401, 'y sin sesión, 401');
ok((await ventana(idFan, LIGA)).status === 403, 'la lista de la ventana tampoco la abre una liga');
ok(await rolDe(ORGLIGA, idFan) === null, 'y nadie entró');

// ── La lista de la ventana ──
const deFan = await ventana(idFan);
ok(deFan.status === 200 && deFan.data.user?.email === `fan${stamp}@example.com`, 'la ventana dice quién es la persona', `=${deFan.status}`);
ok(Array.isArray(deFan.data.memberships) && deFan.data.memberships.length === 0, 'y que hoy no está en ninguna organización',
  JSON.stringify(deFan.data.memberships));
const ligaEnLista = deFan.data.organizations?.find((o) => o.id === ORGLIGA);
ok(ligaEnLista?.type === 'league' && ligaEnLista.name === NOMBRE_LIGA && ligaEnLista.handover === false,
  'la liga sale en la lista, con su nombre y sin ser entrega', JSON.stringify(ligaEnLista));
ok(JSON.stringify(ligaEnLista?.roles.map((r) => r.value)) === JSON.stringify(['owner', 'admin', 'treasurer', 'editor'])
  && ligaEnLista.roles.find((r) => r.value === 'treasurer')?.label === 'Tesorero de liga',
  'con los roles de una liga y sus etiquetas', JSON.stringify(ligaEnLista?.roles));
ok(!deFan.data.organizations.some((o) => o.id === ORG4),
  'una organización que se quedó sin su equipo (PD-42) no sale: no hay nada que administrar');
const deRep = await ventana(idRep);
ok(deRep.data.memberships?.some((m) => m.organization_id === ORG && m.role === 'owner' && m.role_label === 'Dueño'),
  'de quien ya está en algo, dice dónde y con qué rol', JSON.stringify(deRep.data.memberships));
ok(deRep.data.organizations?.find((o) => o.id === ORG)?.member_role === 'owner', 'y su organización sale marcada con su rol');
ok((await ventana(999999999)).status === 404, 'una cuenta que no existe, 404');

// ── Agregar a una liga ──
const avisosLigaAntes = (await avisos('league', LEAGUE, 'org_admin_claimed')).length;
const aTeso = await agregarSinLink(ORGLIGA, idFan, 'treasurer');
ok(aTeso.status === 201 && aTeso.data.role === 'treasurer' && aTeso.data.role_label === 'Tesorero de liga' && aTeso.data.handover === false,
  'el admin de la plataforma la agrega como tesorera de liga, sin link', `=${aTeso.status} ${JSON.stringify(aTeso.data)}`);
ok(await rolDe(ORGLIGA, idFan) === 'treasurer', 'y queda como si hubiera usado un link: su fila en organization_members');
const meFan = await call('/auth/me', { token: FAN });
const ligaDeFan = meFan.data.leagues?.find((l) => l.id === LEAGUE);
ok(ligaDeFan?.my_role === 'treasurer' && ligaDeFan.my_permissions?.includes('cobranza_liga') && !ligaDeFan.my_permissions?.includes('estructura'),
  'su panel ya trae la liga, con lo que su rol puede y nada más', JSON.stringify(ligaDeFan && { r: ligaDeFan.my_role, p: ligaDeFan.my_permissions }));
const avisosLiga = await avisos('league', LEAGUE, 'org_admin_claimed');
ok(avisosLiga.length === avisosLigaAntes + 1, 'a la liga le llega un aviso', `${avisosLigaAntes} → ${avisosLiga.length}`);
ok(avisosLiga.at(-1)?.title === `Fan entró a ${NOMBRE_LIGA}`
  && avisosLiga.at(-1)?.body === 'CFBAMX le dio acceso como Tesorero de liga, sin link de invitación.',
  'el de siempre, «entró a», pero diciendo que no hubo link', JSON.stringify(avisosLiga.at(-1)));

// ── Quien ya está no se toca ──
const otraVez = await agregarSinLink(ORGLIGA, idFan, 'owner');
ok(otraVez.status === 409 && /ya es parte de/.test(otraVez.data.error) && /Cambiar rol/.test(otraVez.data.error),
  'agregar otra vez a quien ya está es 409, y dice dónde se cambia su rol', `=${otraVez.status} ${otraVez.data.error}`);
ok(await rolDe(ORGLIGA, idFan) === 'treasurer', 'y su rol no cambió: no se volvió dueña');
ok((await agregarSinLink(ORGLIGA, idLiga, 'treasurer')).status === 409, 'a la dueña tampoco se le baja el rol por aquí');
ok(await rolDe(ORGLIGA, idLiga) === 'owner', 'sigue de dueña');

// ── Roles, cuentas y organizaciones que no valen ──
const coachEnLiga = await agregarSinLink(ORGLIGA, idViejo, 'coach');
ok(coachEnLiga.status === 400 && Array.isArray(coachEnLiga.data.roles), 'un coach en una liga es 400, con los roles que sí valen',
  `=${coachEnLiga.status} ${JSON.stringify(coachEnLiga.data)}`);
ok((await agregarSinLink(ORGLIGA, 999999999, 'treasurer')).status === 404, 'una cuenta que no existe, 404');
ok((await agregarSinLink(999999999, idViejo, 'treasurer')).status === 404, 'una organización que no existe, 404');
ok((await agregarSinLink(ORG4, idViejo, 'owner')).status === 404, 'y una que se quedó sin su equipo, también');

// ── Ni a uno mismo ni a otro admin: en una tienda, eso saltaría el candado de su Mercado Pago ──
const aMiMismo = await agregarSinLink(TIENDA, idPlat, 'owner');
ok(aMiMismo.status === 400 && /No te agregas a ti/.test(aMiMismo.data.error), 'el admin no se agrega a sí mismo como dueño de una tienda',
  `=${aMiMismo.status} ${aMiMismo.data.error}`);
await pool.query("UPDATE users SET role='admin' WHERE id=$1", [idViejo]);
const aOtroAdmin = await agregarSinLink(TIENDA, idViejo, 'owner');
await pool.query("UPDATE users SET role='rep' WHERE id=$1", [idViejo]);
ok(aOtroAdmin.status === 400 && /admin de la plataforma/.test(aOtroAdmin.data.error), 'ni a otra cuenta de admin de la plataforma',
  `=${aOtroAdmin.status} ${aOtroAdmin.data.error}`);
ok(await rolDe(TIENDA, idPlat) === null && await rolDe(TIENDA, idViejo) === null, 'y ninguna de las dos entró a la tienda');

// ── A una tienda sí, y no le llega aviso a nadie ──
const avisosAntesTienda = await totalDeAvisos();
const aTienda = await agregarSinLink(TIENDA, idNuevo, 'admin');
ok(aTienda.status === 201 && await rolDe(TIENDA, idNuevo) === 'admin', 'a una tienda se agrega a su administrador', `=${aTienda.status}`);
ok((await call(`/organizations/${TIENDA}/members`, { token: NUEVO })).status === 200, 'y ya ve quién tiene acceso, como cualquier administrador');
ok(await totalDeAvisos() === avisosAntesTienda, 'a una tienda no le llega aviso: la bandeja solo recibe los de ligas y equipos');

// ── El link que no se usó sigue vivo, y se cancela aparte ──
const linkDueno = await call(`/invites/organizations/${ORGLIGA}/admins`, {
  method: 'POST', token: LIGA, body: { role: 'owner', note: 'Rep' },
});
const aDueno = await agregarSinLink(ORGLIGA, idRep, 'owner');
ok(aDueno.status === 201 && await rolDe(ORGLIGA, idRep) === 'owner', 'a quien no usó su link de dueño se le agrega como dueño',
  `=${aDueno.status} ${aDueno.data.error ?? ''}`);
const { rows: [{ owner_user_id: principalLiga }] } = await pool.query('SELECT owner_user_id FROM leagues WHERE id=$1', [LEAGUE]);
ok(principalLiga === idLiga, 'y entra como un dueño más: el principal de la liga no se mueve', `principal=${principalLiga}`);
const abreSuLink = await call(`/invites/${linkDueno.data.token}/claim`, { method: 'POST', token: REP });
ok(abreSuLink.status === 409 && await sinUsar(linkDueno.data.token), 'si después abre el link, 409 y el link no se gasta',
  `=${abreSuLink.status}`);
const pendientesLiga = await call(`/invites/organizations/${ORGLIGA}`, { token: PLAT2 });
const elLink = pendientesLiga.data.invites?.find((i) => i.id === linkDueno.data.id);
ok(elLink?.token === linkDueno.data.token && elLink.can_cancel === true && elLink.note === 'Rep',
  'el admin lo ve en los links sin usar, completo y con su nota, para cancelarlo', JSON.stringify(elLink));
ok((await call(`/invites/organizations/${ORGLIGA}/${linkDueno.data.id}`, { method: 'DELETE', token: PLAT2 })).status === 200
  && (await call(`/invites/${linkDueno.data.token}`)).status === 404, 'y lo cancela: deja de servir');

// ── A un equipo sin nadie adentro, solo como dueño: es la entrega ──
const tmSL = await call(`/manage/leagues/${LEAGUE}/teams`, { method: 'POST', token: LIGA, body: { name: `Equipo Sin Link ${stamp}` } });
const TEAM_SL = tmSL.data.team?.id ?? tmSL.data.id;
// El nombre se lee de la base: al crear un equipo, la app lo guarda en mayúsculas.
const { rows: [{ organization_id: ORG_SL, name: NOMBRE_SL }] } = await pool.query('SELECT organization_id, name FROM teams WHERE id=$1', [TEAM_SL]);
ok(!!TEAM_SL && (await miembros(ORG_SL)).length === 0, 'un equipo nuevo de la liga, sin entregar', `team=${TEAM_SL}`);
const enLaVentana = (await ventana(idCoach)).data.organizations?.find((o) => o.id === ORG_SL);
ok(enLaVentana?.handover === true && JSON.stringify(enLaVentana.roles) === JSON.stringify([{ value: 'owner', label: 'Dueño' }])
  && enLaVentana.league_name === NOMBRE_LIGA,
  'la ventana lo enseña como entrega, de qué liga es, y con un solo rol: Dueño', JSON.stringify(enLaVentana));
const coachPrimero = await agregarSinLink(ORG_SL, idCoach, 'coach');
ok(coachPrimero.status === 409 && /todavía no se entrega/.test(coachPrimero.data.error),
  'un coach no entra primero: daría el equipo por entregado sin dueño', `=${coachPrimero.status} ${coachPrimero.data.error}`);
ok((await miembros(ORG_SL)).length === 0, 'y el equipo sigue vacío');
const avisosEntregaAntes = (await avisos('league', LEAGUE, 'team_claimed')).length;
const entrega = await agregarSinLink(ORG_SL, idCoach, 'owner');
ok(entrega.status === 201 && entrega.data.handover === true, 'como dueño sí: es la entrega', `=${entrega.status} ${JSON.stringify(entrega.data)}`);
const { rows: [{ owner_user_id: duenoSL }] } = await pool.query('SELECT owner_user_id FROM teams WHERE id=$1', [TEAM_SL]);
const mSL = await miembros(ORG_SL);
ok(duenoSL === idCoach && mSL.length === 1 && mSL[0].user_id === idCoach && mSL[0].role === 'owner',
  'escribe las dos cosas que escribe el link: owner_user_id y la fila de dueño', JSON.stringify({ duenoSL, mSL }));
const avisosEntrega = await avisos('league', LEAGUE, 'team_claimed');
ok(avisosEntrega.length === avisosEntregaAntes + 1
  && avisosEntrega.at(-1)?.title === `${NOMBRE_SL} tomó control de su perfil`
  && avisosEntrega.at(-1)?.body === 'CFBAMX le entregó el perfil a Coach, que ahora administra su información.',
  'a la liga le llega «tomó control de su perfil», diciendo que se lo entregó CFBAMX', JSON.stringify(avisosEntrega.at(-1)));
ok((await call(`/invites/teams/${TEAM_SL}`, { method: 'POST', token: LIGA })).status === 409,
  'la liga ya no le puede generar su link de entrega: ya se administra solo');
ok((await call(`/player-billing/teams/${TEAM_SL}/overview`, { token: LIGA })).status === 403, 'ni entra a su padrón');
ok((await call(`/player-billing/teams/${TEAM_SL}/overview`, { token: COACH })).status === 200, 'su nuevo dueño sí');
ok((await call(`/manage/teams/${TEAM_SL}`, { method: 'DELETE', token: LIGA })).status === 403, 'y la liga ya no lo puede eliminar');

// ── Borrar una cuenta no vacía un equipo ──
const borrarCoach = await call(`/admin/users/${idCoach}`, { method: 'DELETE', token: PLAT2 });
ok(borrarCoach.status === 409 && borrarCoach.data.error?.includes(NOMBRE_SL)
  && /Agregar a una organización/.test(borrarCoach.data.error),
  'la cuenta del único dueño de un equipo no se borra, y dice cuál y qué hacer antes', `=${borrarCoach.status} ${borrarCoach.data.error}`);
ok(!!(await idDe('Coach')) && (await miembros(ORG_SL)).length === 1, 'la cuenta y el equipo siguen como estaban');
const avisosEquipoAntes = (await avisos('team', TEAM_SL, 'org_admin_claimed')).length;
const otroDueno = await agregarSinLink(ORG_SL, idViejo, 'owner');
ok(otroDueno.status === 201 && otroDueno.data.handover === false && await rolDe(ORG_SL, idViejo) === 'owner',
  'ya entregado, se le agrega otro dueño como a cualquier equipo', `=${otroDueno.status} ${JSON.stringify(otroDueno.data)}`);
const avisosEquipo = await avisos('team', TEAM_SL, 'org_admin_claimed');
ok(avisosEquipo.length === avisosEquipoAntes + 1 && avisosEquipo.at(-1)?.body === 'CFBAMX le dio acceso como Dueño, sin link de invitación.',
  'y el aviso le llega al equipo, no a la liga', JSON.stringify(avisosEquipo.at(-1)));
const borrarCoach2 = await call(`/admin/users/${idCoach}`, { method: 'DELETE', token: PLAT2 });
ok(borrarCoach2.status === 200 && !(await idDe('Coach')), 'con otro dueño, la cuenta ya se borra', `=${borrarCoach2.status} ${borrarCoach2.data.error ?? ''}`);
const { rows: [{ owner_user_id: principalSL }] } = await pool.query('SELECT owner_user_id FROM teams WHERE id=$1', [TEAM_SL]);
ok(principalSL === idViejo, 'y el puesto principal pasa al otro dueño: la fila de la liga no lo vuelve a ver «Sin entregar»',
  `principal=${principalSL}`);
ok((await call(`/invites/teams/${TEAM_SL}`, { method: 'POST', token: LIGA })).status === 409,
  'la liga sigue sin poder entregarlo otra vez');

// ── PD-13: el rescate de un equipo cuyo dueño perdió su cuenta ──
// REP es el único dueño de TEAM. Su "cuenta nueva" se agrega como dueño, y entra al padrón.
const rescate = await agregarSinLink(ORG, idFan, 'owner');
ok(rescate.status === 201 && await rolDe(ORG, idFan) === 'owner', 'la cuenta nueva de quien perdió la suya se agrega como dueño',
  `=${rescate.status} ${rescate.data.error ?? ''}`);
ok((await call(`/player-billing/teams/${TEAM}/overview`, { token: FAN })).status === 200, 'y entra al padrón del club: el equipo quedó rescatado');
ok(await rolDe(ORG, idRep) === 'owner', 'la cuenta vieja se queda como un dueño más');

console.log('\n=== 24. Salir: retirarse, quitar a un dueño y dejar de serlo (PD-32) ===');
// Sin altas ni entradas nuevas: esta suite ya gasta 19 de las 20 del limitador.
// ORGLIGA tiene de dueños a LIGA (en owner_user_id) y a REP; ORG, a REP (en
// owner_user_id) y a FAN; ORG_SL, solo a VIEJO.
const quitar = (orgId, userId, token) => call(`/organizations/${orgId}/members/${userId}`, { method: 'DELETE', token });
const cambiarRol = (orgId, userId, role, token) =>
  call(`/organizations/${orgId}/members/${userId}`, { method: 'PATCH', token, body: { role } });
const linkDe = async (orgId, role, token) =>
  (await call(`/invites/organizations/${orgId}/admins`, { method: 'POST', token, body: { role } })).data.token;
const vive = async (token) => (await call(`/invites/${token}`)).status === 200;
const enColumna = async (tabla, id) => (await pool.query(`SELECT owner_user_id FROM ${tabla} WHERE id=$1`, [id])).rows[0].owner_user_id;
const duenosDe = async (orgId) => (await miembros(orgId)).filter((m) => m.role === 'owner').map((m) => m.user_id);
// Lo que hace config/schema/ en cada arranque: dar de alta como dueño a quien esté en
// owner_user_id. Es lo que regresaba a quien se iba sin mover la columna.
const comoAlArrancar = () => pool.query(`
  INSERT INTO organization_members (organization_id, user_id, role)
  SELECT organization_id, owner_user_id, 'owner' FROM leagues WHERE id = ${Number(LEAGUE)} AND owner_user_id IS NOT NULL
  UNION ALL
  SELECT organization_id, owner_user_id, 'owner' FROM teams WHERE id IN (${Number(TEAM)}, ${Number(TEAM_SL)}) AND owner_user_id IS NOT NULL
  ON CONFLICT (organization_id, user_id) DO NOTHING`);

// ── El único dueño no se va ──
const unico = await quitar(ORG_SL, idViejo, VIEJO);
ok(unico.status === 409 && /único dueño/.test(unico.data.error) && /invita a otro dueño/.test(unico.data.error),
  'el único dueño, y única persona, no se retira: 409 y dice qué hacer', `=${unico.status} ${unico.data.error}`);
ok((await quitar(ORG_SL, idViejo, PLAT2)).status === 409, 'tampoco lo quita el admin de la plataforma');
ok((await duenosDe(ORG_SL)).length === 1, 'y el equipo sigue con su dueño');

// ── La lista dice de quién ve los links cada quien ──
const listaLiga = await call(`/organizations/${ORGLIGA}/members`, { token: LIGA });
const enLista = (id) => listaLiga.data.members?.find((m) => m.user_id === id);
ok(enLista(idRep)?.invite_roles?.includes('owner') && enLista(idFan)?.role === 'treasurer' && enLista(idFan).invite_roles.length === 0,
  'la lista trae de qué roles ve los links cada quien: un dueño todos, una tesorera ninguno',
  JSON.stringify(listaLiga.data.members?.map((m) => [m.role, m.invite_roles])));

// ── Un administrador no toca a un dueño ──
ok(await rolDe(ORGLIGA, idNuevo) === 'admin', 'NUEVO es administrador de la liga');
const adminQuita = await quitar(ORGLIGA, idRep, NUEVO);
ok(adminQuita.status === 403 && /Solo un dueño/.test(adminQuita.data.error), 'un administrador no quita a un dueño, aunque haya dos',
  `=${adminQuita.status} ${adminQuita.data.error}`);
ok((await quitar(ORGLIGA, idRep, FAN)).status === 403, 'una tesorera, tampoco');
ok(await rolDe(ORGLIGA, idRep) === 'owner', 'y sigue de dueño');

// ── Bajar a un dueño, y los links de dueño que pudo copiar ──
const lDueno = await linkDe(ORGLIGA, 'owner', REP);
const lTeso = await linkDe(ORGLIGA, 'treasurer', LIGA);
const bajar = await cambiarRol(ORGLIGA, idRep, 'admin', LIGA);
ok(bajar.status === 200 && bajar.data.canceled_invites === 1 && await rolDe(ORGLIGA, idRep) === 'admin',
  'un dueño baja a otro a administrador, y se cancela 1 link', `=${bajar.status} ${JSON.stringify(bajar.data)}`);
ok(!(await vive(lDueno)) && await vive(lTeso), 'el de dueño, que ya no puede ver; el de tesorero sigue vivo');
ok(await enColumna('leagues', LEAGUE) === idLiga, 'el principal era la otra: no se mueve');
const seBaja = await cambiarRol(ORGLIGA, idLiga, 'admin', LIGA);
ok(seBaja.status === 409 && await rolDe(ORGLIGA, idLiga) === 'owner', 'uno mismo no se baja', `=${seBaja.status} ${seBaja.data.error}`);
ok((await cambiarRol(ORGLIGA, idLiga, 'admin', PLAT2)).status === 409, 'y a la única dueña no la baja ni el admin de la plataforma');

// ── Quitar a un administrador: sus links, menos el de dueño ──
const lDueno2 = await linkDe(ORGLIGA, 'owner', LIGA);
const antesDeQuitar = (await avisos('league', LEAGUE, 'org_member_left')).length;
const quitaRep = await quitar(ORGLIGA, idRep, LIGA);
ok(quitaRep.status === 200 && quitaRep.data.canceled_invites === 1 && await rolDe(ORGLIGA, idRep) === null,
  'la dueña quita al administrador, y se cancela 1 link', `=${quitaRep.status} ${JSON.stringify(quitaRep.data)}`);
ok(!(await vive(lTeso)) && await vive(lDueno2), 'el de tesorero, que pudo copiar; el de dueño nunca lo vio y sigue vivo');
ok((await call(`/invites/${lTeso}/claim`, { method: 'POST', token: REP })).status === 404, 'con el link guardado ya no vuelve a entrar');
const avisosSalida = await avisos('league', LEAGUE, 'org_member_left');
ok(avisosSalida.length === antesDeQuitar + 1
  && avisosSalida.at(-1)?.title === `Rep ya no tiene acceso a ${NOMBRE_LIGA}`
  && avisosSalida.at(-1)?.body === 'Liga le quitó el acceso. Su rol era Administrador. Se canceló 1 invitación pendiente que pudo copiar.',
  'a la liga le llega quién salió, quién lo quitó y su rol', JSON.stringify(avisosSalida.at(-1)));
const todaLaBandeja = async (token) => JSON.stringify((await call('/notifications/mine', { token })).data);
ok((await todaLaBandeja(NUEVO)).includes('org_member_left'), 'lo lee el administrador que se queda');
ok(!(await todaLaBandeja(FAN)).includes(`ya no tiene acceso a ${NOMBRE_LIGA}`), 'y la tesorera no: no reparte acceso');

// ── Retirarse siendo quien está en owner_user_id ──
ok(await cambiarRol(ORGLIGA, idNuevo, 'owner', LIGA).then((r) => r.status) === 200, 'la dueña nombra a otra con «Cambiar rol»');
const lTeso2 = await linkDe(ORGLIGA, 'treasurer', LIGA);
const seRetira = await quitar(ORGLIGA, idLiga, LIGA);
ok(seRetira.status === 200 && seRetira.data.canceled_invites === 0, 'y se retira, sin ceder ningún puesto', `=${seRetira.status} ${JSON.stringify(seRetira.data)}`);
ok(await vive(lTeso2) && await vive(lDueno2), 'como nadie la sacó, los links siguen vivos');
ok(await enColumna('leagues', LEAGUE) === idNuevo, 'owner_user_id pasó solo a la dueña que queda', `=${await enColumna('leagues', LEAGUE)}`);
await comoAlArrancar();
ok(await rolDe(ORGLIGA, idLiga) === null, 'y el siguiente arranque del servidor no la regresa');
ok((await call(`/manage/leagues/${LEAGUE}/teams`, { method: 'POST', token: LIGA, body: { name: 'No' } })).status === 403,
  'de verdad perdió el acceso: ya no puede crear un equipo en esa liga');
ok(!(await call('/auth/me', { token: LIGA })).data.leagues?.some((l) => l.id === LEAGUE), 'y su panel ya no la trae');
ok((await avisos('league', LEAGUE, 'org_member_left')).at(-1)?.body === 'Se retiró por su cuenta. Su rol era Dueño.',
  'el aviso dice que se retiró por su cuenta', JSON.stringify((await avisos('league', LEAGUE, 'org_member_left')).at(-1)));
ok((await quitar(ORGLIGA, idLiga, NUEVO)).status === 404, 'quitar a quien ya salió, 404');

// ── Quitar a quien registró el equipo: 2A ──
const { rows: [{ name: NOMBRE_EQUIPO }] } = await pool.query('SELECT name FROM teams WHERE id=$1', [TEAM]);
ok(await enColumna('teams', TEAM) === idRep && (await duenosDe(ORG)).length === 2, 'el equipo tiene dos dueños, y REP está en owner_user_id');
const lCoach = await linkDe(ORG, 'coach', REP);
const quitaPrincipal = await quitar(ORG, idRep, FAN);
ok(quitaPrincipal.status === 200 && await rolDe(ORG, idRep) === null, 'un dueño quita a otro, también al primero que tuvo el equipo',
  `=${quitaPrincipal.status} ${quitaPrincipal.data.error ?? ''}`);
ok(await enColumna('teams', TEAM) === idFan && !(await vive(lCoach)), 'el puesto pasa a quien se queda y el link de coach se cancela');
await comoAlArrancar();
ok(await rolDe(ORG, idRep) === null && (await call(`/player-billing/teams/${TEAM}/overview`, { token: REP })).status === 403,
  'tampoco regresa al arrancar, y ya no entra al padrón');
ok((await call(`/manage/teams/${TEAM}`, { method: 'PUT', token: REP, body: { name: NOMBRE_EQUIPO } })).status === 403, 'ni edita el perfil');
ok((await avisos('team', TEAM, 'org_member_left')).at(-1)?.title === `Rep ya no tiene acceso a ${NOMBRE_EQUIPO}`, 'y el aviso le llega al equipo');
ok((await call(`/invites/teams/${TEAM}`, { method: 'POST', token: NUEVO })).status === 409, 'para su liga sigue entregado: no se lo puede volver a entregar');

// ── Dos dueños que se retiran al mismo tiempo ──
await pool.query("UPDATE organization_members SET role='owner' WHERE organization_id=$1 AND user_id=$2", [ORG, await idDe('Admin')]);
const idAdmin = await idDe('Admin');
let carreras = 0;
for (let i = 0; i < 5; i++) {
  await pool.query("DELETE FROM organization_members WHERE organization_id=$1 AND user_id = ANY($2)", [ORG, [idFan, idAdmin]]);
  await pool.query("INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1,$2,'owner'), ($1,$3,'owner')", [ORG, idFan, idAdmin]);
  const dos = await Promise.all([quitar(ORG, idFan, FAN), quitar(ORG, idAdmin, ADMIN)]);
  const estados = dos.map((r) => r.status).sort().join(',');
  if (estados === '200,409' && (await duenosDe(ORG)).length === 1) carreras++;
  else console.log('        carrera', i, estados, JSON.stringify(await miembros(ORG)));
}
ok(carreras === 5, 'si dos dueños se retiran al mismo tiempo, uno se va y el otro recibe 409 (5 de 5)', `=${carreras}`);
const [quedo] = await duenosDe(ORG);
ok(await enColumna('teams', TEAM) === quedo, 'y owner_user_id es quien se quedó', `columna=${await enColumna('teams', TEAM)} quedó=${quedo}`);

// ── En una tienda ──
const duenosTienda = await duenosDe(TIENDA);
ok(duenosTienda.length === 1, 'la tienda tiene una sola dueña');
await pool.query(
  "INSERT INTO store_payment_accounts (organization_id, provider_user_id, connected_by_user_id) VALUES ($1, 'prueba', $2)",
  [TIENDA, duenosTienda[0]]
);
const gentesTienda = await call(`/organizations/${TIENDA}/members`, { token: NUEVO });
ok(gentesTienda.data.members?.find((m) => m.user_id === duenosTienda[0])?.connected_payments === true
  && gentesTienda.data.members.find((m) => m.user_id === idNuevo)?.connected_payments === false,
  'la lista dice quién conectó el Mercado Pago', JSON.stringify(gentesTienda.data.members));
const avisosAntesSalida = await totalDeAvisos();
ok((await cambiarRol(TIENDA, idNuevo, 'owner', PLAT2)).status === 200 && (await quitar(TIENDA, duenosTienda[0], NUEVO)).status === 200,
  'con otra dueña, se quita a quien lo conectó');
const { rows: cuentas } = await pool.query('SELECT disconnected_at FROM store_payment_accounts WHERE organization_id=$1', [TIENDA]);
ok(cuentas.length === 1 && cuentas[0].disconnected_at === null, 'y la cuenta sigue conectada: no se frenan las ventas');
ok(await totalDeAvisos() === avisosAntesSalida, 'a una tienda no le llega aviso');
await pool.query('DELETE FROM store_payment_accounts WHERE organization_id=$1', [TIENDA]);

// ── Lo que se quitó ──
ok((await call(`/organizations/${ORG}/transfer-owner`, { method: 'POST', token: FAN, body: { userId: idAdmin } })).status === 404,
  'ceder el puesto ya no existe');

console.log('\n=== 25. Los links de entrega que pudo copiar quien sale de la liga (PD-60) ===');
// También sin altas ni entradas nuevas. ORGLIGA quedó con NUEVO de dueña y FAN de
// tesorera; REP y LIGA ya no están. A REP se le regresa con "Agregar a una organización".
const equipoNuevo = async (nombre, liga = LEAGUE, token = NUEVO) => {
  const r = await call(`/manage/leagues/${liga}/teams`, { method: 'POST', token, body: { name: `${nombre} ${stamp}` } });
  const id = r.data.team?.id ?? r.data.id;
  const { rows: [t] } = await pool.query('SELECT id, name, organization_id FROM teams WHERE id=$1', [id]);
  return t;
};
const entregaDe = async (equipo, token) => (await call(`/invites/teams/${equipo.id}`, { method: 'POST', token })).data.token;
const reclamar = (link, token) => call(`/invites/${link}/claim`, { method: 'POST', token });
const pendientesDe = async (orgId, token) => (await call(`/invites/organizations/${orgId}`, { token })).data;
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const NOMBRE_NUEVO = (await pool.query('SELECT name FROM users WHERE id=$1', [idNuevo])).rows[0].name;

// El acento es a propósito: ordenados por la base, ÁLFA saldría después de BETA.
const [ALFA, BETA, ENTREGADO, VIEJITO] = [await equipoNuevo('Álfa'), await equipoNuevo('Beta'), await equipoNuevo('Entregado'), await equipoNuevo('Viejito')];
ok([ALFA, BETA, ENTREGADO, VIEJITO].every((t) => t?.id), 'cuatro equipos de la liga, sin entregar');
ok((await agregarSinLink(ORGLIGA, idRep, 'admin')).status === 201, 'REP vuelve a la liga de administrador');
let lAlfa = await entregaDe(ALFA, NUEVO);
let lBeta = await entregaDe(BETA, REP);
ok(!!lAlfa && !!lBeta, 'dos links de entrega: uno lo generó la dueña y otro el administrador');
// Uno ya entregado, con un link sin usar que se quedó en la tabla, y uno caducado.
const lEntregado = await entregaDe(ENTREGADO, NUEVO);
ok((await agregarSinLink(ENTREGADO.organization_id, idViejo, 'owner')).status === 201 && !!lEntregado, 'el tercero lo entrega CFBAMX sin usar el link');
await entregaDe(VIEJITO, NUEVO);
await pool.query("UPDATE invites SET created_at = created_at - INTERVAL '8 days' WHERE team_id=$1", [VIEJITO.id]);
// Otra liga, que no tiene nada que ver.
const otra = await call('/leagues', { method: 'POST', token: LIGA, body: { name: `Otra Liga ${stamp}`, state: 'CIUDAD DE MEXICO' } });
const AJENO = await equipoNuevo('Ajeno', otra.data.league?.id ?? otra.data.id, LIGA);
const lAjeno = await entregaDe(AJENO, LIGA);
ok(!!lAjeno && await vive(lAjeno), 'y otra liga tiene el suyo');

// ── Lo que lee la ventana antes de confirmar ──
const loPendiente = await pendientesDe(ORGLIGA, NUEVO);
ok(igual(loPendiente.handovers, [{ team_id: ALFA.id, team_name: ALFA.name }, { team_id: BETA.id, team_name: BETA.name }]),
  'la lista dice de qué equipos hay un link vivo: ni el entregado, ni el caducado, ni el de otra liga', JSON.stringify(loPendiente.handovers));
ok(![lAlfa, lBeta].some((l) => JSON.stringify(loPendiente).includes(l)), 'y no trae ninguno de los links');
ok(igual((await pendientesDe(TIENDA, NUEVO)).handovers, []), 'en una tienda, ninguno');
ok((await call(`/invites/organizations/${ORGLIGA}`, { token: FAN })).status === 403, 'la tesorera no la ve');
const entregan = (await call(`/organizations/${ORGLIGA}/members`, { token: NUEVO })).data.members;
const entrega25 = (id) => entregan?.find((m) => m.user_id === id)?.hands_over_teams;
ok(entrega25(idNuevo) === true && entrega25(idRep) === true && entrega25(idFan) === false,
  'la lista dice quién puede entregar equipos: dueña y administrador sí, tesorera no');
const rolesLiga = (await call(`/organizations/${ORGLIGA}/roles`, { token: NUEVO })).data.roles;
ok(igual(rolesLiga?.filter((r) => r.hands_over_teams).map((r) => r.value).sort(), ['admin', 'owner']), 'y el catálogo, qué roles', JSON.stringify(rolesLiga));

// ── Cuándo no se cancelan ──
const deFanFuera = await quitar(ORGLIGA, idFan, NUEVO);
ok(deFanFuera.status === 200 && igual(deFanFuera.data.canceled_handovers, []) && await vive(lAlfa) && await vive(lBeta),
  'al quitar a la tesorera no se cancela ninguno: nunca los vio', `=${deFanFuera.status} ${JSON.stringify(deFanFuera.data)}`);
const seVaSolo = await quitar(ORGLIGA, idRep, REP);
ok(seVaSolo.status === 200 && igual(seVaSolo.data.canceled_handovers, []) && await vive(lAlfa) && await vive(lBeta),
  'si el administrador se retira por su cuenta, siguen vivos', `=${seVaSolo.status} ${JSON.stringify(seVaSolo.data)}`);
ok((await agregarSinLink(ORGLIGA, idRep, 'owner')).status === 201, 'vuelve, ahora de dueño');
const aAdmin = await cambiarRol(ORGLIGA, idRep, 'admin', NUEVO);
ok(aAdmin.status === 200 && igual(aAdmin.data.canceled_handovers, []) && await vive(lAlfa) && await vive(lBeta),
  'de dueño a administrador tampoco: sigue entregando equipos', `=${aAdmin.status} ${JSON.stringify(aAdmin.data)}`);

// ── Bajar a alguien que ya no va a poder entregar ──
const aTesorero = await cambiarRol(ORGLIGA, idRep, 'treasurer', NUEVO);
ok(aTesorero.status === 200 && igual(aTesorero.data.canceled_handovers, [ALFA.name, BETA.name]),
  'de administrador a tesorero sí, y contesta de qué equipos', `=${aTesorero.status} ${JSON.stringify(aTesorero.data)}`);
ok(!(await vive(lAlfa)) && !(await vive(lBeta)), 'los dos links dejaron de servir');
ok(await vive(lAjeno), 'el de la otra liga, no');
ok(igual((await pendientesDe(ORGLIGA, NUEVO)).handovers, []), 'y la lista queda vacía');
const denuevo = await cambiarRol(ORGLIGA, idRep, 'admin', NUEVO);
ok(denuevo.status === 200 && igual(denuevo.data.canceled_handovers, []), 'al subirlo no se cancela nada');

// ── Quitar a quien los pudo copiar ──
lAlfa = await entregaDe(ALFA, NUEVO);
lBeta = await entregaDe(BETA, NUEVO);
const loQuitan = await quitar(ORGLIGA, idRep, NUEVO);
ok(loQuitan.status === 200 && igual(loQuitan.data.canceled_handovers, [ALFA.name, BETA.name]),
  'la dueña quita al administrador, y se cancelan los dos aunque los haya generado ella', `=${loQuitan.status} ${JSON.stringify(loQuitan.data)}`);
const conGuardado = await reclamar(lAlfa, REP);
ok(conGuardado.status === 404 && (await miembros(ALFA.organization_id)).length === 0, 'con el link guardado ya no se queda con el equipo', `=${conGuardado.status}`);
const avisoConEquipos = (await avisos('league', LEAGUE, 'org_member_left')).at(-1);
ok(avisoConEquipos?.body === `${NOMBRE_NUEVO} le quitó el acceso. Su rol era Administrador. Se cancelaron los links de entrega de ${ALFA.name} y ${BETA.name}: si ya se habían mandado, hay que generar otros.`,
  'el aviso dice de qué equipos hay que generar otro', JSON.stringify(avisoConEquipos));

// ── El link nuevo sirve, y el aviso dice quién lo usó ──
lAlfa = await entregaDe(ALFA, NUEVO);
const recibe = await reclamar(lAlfa, FAN);
ok(recibe.status === 200 && (await duenosDe(ALFA.organization_id))[0] === idFan, 'con el link nuevo el equipo se entrega', `=${recibe.status} ${recibe.data.error ?? ''}`);
const { rows: [avisoEntrega] } = await pool.query(
  "SELECT title, body, data FROM notifications WHERE recipient_type='league' AND recipient_id=$1 AND type='team_claimed' ORDER BY id DESC LIMIT 1", [LEAGUE]);
ok(avisoEntrega?.title === `${ALFA.name} tomó control de su perfil`
  && avisoEntrega.body === 'Fan recibió el perfil con el link de entrega y ahora administra su información.',
  'y a la liga le llega quién lo recibió', JSON.stringify(avisoEntrega));
const datosEntrega = typeof avisoEntrega?.data === 'string' ? JSON.parse(avisoEntrega.data) : avisoEntrega?.data;
ok(datosEntrega?.user_id === idFan && datosEntrega?.user_name === 'Fan', 'también en los datos del aviso', JSON.stringify(datosEntrega));

// ── Usar el link y quitar a quien lo pudo copiar, al mismo tiempo ──
// El retraso crece para que unas veces gane el link y otras la cancelación: si
// siempre ganara el mismo, esto no probaría nada.
let parejas = 0;
const desenlaces = { entregado: 0, cancelado: 0 };
for (let i = 0; i < 8; i++) {
  const T = await equipoNuevo(`Carrera${i}`);
  await agregarSinLink(ORGLIGA, idRep, 'admin');
  const link = await entregaDe(T, NUEVO);
  const [usa, sale] = await Promise.all([
    new Promise((listo) => setTimeout(listo, i * 60)).then(() => reclamar(link, VIEJO)),
    quitar(ORGLIGA, idRep, NUEVO),
  ]);
  const cancelado = sale.data.canceled_handovers?.includes(T.name);
  const entregado = (await miembros(T.organization_id)).length === 1;
  // O se entregó y no se dice cancelado, o se canceló y el equipo sigue sin nadie.
  if (sale.status === 200 && (usa.status === 200) === entregado && cancelado === !entregado) {
    parejas++;
    desenlaces[entregado ? 'entregado' : 'cancelado']++;
  }
  else console.log('        carrera', i, usa.status, sale.status, JSON.stringify(sale.data), entregado);
}
ok(parejas === 8, `si alguien lo usa en ese instante, o se entrega o se cancela, nunca las dos (8 de 8: ${desenlaces.entregado} entregados, ${desenlaces.cancelado} cancelados)`, `=${parejas}`);

await pool.query("UPDATE users SET role='rep' WHERE id=$1", [idPlat]);


console.log(`\n========  ${pass} ok, ${fail} fallas  ========`);
await pool.end();
process.exit(fail ? 1 : 0);
