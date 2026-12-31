// Manda a Sentry lo que falló al arrancar, y Sentry lo convierte en correo
// (README, "Cuando falla un paso del arranque"). Qué se dice y cuándo se decide
// en utils/fallasDeArranque.js.
//
// Nada de aquí puede lanzar: un aviso que falla no debe tumbar un servidor que
// ya estaba sirviendo.
import * as Sentry from '@sentry/node';
import { avisoDeCaida, avisoDeFallas, seAvisa } from '../utils/fallasDeArranque.js';

const ESPERA_AL_SALIR_MS = 3000;

// Recibe CÓMO armar el aviso y no el aviso ya armado, para que también eso
// quede dentro del try.
function mandar(armar) {
  if (!seAvisa(process.env)) return false;
  try {
    const aviso = armar();
    if (!aviso) return false;

    // Un Error nuevo y no el de `pg`: aquel trae `detail`, con datos de la fila.
    const error = new Error(aviso.mensaje);
    error.name = 'FallaDeArranque';
    Sentry.captureException(error, {
      level: aviso.nivel,
      fingerprint: aviso.huella,
      extra: { pasos: aviso.pasos },
    });
    return true;
  } catch (e) {
    console.error('[arranque] No se pudo avisar a Sentry:', e.message);
    return false;
  }
}

async function esperarEnvio() {
  return Sentry.flush(ESPERA_AL_SALIR_MS).catch(() => false);
}

// `arranque` es lo que devuelve initSchema().
export function avisarFallas(arranque) {
  return mandar(() => avisoDeFallas(arranque));
}

// Se espera el envío porque quien llama está a punto de apagar el proceso.
export async function avisarCaida(err) {
  return mandar(() => avisoDeCaida(err)) && esperarEnvio();
}

// Para scripts/probar-aviso-de-arranque.mjs: el mismo camino, esperando el envío.
export async function avisarFallasYEsperar(arranque) {
  return avisarFallas(arranque) && esperarEnvio();
}
