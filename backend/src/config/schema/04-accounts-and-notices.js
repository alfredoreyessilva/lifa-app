// Verificar el correo y entrar con Google, productos de una tienda, avisos,
// patrocinadores, y el país y los estados de una liga.

export default async function accountsAndNotices(run) {
  // Verificación de correo: no bloquea nada de lo que ya existe (login por
  // contraseña sigue funcionando igual). DEFAULT TRUE a propósito: así
  // ninguna cuenta ya creada antes de este cambio queda marcada de la nada
  // como "sin verificar" — el registro nuevo (routes/auth.js) inserta
  // explícitamente FALSE para las cuentas que sí deben verificar, y el
  // login con Google inserta explícitamente TRUE (Google ya lo confirmó).
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT TRUE`);

  // Identidad de Google (el "sub" del token), solo para cuentas creadas o
  // vinculadas con "Continuar con Google". NULL para cuentas normales.
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT UNIQUE`);

  // Nullable desde ahora: una cuenta creada solo con Google no tiene
  // contraseña propia. Las cuentas existentes conservan su hash intacto.
  await run(`ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL`);

  // Códigos de un solo uso para confirmar que el dueño de la cuenta
  // controla ese correo. Tabla aparte (no una columna en "users") porque
  // puede haber varios códigos pedidos en el tiempo (reenvíos) y así el
  // histórico no se pisa — solo el más reciente y no vencido cuenta al
  // verificar (ver routes/auth.js).
  await run(`
    CREATE TABLE IF NOT EXISTS email_verification_codes (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      expires_at TIMESTAMP NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_email_verification_user ON email_verification_codes(user_id)`);

  // Inventario por organización — hoy pensado para type='store', pero no
  // se restringe a nivel de esquema por si a futuro una 'clinic' quiere
  // listar paquetes/servicios con el mismo shape. La relación es 1
  // organization -> N products, igual que organization -> N teams.
  await run(`
    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      price NUMERIC,
      currency TEXT NOT NULL DEFAULT 'MXN',
      stock INTEGER,
      size_variant TEXT,
      image_url TEXT,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_products_org ON products(organization_id)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_products_org_active ON products(organization_id, is_active)`);

  // Separado de is_active a propósito: is_active dice "esto existe y se
  // vende" (lo consulta el bot de WhatsApp, que debe ver TODO el
  // inventario activo para atender cualquier pregunta del cliente, sea
  // o no del nicho). show_on_platform dice "esto aparece en el
  // directorio público de CFBAMX" — para tiendas que venden más allá
  // de fútbol americano y no quieren mostrar ahí lo que no aplica.
  // Default TRUE: no le agrega fricción a la mayoría de tiendas (donde
  // casi todo su catálogo SÍ es del nicho); solo desactivan lo que no.
  await run(`ALTER TABLE products ADD COLUMN IF NOT EXISTS show_on_platform BOOLEAN NOT NULL DEFAULT TRUE`);

  // Plan y datos de WhatsApp por organización. Por ahora el cobro es
  // manual (transferencia/PayPal fuera de la plataforma) y un admin
  // activa/renueva el plan a mano desde /admin — por eso plan_expires_at
  // es una fecha simple y no hay tabla de facturación todavía. Cuando se
  // integre un cobro automático (Stripe/Conekta), este mismo campo es el
  // que esa integración va a actualizar; no hace falta cambiar el resto
  // del código que ya lo consulta (ej. el gate del webhook del bot).
  await run(`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free'`);
  await run(`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMP`);
  await run(`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS whatsapp_phone_number_id TEXT`);
  await run(`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS whatsapp_display_number TEXT`);

  // Notificaciones dentro de la app (pantalla "Notificaciones"), separadas
  // de push_subscriptions: aquéllas son suscripciones a avisos push del
  // navegador sobre partidos; esta tabla es la bandeja propia de cada
  // organización administrada (liga o equipo) dentro de la plataforma.
  // recipient_type/recipient_id apuntan a leagues.id o teams.id según el
  // caso — mismo criterio de "kind" que ya usa Notifications.jsx en el
  // frontend (liga/equipo), para poder listar ambos tipos sin dos tablas.
  // "data" queda como JSONB libre para que futuros tipos de notificación
  // (además de 'team_claimed') puedan cargar lo que necesiten sin volver
  // a alterar el esquema. Desde el 2026-12-01 también acepta 'user' (un
  // mensaje de CFBAMX a una persona): ver la migración del final.
  await run(`
    CREATE TABLE IF NOT EXISTS notifications (
      id SERIAL PRIMARY KEY,
      recipient_type TEXT NOT NULL CHECK (recipient_type IN ('league', 'team')),
      recipient_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT,
      data JSONB,
      read_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_type, recipient_id)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread ON notifications(recipient_type, recipient_id) WHERE read_at IS NULL`);

  // Siembra base de países.
  await run(`
    INSERT INTO countries (code, name) VALUES
      ('MX', 'México'),
      ('US', 'Estados Unidos'),
      ('CA', 'Canadá'),
      ('GT', 'Guatemala'),
      ('CO', 'Colombia'),
      ('AR', 'Argentina'),
      ('ES', 'España')
    ON CONFLICT (code) DO NOTHING
  `);

  // Soporte para preferencias granulares de notificación y modo in-app sin push
  await run(`ALTER TABLE push_subscriptions ALTER COLUMN endpoint DROP NOT NULL`).catch(() => {});
  await run(`ALTER TABLE push_subscriptions ALTER COLUMN p256dh DROP NOT NULL`).catch(() => {});
  await run(`ALTER TABLE push_subscriptions ALTER COLUMN auth DROP NOT NULL`).catch(() => {});
  await run(`ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS in_app BOOLEAN DEFAULT TRUE`);
  await run(`ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS push_enabled BOOLEAN DEFAULT FALSE`);
  await run(`ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS notify_upcoming BOOLEAN DEFAULT TRUE`);
  await run(`ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS notify_live BOOLEAN DEFAULT TRUE`);
  await run(`ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS notify_final BOOLEAN DEFAULT TRUE`);
  await run(`ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS notify_changes BOOLEAN DEFAULT TRUE`);
  await run(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_push_user_sub
    ON push_subscriptions (user_id, COALESCE(league_id, 0), COALESCE(match_id, 0), COALESCE(team_name, ''))
    WHERE user_id IS NOT NULL
  `);

  // Impresiones/clics por patrocinador (eventos 'sponsor_impression' y
  // 'sponsor_click' en track.js), para poder mostrarle a cada patrocinador
  // cuánta gente vio su logo y cuánta le dio clic. NULL para el resto de
  // eventos (ej. 'home_view'), que no están ligados a un patrocinador.
  await run(`ALTER TABLE page_views ADD COLUMN IF NOT EXISTS sponsor_id INTEGER REFERENCES sponsors(id) ON DELETE CASCADE`);
  await run(`CREATE INDEX IF NOT EXISTS idx_page_views_sponsor ON page_views(sponsor_id, event_type)`);

  // Identificador anónimo por navegador (generado y guardado en
  // localStorage desde el cliente, ver api/client.js) para poder contar
  // visitantes ÚNICOS y no solo el total de vistas. No es un dato
  // personal — es un id al azar sin dueño conocido, igual de anónimo que
  // el resto de esta tabla — por eso puede quedar NULL para quien tenga
  // localStorage bloqueado, sin que se le rechace el evento.
  await run(`ALTER TABLE page_views ADD COLUMN IF NOT EXISTS visitor_id TEXT`);
  await run(`CREATE INDEX IF NOT EXISTS idx_page_views_visitor ON page_views(event_type, visitor_id)`);

  // País de la liga — por ahora solo se usa para exigir un estado de la
  // lista fija de México (ver MEXICO_STATES en routes/leagues.js); el
  // resto de países sigue sin selector de estado. Las ligas ya existentes
  // se asumen de México (hoy el 100% de los datos lo son, mismo criterio
  // que se usó para "organizations").
  await run(`ALTER TABLE leagues ADD COLUMN IF NOT EXISTS country_id INTEGER REFERENCES countries(id) ON DELETE SET NULL`);
  await run(`
    UPDATE leagues SET country_id = (SELECT id FROM countries WHERE code = 'MX')
    WHERE country_id IS NULL
  `);

  // Varios estados por liga (arreglo jsonb, mismo patrón que
  // home_stream_links) — una liga real casi siempre opera en más de un
  // estado, así que un solo texto se quedaba corto. Solo se llena cuando
  // el país es México (ver MEXICO_STATES en routes/leagues.js); el resto
  // de países sigue sin selector, así que queda como arreglo vacío.
  await run(`ALTER TABLE leagues ADD COLUMN IF NOT EXISTS states JSONB NOT NULL DEFAULT '[]'::jsonb`);
  // El "state" de texto libre que ya tenían las ligas (escrito a mano
  // desde siempre, ej. "Nacional", "CDMX") NO se migra a "states": no es
  // confiable contra la lista fija de MEXICO_STATES, así que casi
  // ninguna liga tendría un estado real seleccionado si lo copiáramos
  // tal cual. Solo se migra cuando ese texto coincide EXACTO con un
  // estado válido de la lista.
  await run(`
    UPDATE leagues
    SET states = jsonb_build_array(state)
    WHERE jsonb_array_length(states) = 0
      AND country_id = (SELECT id FROM countries WHERE code = 'MX')
      AND state IN (
        'AGUASCALIENTES', 'BAJA CALIFORNIA', 'BAJA CALIFORNIA SUR', 'CAMPECHE',
        'CHIAPAS', 'CHIHUAHUA', 'CIUDAD DE MÉXICO', 'COAHUILA', 'COLIMA', 'DURANGO',
        'ESTADO DE MÉXICO', 'GUANAJUATO', 'GUERRERO', 'HIDALGO', 'JALISCO', 'MICHOACÁN',
        'MORELOS', 'NAYARIT', 'NUEVO LEÓN', 'OAXACA', 'PUEBLA', 'QUERÉTARO', 'QUINTANA ROO',
        'SAN LUIS POTOSÍ', 'SINALOA', 'SONORA', 'TABASCO', 'TAMAULIPAS', 'TLAXCALA',
        'VERACRUZ', 'YUCATÁN', 'ZACATECAS'
      )
  `);
  // Limpia lo que alcanzó a quedar mal de una versión anterior de esta
  // misma migración, que copiaba "state" a "states" sin validar contra la
  // lista — deja cualquier arreglo con al menos un valor inválido en
  // blanco otra vez, para que se vea como "sin estado seleccionado" en
  // vez de un valor a medias que además rompe la validación al editar.
  await run(`
    UPDATE leagues
    SET states = '[]'::jsonb
    WHERE jsonb_array_length(states) > 0
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(states) AS elem
        WHERE elem NOT IN (
          'AGUASCALIENTES', 'BAJA CALIFORNIA', 'BAJA CALIFORNIA SUR', 'CAMPECHE',
          'CHIAPAS', 'CHIHUAHUA', 'CIUDAD DE MÉXICO', 'COAHUILA', 'COLIMA', 'DURANGO',
          'ESTADO DE MÉXICO', 'GUANAJUATO', 'GUERRERO', 'HIDALGO', 'JALISCO', 'MICHOACÁN',
          'MORELOS', 'NAYARIT', 'NUEVO LEÓN', 'OAXACA', 'PUEBLA', 'QUERÉTARO', 'QUINTANA ROO',
          'SAN LUIS POTOSÍ', 'SINALOA', 'SONORA', 'TABASCO', 'TAMAULIPAS', 'TLAXCALA',
          'VERACRUZ', 'YUCATÁN', 'ZACATECAS'
        )
      )
  `);
}
