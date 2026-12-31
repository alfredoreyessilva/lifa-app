// Manda a Sentry una falla del arranque de MENTIRA, para comprobar que el correo
// llega (README, "Cuando falla un paso del arranque"). Usa el mismo camino que el
// servidor. No toca la base de datos.
//
//   node scripts/probar-aviso-de-arranque.mjs             enseña qué mandaría
//   node scripts/probar-aviso-de-arranque.mjs --confirm   lo manda
//
// Cada corrida lleva la hora en el texto: así Sentry abre una ficha nueva y
// vuelve a escribir. Con el mismo texto, la segunda prueba no mandaría correo.
import { avisoDeFallas } from '../src/utils/fallasDeArranque.js';

const hora = new Date().toLocaleString('es-MX', {
  timeZone: 'America/Mexico_City', dateStyle: 'short', timeStyle: 'medium',
});
const arranque = {
  guardado: true,
  fallas: [{ paso: `PRUEBA del ${hora}`, motivo: 'no falló nada: es para ver si llega el correo' }],
};

console.log(`Aviso: ${avisoDeFallas(arranque).mensaje}`);

if (!process.argv.includes('--confirm')) {
  console.log('Simulación: no se mandó nada. Con --confirm se manda a Sentry.');
} else {
  // Se hace pasar por Render, que es desde donde sale el aviso de verdad. Va
  // antes de importar instrument.js, que lee el entorno al cargarse.
  process.env.RENDER = 'true';
  process.env.NODE_ENV = 'production';
  await import('../src/instrument.js');
  if (!process.env.SENTRY_DSN) {
    console.error('Falta SENTRY_DSN en backend/.env: no hay a dónde mandarlo.');
    process.exit(1);
  }
  // La respuesta de Sentry, no solo que haya salido: con una llave vencida
  // también sale, y nadie lo recibe.
  const Sentry = await import('@sentry/node');
  let codigo = null;
  Sentry.getClient().on('afterSendEvent', (_evento, respuesta) => { codigo = respuesta?.statusCode ?? null; });

  const { avisarFallasYEsperar } = await import('../src/config/avisoDeArranque.js');
  await avisarFallasYEsperar(arranque);
  const aceptado = codigo === 200;
  console.log(aceptado
    ? 'Sentry lo aceptó. El correo lo manda Sentry: puede tardar unos minutos.'
    : `Sentry NO lo aceptó (${codigo ? `contestó ${codigo}` : 'no contestó a tiempo'}).`);
  process.exit(aceptado ? 0 : 1);
}
