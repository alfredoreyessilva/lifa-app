// Organizaciones y sus miembros, jugadores y roster, equipos por rama,
// transmisiones e invitaciones.

export default async function organizationsAndPlayers(run) {
  // Dueño directo de un equipo (representante de medios) — separado del dueño
  // de la liga. Si es NULL, el equipo todavía solo lo administra el
  // representante de la liga (o un admin).
  await run(`ALTER TABLE teams ADD COLUMN IF NOT EXISTS owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL`);
  await run(`CREATE INDEX IF NOT EXISTS idx_teams_owner ON teams(owner_user_id)`);

  // Conexión de una liga/equipo con su fila general en "organizations".
  // Nullable a propósito: nace vacía en ambas tablas, y un paso aparte
  // (más abajo, con guardas WHERE organization_id IS NULL) crea la
  // organización correspondiente y llena esta columna — así la creación
  // de la columna y la migración de datos quedan separadas, y esta parte
  // nunca puede fallar por datos, solo por estructura.
  await run(`ALTER TABLE leagues ADD COLUMN IF NOT EXISTS organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL`);
  await run(`CREATE INDEX IF NOT EXISTS idx_leagues_organization ON leagues(organization_id)`);

  await run(`ALTER TABLE teams ADD COLUMN IF NOT EXISTS organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL`);
  await run(`CREATE INDEX IF NOT EXISTS idx_teams_organization ON teams(organization_id)`);

  // Backfill: por cada liga que todavía no tenga organization_id, crea su
  // organización (type='league') reusando el mismo slug (leagues.slug ya es
  // único, así que es seguro reutilizarlo) y enlázala. Doblemente seguro
  // de repetir: tanto el INSERT como el UPDATE están protegidos con
  // "organization_id IS NULL", así que en cualquier arranque posterior,
  // una vez migradas, no vuelven a tocarse.
  await run(`
    WITH new_league_orgs AS (
      INSERT INTO organizations (name, slug, type, logo_url, description, website_url, status, created_at)
      SELECT l.name, l.slug, 'league', l.logo_url, l.description, l.website_url, 'active', l.created_at
      FROM leagues l
      WHERE l.organization_id IS NULL
      RETURNING id, slug
    )
    UPDATE leagues l
    SET organization_id = new_league_orgs.id
    FROM new_league_orgs
    WHERE l.slug = new_league_orgs.slug AND l.organization_id IS NULL
  `);

  // Mismo backfill para equipos. A diferencia de las ligas, "teams" no
  // tiene columna slug ni created_at propia, así que se genera un slug
  // simple y estable ('team-<id>') solo para cumplir la restricción UNIQUE
  // de organizations.slug — no se usa para navegación pública todavía.
  await run(`
    WITH new_team_orgs AS (
      INSERT INTO organizations (name, slug, type, logo_url, website_url, status, created_at)
      SELECT t.name, 'team-' || t.id, 'team', t.logo_url, t.website_url, 'active', CURRENT_TIMESTAMP
      FROM teams t
      WHERE t.organization_id IS NULL
      RETURNING id, slug
    )
    UPDATE teams t
    SET organization_id = new_team_orgs.id
    FROM new_team_orgs
    WHERE new_team_orgs.slug = 'team-' || t.id AND t.organization_id IS NULL
  `);

  // Quién pertenece a cada organización y con qué rol. Esto generaliza el
  // "un solo owner_user_id" que hoy vive suelto en leagues y teams: una
  // organización podrá tener varias personas (owner, admin, editor), no
  // solo una. owner_user_id en leagues/teams NO se borra en este paso —
  // sigue funcionando exactamente igual que hoy mientras se completa la
  // migración de ownership.js en los siguientes pasos.
  await run(`
    CREATE TABLE IF NOT EXISTS organization_members (
      id SERIAL PRIMARY KEY,
      organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'editor')),
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(organization_id, user_id)
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_org_members_user ON organization_members(user_id)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_org_members_org ON organization_members(organization_id)`);

  // Backfill: cada dueño actual de una liga o equipo (owner_user_id) se
  // da de alta como 'owner' de la organización correspondiente. ON CONFLICT
  // DO NOTHING (por la restricción UNIQUE de arriba) lo vuelve seguro de
  // repetir en cada arranque: la primera vez los crea, después no hace nada.
  await run(`
    INSERT INTO organization_members (organization_id, user_id, role)
    SELECT l.organization_id, l.owner_user_id, 'owner'
    FROM leagues l
    WHERE l.organization_id IS NOT NULL AND l.owner_user_id IS NOT NULL
    ON CONFLICT (organization_id, user_id) DO NOTHING
  `);
  await run(`
    INSERT INTO organization_members (organization_id, user_id, role)
    SELECT t.organization_id, t.owner_user_id, 'owner'
    FROM teams t
    WHERE t.organization_id IS NOT NULL AND t.owner_user_id IS NOT NULL
    ON CONFLICT (organization_id, user_id) DO NOTHING
  `);

  // Identidad de un jugador, independiente de si tiene cuenta de usuario o
  // no. user_id nace en NULL porque normalmente el jugador lo da de alta
  // un equipo/liga/estadístico, no el jugador mismo — más adelante puede
  // "reclamar" su perfil y ahí se llena user_id. UNIQUE(user_id) permite
  // muchos jugadores sin cuenta (NULL no choca con NULL en Postgres), pero
  // evita que una misma cuenta termine detrás de dos perfiles de jugador.
  await run(`
    CREATE TABLE IF NOT EXISTS players (
      id SERIAL PRIMARY KEY,
      user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      birth_date DATE,
      position TEXT,
      jersey_number INTEGER,
      photo_url TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_players_user ON players(user_id)`);

  // CURP / documento de identidad del jugador. Opcional (nullable): muchos
  // jugadores se dan de alta sin él y se completa después. Se usa además
  // como clave para no duplicar a un jugador al re-subir la plantilla de
  // roster (si dos filas traen el mismo CURP, la segunda se omite).
  await run(`ALTER TABLE players ADD COLUMN IF NOT EXISTS curp TEXT`);

  // Historial de qué jugador estuvo en qué equipo y cuándo. Separada de
  // "players" a propósito: un jugador puede pasar por varios equipos a lo
  // largo del tiempo sin perder registro de los anteriores (end_date se
  // llena al cambiarlo de equipo, no se borra la fila). tournament_id es
  // opcional porque no todo roster se arma alrededor de un torneo
  // específico; season queda como texto libre ("2025", "2025-2026") para
  // no atarse todavía a un formato único de temporada.
  await run(`
    CREATE TABLE IF NOT EXISTS player_team_memberships (
      id SERIAL PRIMARY KEY,
      player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      tournament_id INTEGER REFERENCES tournaments(id) ON DELETE SET NULL,
      season TEXT,
      jersey_number INTEGER,
      position TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      start_date DATE NOT NULL DEFAULT CURRENT_DATE,
      end_date DATE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_player_memberships_player ON player_team_memberships(player_id)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_player_memberships_team ON player_team_memberships(team_id)`);

  // Corrección: el roster de un jugador no vive solo a nivel equipo — vive
  // a nivel equipo + rama (categoría se deriva de branches.category_id,
  // no hace falta duplicarla aquí). Nullable a propósito, igual que
  // organization_id en la semana 1: nace vacía, las filas de prueba de la
  // semana 3 se quedan sin rama (se descartaron, no importa), y todo
  // roster nuevo desde ahora se crea siempre con branch_id.
  await run(`ALTER TABLE player_team_memberships ADD COLUMN IF NOT EXISTS branch_id INTEGER REFERENCES branches(id) ON DELETE CASCADE`);
  await run(`CREATE INDEX IF NOT EXISTS idx_player_memberships_branch ON player_team_memberships(branch_id)`);

  // Estadísticas de UN jugador en UN partido — acumulado por partido, no
  // jugada por jugada (eso es un salto de complejidad grande que hoy no
  // se justifica: no está resuelto quién ni cómo va a capturar los datos,
  // y agregar esa capa más adelante no obliga a rehacer esta tabla, solo
  // a sumar una nueva encima). 16 columnas fijas, cubren lo básico de
  // ataque, defensa y equipos especiales. UNIQUE(player_id, match_id)
  // evita capturar dos veces al mismo jugador en el mismo partido.
  await run(`
    CREATE TABLE IF NOT EXISTS player_match_stats (
      id SERIAL PRIMARY KEY,
      player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      pass_completions INTEGER NOT NULL DEFAULT 0,
      pass_attempts INTEGER NOT NULL DEFAULT 0,
      pass_yards INTEGER NOT NULL DEFAULT 0,
      pass_td INTEGER NOT NULL DEFAULT 0,
      interceptions_thrown INTEGER NOT NULL DEFAULT 0,
      rush_attempts INTEGER NOT NULL DEFAULT 0,
      rush_yards INTEGER NOT NULL DEFAULT 0,
      rush_td INTEGER NOT NULL DEFAULT 0,
      receptions INTEGER NOT NULL DEFAULT 0,
      receiving_yards INTEGER NOT NULL DEFAULT 0,
      receiving_td INTEGER NOT NULL DEFAULT 0,
      tackles INTEGER NOT NULL DEFAULT 0,
      sacks INTEGER NOT NULL DEFAULT 0,
      interceptions_def INTEGER NOT NULL DEFAULT 0,
      field_goals_made INTEGER NOT NULL DEFAULT 0,
      extra_points_made INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(player_id, match_id)
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_player_match_stats_player ON player_match_stats(player_id)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_player_match_stats_match ON player_match_stats(match_id)`);

  // Inscripción explícita: "este equipo participa en esta rama". Antes
  // era una conclusión implícita (se detectaba porque el equipo ya tenía
  // partidos programados ahí) — ahora es una decisión que toma la liga,
  // ANTES de programar partidos o subir roster. Solo la liga inscribe
  // equipos (no hay auto-inscripción — se decidió explícitamente no
  // construirla). team_id puede repetirse en varias ramas de la misma
  // categoría (poco común) pero no dos veces en la misma rama.
  await run(`
    CREATE TABLE IF NOT EXISTS branch_teams (
      id SERIAL PRIMARY KEY,
      branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(branch_id, team_id)
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_branch_teams_branch ON branch_teams(branch_id)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_branch_teams_team ON branch_teams(team_id)`);

  // Mismo patrón que leagues.is_verified: lo pone únicamente el admin
  // desde /admin, nunca el dueño de la organización. Para "medio" es lo
  // que habilita dos cosas — aparecer en el directorio público del home,
  // y poder autoasignarse a partidos como transmisor. La verificación
  // certifica QUIÉN es el medio, no le da derechos sobre un partido en
  // particular — eso es una decisión consciente, no un descuido.
  // (Desde el 2026-10-29 el directorio lo decide `is_public`, y transmitir
  // pide las dos: ver la migración de `is_public`, al final.)
  await run(`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE`);
  await run(`CREATE INDEX IF NOT EXISTS idx_organizations_verified ON organizations(is_verified)`);

  // Qué medio (verificado) transmite qué partido. Se autoasigna el medio
  // mismo, sin que la liga intervenga — la verificación (arriba) es el
  // único filtro (desde el 2026-10-29, verificado Y publicado: ver
  // utils/orgVisibility.js). url es opcional: si el medio transmite cada
  // partido en un canal distinto, aquí va ese link específico; si no, el
  // perfil del medio (su website_url) sirve como referencia general.
  // Independiente de match.stream_links, que sigue siendo el link
  // predeterminado del equipo local — esto se muestra ADEMÁS, no lo reemplaza.
  await run(`
    CREATE TABLE IF NOT EXISTS match_broadcasts (
      id SERIAL PRIMARY KEY,
      match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      url TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(match_id, organization_id)
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_match_broadcasts_match ON match_broadcasts(match_id)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_match_broadcasts_org ON match_broadcasts(organization_id)`);

  // Fusión de tipos: 'supplier' se une a 'store' (ver comentario junto al
  // CREATE TABLE de organizations, en 01-base.js). Primero se migran los datos, luego se
  // reemplaza el CHECK constraint — en ese orden, porque si se reemplaza
  // primero el CHECK, la migración de datos fallaría al toparse con filas
  // 'supplier' que el nuevo CHECK ya no permite.
  await run(`UPDATE organizations SET type = 'store' WHERE type = 'supplier'`);
  await run(`ALTER TABLE organizations DROP CONSTRAINT IF EXISTS organizations_type_check`);
  await run(`ALTER TABLE organizations ADD CONSTRAINT organizations_type_check CHECK (type IN ('league', 'team', 'media', 'store', 'clinic', 'brand'))`);

  // Backfill: cualquier equipo que YA tenga un partido programado en una
  // rama (vía home_team_id/away_team_id) queda inscrito automáticamente
  // ahí — así no se pierde nada de lo que ya está armado. Solo alcanza a
  // los partidos ya conectados con sus equipos (home_team_id/away_team_id
  // no nulos); los que todavía usan solo el nombre en texto no se pueden
  // inferir con certeza, así que esos simplemente no generan inscripción
  // automática (se inscriben a mano desde la pestaña "Equipos" de la rama).
  await run(`
    INSERT INTO branch_teams (branch_id, team_id)
    SELECT DISTINCT m.branch_id, m.home_team_id
    FROM matches m
    WHERE m.branch_id IS NOT NULL AND m.home_team_id IS NOT NULL
    ON CONFLICT (branch_id, team_id) DO NOTHING
  `);
  await run(`
    INSERT INTO branch_teams (branch_id, team_id)
    SELECT DISTINCT m.branch_id, m.away_team_id
    FROM matches m
    WHERE m.branch_id IS NOT NULL AND m.away_team_id IS NOT NULL
    ON CONFLICT (branch_id, team_id) DO NOTHING
  `);

  // Invitaciones de un solo uso para "entregar" el perfil de un equipo (y más
  // adelante, de una liga) a otra persona mediante un link que el
  // representante genera y comparte por su cuenta.
  await run(`
    CREATE TABLE IF NOT EXISTS invites (
      id SERIAL PRIMARY KEY,
      token TEXT UNIQUE NOT NULL,
      type TEXT NOT NULL DEFAULT 'team',
      team_id INTEGER REFERENCES teams(id) ON DELETE CASCADE,
      league_id INTEGER REFERENCES leagues(id) ON DELETE CASCADE,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      used_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      used_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_invites_team ON invites(team_id)`);

  await run(`
    ALTER TABLE push_subscriptions DROP CONSTRAINT IF EXISTS push_subscriptions_endpoint_league_id_match_id_key
  `);
  await run(`
    ALTER TABLE push_subscriptions ADD CONSTRAINT push_subscriptions_unique
    UNIQUE (endpoint, league_id, match_id, team_name)
  `, { seEspera: '42P07' }); // ya existe desde el segundo arranque

  // Corrige retroactivamente el bug de notificaciones por equipo cruzadas entre
  // ligas: antes una suscripción a "team_name" no guardaba a qué liga pertenecía,
  // así que si dos ligas tenían un equipo con el mismo nombre, sus suscriptores
  // se mezclaban. Aquí les asignamos su league_id cuando el nombre del equipo es
  // único en toda la plataforma (sin ambigüedad). Si hay más de una liga con un
  // equipo de ese nombre, se deja sin resolver automáticamente — se corrige solo
  // en cuanto la persona se vuelva a suscribir, ya con el nuevo flujo.
  await run(`
    UPDATE push_subscriptions ps
    SET league_id = sub.league_id
    FROM (
      SELECT UPPER(name) AS uname, MIN(league_id) AS league_id, COUNT(DISTINCT league_id) AS league_count
      FROM teams
      GROUP BY UPPER(name)
    ) sub
    WHERE ps.team_name IS NOT NULL
      AND ps.league_id IS NULL
      AND UPPER(ps.team_name) = sub.uname
      AND sub.league_count = 1
  `);

  // Nota: aquí vivía el relleno que daba de alta en league_teams a todo
  // equipo con teams.league_id. Se quitó el 2026-09-22 por DOS razones, y
  // conviene que estén escritas las dos:
  //
  //   1. Llevaba días sin hacer nada. El SELECT no filtraba los NULL, así
  //      que desde el primer equipo independiente reventaba contra el
  //      NOT NULL de league_teams.league_id — y como cada migración corre
  //      en su propio SAVEPOINT, fallaba ENTERA y en silencio, sin insertar
  //      tampoco las filas válidas. Dejó 44 equipos sin membresía.
  //   2. Arreglarlo aquí habría sido peor que dejarlo roto. Corriendo en
  //      cada arranque, le devolvería la membresía a todo equipo que una
  //      liga sacara de su roster a propósito (DELETE /leagues/:id/roster/
  //      :teamId), en el siguiente despliegue. Es exactamente el error que
  //      ya está documentado en 02-matches-and-leagues.js, con
  //      `status = 'approved'` -> is_public.
  //
  // La reparación de una sola vez es scripts/backfill-league-teams.mjs. Lo
  // que nace de hoy en adelante no la necesita: POST /manage/leagues/
  // :leagueId/teams inserta la membresía en el mismo momento.

  // Ciudad de la sede — habilita accesos comerciales automáticos ligados al
  // partido (por ahora: botón de Hotel; a futuro, Vuelos) sin que un admin
  // tenga que configurar nada partido por partido. Como las sedes NO se
  // comparten entre ligas (venues.league_id), cada liga captura la ciudad
  // de sus propias sedes una sola vez, y todos sus partidos —pasados,
  // presentes y futuros— la heredan automáticamente vía venue_id.
  //
  // Se agrega nullable a propósito: ya existen sedes creadas antes de este
  // campo, así que un NOT NULL inmediato rompería la migración. El campo
  // se vuelve obligatorio a nivel de aplicación para sedes NUEVAS (ver
  // validateVenueFields en manage/venues.js) desde ahora; la restricción NOT NULL
  // a nivel de base de datos se agrega en un paso aparte, una vez que las
  // sedes existentes se hayan completado (backfill).
  await run(`ALTER TABLE venues ADD COLUMN IF NOT EXISTS city TEXT`);
}
