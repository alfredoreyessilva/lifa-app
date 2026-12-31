// Lo que una liga y un equipo administran de lo suyo: `/api/manage/…`. Aquí solo se
// juntan las rutas; viven por tema en routes/manage/ (PD-28, 2026-12-31):
//
//   structure.js     categorías, ramas, conferencias y grupos; quién juega en cada rama
//   matches.js       los partidos, uno por uno, y a quién se le avisa
//   matchImport.js   los partidos que entran por Excel
//   teams.js         la ficha de un equipo
//   venues.js        las sedes
//   competition.js   fases, clasificación, tabla, modo ONEFA y títulos
//   shared.js        lo que usan varios de ellos
//
// El orden en que se montan no importa: ninguna ruta coincide con otra. Lo cuida
// tests/unit/rutasDeManage.test.mjs, porque al estar en archivos distintos ya no se
// ve de un vistazo.
//
// Qué equipo es cada nombre de un partido lo decide utils/enlaceDeEquipos.js,
// una sola consulta para los siete momentos en que se enlaza (README, "Un
// partido y sus equipos"): la usan crear, editar, los dos Excel,
// "Publicar todos", crear un equipo en la liga e inscribirlo en una rama.
// El organizador solo escribe el nombre; enlazarlo no le pide nada más.
import express from 'express';
import structureRoutes from './manage/structure.js';
import matchRoutes from './manage/matches.js';
import matchImportRoutes from './manage/matchImport.js';
import teamRoutes from './manage/teams.js';
import venueRoutes from './manage/venues.js';
import competitionRoutes from './manage/competition.js';

const router = express.Router();

router.use(structureRoutes);
router.use(matchRoutes);
router.use(matchImportRoutes);
router.use(teamRoutes);
router.use(venueRoutes);
router.use(competitionRoutes);

export default router;
