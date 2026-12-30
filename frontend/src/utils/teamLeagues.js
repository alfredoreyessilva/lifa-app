// "A, B y C", con "e" donde toca.
const enLista = (nombres) => new Intl.ListFormat('es-MX').format(nombres);

// En qué ligas juega un equipo, como lo dice su propio panel (README, "Un equipo
// vive en varias ligas"). Las manda `/auth/me` en `leagues`.
//
// Hasta el 2026-12-29 esto se preguntaba con `team.league_id`, que es la liga que
// lo creó: solo admite una, y sigue diciendo lo mismo aunque ya no juegue ahí.
//
// El frontend y el backend no se despliegan a la vez, y durante esos minutos
// `leagues` no viene. `undefined` es "no vino", y entonces se responde con la de
// siempre; una lista vacía es "vino, y no juega en ninguna" (igual que
// `my_permissions` en permisos.js).
export function leaguesOf(team) {
  if (!team) return [];
  if (Array.isArray(team.leagues)) return team.leagues;
  return team.league_id
    ? [{ id: team.league_id, name: team.league_name ?? null, slug: team.league_slug ?? null }]
    : [];
}

// Independiente es no jugar en ninguna liga.
export const isIndependent = (team) => leaguesOf(team).length === 0;

// ¿Salir en el home lo decide el equipo? Mientras no juegue en una liga
// publicada: por ella sale sin hacer nada (`equipoEnElHomeSql`, en el backend).
// Que juegue en una sin publicar no le quita la decisión.
//
// `is_public` tampoco viene mientras el backend nuevo no sube, y entonces la
// decisión es solo del que no juega en ninguna, como antes.
export const choosesHome = (team) => leaguesOf(team).every((l) => l.is_public === false);

// "ONEFA" · "LFA y ONEFA" · "Equipo independiente". Vacío si juega en una liga y
// no vino su nombre: no se le puede decir independiente.
export function leaguesLabel(team) {
  if (isIndependent(team)) return 'Equipo independiente';
  return enLista(leaguesOf(team).map((l) => l.name).filter(Boolean));
}

// ¿Tiene cuenta con alguna liga? No es lo mismo que jugar en una: si lo sacaron
// y quedó debiendo, su cuenta sigue abierta y la tiene que poder ver.
export const hasLeagueAccount = (team) => team?.has_league_account ?? !isIndependent(team);

// La cifra "Con tu liga" del Resumen, con las ligas de `GET /billing/teams/:id/leagues`.
// Si le debe a alguna, es lo que debe, sin restarle lo que otra le tenga a favor:
// un saldo no paga el otro. `null` si no tiene cuenta con ninguna.
export function leagueAccountSummary(leagues) {
  const cuentas = leagues ?? [];
  if (cuentas.length === 0) return null;
  const saldo = (l) => Number(l.balance || 0);
  const debe = cuentas.filter((l) => saldo(l) < 0);
  const cuenta = debe.length > 0 ? debe : cuentas.filter((l) => saldo(l) > 0);
  return {
    label: cuentas.length === 1 ? 'Con tu liga' : 'Con tus ligas',
    balance: Math.round(cuenta.reduce((sum, l) => sum + saldo(l), 0) * 100) / 100,
    // Con cuáles, y solo si hay de dónde elegir.
    with: cuentas.length > 1 ? enLista(cuenta.map((l) => l.name)) : '',
  };
}
