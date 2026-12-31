import './instrument.js';

import dotenv from 'dotenv';
dotenv.config();

import * as Sentry from '@sentry/node';
import express from 'express';
import cors from 'cors';
import { initSchema } from './config/db.js';
import { avisarCaida, avisarFallas } from './config/avisoDeArranque.js';
import authRoutes          from './routes/auth.js';
import leagueRoutes        from './routes/leagues.js';
import manageRoutes        from './routes/manage.js';
import uploadRoutes        from './routes/upload.js';
import adminRoutes         from './routes/admin.js';
import notificationRoutes  from './routes/notifications.js';
import inviteRoutes        from './routes/invites.js';
import leagueInviteRoutes  from './routes/leagueInvites.js';
import trackRoutes         from './routes/track.js';
import predictionRoutes    from './routes/predictions.js';
import boardRoutes         from './routes/board.js';
import poolRoutes          from './routes/pools.js';
import playerRoutes        from './routes/players.js';
import playRoutes          from './routes/plays.js';
import organizationRoutes  from './routes/organizations.js';
import broadcastRoutes     from './routes/broadcasts.js';
import productRoutes       from './routes/products.js';
import botRoutes           from './routes/bot.js';
import billingRoutes       from './routes/billing.js';
import playerBillingRoutes from './routes/playerBilling.js';
import playbookRoutes      from './routes/playbook.js';
import prizeRoutes         from './routes/prizes.js';
import shopRoutes          from './routes/shop.js';
import storeSalesRoutes    from './routes/storeSales.js';

// Orígenes permitidos para llamar a la API desde el navegador. Se definen en
// la variable de entorno ALLOWED_ORIGINS (separados por coma), por ejemplo:
//   ALLOWED_ORIGINS=https://tu-dominio.vercel.app,https://www.tu-dominio.mx
// En desarrollo local siempre se permiten los puertos típicos de Vite, aunque
// no estén en la variable de entorno, para no estorbar el flujo de `npm run dev`.
// 5173 es `npm run dev`; 4173 es `vite preview`, que sirve la compilación REAL y
// es la única forma de probar en local lo que el service worker hará en
// producción. Faltaba, y el síntoma no se parecía a la causa: los GET pasaban
// (el navegador no manda `Origin` en una petición del mismo origen) y el PUT del
// pase de lista devolvía 500. Son direcciones de localhost: no abren nada en
// producción.
const devOrigins = [
  'http://localhost:5173', 'http://127.0.0.1:5173',
  'http://localhost:4173', 'http://127.0.0.1:4173',
];
const configuredOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const allowedOrigins = [...devOrigins, ...configuredOrigins];

if (configuredOrigins.length === 0 && process.env.NODE_ENV === 'production') {
  // No tronamos el servidor por esto (a diferencia de DATABASE_URL/JWT_SECRET),
  // porque solo afecta qué webs pueden leer las respuestas del navegador, no
  // la seguridad de los datos en sí — pero sí avisamos fuerte en los logs.
  console.warn(
    'ADVERTENCIA: ALLOWED_ORIGINS no está definida en producción. ' +
    'Solo se permitirán peticiones desde localhost. Define ALLOWED_ORIGINS ' +
    'con tu dominio real (ej. https://tu-app.vercel.app) en las variables de entorno.'
  );
}

const app = express();

// Render (y la mayoría de las plataformas de hosting) ponen tu app detrás de
// un proxy. Sin esta línea, Express vería la IP del proxy de Render como si
// fuera la de TODOS los visitantes, y el limitador de intentos de login
// (authLimiter) terminaría bloqueando a todo mundo por igual en vez de a
// cada IP real por separado. El valor 1 significa "confía en un solo salto
// de proxy", que es el caso típico de Render/Vercel.
app.set('trust proxy', 1);

app.use(cors({
  origin(origin, callback) {
    // Sin header "Origin" = petición servidor-a-servidor, curl, el cronjob, etc.
    // (no viene de un navegador, así que CORS no aplica). Se deja pasar.
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error(`Origen no permitido por CORS: ${origin}`));
  },
}));
app.use(express.json());

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api/auth',          authRoutes);
app.use('/api/leagues',       leagueRoutes);
app.use('/api/manage',        manageRoutes);
app.use('/api/upload',        uploadRoutes);
app.use('/api/admin',         adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/invites',       inviteRoutes);
// Una liga invita a un equipo que ya existe (README, "Un equipo vive en varias
// ligas"). Los links para una persona son los de arriba.
app.use('/api/league-invites', leagueInviteRoutes);
app.use('/api/track',         trackRoutes);
app.use('/api/predictions',   predictionRoutes);
app.use('/api/board',         boardRoutes);
app.use('/api/pools',         poolRoutes);
app.use('/api/players',       playerRoutes);
// Las estadísticas por jugada cuelgan del partido, igual que el roster público
// y el pase de lista: `/api/plays/matches/:matchId/…`.
app.use('/api/plays',         playRoutes);
app.use('/api/organizations', organizationRoutes);
app.use('/api/broadcasts',    broadcastRoutes);
app.use('/api/products',      productRoutes);
app.use('/api/bot',           botRoutes);
app.use('/api/billing',       billingRoutes);
app.use('/api/player-billing', playerBillingRoutes);
// El playbook cuelga del equipo, como el padrón: `/api/playbook/teams/:teamId/…`.
app.use('/api/playbook',      playbookRoutes);
app.use('/api/prizes',        prizeRoutes);
// Las compras en la vitrina (README, "Compras en la vitrina"): lo público y del
// comprador, con el aviso de Mercado Pago, y el panel de la tienda.
app.use('/api/shop',          shopRoutes);
app.use('/api/store-sales',   storeSalesRoutes);

// Debe ir después de todas las rutas y antes de nuestro manejador de
// errores propio: reporta el error a Sentry y lo deja pasar (next(err))
// para que la respuesta al cliente siga siendo la misma de siempre.
Sentry.setupExpressErrorHandler(app);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Error interno del servidor' });
});

const PORT = process.env.PORT || 4000;

initSchema()
  .then((arranque) => {
    app.listen(PORT, () => console.log(`API corriendo en http://localhost:${PORT}`));
    avisarFallas(arranque);
  })
  .catch(async (err) => {
    // Antes de escribir `err` en el log: Sentry adjunta lo último que salió por
    // consola, y el error de `pg` puede traer datos de una fila.
    await avisarCaida(err);
    console.error('Error inicializando la base de datos:', err);
    process.exit(1);
  });