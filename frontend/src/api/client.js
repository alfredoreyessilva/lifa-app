const BASE = import.meta.env.VITE_API_URL ? `${import.meta.env.VITE_API_URL}/api` : '/api';

// Id anónimo por navegador (no por persona) para poder contar "visitantes
// únicos" en las estadísticas, sin cuentas ni cookies de terceros — solo un
// valor al azar que este mismo navegador se vuelve a mandar en cada evento.
// Si localStorage falla (modo privado, storage bloqueado) simplemente no se
// manda: el evento se sigue registrando, solo no cuenta para "únicos".
function getVisitorId() {
  try {
    const KEY = 'lifa_visitor_id';
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

// `keepalive` es para las peticiones que tienen que sobrevivir a que el
// navegador cambie de pestaña o de app en el mismo instante — hoy, la que
// registra el recordatorio de WhatsApp. Sin él, el navegador puede cancelar
// la petición a medias y el recordatorio se pierde. Trae un límite de 64 KB
// de cuerpo, de sobra para lo que lo usamos.
async function request(path, { method = 'GET', body, token, keepalive = false } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  // "No llegué al servidor" y "el servidor dijo que no" son cosas distintas, y
  // confundirlas cuesta caro: hasta el 2026-09-20 un `/auth/me` que fallaba por
  // falta de señal **borraba la sesión**, así que el visor llegaba a la cancha
  // sin internet y la app lo sacaba. El error se marca para que quien llama
  // pueda distinguirlos (ver AuthContext).
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      keepalive,
    });
  } catch {
    const err = new Error('Sin conexión: no se pudo hablar con el servidor');
    err.offline = true;
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Algo salió mal');
    err.status = res.status;
    // El resto de la respuesta: la compra necesita los problemas del carrito, el
    // total de hoy o el link de un pedido que no alcanzó a abrir Mercado Pago.
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  // Estadísticas de uso (visitas, clics) — no requiere login. Si falla (ej.
  // sin internet un instante) no debe tronar la pantalla del visitante, así
  // que quien la llama la debe envolver en try/catch y simplemente ignorar
  // el error. El token es opcional: con él, el backend reconoce el navegador
  // del admin y lo saca de las estadísticas (ver routes/track.js).
  trackEvent: (eventType, sponsorId, token) => {
    const body = { event_type: eventType };
    if (sponsorId) body.sponsor_id = sponsorId;
    const visitorId = getVisitorId();
    if (visitorId) body.visitor_id = visitorId;
    return request('/track', { method: 'POST', body, token });
  },

  // Juego de predicciones ("¿quién gana?")
  submitPrediction: (matchId, pick, token) =>
    request('/predictions', { method: 'POST', body: { match_id: matchId, pick }, token }),
  getPredictionsSummary: (matchIds, token) =>
    request(`/predictions/summary?matchIds=${matchIds.join(',')}`, { token }),
  getMyPredictionStats: (token) => request('/predictions/my-stats', { token }),
  getCalendarRanking: (matchIds) => request(`/predictions/ranking?matchIds=${matchIds.join(',')}`),

  // Quinielas privadas
  createPool: (name, token) => request('/pools', { method: 'POST', body: { name }, token }),
  getMyPools: (token) => request('/pools/mine', { token }),
  getPoolInfo: (code) => request(`/pools/${code}`),
  joinPool: (code, token) => request(`/pools/${code}/join`, { method: 'POST', token }),
  getPoolRanking: (code, matchIds, token) =>
    request(`/pools/${code}/ranking?matchIds=${matchIds.join(',')}`, { token }),

  // Mi cartelera
  getBoard: (token) => request('/board', { token }),

  // Auth
  register: (payload) => request('/auth/register', { method: 'POST', body: payload }),
  login: (payload) => request('/auth/login', { method: 'POST', body: payload }),
  me: (token) => request('/auth/me', { token }),
  verifyEmail: (code, token) => request('/auth/verify-email', { method: 'POST', body: { code }, token }),
  resendVerificationCode: (token) => request('/auth/resend-code', { method: 'POST', token }),
  googleAuth: (credential) => request('/auth/google', { method: 'POST', body: { credential } }),
  // Recuperar la contraseña, sin sesión. `confirm` responde lo mismo que login.
  requestPasswordReset: (email) => request('/auth/password-reset/request', { method: 'POST', body: { email } }),
  confirmPasswordReset: (payload) => request('/auth/password-reset/confirm', { method: 'POST', body: payload }),

  // Ligas públicas
  //
  // Las lecturas que cuelgan de una liga aceptan la sesión, opcional: con ella,
  // quien administra una liga sin publicar la ve entera, y la respuesta trae
  // `preview: true` (README, "La vista previa de una liga sin publicar"). Sin
  // sesión, o de una liga publicada, contestan lo de siempre.
  getLeagues: () => request('/leagues'),
  getLeague: (slug, token) => request(`/leagues/${slug}`, { token }),
  getPublicTeams: () => request('/leagues/all-teams'),
  getMatches: (categoryId) => request(`/leagues/categories/${categoryId}/matches`),
  getTournamentPublic: (tournamentId, token) => request(`/leagues/tournaments/${tournamentId}/public`, { token }),
  getMatch: (matchId) => request(`/leagues/matches/${matchId}`),
  // Lo que rodea a un partido: cómo llegó cada equipo y qué más se juega esa
  // jornada. Aparte del partido porque calcula tablas (README, "La página de un
  // partido").
  getMatchContext: (matchId, token) => request(`/leagues/matches/${matchId}/context`, { token }),

  // Crear / editar liga
  createLeague: (payload, token) => request('/leagues', { method: 'POST', body: payload, token }),
  updateLeague: (id, payload, token) => request(`/leagues/${id}`, { method: 'PUT', body: payload, token }),
  requestPublishLeague: (id, token) => request(`/leagues/${id}/request-publish`, { method: 'PUT', token }),
  cancelPublishRequest: (id, token) => request(`/leagues/${id}/cancel-request`, { method: 'PUT', token }),
  unpublishOwnLeague: (id, token) => request(`/leagues/${id}/unpublish`, { method: 'PUT', token }),

  // Categorías
  createCategory: (leagueId, payload, token) =>
    request(`/leagues/${leagueId}/categories`, { method: 'POST', body: payload, token }),
  updateCategory: (categoryId, payload, token) =>
    request(`/manage/categories/${categoryId}`, { method: 'PUT', body: payload, token }),
  deleteCategory: (categoryId, token) =>
    request(`/manage/categories/${categoryId}`, { method: 'DELETE', token }),

  // Torneos
  createTournament: (leagueId, payload, token) =>
    request(`/leagues/${leagueId}/tournaments`, { method: 'POST', body: payload, token }),
  getTournaments: (leagueId, year, token) =>
    request(`/leagues/${leagueId}/tournaments${year ? `?year=${year}` : ''}`, { token }),
  updateTournament: (tournamentId, payload, token) =>
    request(`/manage/tournaments/${tournamentId}`, { method: 'PUT', body: payload, token }),
  deleteTournament: (tournamentId, token) =>
    request(`/manage/tournaments/${tournamentId}`, { method: 'DELETE', token }),

  // Árbol completo de una liga (Torneo -> Categoría -> Rama -> Conferencia
  // -> Grupo) para la pantalla "Estructura".
  getLeagueTree: (leagueId, token) =>
    request(`/leagues/${leagueId}/tree`, { token }),

  // Los equipos que juegan en una liga (tabla league_teams). Uno nuevo entra al
  // crearlo (createTeam); uno que ya existe, por invitación, aquí abajo. Sacarlo
  // no borra nada más que eso: ni sus partidos ni su cuenta.
  getLeagueRoster: (leagueId, token) =>
    request(`/leagues/${leagueId}/roster`, { token }),
  removeTeamFromLeague: (leagueId, teamId, token) =>
    request(`/leagues/${leagueId}/roster/${teamId}`, { method: 'DELETE', token }),

  // Un equipo que ya existe entra a una liga porque la liga lo invita y el
  // equipo acepta (README, "Un equipo vive en varias ligas").
  searchTeamsToInvite: (leagueId, q, token) =>
    request(`/league-invites/leagues/${leagueId}/teams?q=${encodeURIComponent(q)}`, { token }),
  inviteTeamToLeague: (leagueId, teamId, token) =>
    request(`/league-invites/leagues/${leagueId}`, { method: 'POST', body: { team_id: teamId }, token }),
  cancelLeagueInvite: (leagueId, inviteId, token) =>
    request(`/league-invites/leagues/${leagueId}/${inviteId}`, { method: 'DELETE', token }),
  getTeamLeagueInvites: (teamId, token) =>
    request(`/league-invites/teams/${teamId}`, { token }),
  answerLeagueInvite: (inviteId, accept, token) =>
    request(`/league-invites/${inviteId}/${accept ? 'accept' : 'decline'}`, { method: 'POST', token }),

  // Pruebas de la nueva jerarquía (Torneo -> Categoría)
  createCategoryForTournament: (tournamentId, payload, token) =>
    request(`/leagues/tournaments/${tournamentId}/categories`, { method: 'POST', body: payload, token }),
  getCategoriesForTournament: (tournamentId, token) =>
    request(`/leagues/tournaments/${tournamentId}/categories`, { token }),

  // Los equipos invitados a un solo torneo sin ser de la liga: los que ya había.
  // Desde el 2026-12-29 no se agregan más; un equipo entra a la liga.
  getTournamentTeams: (tournamentId, token) =>
    request(`/leagues/tournaments/${tournamentId}/teams`, { token }),
  removeTeamFromTournament: (tournamentId, teamId, token) =>
    request(`/leagues/tournaments/${tournamentId}/teams/${teamId}`, { method: 'DELETE', token }),

  // Pruebas de la nueva jerarquía (Categoría -> Rama)
  createBranch: (categoryId, payload, token) =>
    request(`/manage/categories/${categoryId}/branches`, { method: 'POST', body: payload, token }),
  getBranches: (categoryId, token) =>
    request(`/manage/categories/${categoryId}/branches`, { token }),
  updateBranch: (branchId, payload, token) =>
    request(`/manage/branches/${branchId}`, { method: 'PUT', body: payload, token }),
  deleteBranch: (branchId, token) =>
    request(`/manage/branches/${branchId}`, { method: 'DELETE', token }),

  // Equipos inscritos en una rama (corrección: antes se detectaba por
  // tener partidos ahí, ahora es explícito)
  getBranchTeams: (branchId, token) =>
    request(`/manage/branches/${branchId}/teams`, { token }),
  // scope = { conference_id, group_id } — opcional. Es donde se dice UNA vez a
  // qué conferencia pertenece el equipo; de ahí lo deducen todos sus partidos.
  enrollTeamInBranch: (branchId, teamId, token, scope = {}) =>
    request(`/manage/branches/${branchId}/teams`, {
      method: 'POST',
      body: { team_id: teamId, conference_id: scope.conference_id || null, group_id: scope.group_id || null },
      token,
    }),
  updateBranchTeamScope: (branchId, teamId, scope, token) =>
    request(`/manage/branches/${branchId}/teams/${teamId}`, {
      method: 'PUT',
      body: { conference_id: scope.conference_id || null, group_id: scope.group_id || null },
      token,
    }),
  removeTeamFromBranch: (branchId, teamId, token) =>
    request(`/manage/branches/${branchId}/teams/${teamId}`, { method: 'DELETE', token }),

  // Tabla de posiciones y modelo de competencia.
  //
  // La tabla pública NO viene dentro del payload del torneo: se pide aparte,
  // cuando alguien abre esa pestaña. Calcularla en cada carga del calendario
  // le costaría a todos los visitantes un trabajo que casi ninguno pidió.
  getBranchStandings: (branchId, token) => request(`/leagues/branches/${branchId}/standings`, { token }),
  // El bracket de los playoffs de una rama: solo los que ya se publican
  // (README, "El bracket de los playoffs").
  getBranchBracket: (branchId, token) => request(`/leagues/branches/${branchId}/bracket`, { token }),
  getBranchStandingsAdmin: (branchId, token) =>
    request(`/manage/branches/${branchId}/standings`, { token }),

  // Catálogo de criterios de desempate, reglamentos preconfigurados y tipos
  // de fase. Sale del código del backend para que el panel no tenga que
  // repetir la lista: un criterio nuevo aparece solo, sin tocar el frontend.
  getStandingsCatalog: (token) => request('/manage/standings-catalog', { token }),
  updateStandingsConfig: (branchId, payload, token) =>
    request(`/manage/branches/${branchId}/standings-config`, { method: 'PUT', body: payload, token }),

  // Fases del calendario (temporada regular, playoffs, amistosos…)
  getPhases: (branchId, token) => request(`/manage/branches/${branchId}/phases`, { token }),
  createPhase: (branchId, payload, token) =>
    request(`/manage/branches/${branchId}/phases`, { method: 'POST', body: payload, token }),
  updatePhase: (phaseId, payload, token) =>
    request(`/manage/phases/${phaseId}`, { method: 'PUT', body: payload, token }),
  deletePhase: (phaseId, token) =>
    request(`/manage/phases/${phaseId}`, { method: 'DELETE', token }),
  // Clasificación: de esta fase pasan los primeros N de cada grupo/conferencia.
  // Una regla por conferencia (`conference_id`), o una para toda la rama (null).
  setPhaseQualification: (phaseId, payload, token) =>
    request(`/manage/phases/${phaseId}/qualification`, { method: 'PUT', body: payload, token }),
  clearPhaseQualification: (phaseId, conferenceId, token) =>
    request(`/manage/phases/${phaseId}/qualification${conferenceId ? `?conference_id=${conferenceId}` : ''}`, { method: 'DELETE', token }),

  // Modo ONEFA: la competencia completa de ONEFA de un clic. Solo existe en
  // esa liga; en cualquier otra el GET contesta { available: false }.
  getOnefaMode: (branchId, token) => request(`/manage/branches/${branchId}/onefa-mode`, { token }),
  applyOnefaMode: (branchId, choices, token) =>
    request(`/manage/branches/${branchId}/onefa-mode`, { method: 'POST', body: { choices }, token }),

  // Títulos: a qué nivel se corona campeón esta rama
  getTitles: (branchId, token) => request(`/manage/branches/${branchId}/titles`, { token }),
  createTitle: (branchId, payload, token) =>
    request(`/manage/branches/${branchId}/titles`, { method: 'POST', body: payload, token }),
  updateTitle: (titleId, payload, token) =>
    request(`/manage/titles/${titleId}`, { method: 'PUT', body: payload, token }),
  deleteTitle: (titleId, token) =>
    request(`/manage/titles/${titleId}`, { method: 'DELETE', token }),
  // Campeón puesto a mano — la excepción, no la regla: normalmente se deriva.
  setTitleWinner: (titleId, payload, token) =>
    request(`/manage/titles/${titleId}/winner`, { method: 'PUT', body: payload, token }),
  clearTitleWinner: (titleId, scopeId, token) =>
    request(`/manage/titles/${titleId}/winner${scopeId ? `?scope_id=${scopeId}` : ''}`, { method: 'DELETE', token }),

  // Roster de un equipo DENTRO DE UNA RAMA (reemplaza el roster genérico
  // de equipo, corrección roster-por-rama)
  getBranchTeamRoster: (branchId, teamId, token) =>
    request(`/players/branches/${branchId}/teams/${teamId}/roster`, { token }),
  addPlayerToBranchRoster: (branchId, teamId, payload, token) =>
    request(`/players/branches/${branchId}/teams/${teamId}/roster`, { method: 'POST', body: payload, token }),
  // Quita a un jugador del roster de esta rama. Por default lo da de baja
  // (cierra la membresía y el paso por el equipo queda en su historial); con
  // `hard` borra la membresía sin dejar rastro, para el alta mal capturada.
  removePlayerFromBranchRoster: (branchId, teamId, playerId, { hard = false } = {}, token) =>
    request(
      `/players/branches/${branchId}/teams/${teamId}/roster/${playerId}${hard ? '?hard=true' : ''}`,
      { method: 'DELETE', token },
    ),

  // El veto del EQUIPO sobre las caras de sus jugadores en este roster. Tres
  // valores: null sigue a la categoría, false no publica, true publica si la
  // categoría lo permite (nunca por su cuenta). La liga no llama a esto — su
  // interruptor es el de la categoría, y ese es el techo.
  setBranchTeamPhotos: (branchId, teamId, showPhotos, token) =>
    request(`/players/branches/${branchId}/teams/${teamId}/photos`, {
      method: 'PUT', body: { show_photos: showPhotos }, token,
    }),

  // El roster recortado, sin cuenta: nombre, número y posición (y la foto solo
  // si las dos partes la habilitaron). Es el otro endpoint, no este con el
  // token quitado — el de arriba trae CURP y fecha de nacimiento.
  //
  // Cuelga del PARTIDO y no de la rama: es la misma lista que abre el pase de
  // lista, y la asistencia es a un partido. Devuelve quién estaba en el roster
  // ESE día, no hoy.
  getPublicMatchTeamRoster: (matchId, teamId, token) =>
    request(`/leagues/matches/${matchId}/teams/${teamId}/roster`, { token }),

  // ── Pase de lista ──
  // Leerlo lo puede la liga (los dos equipos) y el equipo (solo el suyo);
  // marcarlo, solo quien tiene `asistencia` en la liga.
  getMatchAttendance: (matchId, token) =>
    request(`/players/matches/${matchId}/attendance`, { token }),
  // La lista va COMPLETA: quien no viene en ella queda "sin pasar lista", que
  // es como se desmarca a alguien. Por eso `entries` vacío es válido.
  saveMatchAttendance: (matchId, { teamId, entries }, token) =>
    request(`/players/matches/${matchId}/attendance`, {
      method: 'PUT', body: { team_id: teamId, entries }, token,
    }),
  // El acumulado, que no se guarda: se suma. Tres cifras por separado y sin
  // porcentaje — el criterio de elegibilidad es de la liga, no nuestro.
  getBranchTeamAttendance: (branchId, teamId, token) =>
    request(`/players/branches/${branchId}/teams/${teamId}/attendance`, { token }),

  // ── Estadísticas por jugada ──
  //
  // El box score es PÚBLICO y sin token: es el resultado deportivo, que es
  // justo lo que un torneo publica (a diferencia de la asistencia, que no sale
  // nunca). Trae siempre `source` y `capture_level`, porque de eso depende cómo
  // se lee — un partido capturado en `scoring` tiene jugadas y aun así su box
  // score viene de los totales.
  getMatchBoxScore: (matchId) =>
    request(`/plays/matches/${matchId}/box-score`),

  // El panel del visor: los dos rosters, todas las sesiones y sus jugadas. Es
  // lo que baja "Preparar partido" y lo que se guarda en IndexedDB.
  getMatchCapture: (matchId, token) =>
    request(`/plays/matches/${matchId}/capture`, { token }),

  // Reclamar el partido, CON SEÑAL: es justo lo que no se puede hacer desde la
  // cancha. Un 409 no es un no — es "Fulano ya está capturando, ¿tomas el
  // control?", y se reenvía con `takeOver`.
  claimMatchCapture: (matchId, { captureLevel, takeOver = false }, token) =>
    request(`/plays/matches/${matchId}/sessions`, {
      method: 'POST', body: { capture_level: captureLevel, take_over: takeOver }, token,
    }),

  // Cuál de dos capturas del mismo partido es la buena lo decide una persona.
  setAuthoritativeSession: (matchId, sessionId, token) =>
    request(`/plays/matches/${matchId}/sessions/${sessionId}/authoritative`, { method: 'PUT', token }),

  // El lote. Es idempotente por `client_play_id`, así que reenviarlo es gratis
  // — que es justo lo que hace la cola cuando el internet del campo va y viene.
  saveMatchPlays: (matchId, { sessionId, captureLevel, plays }, token) =>
    request(`/plays/matches/${matchId}/plays`, {
      method: 'POST', body: { session_id: sessionId, capture_level: captureLevel, plays }, token,
    }),

  // Corregir es corregir LA JUGADA, no el total: el box score se recalcula solo
  // porque no se guarda en ningún lado. Va la jugada entera, participantes
  // incluidos, por la misma razón que el pase de lista va completo.
  updateMatchPlay: (matchId, clientPlayId, play, token) =>
    request(`/plays/matches/${matchId}/plays/${encodeURIComponent(clientPlayId)}`, {
      method: 'PUT', body: play, token,
    }),

  deleteMatchPlay: (matchId, clientPlayId, token) =>
    request(`/plays/matches/${matchId}/plays/${encodeURIComponent(clientPlayId)}`, {
      method: 'DELETE', token,
    }),

  // Roster por plantilla de Excel: descarga la plantilla ya personalizada
  // (membrete de liga + equipo + torneo/categoría/rama) y sube la plantilla
  // llena. La subida solo agrega los jugadores que no estén ya en la rama.
  downloadBranchRosterTemplate: async (branchId, teamId, token) => {
    const res = await fetch(`${BASE}/players/branches/${branchId}/teams/${teamId}/roster/template`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'No se pudo generar la plantilla');
    }
    const blob = await res.blob();
    const match = /filename="(.+?)"/.exec(res.headers.get('Content-Disposition') || '');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = match ? match[1] : 'roster.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  importBranchRoster: async (branchId, teamId, file, token) => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${BASE}/players/branches/${branchId}/teams/${teamId}/roster/import`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo importar el archivo');
    return data;
  },
  updateBranchRosterPlayer: (branchId, teamId, playerId, payload, token) =>
    request(`/players/branches/${branchId}/teams/${teamId}/roster/${playerId}`, { method: 'PATCH', body: payload, token }),

  // Organizaciones nuevas (medio, proveedor, tienda, clínica, marca)
  getOrganizationTypes: () => request('/organizations/types'),
  getCountries: () => request('/organizations/countries'),
  createOrganization: (payload, token) =>
    request('/organizations', { method: 'POST', body: payload, token }),
  // El token es opcional: una organización privada solo la ve quien la
  // administra (o un admin), y al público le contesta 404.
  getOrganization: (id, token) => request(`/organizations/${id}`, { token }),
  getPublicOrganizations: (type) => request(`/organizations${type ? `?type=${type}` : ''}`),
  updateOrganization: (id, payload, token) =>
    request(`/organizations/${id}`, { method: 'PUT', body: payload, token }),

  // Inventario de tienda (products)
  // Mismo criterio que getOrganization: el catálogo de una tienda privada
  // solo lo ve quien la administra.
  getPublicProducts: (organizationId, token) =>
    request(`/products/organization/${organizationId}`, { token }),
  getManagedProducts: (organizationId, token) =>
    request(`/products/organization/${organizationId}/manage`, { token }),
  createProduct: (organizationId, payload, token) =>
    request(`/products/organization/${organizationId}`, { method: 'POST', body: payload, token }),
  updateProduct: (id, payload, token) =>
    request(`/products/${id}`, { method: 'PUT', body: payload, token }),
  deleteProduct: (id, token) =>
    request(`/products/${id}`, { method: 'DELETE', token }),

  // Premios por acertar (README, "Premios por acertar"). El interruptor es un
  // botón del Panel Admin y vive en el backend: apagado, el partido y "Mis
  // premios" llegan vacíos y las rutas de la tienda contestan 404.
  getPrizesStatus: () => request('/prizes/status'),
  getMatchPrizes: (matchId) => request(`/prizes/match/${matchId}`),
  getMyPrizes: (token) => request('/prizes/mine', { token }),
  getStorePrizes: (organizationId, token) =>
    request(`/prizes/organization/${organizationId}`, { token }),
  getStorePrizeMatches: (organizationId, token) =>
    request(`/prizes/organization/${organizationId}/matches`, { token }),
  createStorePrize: (organizationId, payload, token) =>
    request(`/prizes/organization/${organizationId}`, { method: 'POST', body: payload, token }),
  withdrawStorePrize: (organizationId, prizeId, token) =>
    request(`/prizes/organization/${organizationId}/${prizeId}/withdraw`, { method: 'POST', token }),
  checkPrizeCode: (organizationId, code, token) =>
    request(`/prizes/organization/${organizationId}/redeem/check`, { method: 'POST', body: { code }, token }),
  redeemPrizeCode: (organizationId, code, token) =>
    request(`/prizes/organization/${organizationId}/redeem`, { method: 'POST', body: { code }, token }),

  // Compras en la vitrina (README, "Compras en la vitrina"). Se prenden con un
  // botón del Panel Admin: apagadas, lo de comprar contesta 404 y un pedido que
  // ya existe se sigue viendo con su link.
  getShopStatus: () => request('/shop/status'),
  getShopStore: (organizationId, token) => request(`/shop/stores/${organizationId}`, { token }),
  quoteCart: (organizationId, payload, token) =>
    request(`/shop/stores/${organizationId}/quote`, { method: 'POST', body: payload, token }),
  createOrder: (organizationId, payload, token) =>
    request(`/shop/stores/${organizationId}/orders`, { method: 'POST', body: payload, token }),
  // Con el `payment_id` con el que regresa Mercado Pago, el backend le pregunta
  // ese pago antes de contestar (por si su aviso tarda).
  getOrder: (orderToken, { paymentId } = {}, token) =>
    request(`/shop/orders/${encodeURIComponent(orderToken)}${paymentId ? `?payment_id=${encodeURIComponent(paymentId)}` : ''}`, { token }),
  payOrder: (orderToken, token) =>
    request(`/shop/orders/${encodeURIComponent(orderToken)}/pay`, { method: 'POST', token }),
  claimOrder: (orderToken, token) =>
    request(`/shop/orders/${encodeURIComponent(orderToken)}/claim`, { method: 'POST', token }),
  getMyOrders: (token) => request('/shop/mine', { token }),

  // El panel de una tienda, en lo que toca a vender.
  getStoreSales: (organizationId, token) => request(`/store-sales/${organizationId}`, { token }),
  saveStoreSalesSettings: (organizationId, payload, token) =>
    request(`/store-sales/${organizationId}/settings`, { method: 'PUT', body: payload, token }),
  getMercadoPagoLink: (organizationId, token) =>
    request(`/store-sales/${organizationId}/mercadopago/link`, { method: 'POST', token }),
  connectMercadoPago: (organizationId, payload, token) =>
    request(`/store-sales/${organizationId}/mercadopago/connect`, { method: 'POST', body: payload, token }),
  disconnectMercadoPago: (organizationId, token) =>
    request(`/store-sales/${organizationId}/mercadopago/disconnect`, { method: 'POST', token }),
  getStoreStandMatches: (organizationId, token) => request(`/store-sales/${organizationId}/matches`, { token }),
  addStoreStand: (organizationId, payload, token) =>
    request(`/store-sales/${organizationId}/stands`, { method: 'POST', body: payload, token }),
  withdrawStoreStand: (organizationId, standId, token) =>
    request(`/store-sales/${organizationId}/stands/${standId}/withdraw`, { method: 'POST', token }),
  getStoreOrders: (organizationId, token) => request(`/store-sales/${organizationId}/orders`, { token }),
  getStoreOrder: (organizationId, orderId, token) =>
    request(`/store-sales/${organizationId}/orders/${orderId}`, { token }),
  storeOrderAction: (organizationId, orderId, action, payload, token) =>
    request(`/store-sales/${organizationId}/orders/${orderId}/${action}`, { method: 'POST', body: payload || {}, token }),

  // Pruebas de la nueva jerarquía (Rama -> Conferencia)
  createConference: (branchId, payload, token) =>
    request(`/manage/branches/${branchId}/conferences`, { method: 'POST', body: payload, token }),
  getConferences: (branchId, token) =>
    request(`/manage/branches/${branchId}/conferences`, { token }),
  updateConference: (conferenceId, payload, token) =>
    request(`/manage/conferences/${conferenceId}`, { method: 'PUT', body: payload, token }),
  deleteConference: (conferenceId, token) =>
    request(`/manage/conferences/${conferenceId}`, { method: 'DELETE', token }),

  // Pruebas de la nueva jerarquía (Conferencia -> Grupo)
  createTestGroup: (conferenceId, payload, token) =>
    request(`/manage/conferences/${conferenceId}/groups-test`, { method: 'POST', body: payload, token }),
  getTestGroups: (conferenceId, token) =>
    request(`/manage/conferences/${conferenceId}/groups-test`, { token }),

  // Grupos colgados directo de una Rama (sin conferencia), y el listado
  // combinado (directos + los de todas sus conferencias) para la pestaña
  // "Grupos" del panel.
  createBranchGroup: (branchId, payload, token) =>
    request(`/manage/branches/${branchId}/groups`, { method: 'POST', body: payload, token }),
  getBranchGroups: (branchId, token) =>
    request(`/manage/branches/${branchId}/groups`, { token }),

  // Partidos reales de una rama (todos los campos)
  getBranchMatches: (branchId, token) =>
    request(`/manage/branches/${branchId}/matches`, { token }),

  // Todos los partidos de un torneo completo (para "Partidos del Torneo")
  getTournamentMatches: (tournamentId, token) =>
    request(`/manage/tournaments/${tournamentId}/matches`, { token }),
  publishAllDrafts: (tournamentId, token) =>
    request(`/manage/tournaments/${tournamentId}/publish-drafts`, { method: 'PATCH', token }),

  // Estado manual del partido (nuevo, aislado del PUT general)
  updateMatchStatus: (matchId, status, token) =>
    request(`/manage/matches/${matchId}/status`, { method: 'PATCH', body: { status }, token }),

  // Partidos
  createMatch: (categoryId, payload, token) =>
    request(`/manage/categories/${categoryId}/matches`, { method: 'POST', body: payload, token }),
  updateMatch: (matchId, payload, token) =>
    request(`/manage/matches/${matchId}`, { method: 'PUT', body: payload, token }),
  // Las sedes de la liga para la ventana del visor, con su mismo permiso
  // (`marcadores`): la estructura entera de la liga no la lee.
  getMatchVenues: (matchId, token) =>
    request(`/manage/matches/${matchId}/venues`, { token }),
  deleteMatch: (matchId, token) =>
    request(`/manage/matches/${matchId}`, { method: 'DELETE', token }),

  // Importación masiva desde Excel. Si se pasa branchId, los partidos entran
  // directo a esa rama (modelo nuevo); si no, quedan solo a nivel categoría.
  importMatches: async (categoryId, file, token, branchId) => {
    const formData = new FormData();
    formData.append('file', file);
    if (branchId) formData.append('branch_id', branchId);
    const res = await fetch(`${BASE}/manage/categories/${categoryId}/matches/import`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo importar el archivo');
    return data;
  },

  // Importación a nivel torneo (cada fila trae su propia Categoría/Rama;
  // todo lo que entra queda como borrador, sin publicarse).
  importTournamentMatches: async (tournamentId, file, token) => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${BASE}/manage/tournaments/${tournamentId}/matches/import`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo importar el archivo');
    return data;
  },

  // Subida de imágenes
  uploadImage: async (file, token) => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${BASE}/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo subir la imagen');
    return data;
  },

  // Playbook del equipo (README, "Playbook del equipo"). La subida va en
  // multipart como uploadImage, pero a su propia ruta: la imagen queda guardada
  // en el playbook en el mismo viaje, con su título. El título va ANTES del
  // archivo para que el backend lo tenga aunque el archivo sea grande.
  getTeamPlaybook: (teamId, token) => request(`/playbook/teams/${teamId}`, { token }),
  uploadPlaybookImage: async (teamId, file, title, token) => {
    const formData = new FormData();
    if (title) formData.append('title', title);
    formData.append('file', file);
    const res = await fetch(`${BASE}/playbook/teams/${teamId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'No se pudo subir la imagen');
      err.status = res.status;
      throw err;
    }
    return data;
  },
  // Mandar el título vacío se lo quita.
  renamePlaybookImage: (teamId, imageId, title, token) =>
    request(`/playbook/teams/${teamId}/images/${imageId}`, { method: 'PATCH', body: { title }, token }),
  deletePlaybookImage: (teamId, imageId, token) =>
    request(`/playbook/teams/${teamId}/images/${imageId}`, { method: 'DELETE', token }),

  // Equipos
  getTeams: (slug, token) => request(`/leagues/${slug}/teams`, { token }),
  createTeam: (leagueId, payload, token) =>
    request(`/manage/leagues/${leagueId}/teams`, { method: 'POST', body: payload, token }),
  // Equipo independiente: sin liga, se registra directo desde /registrar-equipo.
  createIndependentTeam: (payload, token) =>
    request('/manage/teams', { method: 'POST', body: payload, token }),
  updateTeam: (teamId, payload, token) =>
    request(`/manage/teams/${teamId}`, { method: 'PUT', body: payload, token }),
  deleteTeam: (teamId, token) =>
    request(`/manage/teams/${teamId}`, { method: 'DELETE', token }),

  // Jugadores / roster. El roster vive SIEMPRE a nivel rama, así que aquí solo
  // hay funciones con branchId; las tres que pegaban a /players/teams/:id/roster
  // y /move-to-team se borraron junto con sus endpoints (ver README).
  // Con sesión, para que la liga y el equipo vean la tarjeta de un roster
  // privado (README, "Qué se publica de un roster, y qué no", PD-37).
  getPlayerCard: (playerId, token) =>
    request(`/players/${playerId}/card`, { token }),
  getMatchStats: (matchId, token) =>
    request(`/players/matches/${matchId}/stats`, { token }),
  savePlayerMatchStats: (matchId, playerId, payload, token) =>
    request(`/players/matches/${matchId}/stats/${playerId}`, { method: 'PUT', body: payload, token }),

  // Sedes
  getVenues: (slug, token) => request(`/leagues/${slug}/venues`, { token }),
  createVenue: (leagueId, payload, token) =>
    request(`/manage/leagues/${leagueId}/venues`, { method: 'POST', body: payload, token }),
  updateVenue: (venueId, payload, token) =>
    request(`/manage/venues/${venueId}`, { method: 'PUT', body: payload, token }),
  deleteVenue: (venueId, token) =>
    request(`/manage/venues/${venueId}`, { method: 'DELETE', token }),

  // Grupos (propios de cada categoría, ej. "Conferencia 14 Grandes")
  createGroup: (categoryId, payload, token) =>
    request(`/manage/categories/${categoryId}/groups`, { method: 'POST', body: payload, token }),
  updateGroup: (groupId, payload, token) =>
    request(`/manage/groups/${groupId}`, { method: 'PUT', body: payload, token }),
  deleteGroup: (groupId, token) =>
    request(`/manage/groups/${groupId}`, { method: 'DELETE', token }),

  // Panel de administración de liga
  getManageLeague: (leagueId, token) =>
    request(`/manage/leagues/${leagueId}/manage`, { token }),

  // Patrocinadores (público — para mostrar en la barra lateral)
  getSponsors: () => request('/admin/sponsors'),

  // Admin — estadísticas
  adminGetStats: (token) => request('/admin/stats', { token }),

  // Admin — salud del cron externo (¿sigue vivo? ¿cada cuánto corre?)
  adminGetCron: (token) => request('/admin/cron', { token }),

  // Admin — el catálogo de todo lo que la app avisa, con cuántos salieron
  adminGetNotifications: (token) => request('/admin/notifications', { token }),

  // Admin — los interruptores de la plataforma (hoy, los premios por acertar):
  // su estado, quién los movió y cuándo, y el botón para prenderlos o apagarlos.
  adminGetSwitches: (token) => request('/admin/switches', { token }),
  adminSetSwitch: (key, enabled, token) =>
    request(`/admin/switches/${key}`, { method: 'PUT', body: { enabled }, token }),

  // Admin — las compras en la vitrina: el botón, la comisión y los conteos.
  adminGetShop: (token) => request('/admin/shop', { token }),
  adminSetSetting: (key, value, token) =>
    request(`/admin/settings/${key}`, { method: 'PUT', body: { value }, token }),

  // Admin — patrocinadores
  adminCreateSponsor: (payload, token) =>
    request('/admin/sponsors', { method: 'POST', body: payload, token }),
  adminUpdateSponsor: (id, payload, token) =>
    request(`/admin/sponsors/${id}`, { method: 'PUT', body: payload, token }),
  adminDeleteSponsor: (id, token) =>
    request(`/admin/sponsors/${id}`, { method: 'DELETE', token }),

  // Admin — ligas
  adminGetLeagues: (token) => request('/admin/leagues', { token }),
  adminPublishLeague: (id, token) =>
    request(`/admin/leagues/${id}/publish`, { method: 'PUT', token }),
  adminUnpublishLeague: (id, token) =>
    request(`/admin/leagues/${id}/unpublish`, { method: 'PUT', token }),
  // Rechaza la solicitud de publicación: apaga publish_requested y le manda al
  // dueño el motivo a su bandeja. El motivo es obligatorio del lado del backend.
  adminDeclineLeaguePublish: (id, reason, token) =>
    request(`/admin/leagues/${id}/decline-publish`, { method: 'PUT', body: { reason }, token }),
  adminVerifyLeague: (id, token) =>
    request(`/admin/leagues/${id}/verify`, { method: 'PUT', token }),
  adminUnverifyLeague: (id, token) =>
    request(`/admin/leagues/${id}/unverify`, { method: 'PUT', token }),
  adminDeleteLeague: (id, token) =>
    request(`/admin/leagues/${id}`, { method: 'DELETE', token }),
  adminGetOrganizations: (token) =>
    request('/admin/organizations', { token }),
  // Publicar y verificar son dos botones, como en las ligas. Publicar solo
  // aplica a medio/tienda/clínica/marca: con una liga o un equipo, 400.
  adminPublishOrganization: (id, token) =>
    request(`/admin/organizations/${id}/publish`, { method: 'PUT', token }),
  adminUnpublishOrganization: (id, token) =>
    request(`/admin/organizations/${id}/unpublish`, { method: 'PUT', token }),
  adminVerifyOrganization: (id, token) =>
    request(`/admin/organizations/${id}/verify`, { method: 'PUT', token }),
  adminUnverifyOrganization: (id, token) =>
    request(`/admin/organizations/${id}/unverify`, { method: 'PUT', token }),
  adminUpdateOrganizationPlan: (id, payload, token) =>
    request(`/admin/organizations/${id}/plan`, { method: 'PUT', body: payload, token }),

  // Medios transmitiendo partidos (autoasignación)
  getMatchBroadcasts: (matchId) =>
    request(`/broadcasts/match/${matchId}`),
  getOrganizationBroadcasts: (organizationId, token) =>
    request(`/broadcasts/organization/${organizationId}`, { token }),
  // Lo que se juega en las ligas públicas, con la transmisión de este medio si ya
  // está en el partido: la sección Partidos de su panel.
  getMediaUpcomingMatches: (organizationId, token) =>
    request(`/broadcasts/organization/${organizationId}/upcoming`, { token }),
  createBroadcast: (payload, token) =>
    request('/broadcasts', { method: 'POST', body: payload, token }),
  deleteBroadcast: (id, token) =>
    request(`/broadcasts/${id}`, { method: 'DELETE', token }),

  // Admin — usuarios
  adminGetUsers: (token) => request('/admin/users', { token }),
  adminDeleteUser: (id, token) =>
    request(`/admin/users/${id}`, { method: 'DELETE', token }),
  // Agregar a una cuenta que ya existe a una organización, sin link (README, "Sin
  // link: el Panel Admin agrega a una cuenta que ya existe"). La lista trae, de
  // cada organización, los roles que ahí se dan y si agregar es su entrega.
  adminGetUserOrganizations: (userId, token) =>
    request(`/admin/users/${userId}/organizations`, { token }),
  adminAddOrganizationMember: (organizationId, userId, role, token) =>
    request(`/admin/organizations/${organizationId}/members`, { method: 'POST', body: { user_id: userId, role }, token }),

  // Invitaciones (entregar el perfil de un equipo a su representante). Es la
  // única que cancela la anterior al generar otra, así que el modal primero
  // PREGUNTA por la vigente (`getTeamInvite`) y solo genera si se le pide.
  getTeamInvite: (teamId, token) =>
    request(`/invites/teams/${teamId}`, { token }),
  createTeamInvite: (teamId, token) =>
    request(`/invites/teams/${teamId}`, { method: 'POST', token }),
  removeTeamOwner: (teamId, token) =>
    request(`/invites/teams/${teamId}/owner`, { method: 'DELETE', token }),
  getInvite: (inviteToken) => request(`/invites/${inviteToken}`),
  claimInvite: (inviteToken, token) =>
    request(`/invites/${inviteToken}/claim`, { method: 'POST', token }),

  // Invitaciones con rol. `role` decide con qué acceso entra quien reclame el
  // link, y se valida contra el TIPO de organización en el backend. Sin él, el
  // backend entrega 'admin' — que es lo que esta ruta hacía antes de que los
  // roles existieran.
  // `note` es para quién es el link ("Yayo", "Coach de línea"): opcional, y
  // solo la ve la organización en su lista de pendientes.
  createOrgAdminInvite: (organizationId, role, token, note) =>
    request(`/invites/organizations/${organizationId}/admins`, { method: 'POST', body: { role, note }, token }),
  // Los links con rol vivos de una organización. Pueden ser muchos a la vez;
  // el de dueño llega sin `token` a quien no puede invitar dueños.
  getOrganizationInvites: (organizationId, token) =>
    request(`/invites/organizations/${organizationId}`, { token }),
  cancelOrganizationInvite: (organizationId, inviteId, token) =>
    request(`/invites/organizations/${organizationId}/${inviteId}`, { method: 'DELETE', token }),
  // Los roles que se pueden repartir en ESTA organización, ya con su etiqueta
  // y ya sabiendo cuáles puede repartir quien pregunta (`grantable`). No se
  // arma en el frontend a propósito: los roles válidos y sus nombres dependen
  // del tipo de organización, y esa tabla vive en el backend (regla 6).
  getOrganizationRoles: (organizationId, token) =>
    request(`/organizations/${organizationId}/roles`, { token }),
  getOrganizationMembers: (organizationId, token) =>
    request(`/organizations/${organizationId}/members`, { token }),
  // Sirve para quitar a alguien más y para retirarse uno mismo: es el mismo
  // endpoint, la diferencia la hace el userId que se le pase.
  removeOrganizationMember: (organizationId, userId, token) =>
    request(`/organizations/${organizationId}/members/${userId}`, { method: 'DELETE', token }),
  transferOrganizationOwner: (organizationId, userId, token) =>
    request(`/organizations/${organizationId}/transfer-owner`, { method: 'POST', body: { userId }, token }),
  // Cambiar el rol de alguien que ya está adentro. Antes se hacía mandándole
  // otra invitación; desde que un link es solo para quien todavía no está,
  // es esto.
  updateOrganizationMemberRole: (organizationId, userId, role, token) =>
    request(`/organizations/${organizationId}/members/${userId}`, { method: 'PATCH', body: { role }, token }),

  // "Mis notificaciones": una bandeja por persona, con lo de sus organizaciones
  // y lo que sigue (README, "Notificaciones: la bandeja y el push").
  getMyNotifications: (token) => request('/notifications/mine', { token }),
  getMyUnreadCount: (token) => request('/notifications/mine/unread', { token }),
  markMyNotificationsSeen: (token) => request('/notifications/mine/seen', { method: 'POST', token }),

  // Seguir un partido, un equipo o una liga. Las tres rutas conservan su
  // contrato de cuando eran "suscribirse a avisos".
  getPushStatus: () => request('/notifications/push-status'),
  getVapidPublicKey: () => request('/notifications/vapid-public-key'),
  checkFollow: (target, endpoint, token) =>
    request('/notifications/check', { method: 'POST', body: { endpoint: endpoint || null, ...target }, token }),
  saveFollow: (target, subscription, preferences, token) =>
    request('/notifications/subscribe', { method: 'POST', body: { subscription, preferences, ...target }, token }),
  removeFollow: (target, subscription, token) =>
    request('/notifications/unsubscribe', { method: 'POST', body: { subscription, ...target }, token }),
  unfollowMatch: (matchId, token) =>
    request('/notifications/unfollow-match', { method: 'POST', body: { match_id: matchId }, token }),

  // Cobranza / estado de cuenta (liga → equipos)
  getBillingOverview: (leagueId, token) =>
    request(`/billing/leagues/${leagueId}/overview`, { token }),
  getBillingMatchCounts: (leagueId, { tournamentId, weekLabel } = {}, token) => {
    const qs = new URLSearchParams();
    if (tournamentId) qs.set('tournament_id', tournamentId);
    if (weekLabel) qs.set('week_label', weekLabel);
    const suffix = qs.toString() ? `?${qs}` : '';
    return request(`/billing/leagues/${leagueId}/match-counts${suffix}`, { token });
  },
  getTeamLedger: (leagueId, teamId, token) =>
    request(`/billing/leagues/${leagueId}/teams/${teamId}/entries`, { token }),
  createCharges: (leagueId, payload, token) =>
    request(`/billing/leagues/${leagueId}/charges`, { method: 'POST', body: payload, token }),
  repeatCharges: (leagueId, payload, token) =>
    request(`/billing/leagues/${leagueId}/charges/repeat`, { method: 'POST', body: payload, token }),
  recordPayment: (leagueId, teamId, payload, token) =>
    request(`/billing/leagues/${leagueId}/teams/${teamId}/payments`, { method: 'POST', body: payload, token }),
  voidLedgerEntry: (entryId, reason, token) =>
    request(`/billing/entries/${entryId}/void`, { method: 'POST', body: { reason }, token }),
  updateBillingSettings: (leagueId, payload, token) =>
    request(`/billing/leagues/${leagueId}/settings`, { method: 'PATCH', body: payload, token }),
  // Las ligas con las que el equipo tiene cuenta, cada una con su saldo. Un
  // equipo puede jugar en varias (README, "Un equipo puede deberle a varias
  // ligas"), así que las tres de abajo llevan `leagueId` — opcional, porque
  // con una sola liga el backend la resuelve solo.
  getTeamBillingLeagues: (teamId, token) =>
    request(`/billing/teams/${teamId}/leagues`, { token }),
  getTeamStatement: (teamId, token, leagueId) =>
    request(`/billing/teams/${teamId}/statement${leagueId ? `?league_id=${leagueId}` : ''}`, { token }),
  // El equipo le reporta a su liga un pago que ya hizo; nace pendiente y la
  // liga lo confirma. Espejo de lo que el papá hace con su club.
  reportTeamPayment: (teamId, payload, token, leagueId) =>
    request(`/billing/teams/${teamId}/report-payment`, {
      method: 'POST', body: leagueId ? { ...payload, league_id: leagueId } : payload, token,
    }),
  confirmTeamPayment: (entryId, token) =>
    request(`/billing/entries/${entryId}/confirm`, { method: 'POST', token }),
  withdrawTeamPayment: (teamId, token, leagueId) =>
    request(`/billing/teams/${teamId}/withdraw-payment`, {
      method: 'POST', body: leagueId ? { league_id: leagueId } : {}, token,
    }),

  getTeamBranches: (teamId, token) => request(`/players/teams/${teamId}/branches`, { token }),

  // Cuotas del club (equipo → jugadores). Los dos últimos NO llevan token: el
  // papá abre su estado de cuenta sin cuenta, el share_token es la credencial.
  getPlayerBillingOverview: (teamId, token) =>
    request(`/player-billing/teams/${teamId}/overview`, { token }),
  // El padrón a secas, sin saldos ni KPIs: lo que usa la pestaña Jugadores.
  getClubMembers: (teamId, token) =>
    request(`/player-billing/teams/${teamId}/members`, { token }),
  getMemberLedger: (teamId, memberId, token) =>
    request(`/player-billing/teams/${teamId}/members/${memberId}/entries`, { token }),
  createPlayerCharges: (teamId, payload, token) =>
    request(`/player-billing/teams/${teamId}/charges`, { method: 'POST', body: payload, token }),
  recordMemberPayment: (teamId, memberId, payload, token) =>
    request(`/player-billing/teams/${teamId}/members/${memberId}/payments`, { method: 'POST', body: payload, token }),
  confirmPlayerPayment: (entryId, token) =>
    request(`/player-billing/entries/${entryId}/confirm`, { method: 'POST', token }),
  voidPlayerLedgerEntry: (entryId, reason, token) =>
    request(`/player-billing/entries/${entryId}/void`, { method: 'POST', body: { reason }, token }),
  // Padrón del club: independiente de los rosters de torneo. Un equipo sin
  // liga da de alta aquí a su gente y ya puede cobrarle.
  addTeamMember: (teamId, payload, token) =>
    request(`/player-billing/teams/${teamId}/members`, { method: 'POST', body: payload, token }),
  removeTeamMember: (teamId, memberId, token) =>
    request(`/player-billing/teams/${teamId}/members/${memberId}`, { method: 'DELETE', token }),
  importRosterToMembers: (teamId, payload, token) =>
    request(`/player-billing/teams/${teamId}/members/import-roster`, { method: 'POST', body: payload, token }),
  // Edita persona y ficha de cobranza en una sola llamada. Mismo recurso que
  // el DELETE de arriba: lo que los separa es el método.
  updateTeamMember: (teamId, memberId, payload, token) =>
    request(`/player-billing/teams/${teamId}/members/${memberId}`, { method: 'PATCH', body: payload, token }),
  // Marca "ya le recordé" y nada más. Va aparte de updateTeamMember por el
  // `keepalive`: quien la llama acaba de abrir WhatsApp en otra pestaña, y
  // esta petición tiene que sobrevivir a ese cambio (ver TeamFinancesSection).
  markMemberReminded: (teamId, memberId, token) =>
    request(`/player-billing/teams/${teamId}/members/${memberId}`,
      { method: 'PATCH', body: { mark_reminded: true }, token, keepalive: true }),
  rotateMemberShareToken: (teamId, memberId, token) =>
    request(`/player-billing/teams/${teamId}/members/${memberId}/rotate-token`, { method: 'POST', token }),
  updatePlayerBillingSettings: (teamId, payload, token) =>
    request(`/player-billing/teams/${teamId}/settings`, { method: 'PATCH', body: payload, token }),
  getPublicPlayerStatement: (shareToken) =>
    request(`/player-billing/statement/${shareToken}`),
  reportPlayerPayment: (shareToken, payload) =>
    request(`/player-billing/statement/${shareToken}/report-payment`, { method: 'POST', body: payload }),
  withdrawPlayerPayment: (shareToken) =>
    request(`/player-billing/statement/${shareToken}/withdraw-payment`, { method: 'POST' }),

  // Subida del comprobante por el papá — sin sesión, el share_token de la URL
  // hace de credencial. No puede usar uploadImage(): ese manda Authorization.
  uploadPaymentProof: async (shareToken, file) => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${BASE}/player-billing/statement/${shareToken}/upload-proof`, {
      method: 'POST',
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo subir el comprobante');
    return data;
  },
};
