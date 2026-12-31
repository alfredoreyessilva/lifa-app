// Pruebas del catálogo de roles de una organización (utils/orgRoles.js).
//
// Lo que importa fijar aquí NO es que la tabla diga lo que dice —eso se ve
// leyéndola—. Son tres cosas que, si se rompen, se rompen en silencio:
//
//   1. La lista de roles y el CHECK del esquema no se pueden separar. El esquema
//      construye el CHECK importando TODOS_LOS_ROLES, así que un rol que se
//      ofrece al invitar pero no está en esa lista lo rechazaría la base en el
//      INSERT — un 500 en vez de una validación.
//   2. Los permisos fallan cerrado. Un typo en el nombre de un permiso dentro
//      de una ruta tiene que dejar a alguien fuera, nunca dejar a todos adentro.
//   3. `ver` no arrastra los dos dominios sensibles. El día que alguien
//      "simplifique" dándole a `ver` el padrón y los libros, un coach pasa a
//      ver CURP de menores y contabilidad. Es justo lo que este modelo existe
//      para impedir (README, "Roles y fronteras de información").

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ROLES,
  TODOS_LOS_ROLES,
  PERMISOS,
  CAMPOS_DE_MARCADORES,
  rolesDeTipo,
  esRolValido,
  etiquetaDeRol,
  puede,
  rolesConPermiso,
  rolesQueReparte,
  rolDeInvitacion,
} from '../../src/utils/orgRoles.js';

const TIPOS = ['league', 'team', 'media', 'store', 'clinic', 'brand'];

// ── 1. La base y el código no se pueden separar ───────────────────────────

test('todo rol ofrecido por algún tipo está en TODOS_LOS_ROLES (o la base lo rechaza)', () => {
  const ofrecidos = new Set(TIPOS.flatMap(rolesDeTipo));
  for (const rol of ofrecidos) {
    assert.ok(TODOS_LOS_ROLES.includes(rol), `"${rol}" se ofrece al invitar pero el CHECK no lo acepta`);
  }
});

test('no hay roles muertos: cada uno de TODOS_LOS_ROLES lo usa algún tipo', () => {
  const ofrecidos = new Set(TIPOS.flatMap(rolesDeTipo));
  for (const rol of TODOS_LOS_ROLES) {
    assert.ok(ofrecidos.has(rol), `"${rol}" está en el CHECK pero ningún tipo lo puede usar`);
  }
});

test('los valores son seguros de interpolar en el SQL del CHECK', () => {
  // config/schema/ los mete literales dentro de CHECK (role IN (...)). Una comilla o un
  // espacio ahí no sería un bug de estilo, sería SQL roto en el arranque.
  for (const rol of TODOS_LOS_ROLES) {
    assert.match(rol, /^[a-z_]+$/, `"${rol}" no es un identificador simple`);
  }
});

test('un dueño reparte todos los roles; un administrador, todos menos dueño; los demás, ninguno', () => {
  for (const tipo of TIPOS) {
    assert.deepEqual(rolesQueReparte(tipo, 'owner'), rolesDeTipo(tipo));
    assert.deepEqual(rolesQueReparte(tipo, 'admin'), rolesDeTipo(tipo).filter((r) => r !== 'owner'));
    for (const rol of rolesDeTipo(tipo).filter((r) => r !== 'owner' && r !== 'admin')) {
      assert.deepEqual(rolesQueReparte(tipo, rol), [], `${rol} en ${tipo}`);
    }
  }
  assert.deepEqual(rolesQueReparte('no existe', 'owner'), []);
});

test('toda organización puede tener dueño', () => {
  for (const tipo of TIPOS) {
    assert.ok(esRolValido(tipo, 'owner'), `${tipo} no acepta owner`);
  }
});

// ── 2. Cada rol donde va, y no en otro lado ───────────────────────────────

test('el visor es de liga y el coach es de equipo, no al revés', () => {
  assert.ok(esRolValido('league', 'editor'));
  assert.ok(!esRolValido('team', 'editor'), 'un visor no significa nada en un equipo');

  assert.ok(esRolValido('team', 'coach'));
  assert.ok(!esRolValido('league', 'coach'), 'un coach no significa nada en una liga');
});

test('medio, tienda, clínica y marca se quedan en dueño y administrador', () => {
  for (const tipo of ['media', 'store', 'clinic', 'brand']) {
    assert.deepEqual(rolesDeTipo(tipo), ['owner', 'admin'], `${tipo} cambió de roles`);
  }
});

test('el roster de torneo no es un rol de liga', () => {
  // La liga edita rosters, pero por ser liga — no hay un "editor de roster"
  // que invitar del lado de la liga.
  assert.ok(!esRolValido('league', 'roster_editor'));
  assert.ok(esRolValido('team', 'roster_editor'));
});

// ── 3. El dinero y el padrón, que es lo caro ──────────────────────────────

test('en un equipo, solo dueño, administrador y tesorero tocan dinero', () => {
  for (const permiso of ['cuotas_club', 'cobranza_liga']) {
    assert.deepEqual(rolesConPermiso('team', permiso), ['owner', 'admin', 'treasurer']);
  }
});

test('el coach ve el equipo pero NO el padrón ni los libros', () => {
  assert.ok(puede('team', 'coach', 'ver'));
  assert.ok(!puede('team', 'coach', 'cuotas_club'), 'el coach vería CURP de menores');
  assert.ok(!puede('team', 'coach', 'cobranza_liga'));
  assert.ok(!puede('team', 'coach', 'roster'), 'el coach lee el roster, no lo edita');
  assert.ok(!puede('team', 'coach', 'perfil'));
});

test('el playbook es del cuerpo técnico: dueño, administrador y coach', () => {
  // El primer permiso que el coach tiene y el tesorero no. Si el tesorero o el
  // editor de roster aparecieran aquí, verían las jugadas sin que nadie lo
  // decidiera (README, "Playbook del equipo").
  assert.deepEqual(rolesConPermiso('team', 'playbook'), ['owner', 'admin', 'coach']);
  assert.ok(!puede('team', 'treasurer', 'playbook'));
  assert.ok(!puede('team', 'roster_editor', 'playbook'));
});

test('ningún rol de liga alcanza el playbook de un equipo', () => {
  // La liga administra también a los rivales. La guarda no le pregunta a la
  // liga, y esto fija que el catálogo tampoco le dé el permiso.
  assert.deepEqual(rolesConPermiso('league', 'playbook'), []);
});

test('los premios son de una tienda: su dueño y su administrador, y de nadie más', () => {
  // Un premio promete un producto de la tienda (README, "Premios por
  // acertar"). Si una liga o un equipo trajeran el permiso, la guarda los
  // dejaría poner premios con el inventario de otro.
  assert.deepEqual(rolesConPermiso('store', 'premios'), ['owner', 'admin']);
  for (const tipo of ['league', 'team', 'media', 'clinic', 'brand']) {
    assert.deepEqual(rolesConPermiso(tipo, 'premios'), [], `${tipo} no debería poner premios`);
  }
});

test('el editor de roster no toca dinero', () => {
  assert.ok(puede('team', 'roster_editor', 'roster'));
  assert.ok(!puede('team', 'roster_editor', 'cuotas_club'));
  assert.ok(!puede('team', 'roster_editor', 'cobranza_liga'));
});

test('la liga nunca tiene acceso a las cuotas del club, con ningún rol', () => {
  // El corazón del modelo: no es que un rol de liga no lo tenga, es que
  // NINGUNO lo tiene.
  assert.deepEqual(rolesConPermiso('league', 'cuotas_club'), []);
});

test('el visor mueve el marcador, pasa lista y captura jugadas, y nada más', () => {
  assert.ok(puede('league', 'editor', 'ver'));
  assert.ok(puede('league', 'editor', 'marcadores'));
  assert.ok(puede('league', 'editor', 'asistencia'), 'el visor es quien pasa lista en la cancha');
  assert.ok(puede('league', 'editor', 'estadisticas'), 'y es quien se queda a capturar las jugadas');
  for (const prohibido of ['partidos', 'estructura', 'roster', 'cobranza_liga', 'perfil', 'miembros', 'duenos']) {
    assert.ok(!puede('league', 'editor', prohibido), `el visor no debería poder "${prohibido}"`);
  }
});

test('el visor cambia lo del día del partido y nada de lo que lo define', () => {
  // Es la lista que `PUT /manage/matches/:id` le aplica a quien tiene
  // `marcadores` sin `partidos`. Si un campo que define al partido se colara
  // aquí, el visor podría cambiar quién juega o publicar un borrador.
  for (const campo of ['home_score', 'away_score', 'status', 'match_date_local', 'timezone', 'venue_id', 'stream_links', 'ticket_links']) {
    assert.ok(CAMPOS_DE_MARCADORES.includes(campo), `el visor debería poder cambiar "${campo}"`);
  }
  for (const campo of ['home_team', 'away_team', 'category_id', 'branch_id', 'week_label', 'phase_id', 'is_draft', 'group_id', 'group_id_2', 'conference_id', 'conference_override_id']) {
    assert.ok(!CAMPOS_DE_MARCADORES.includes(campo), `el visor no debería poder cambiar "${campo}"`);
  }
});

test('el tesorero de liga solo lleva la cobranza', () => {
  assert.ok(puede('league', 'treasurer', 'cobranza_liga'));
  for (const prohibido of ['estructura', 'partidos', 'marcadores', 'roster', 'asistencia', 'estadisticas', 'perfil']) {
    assert.ok(!puede('league', 'treasurer', prohibido), `el tesorero no debería poder "${prohibido}"`);
  }
});

test('capturar jugadas se reparte igual que pasar lista', () => {
  // Son las dos pantallas del visor en la cancha, y quien pasa lista es quien
  // se queda a capturar. Que se separen sería la sorpresa, no que coincidan —
  // y siguen siendo dos permisos porque una liga va a querer poder dar
  // cuarenta marcas sin dar ciento veinte jugadas.
  assert.deepEqual(
    rolesConPermiso('league', 'estadisticas'),
    rolesConPermiso('league', 'asistencia'),
  );
  // Y como la asistencia: capturar es un acto de la liga en su partido.
  assert.deepEqual(rolesConPermiso('team', 'estadisticas'), []);
});

test('pasar lista es de la liga: ningún rol de equipo lo escribe', () => {
  // El equipo LEE la asistencia de los suyos, y eso cae en `ver`. Marcarla es
  // un acto de la liga en su partido. Si algún día un rol de equipo apareciera
  // aquí, un equipo podría marcarse presente a sí mismo.
  assert.deepEqual(rolesConPermiso('team', 'asistencia'), []);
  assert.ok(puede('team', 'coach', 'ver'), 'el coach necesita leer a quién le falta');
});

test('quien registró la liga pasa lista sin cambiarse de rol', () => {
  // No hay "actuar como visor": el dueño ya trae el permiso. Ver el comentario
  // de `asistencia` en el catálogo.
  assert.ok(puede('league', 'owner', 'asistencia'));
  assert.ok(puede('league', 'admin', 'asistencia'));
});

test('solo el dueño reparte el puesto de dueño', () => {
  for (const tipo of TIPOS) {
    assert.deepEqual(rolesConPermiso(tipo, 'duenos'), ['owner'], `${tipo} deja a alguien más nombrar dueños`);
  }
});

// Las dos cosas que solo hace un dueño: nombrar dueños y conectar la cuenta de
// Mercado Pago de una tienda, que decide a dónde va su dinero (README, "Compras
// en la vitrina"). Cualquier otra diferencia entre los dos es un error.
const SOLO_DEL_DUENO = ['duenos', 'cobros'];

test('el administrador puede todo lo del dueño salvo nombrar dueños y conectar el cobro', () => {
  for (const tipo of TIPOS) {
    if (!esRolValido(tipo, 'admin')) continue;
    for (const permiso of PERMISOS) {
      if (SOLO_DEL_DUENO.includes(permiso)) continue;
      if (!puede(tipo, 'owner', permiso)) continue;
      assert.ok(puede(tipo, 'admin', permiso), `en ${tipo}, el admin no puede "${permiso}" y el owner sí`);
    }
  }
});

test('solo el dueño de una tienda conecta su Mercado Pago, y el administrador lleva los pedidos', () => {
  assert.deepEqual(rolesConPermiso('store', 'cobros'), ['owner']);
  assert.deepEqual(rolesConPermiso('store', 'pedidos'), ['owner', 'admin']);
  for (const tipo of TIPOS.filter((t) => t !== 'store')) {
    assert.deepEqual(rolesConPermiso(tipo, 'cobros'), [], `${tipo} no vende y tiene "cobros"`);
    assert.deepEqual(rolesConPermiso(tipo, 'pedidos'), [], `${tipo} no vende y tiene "pedidos"`);
  }
});

// ── 4. Falla cerrado ──────────────────────────────────────────────────────

test('un tipo de organización que no existe no da ningún rol', () => {
  assert.deepEqual(rolesDeTipo('federacion'), []);
  assert.ok(!esRolValido('federacion', 'owner'));
  assert.ok(!puede('federacion', 'owner', 'ver'));
});

test('un rol que no existe no puede nada', () => {
  assert.ok(!esRolValido('team', 'presidente'));
  assert.ok(!puede('team', 'presidente', 'ver'));
});

test('un permiso mal escrito devuelve false, no se ignora', () => {
  // El caso que importa: si `puede()` tratara un permiso desconocido como
  // "no aplica, déjalo pasar", un typo en una ruta abriría esa ruta a todos.
  assert.ok(!puede('team', 'owner', 'cuotas_clud'));
  assert.ok(!puede('team', 'owner', ''));
  assert.ok(!puede('team', 'owner', undefined));
});

test('rolesDeTipo devuelve una copia, no la tabla de adentro', () => {
  const roles = rolesDeTipo('team');
  roles.push('presidente');
  assert.ok(!esRolValido('team', 'presidente'), 'se pudo modificar el catálogo desde fuera');
});

// ── 5. Cómo se lee en pantalla ────────────────────────────────────────────

test('todo rol tiene etiqueta y ninguna se lee "editor" a secas', () => {
  for (const rol of TODOS_LOS_ROLES) {
    const etiqueta = etiquetaDeRol(rol);
    assert.ok(etiqueta, `"${rol}" no tiene etiqueta`);
    assert.notEqual(etiqueta.toLowerCase(), 'editor');
  }
});

test('el visor se lee como visor, nunca como su valor en la base', () => {
  assert.equal(etiquetaDeRol('editor', 'league'), 'Editor de partidos (Visor)');
  assert.match(etiquetaDeRol('editor', 'league'), /Visor/);
});

test('el tesorero de una liga se distingue del de un equipo', () => {
  assert.equal(etiquetaDeRol('treasurer', 'league'), 'Tesorero de liga');
  assert.equal(etiquetaDeRol('treasurer', 'team'), 'Tesorero');
});

test('un rol desconocido no se pinta crudo: devuelve null', () => {
  assert.equal(etiquetaDeRol('presidente', 'team'), null);
  assert.equal(etiquetaDeRol(undefined, 'team'), null);
});

test('ROLES y TODOS_LOS_ROLES no se contradicen', () => {
  assert.deepEqual(TODOS_LOS_ROLES, Object.keys(ROLES));
});

// ── 6. La invitación que no dice rol ──────────────────────────────────────
//
// `invites.role` nació en el paso 4 y las invitaciones anteriores se quedan
// en NULL para siempre. Un link repartido por WhatsApp hace tres días no se
// puede volver a probar a mano, así que lo que vale ese NULL se fija aquí.

test('una invitación sin rol vale lo que valía antes de que la columna existiera', () => {
  // El caso que importa: desplegar el paso 4 no puede cambiar en silencio con
  // qué acceso entra alguien que ya tiene el link en la mano.
  assert.equal(rolDeInvitacion({ type: 'org_admin', role: null }), 'admin');
  assert.equal(rolDeInvitacion({ type: 'team', role: null }), 'owner');
});

test('el rol escrito en la invitación le gana al default', () => {
  assert.equal(rolDeInvitacion({ type: 'org_admin', role: 'treasurer' }), 'treasurer');
  assert.equal(rolDeInvitacion({ type: 'org_admin', role: 'coach' }), 'coach');
});

test('una invitación de equipo entrega el equipo, no un acceso más', () => {
  // Reclamar la entrega es lo más fuerte que hay: da de alta como dueño de la
  // organización del equipo. Si esto dejara de ser 'owner', un equipo
  // entregado se quedaría sin nadie que pudiera repartir su propio acceso.
  assert.equal(rolDeInvitacion({ type: 'team' }), 'owner');
  assert.ok(esRolValido('team', rolDeInvitacion({ type: 'team' })));
});

test('el default de cada tipo de invitación es un rol que la base acepta', () => {
  for (const type of ['team', 'org_admin']) {
    assert.ok(TODOS_LOS_ROLES.includes(rolDeInvitacion({ type })), `el default de "${type}" no está en el CHECK`);
  }
});

test('un tipo de invitación que no existe no da ningún rol', () => {
  assert.equal(rolDeInvitacion({ type: 'federacion' }), null);
  assert.equal(rolDeInvitacion({}), null);
  assert.equal(rolDeInvitacion(null), null);
});
