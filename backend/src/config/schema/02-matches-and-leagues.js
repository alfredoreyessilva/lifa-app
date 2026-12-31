// Columnas de equipos, partidos, categorías, grupos y ligas; quién se suscribe al push.

export default async function matchesAndLeagues(run) {
  const newTeamColumns = [
    'location TEXT',
    'contact_email TEXT',
    'contact_phone TEXT',
    'facebook_url TEXT',
    'instagram_url TEXT',
    'twitter_url TEXT',
    'website_url TEXT',
    'sort_order INTEGER DEFAULT 0',
    'cover_url TEXT',
    // Logo alterno, solo se usa cuando el equipo aparece como visitante en
    // un partido (ej. para que dos cascos queden viendo de frente uno al
    // otro). Si no se define, se usa el logo normal — ver las consultas
    // que arman home_logo_url/away_logo_url para partidos.
    'away_logo_url TEXT',
  ];
  for (const col of newTeamColumns) {
    await run(`ALTER TABLE teams ADD COLUMN IF NOT EXISTS ${col}`);
  }

  // Links predeterminados de transmisión/boletos por equipo — separados entre
  // "en casa" y "de visita", porque un mismo equipo puede transmitir distinto
  // según juegue de local o visitante. Cada uno es una LISTA (jsonb), porque un
  // equipo puede compartir el mismo partido en varias plataformas a la vez.
  const newTeamLinkColumns = [
    "home_stream_links JSONB NOT NULL DEFAULT '[]'::jsonb",
    "away_stream_links JSONB NOT NULL DEFAULT '[]'::jsonb",
    "home_ticket_links JSONB NOT NULL DEFAULT '[]'::jsonb",
    "away_ticket_links JSONB NOT NULL DEFAULT '[]'::jsonb",
  ];
  for (const col of newTeamLinkColumns) {
    await run(`ALTER TABLE teams ADD COLUMN IF NOT EXISTS ${col}`);
  }

  // Links de un partido específico — ahora son listas (varias plataformas a la
  // vez), en vez de un solo texto. Se dejan las columnas viejas stream_url /
  // tickets_url intactas (no se borran) para no perder datos históricos.
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS stream_links JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS ticket_links JSONB NOT NULL DEFAULT '[]'::jsonb`);

  // Migra automáticamente (en cada arranque del servidor) cualquier link viejo
  // de un solo texto hacia la nueva lista, mientras esta siga vacía. Así los
  // partidos ya creados (o importados por Excel, que sigue usando las columnas
  // viejas) terminan mostrándose igual con el nuevo sistema de botones.
  await run(`
    UPDATE matches
    SET stream_links = jsonb_build_array(stream_url)
    WHERE stream_url IS NOT NULL AND stream_url <> '' AND jsonb_array_length(stream_links) = 0
  `);
  await run(`
    UPDATE matches
    SET ticket_links = jsonb_build_array(tickets_url)
    WHERE tickets_url IS NOT NULL AND tickets_url <> '' AND jsonb_array_length(ticket_links) = 0
  `);

  await run(`ALTER TABLE leagues ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'America/Mexico_City'`);
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS timezone TEXT`);
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS tickets_url TEXT`);
  await run(`ALTER TABLE categories ADD COLUMN IF NOT EXISTS season TEXT`);
  await run(`ALTER TABLE categories ADD COLUMN IF NOT EXISTS year INTEGER`);

  // Nueva jerarquía en construcción: categoría empieza a poder colgar de un
  // torneo. Se deja opcional (nullable) para no afectar las categorías reales
  // que hoy siguen viviendo directo bajo la liga (league_id).
  await run(`ALTER TABLE categories ADD COLUMN IF NOT EXISTS tournament_id INTEGER REFERENCES tournaments(id) ON DELETE CASCADE`);

  // Estado automático del partido (opcional, apagado por defecto). Si está
  // apagado, el estado del partido lo controla el organizador a mano, sin
  // límite de tiempo. Si se prende, hay que elegir entre 1 y 3 horas —
  // nunca se activa "solo", nace apagado tanto para categorías nuevas como
  // para las que ya existían antes de este sistema.
  await run(`ALTER TABLE categories ADD COLUMN IF NOT EXISTS auto_status_enabled BOOLEAN DEFAULT FALSE`);
  await run(`ALTER TABLE categories ADD COLUMN IF NOT EXISTS auto_status_window_hours INTEGER`);

  // Marca la categoría/rama automática "Sin clasificar" que se crea sola
  // cuando un partido del Excel no coincide con nada real — para poder
  // bloquear su publicación hasta que alguien lo corrija, sin tener que
  // adivinar por el nombre (que el organizador podría cambiar).
  await run(`ALTER TABLE categories ADD COLUMN IF NOT EXISTS is_placeholder BOOLEAN NOT NULL DEFAULT FALSE`);
  await run(`ALTER TABLE branches   ADD COLUMN IF NOT EXISTS is_placeholder BOOLEAN NOT NULL DEFAULT FALSE`);

  // Control de notificaciones ya enviadas por partido (evita reenvíos repetidos del cronjob)
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS notified_upcoming BOOLEAN NOT NULL DEFAULT FALSE`);
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS notified_live BOOLEAN NOT NULL DEFAULT FALSE`);
  // Fase 3 — más control de avisos ya enviados por partido:
  //   notified_final         → push del marcador final ya se mandó a los seguidores.
  //   reminded_missing_score → ya se avisó a la liga que un partido FINALIZADO no tiene marcador.
  //   reminded_not_started   → ya se avisó a la liga que un partido PROGRAMADO pasó su fecha sin tocarse.
  // Los dos "reminded_*" son de una sola vez (decisión de producto): se marcan TRUE al enviar
  // y el cronjob nunca vuelve a mirar ese partido. La consulta del cron además se limita a
  // partidos de los últimos 2 días, para que al desplegar esto no se dispare un aluvión de
  // avisos históricos ni se escanee la tabla completa en cada corrida.
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS notified_final BOOLEAN NOT NULL DEFAULT FALSE`);
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS reminded_missing_score BOOLEAN NOT NULL DEFAULT FALSE`);
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS reminded_not_started BOOLEAN NOT NULL DEFAULT FALSE`);

  // Visibilidad pública de una liga: reemplaza el viejo `status` (pending/approved).
  // Son dos controles independientes:
  //   - is_public: lo decide el admin, controla si la liga aparece en el sitio público.
  //   - publish_requested: lo decide el dueño de la liga, es solo una señal para el
  //     admin ("quiero promoción"), nunca obliga a publicar ni a mantener publicado.
  await run(`ALTER TABLE leagues ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE`);
  await run(`ALTER TABLE leagues ADD COLUMN IF NOT EXISTS publish_requested BOOLEAN NOT NULL DEFAULT FALSE`);
  // Nota: la migración de datos que traducía el viejo `status = 'approved'` a `is_public = TRUE`
  // ya se ejecutó una sola vez cuando se lanzó este cambio. Se quitó de aquí a propósito —
  // dejarla como un UPDATE que corre en cada arranque volvía a publicar cualquier liga que
  // alguien hubiera ocultado manualmente después, cada vez que Render dormía y despertaba
  // el servidor. Si hace falta repetir ese backfill alguna vez, correrlo a mano, no aquí.

  // Relación de un partido con una sede registrada (tabla venues). Se deja la
  // columna vieja "venue" (texto libre) intacta para no perder los datos que
  // ya existen; los partidos nuevos usarán venue_id en vez de texto libre.
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS venue_id INTEGER REFERENCES venues(id) ON DELETE SET NULL`);
  await run(`CREATE INDEX IF NOT EXISTS idx_matches_venue ON matches(venue_id)`);

  // Relación de un partido con un grupo (tabla groups, propio de cada
  // categoría) — ej. "Conferencia 14 Grandes" vs "Conferencia Nacional-Norte".
  // Es una función nueva, no hay texto libre viejo que preservar aquí.
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL`);
  await run(`CREATE INDEX IF NOT EXISTS idx_matches_group ON matches(group_id)`);

  // Segundo grupo opcional, solo para partidos interconferencia (un partido
  // cruzado entre dos grupos distintos, ej. "14 Grandes" vs "Nacional-Norte")
  // — así no hace falta crear un grupo artificial para representar el cruce.
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS group_id_2 INTEGER REFERENCES groups(id) ON DELETE SET NULL`);
  await run(`CREATE INDEX IF NOT EXISTS idx_matches_group2 ON matches(group_id_2)`);

  // Relación DIRECTA de un partido con una conferencia, para el caso en
  // que esa conferencia no tenga ningún grupo adentro (el partido cuelga
  // directo de la conferencia). Cuando el partido SÍ tiene group_id, su
  // conferencia se sabe indirectamente vía group.conference_id — esta
  // columna solo se usa cuando no hay grupo que lo diga.
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS conference_id INTEGER REFERENCES conferences(id) ON DELETE SET NULL`);
  await run(`CREATE INDEX IF NOT EXISTS idx_matches_conference ON matches(conference_id)`);

  // Nueva jerarquía en construcción: el partido empieza a poder colgar de
  // una rama (branch_id), que es donde de verdad vive su calendario según
  // el modelo nuevo. Se deja opcional (nullable) para no afectar los
  // partidos reales que hoy siguen viviendo directo bajo category_id.
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS branch_id INTEGER REFERENCES branches(id) ON DELETE CASCADE`);
  await run(`CREATE INDEX IF NOT EXISTS idx_matches_branch ON matches(branch_id)`);

  // Borrador: partidos que llegaron de una importación de Excel (o que el
  // organizador está preparando) pero que todavía no se publican — no
  // deben aparecer en ningún calendario ni cálculo público. Nace en FALSO
  // para todo lo que ya existe (nada cambia para los partidos de hoy).
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS is_draft BOOLEAN NOT NULL DEFAULT FALSE`);
  await run(`CREATE INDEX IF NOT EXISTS idx_matches_is_draft ON matches(is_draft)`);

  // Conexión real (por id) del partido con el perfil del equipo — además
  // de home_team/away_team (el nombre en texto, que se queda igual para
  // no romper nada). Con esto, el historial de un equipo sobrevive
  // aunque después cambie de nombre o de liga: el partido sigue
  // apuntando al mismo perfil real, no solo a un texto suelto.
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS home_team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL`);
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS away_team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL`);
  await run(`CREATE INDEX IF NOT EXISTS idx_matches_home_team_id ON matches(home_team_id)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_matches_away_team_id ON matches(away_team_id)`);

  // Misma jerarquía en construcción: un grupo ahora puede colgar de una
  // conferencia (conference_id) en vez de directo de category_id. Opcional,
  // no afecta los grupos reales que hoy siguen usando category_id.
  await run(`ALTER TABLE groups ADD COLUMN IF NOT EXISTS conference_id INTEGER REFERENCES conferences(id) ON DELETE CASCADE`);
  await run(`CREATE INDEX IF NOT EXISTS idx_groups_conference ON groups(conference_id)`);

  // Un grupo puede colgar directo de una Rama (sin Conferencia) — ambos
  // niveles son opcionales e independientes entre sí. group_id en un
  // partido apunta a esta misma tabla sin importar cuál de los dos usó.
  await run(`ALTER TABLE groups ADD COLUMN IF NOT EXISTS branch_id INTEGER REFERENCES branches(id) ON DELETE CASCADE`);
  await run(`CREATE INDEX IF NOT EXISTS idx_groups_branch ON groups(branch_id)`);

  // Y el partido, en el modelo nuevo, puede colgar del nivel más profundo
  // que la liga haya decidido usar: rama, conferencia, grupo, o combinación.
  // group_id ya existe y ya se usa en el sistema real (categoría/grupo);
  // aquí solo se deja disponible también para partidos que cuelgan de
  // branch_id directamente, sin forzar a crear un grupo si no hace falta.

  const newLeagueColumns = [
    'cover_url TEXT',
    'facebook_url TEXT',
    'instagram_url TEXT',
    'twitter_url TEXT',
    'youtube_url TEXT',
    'tiktok_url TEXT',
    'website_url TEXT',
    'whatsapp TEXT',
    // Marca si la liga es administrada oficialmente por sus dueños reales.
    // La pone únicamente el admin desde /admin — no la puede tocar el
    // representante de la liga.
    'is_verified BOOLEAN NOT NULL DEFAULT FALSE',
  ];
  for (const col of newLeagueColumns) {
    await run(`ALTER TABLE leagues ADD COLUMN IF NOT EXISTS ${col}`);
  }

  await run(`ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS team_name TEXT`);
  await run(`CREATE INDEX IF NOT EXISTS idx_push_team ON push_subscriptions(team_name)`);

  // Quién hizo la suscripción. NULL en las suscripciones anónimas viejas
  // (de antes de exigir sesión para suscribirse) — se dejan como están,
  // sin migrarlas, ya que no hay forma confiable de saber de quién eran.
  await run(`ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE`);
  await run(`CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id)`);
}
