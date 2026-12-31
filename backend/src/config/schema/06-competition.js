// De dónde sale la conferencia de un partido; fases, títulos, tabla y desempates.

export default async function competition(run) {
  // ── La conferencia/grupo deja de capturarse partido por partido ──
  //
  // Hasta aquí, cada partido guardaba a mano su conference_id/group_id: el
  // mismo dato se volvía a elegir en cada juego (en ONEFA, 133 partidos =
  // cientos de selecciones repetidas). Pero eso es dato DERIVADO: el hecho
  // estable es "este equipo juega en esta conferencia", y la pertenencia
  // del partido es consecuencia de qué equipos lo juegan.
  //
  // Se registra entonces en branch_teams, que ya es la tabla que dice qué
  // equipos participan en cada rama. Queda naturalmente separado por
  // temporada sin trabajo extra: una rama cuelga de categoría -> torneo, y
  // el torneo tiene año, así que cambiar a un equipo de conferencia el año
  // que entra NO reescribe a qué conferencia perteneció el año pasado.
  await run(`ALTER TABLE branch_teams ADD COLUMN IF NOT EXISTS conference_id INTEGER REFERENCES conferences(id) ON DELETE SET NULL`);
  await run(`ALTER TABLE branch_teams ADD COLUMN IF NOT EXISTS group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL`);
  await run(`CREATE INDEX IF NOT EXISTS idx_branch_teams_conference ON branch_teams(conference_id)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_branch_teams_group ON branch_teams(group_id)`);

  // Excepción explícita: "este partido va en ESTA conferencia aunque sus
  // equipos digan otra cosa". Nace en NULL para todo lo que ya existe, así
  // que hoy no cambia nada — es la válvula de escape para un partido que de
  // verdad no sigue la regla (una final, un amistoso contra un invitado).
  //
  // Es columna NUEVA a propósito, en vez de reutilizar matches.conference_id:
  // esa columna vieja guarda lo que se capturó a mano durante la temporada
  // (incluidos los errores de dedo) y se conserva intacta como respaldo, no
  // se pisa ni se borra. Pasa a ser el ÚLTIMO recurso cuando no hay de dónde
  // derivar — ver resolveScopeSql() en utils/matchScope.js.
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS conference_override_id INTEGER REFERENCES conferences(id) ON DELETE SET NULL`);
  await run(`CREATE INDEX IF NOT EXISTS idx_matches_conference_override ON matches(conference_override_id)`);

  // ── Tabla de posiciones y modelo de competencia ──────────────────────
  //
  // Tres piezas que se agregan juntas porque una sin las otras no sirve:
  //
  //   1. `phases`  — qué se está jugando (regular, playoffs, amistoso). Sin
  //                  esto no se puede calcular una tabla: no se sabe qué
  //                  juegos cuentan.
  //   2. `titles`  — A QUÉ NIVEL se corona campeón esta rama. Es lo que
  //                  permite que NFL (campeón de división + de conferencia
  //                  + Super Bowl), ONEFA (dos campeones de conferencia y
  //                  NINGÚN campeón general) y LFA (un solo campeón) usen
  //                  el mismo modelo sin casos especiales.
  //   3. Configuración de la tabla en `branches` — en qué niveles se dibuja
  //                  y con qué reglamento de desempates.
  //
  // La jerarquía completa queda alineada con el modelo estándar de la
  // industria (Sportradar, SportMonks, IPTC SportsML):
  //   Liga → Torneo(año) → Categoría → Rama → [Conferencia] → [Grupo]
  //   con FASE como eje transversal y posiciones colgando de cualquier
  //   nivel — que es justo lo que SportsML resolvió en su versión 2.1.

  // Una fase del calendario de una rama. Cuelga de la rama (no de la
  // categoría) porque la rama es donde vive el calendario: los partidos ya
  // tienen branch_id.
  await run(`
    CREATE TABLE IF NOT EXISTS phases (
      id SERIAL PRIMARY KEY,
      branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'round_robin'
        CHECK (type IN (
          'round_robin', 'double_round_robin', 'groups', 'swiss',
          'single_elimination', 'double_elimination', 'series', 'exhibition'
        )),
      counts_for_standings BOOLEAN NOT NULL DEFAULT TRUE,
      sort_order INTEGER DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_phases_branch ON phases(branch_id)`);

  // El partido apunta a su fase. Nullable A PROPÓSITO y para siempre: si
  // está en NULL, la fase se deriva de `week_label` ('PLAYOFF', 'FINAL',
  // 'SCRIMMAGE'…), que es donde vivía este dato hasta ahora. Así ninguna
  // liga tiene que migrar nada para que su tabla salga bien desde el primer
  // día — ver utils/matchPhase.js, mismo patrón que utils/matchScope.js.
  await run(`ALTER TABLE matches ADD COLUMN IF NOT EXISTS phase_id INTEGER REFERENCES phases(id) ON DELETE SET NULL`);
  await run(`CREATE INDEX IF NOT EXISTS idx_matches_phase ON matches(phase_id)`);

  // Configuración de la tabla de posiciones, por rama.
  //
  // `standings_levels` — en qué niveles se dibuja tabla. Nace en ["branch"]
  //   (una sola tabla general) porque es el caso más común y el que no
  //   sorprende a nadie. Una liga con conferencias agrega "conference", una
  //   con grupos agrega "group".
  //
  // `tiebreakers` — la lista ORDENADA de criterios de desempate. Nace por
  //   juegos ganados (ganados → entre sí → diferencia de puntos), que es el
  //   orden más común en las ligas de esta app. Es configurable por rama
  //   porque no existe un orden universal: ONEFA y la NFL juegan el mismo
  //   deporte y ordenan distinto (una por ganados, la otra por porcentaje).
  //   Ver el catálogo completo en utils/standings.js.
  //
  // `tiebreaker_mode` — qué hacer cuando empatan TRES o más. 'restart'
  //   reinicia el reglamento desde el primer criterio en cuanto uno se
  //   separa, porque al irse ese equipo el universo "entre sí" ya son otros
  //   partidos. 'sequential' sigue con el criterio siguiente. No es un
  //   detalle: dan órdenes distintos sobre los mismos partidos.
  //
  // `points_win/draw/loss` — nullable. En NULL (el default) la tabla se
  //   ordena por % de ganados, como en americano. Con valores, se ordena por
  //   puntos, como en fútbol.
  await run(`ALTER TABLE branches ADD COLUMN IF NOT EXISTS standings_levels JSONB NOT NULL DEFAULT '["branch"]'::jsonb`);
  await run(`
    ALTER TABLE branches ADD COLUMN IF NOT EXISTS tiebreakers JSONB NOT NULL
    DEFAULT '["wins","h2h_wins","point_diff","points_for"]'::jsonb
  `);
  await run(`ALTER TABLE branches ADD COLUMN IF NOT EXISTS tiebreaker_mode TEXT NOT NULL DEFAULT 'restart'`);
  // Reglamento propio por NIVEL de tabla, cuando el de la rama no alcanza.
  //
  // Hace falta porque una competencia con estructura no usa un solo
  // reglamento para todas sus tablas. En la NFL, por ejemplo, el empate
  // dentro de una división y el empate por un wild card NO se resuelven
  // igual: el segundo criterio de uno es el récord de división y el del
  // otro el de conferencia. Con una sola lista por rama, una de las dos
  // tablas sale mal por construcción.
  //
  // Es un mapa { nivel: { tiebreakers[], multi_team_mode } } y es OPCIONAL:
  // el nivel que no aparezca usa el reglamento de la rama. Así las ligas de
  // una sola tabla —la enorme mayoría— no se enteran de que esto existe.
  await run(`ALTER TABLE branches ADD COLUMN IF NOT EXISTS tiebreakers_by_level JSONB`);
  await run(`ALTER TABLE branches ADD COLUMN IF NOT EXISTS points_win INTEGER`);
  await run(`ALTER TABLE branches ADD COLUMN IF NOT EXISTS points_draw INTEGER`);
  await run(`ALTER TABLE branches ADD COLUMN IF NOT EXISTS points_loss INTEGER`);

  // El título: "en esta rama se corona campeón a este nivel".
  //
  //   scope      — dónde: toda la rama, cada conferencia, o cada grupo.
  //   decided_by — cómo: 'standings' (el primer lugar de la tabla, como el
  //                campeón de división de NFL) o 'match' (el ganador del
  //                partido decisivo de una fase, como una final).
  //
  // Los tres casos que pediste, con las mismas dos columnas:
  //   NFL   → 3 filas: (group, standings) + (conference, match) + (branch, match)
  //   ONEFA → 2 filas (conference, match), y NINGUNA con scope='branch'.
  //           Esa ausencia ES la representación de "no hay interconferencia":
  //           no hay campeón general porque nadie declaró ese título.
  //   LFA   → 1 fila: (branch, match).
  await run(`
    CREATE TABLE IF NOT EXISTS titles (
      id SERIAL PRIMARY KEY,
      branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      scope TEXT NOT NULL CHECK (scope IN ('branch', 'conference', 'group')),
      decided_by TEXT NOT NULL DEFAULT 'match' CHECK (decided_by IN ('standings', 'match')),
      phase_id INTEGER REFERENCES phases(id) ON DELETE SET NULL,
      sort_order INTEGER DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_titles_branch ON titles(branch_id)`);

  // El campeón NO se guarda cuando sale solo: se deriva al leer (primer
  // lugar de la tabla, o ganador del partido de la fase final), igual que
  // la conferencia de un partido. Esta tabla guarda ÚNICAMENTE la
  // excepción: "el campeón es este otro, aunque los números digan lo
  // contrario" — un desempate por sorteo, una sanción, un título compartido.
  // Mismo papel que matches.conference_override_id.
  await run(`
    CREATE TABLE IF NOT EXISTS title_overrides (
      id SERIAL PRIMARY KEY,
      title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
      scope_id INTEGER,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      note TEXT,
      created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  // Un solo override por (título, alcance concreto). Van como DOS índices
  // parciales y no como un UNIQUE normal porque en Postgres dos NULL se
  // consideran distintos entre sí: un UNIQUE(title_id, scope_id) dejaría
  // meter varios campeones de rama (donde scope_id siempre es NULL).
  await run(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_title_overrides_scoped
    ON title_overrides(title_id, scope_id) WHERE scope_id IS NOT NULL
  `);
  await run(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_title_overrides_whole
    ON title_overrides(title_id) WHERE scope_id IS NULL
  `);

  // Clasificación: quién avanza de una fase a la siguiente. Es OTRA cosa
  // que el desempate — responde "grupos de 4, pasa el primero de cada uno",
  // el wild card de NFL, o los 8 mejores terceros del Mundial.
  //
  //   top_n       — cuántos avanzan de CADA tabla del alcance.
  //   plus_best_n — cuántos más, comparando entre sí a los que quedaron en
  //                 el MISMO lugar de tablas distintas.
  //   of_rank     — qué lugar se compara (3 = los mejores terceros).
  //
  // Esa segunda parte compara equipos que quizá nunca jugaron entre sí, así
  // que no puede usar "entre sí" y aplica criterios generales — que es
  // exactamente por qué FIFA cambia de reglamento al rankear terceros.
  await run(`
    CREATE TABLE IF NOT EXISTS phase_qualifications (
      id SERIAL PRIMARY KEY,
      phase_id INTEGER NOT NULL REFERENCES phases(id) ON DELETE CASCADE,
      from_scope TEXT NOT NULL DEFAULT 'branch'
        CHECK (from_scope IN ('branch', 'conference', 'group')),
      top_n INTEGER NOT NULL DEFAULT 1,
      plus_best_n INTEGER NOT NULL DEFAULT 0,
      of_rank INTEGER,
      target_phase_id INTEGER REFERENCES phases(id) ON DELETE SET NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_phase_qual_phase ON phase_qualifications(phase_id)`);

  // ── Los nombres reales de los sistemas de competencia ────────────────
  //
  // La primera versión de `phases.type` usaba 'regular' / 'knockout' /
  // 'placement', que describen el PAPEL de la fase dentro del torneo, no
  // cómo se juega — y encima mezclaban ese papel con si la fase cuenta para
  // la tabla, que ya es una columna aparte. Ahora el tipo dice el SISTEMA DE
  // COMPETENCIA por su nombre (todos contra todos, eliminación directa,
  // sistema suizo…), que es un concepto que no le pertenece a ningún
  // deporte. Ver utils/matchPhase.js.
  //
  // El CHECK se rehace (DROP + ADD es idempotente; ADD solo, no) y los
  // valores viejos se traducen antes, para que ninguna fila quede fuera del
  // constraint nuevo.
  await run(`
    UPDATE phases SET type = CASE type
      WHEN 'regular'   THEN 'round_robin'
      WHEN 'knockout'  THEN 'single_elimination'
      WHEN 'placement' THEN 'single_elimination'
      ELSE type
    END
    WHERE type IN ('regular', 'knockout', 'placement')
  `);
  await run(`ALTER TABLE phases DROP CONSTRAINT IF EXISTS phases_type_check`);
  await run(`
    ALTER TABLE phases ADD CONSTRAINT phases_type_check CHECK (type IN (
      'round_robin', 'double_round_robin', 'groups', 'swiss',
      'single_elimination', 'double_elimination', 'series', 'exhibition'
    ))
  `);
  await run(`ALTER TABLE phases ALTER COLUMN type SET DEFAULT 'round_robin'`);

  // Las ramas que todavía traen el default VIEJO de desempates pasan al
  // nuevo (ganados en vez de porcentaje). La guarda por igualdad exacta es
  // lo que hace esto seguro de repetir y respetuoso: si una liga ya
  // reordenó sus criterios, su lista no coincide con la vieja y no se toca.
  await run(`
    UPDATE branches
    SET tiebreakers     = '["wins","h2h_wins","point_diff","points_for"]'::jsonb,
        tiebreaker_mode = 'restart'
    WHERE tiebreakers = '["win_pct","h2h_win_pct","scope_win_pct","common_win_pct","point_diff","points_for"]'::jsonb
      AND tiebreaker_mode = 'sequential'
  `);
}
