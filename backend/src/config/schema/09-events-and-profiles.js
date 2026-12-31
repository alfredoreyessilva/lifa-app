// Lo que le pasa a un partido, hasta dónde vio cada quien su bandeja, el playbook,
// recuperar la contraseña, y las fichas de una organización y de un equipo.

export default async function eventsAndProfiles(run) {
  // ─────────────────────────────────────────────────────────────────────────
  // Borrar una liga ya no borra sus equipos (README, "Jubilar
  // `teams.league_id`", 2026-09-22).
  //
  // `teams.league_id` nació ON DELETE CASCADE, y el daño no es perder el
  // equipo: son las 13 tablas que cuelgan de teams(id) también con CASCADE.
  // Entre ellas, las dos que la regla 5 de CLAUDE.md declara inborrables
  // —team_ledger_entries y club_ledger_entries— y club_members, el padrón
  // del club. Un DELETE /admin/leagues/:id se llevaba todo eso de cada uno
  // de sus equipos, incluidos los ya entregados que juegan en otras ligas.
  //
  // SET NULL deja el estado que el modelo nuevo ya sabe leer: el equipo
  // sobrevive y queda INDEPENDIENTE, que es lo que league_id NULL significa
  // desde "Equipos independientes" — las dos guardas que leen la columna ya
  // contemplan ese caso. La membresía sí se va con la liga, y ahí el CASCADE
  // de league_teams.league_id es el correcto: participar en una liga que ya
  // no existe no significa nada.
  //
  // Va con guarda en vez de DROP + ADD a secas: sin ella, cada arranque
  // tomaría un ACCESS EXCLUSIVE sobre `teams` para dejar la restricción
  // igual que estaba. La definición del CREATE TABLE se queda como está
  // (regla 8) — una base nueva nace con CASCADE y este ALTER la corrige en
  // el mismo arranque.
  await run(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'teams'::regclass
          AND contype = 'f'
          AND confrelid = 'leagues'::regclass
          AND confdeltype = 'c'
      ) THEN
        ALTER TABLE teams DROP CONSTRAINT teams_league_id_fkey;
        ALTER TABLE teams ADD CONSTRAINT teams_league_id_fkey
          FOREIGN KEY (league_id) REFERENCES leagues(id) ON DELETE SET NULL;
      END IF;
    END $$;
  `);

  // ─────────────────────────────────────────────────────────────────────────
  // Para quién es un link de invitación con rol (README, "Dos links
  // distintos: la entrega y la invitación con rol", 2026-09-23).
  //
  // Desde que se pueden tener varios links del mismo rol vivos a la vez,
  // veinte links de Coach en la lista de pendientes no se distinguen entre
  // sí sin esto. Es una nota libre y opcional de QUIEN INVITA: la ve la
  // organización, nunca quien recibe el link. Nace NULL y lo ya generado se
  // queda NULL — no hay a quién preguntarle para quién era.
  //
  // La caducidad NO lleva columna: se resuelve al leer contra `created_at`
  // (utils/invitaciones.js), así que un link viejo caduca con la misma regla
  // que uno nuevo y no hay filas que migrar.
  await run(`ALTER TABLE invites ADD COLUMN IF NOT EXISTS note TEXT`);

  // ─────────────────────────────────────────────────────────────────────────
  // "Mis notificaciones": una bandeja por persona (README, "Notificaciones: la
  // bandeja y el push", 2026-09-24).
  //
  // `match_events` guarda lo que le pasó a un partido y NO se puede deducir
  // después: cuándo se capturó el marcador, y que la fecha o la sede cambió
  // (la de antes ya se sobrescribió). Una fila por partido, no una copia por
  // seguidor: quien sigue una liga entera vería avisos de todos sus partidos,
  // y con copias eso se multiplicaría por cada persona que la sigue. El texto
  // del aviso se arma al leer, con los datos de hoy (regla 4). "Próximo" y
  // "en vivo" no se guardan: se calculan con la hora del partido.
  //
  // Los tipos se repiten en el frontend (pages/Notifications.jsx): un tipo
  // nuevo se agrega en los tres lados o en ninguno (regla 6).
  await run(`
    CREATE TABLE IF NOT EXISTS match_events (
      id         SERIAL PRIMARY KEY,
      match_id   INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      type       TEXT NOT NULL CHECK (type IN ('final_score', 'schedule_change')),
      data       JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_match_events_match ON match_events(match_id, created_at)`);
  // El marcador final se avisa una vez por partido, aunque dos guardados
  // lleguen juntos: el segundo choca aquí y su ON CONFLICT DO NOTHING lo
  // deja sin fila. La bandera `notified_final` sola tiene ventana de carrera.
  await run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_match_events_final_once ON match_events(match_id) WHERE type = 'final_score'`);

  // Hasta dónde vio cada persona su bandeja. Lo leído es de la persona, no de
  // la organización: `notifications.read_at` marcaba un aviso como leído para
  // todos los de la organización en cuanto uno lo abría, y se queda en la
  // tabla sin usarse.
  //
  // El DEFAULT NOW() llena las filas que ya existen con el momento de esta
  // migración, a propósito: si arrancara vacía, cada administrador amanecería
  // con todos sus avisos viejos contados como nuevos.
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS notifications_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`);

  // ─────────────────────────────────────────────────────────────────────────
  // Cuándo TERMINÓ un partido (README, "Cuándo terminó un partido:
  // `gradable_at`", 2026-09-27). `status = 'finished'` no dice desde cuándo,
  // y el aviso de marcador final y el de predicción necesitan esa hora: el
  // marcador parcial se captura durante el partido, así que la hora del
  // `final_score` sola no alcanza. Se guarda cuando el estado PASA a
  // 'finished' (routes/manage/matches.js). Sin índice único, a diferencia de
  // `final_score`: un partido se puede reabrir y volver a finalizar, y vale
  // el último.
  //
  // El CHECK se rehace (DROP + ADD es idempotente; ADD solo, no), el patrón
  // de organizations_type_check. Regla 6: el tipo lo escribe manage/matches.js y lo
  // lee utils/scoring.js; el frontend nunca lo ve.
  await run(`ALTER TABLE match_events DROP CONSTRAINT IF EXISTS match_events_type_check`);
  await run(`ALTER TABLE match_events ADD CONSTRAINT match_events_type_check CHECK (type IN ('final_score', 'schedule_change', 'finished'))`, { seEspera: '23514' }); // ya hay filas 'published': lo completa el par de más abajo

  // Qué avisos CALCULADOS había en la bandeja la última vez que la persona la
  // abrió (README, "Lo nuevo y el numerito del balón", 2026-09-28). La marca
  // de arriba sola no alcanza: un aviso calculado puede nacer con una hora
  // anterior a ella —una jornada que se destraba al posponer un partido, un
  // tipo de aviso recién desplegado— y el balón lo daba por visto.
  //
  // Sin DEFAULT, a propósito: NULL es "no ha abierto la bandeja desde este
  // cambio" y cuenta solo la marca. Un `{}` contaría como nuevos todos sus
  // avisos calculados.
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS notifications_seen_keys TEXT[]`);

  // ─────────────────────────────────────────────────────────────────────────
  // El playbook del equipo (README, "Playbook del equipo", 2026-10-08): las
  // imágenes de jugadas que sube su cuerpo técnico. Cuelga del equipo y se va
  // con él, como el padrón.
  //
  // `public_id` es la llave del archivo en Cloudinary, y existe para que
  // borrar una imagen del playbook la borre también de allá: la URL no lleva
  // firma, y una jugada que el equipo quitó no debería seguir viva en un link
  // viejo. Es nulable porque no toda fila tiene por qué venir de una subida.
  //
  // `title` es NULL cuando no hay título, nunca cadena vacía: la ruta lo
  // normaliza al escribir. Una cadena vacía es justo lo que `COALESCE` no se
  // salta (el logo de visitante, 2026-10-04).
  //
  // `uploaded_by` sobrevive a la cuenta (SET NULL): las jugadas son del
  // equipo, no de quien las subió.
  await run(`
    CREATE TABLE IF NOT EXISTS team_playbook_images (
      id          SERIAL PRIMARY KEY,
      team_id     INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      image_url   TEXT NOT NULL,
      public_id   TEXT,
      title       TEXT,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_team_playbook_images_team ON team_playbook_images(team_id, created_at DESC)`);

  // ─────────────────────────────────────────────────────────────────────────
  // Recuperar la contraseña (README, "Recuperar la contraseña", 2026-10-17).
  //
  // Tabla aparte de `email_verification_codes`, aunque se parezcan: un código
  // de verificación confirma un correo, uno de recuperación entrega la cuenta
  // entera. Compartir tabla dejaría a un solo `WHERE` olvidado de distancia
  // canjear el uno por el otro.
  //
  // TIMESTAMPTZ y no TIMESTAMP como la de verificación: la vigencia se escribe
  // y se compara con NOW() de la base, en su reloj, y sin zona esa
  // comparación depende de cómo se escribió cada fila.
  await run(`
    CREATE TABLE IF NOT EXISTS password_reset_codes (
      id         SERIAL PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code       TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      attempts   INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_password_reset_codes_user ON password_reset_codes(user_id, created_at DESC)`);

  // Cuándo cambió la contraseña por última vez. Es lo que cierra las
  // sesiones abiertas: un token firmado antes de esta hora ya no sirve
  // (middleware/auth.js). Sin DEFAULT, a propósito: NULL es "nunca la ha
  // cambiado", y ninguna sesión de hoy se cae por esta migración.
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ`);

  // ─────────────────────────────────────────────────────────────────────────
  // Una regla de clasificación por conferencia (README, "Clasificación: quién
  // avanza", 2026-10-25).
  //
  // `conference_id` — la regla vale solo para las tablas de esa conferencia
  //   (la suya y las de sus grupos). NULL es toda la rama, que es como
  //   funcionaba hasta hoy. Lo obliga ONEFA: de la misma temporada regular,
  //   14 Grandes clasifica a los 8 primeros de su tabla y Nacional a los 2
  //   primeros de cada grupo más los 2 mejores terceros. CASCADE: una regla
  //   de una conferencia que ya no existe no describe nada.
  //
  // `cross_tiebreakers` — con qué criterios se comparan los lugares extra
  //   (los mejores terceros). computeQualification() ya lo leía de la regla;
  //   faltaba dónde guardarlo. NULL es el default de siempre.
  //
  // Una regla por (fase, conferencia), con dos índices parciales por lo mismo
  // que title_overrides: un UNIQUE normal dejaría pasar varias reglas con
  // conference_id en NULL. Las filas de hoy caben: el PUT siempre borró la
  // regla de la fase antes de insertar otra.
  await run(`ALTER TABLE phase_qualifications ADD COLUMN IF NOT EXISTS conference_id INTEGER REFERENCES conferences(id) ON DELETE CASCADE`);
  await run(`ALTER TABLE phase_qualifications ADD COLUMN IF NOT EXISTS cross_tiebreakers JSONB`);
  await run(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_phase_qual_whole
    ON phase_qualifications(phase_id) WHERE conference_id IS NULL
  `);
  await run(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_phase_qual_conference
    ON phase_qualifications(phase_id, conference_id) WHERE conference_id IS NOT NULL
  `);

  // ─────────────────────────────────────────────────────────────────────────
  // Publicar y verificar una organización son dos cosas (README,
  // "Organizaciones: publicar y verificar", 2026-10-29), como en las ligas.
  // Hasta ese día `is_verified` hacía las dos: metía a un medio o una tienda
  // al directorio del home, le ponía la insignia y le daba permiso de
  // transmitir. Columna nueva, sin reusar la vieja (regla 4): `is_verified`
  // sigue diciendo lo mismo, ahora solo eso.
  //
  // Solo se lee para medio/tienda/clínica/marca (utils/orgVisibility.js). Una
  // liga se publica con `leagues.is_public` y un equipo independiente con
  // `teams.show_on_platform`; para ellos queda en FALSE.
  //
  // Se llena UNA vez con `is_verified`, para que al desplegar nadie se mueva.
  // Y ese llenado puede quedarse aquí, a diferencia del de `leagues.is_public`
  // (corría en cada arranque, volvía a publicar lo que alguien había ocultado a
  // mano y por eso se quitó): solo toca filas en NULL, y NULL existe
  // únicamente en el arranque que crea la columna. El DEFAULT va antes del
  // llenado para que una fila que entre en medio nazca en FALSE, y las cuatro
  // instrucciones van en un solo paso para que sean todo o nada: si el llenado
  // fallara, la columna no se queda creada con todas las de hoy privadas.
  await run(`
    ALTER TABLE organizations ADD COLUMN IF NOT EXISTS is_public BOOLEAN;
    ALTER TABLE organizations ALTER COLUMN is_public SET DEFAULT FALSE;
    UPDATE organizations SET is_public = (type NOT IN ('league', 'team') AND is_verified)
     WHERE is_public IS NULL;
    ALTER TABLE organizations ALTER COLUMN is_public SET NOT NULL
  `);

  // ─────────────────────────────────────────────────────────────────────────
  // Lo que una organización pone en su ficha además del sitio web: portada,
  // redes y contacto (README, "Organizaciones: publicar y verificar",
  // 2026-10-30). Lo pidió Alfredo para los medios; vale para los cuatro tipos
  // porque comparten página y formulario. Los mismos nombres que en `teams` y
  // `leagues`, y sin DEFAULT: NULL es "no lo puso".
  //
  // Solo se leen para medio/tienda/clínica/marca. Liga y equipo guardan los
  // suyos en `leagues` y `teams`, y PUT /organizations/:id no los edita.
  await run(`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS cover_url TEXT`);
  await run(`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS facebook_url TEXT`);
  await run(`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS instagram_url TEXT`);
  await run(`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS tiktok_url TEXT`);
  await run(`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS contact_email TEXT`);
  await run(`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS contact_phone TEXT`);

  // YouTube, que faltó en la tanda de arriba (2026-10-30): para un medio es
  // donde viven sus transmisiones. Mismo nombre que `leagues.youtube_url`.
  await run(`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS youtube_url TEXT`);

  // ─────────────────────────────────────────────────────────────────────────
  // "Ubicación" del equipo se parte en ciudad, institución y link de Google
  // Maps (README, "La ficha de un equipo", 2026-10-30). Columnas nuevas y no
  // `location` con otra etiqueta: al censarla, 37 de los 63 equipos que la
  // llenaron habían puesto su universidad o un estado, no una ciudad.
  // `location` se queda como respaldo (regla 4): ya nadie la escribe ni la
  // muestra. Sin DEFAULT: NULL es "no lo puso".
  await run(`ALTER TABLE teams ADD COLUMN IF NOT EXISTS city TEXT`);
  await run(`ALTER TABLE teams ADD COLUMN IF NOT EXISTS institution TEXT`);
  await run(`ALTER TABLE teams ADD COLUMN IF NOT EXISTS maps_url TEXT`);

  // ─────────────────────────────────────────────────────────────────────────
  // Los navegadores del admin, para que sus propias visitas no inflen las
  // estadísticas de /admin (2026-10-30, lo pidió Alfredo). Se marca el
  // `visitor_id` y no se borra ninguna fila de `page_views` (regla 4): el
  // conteo las descuenta al leer, y por eso también salen las visitas que ese
  // navegador hizo antes de quedar marcado. Lo llena POST /track.
  await run(`
    CREATE TABLE IF NOT EXISTS internal_visitors (
      visitor_id TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // ─────────────────────────────────────────────────────────────────────────
  // Partidos con fecha por definir (README, "Partidos con fecha por definir",
  // 2026-11-01, lo pidió Alfredo). Sin fecha es `match_date` en NULL: no hay
  // bandera aparte ni fecha de relleno. Solo se suelta el NOT NULL; ninguna
  // fila cambia, y sobre una columna que ya acepta NULL no hace nada.
  await run(`ALTER TABLE matches ALTER COLUMN match_date DROP NOT NULL`);

  // ─────────────────────────────────────────────────────────────────────────
  // Cuándo se PUBLICÓ un partido (README, "Partidos nuevos para predecir",
  // 2026-11-09, lo pidió Alfredo). El aviso de partidos nuevos necesita la
  // hora en que un partido apareció en el calendario: `created_at` si nació
  // publicado, pero un borrador del Excel a nivel torneo se publica días
  // después, e `is_draft` no dice desde cuándo es falso. Lo escriben
  // "Publicar" (PUT /manage/matches/:id) y "Publicar todos"
  // (PATCH …/publish-drafts) en routes/manage/matches.js; lo lee
  // routes/notifications.js. El frontend nunca lo ve (regla 6).
  //
  // Mismo patrón que `finished`: el CHECK se rehace con DROP + ADD. El ADD
  // de arriba, sin 'published', va a fallar en cuanto exista una fila de este
  // tipo; su SAVEPOINT lo deshace sin tocar lo demás (ver run()), y este par
  // deja el CHECK completo.
  await run(`ALTER TABLE match_events DROP CONSTRAINT IF EXISTS match_events_type_check`);
  await run(`ALTER TABLE match_events ADD CONSTRAINT match_events_type_check CHECK (type IN ('final_score', 'schedule_change', 'finished', 'published'))`);
}
