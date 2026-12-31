// El esquema COMPLETO, en el orden en que se fue creando. Cada archivo recibe `run`, y
// cada `run()` es un paso del arranque (initSchema(), en ../db.js). `run()` no corre nada
// todavía: junta los pasos, que viajan todos en un mensaje. Un paso no puede leer de la
// base para decidir el siguiente; esa decisión va dentro de su SQL.
//
// El orden es la historia, no un índice por tema: una tabla nace en un archivo y sus
// columnas nuevas pueden estar en otro más adelante. Para ver todo lo de una tabla,
// buscar su nombre en esta carpeta.
//
// Una migración ya aplicada no se edita ni se cambia de lugar (regla 8 de CLAUDE.md).
// La nueva va AL FINAL del último archivo, o en uno nuevo con el número que sigue,
// que se agrega al final de esta lista. Un archivo que no esté aquí no se corre, y lo
// cuida tests/unit/esquema.test.mjs.
import base from './01-base.js';
import matchesAndLeagues from './02-matches-and-leagues.js';
import organizationsAndPlayers from './03-organizations-and-players.js';
import accountsAndNotices from './04-accounts-and-notices.js';
import billing from './05-billing.js';
import competition from './06-competition.js';
import botCronAndRoles from './07-bot-cron-and-roles.js';
import attendanceAndPlays from './08-attendance-and-plays.js';
import eventsAndProfiles from './09-events-and-profiles.js';
import prizesAndStoreSales from './10-prizes-and-store-sales.js';
import messagesAndLeagueInvites from './11-messages-and-league-invites.js';

export default [
  base,
  matchesAndLeagues,
  organizationsAndPlayers,
  accountsAndNotices,
  billing,
  competition,
  botCronAndRoles,
  attendanceAndPlays,
  eventsAndProfiles,
  prizesAndStoreSales,
  messagesAndLeagueInvites,
];
