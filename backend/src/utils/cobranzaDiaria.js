import { runBillingReminders, runPlayerBillingReminders } from './billingReminders.js';
import { runMonthlyChargeGeneration } from './monthlyCharges.js';
import { podarBitacora } from './cronSchedule.js';

// El bloque DIARIO de POST /api/notifications/trigger (routes/notifications.js):
// las tres fases de dinero y la poda de la bitácora. Vive aparte del handler
// para que las pruebas y la verificación contra la base corran este código y no
// una copia.
//
// Las tres fases van en este orden a propósito: la mensualidad va DESPUÉS de
// los recordatorios porque un cargo que nace hoy vence dentro de cinco días,
// así que alcanza el aviso de "por vencer" de mañana sin necesidad de
// adelantarlo, y los recordatorios siguen siendo lo último que ve una corrida
// sobre datos estables.
//
// Las tres son idempotentes por su cuenta (banderas por fila las dos primeras,
// índice único la tercera): si alguna corriera de más, no pasaría nada malo.
// Por eso también se puede seguir llamando la mensualidad desde el panel (la
// vía perezosa) sin coordinarse con esto, y por eso reintentar un día que no
// terminó solo completa lo que faltó.
//
// Cada una captura su error para no tumbar a las otras, y lo DEVUELVE: el
// resultado lleva un `*_error` por fase.
export async function cobranzaDiaria(db) {
  const liga        = await runBillingReminders(db);
  const jugadores   = await runPlayerBillingReminders(db);
  const mensualidad = await runMonthlyChargeGeneration(db);
  // La bitácora se poda aquí y no en cada llamada: es mantenimiento, y este
  // bloque ya tiene la garantía de correr una sola vez al día.
  const podadas = await podarBitacora(db);
  return {
    billing_reminders:              { dueSoon: liga.dueSoon, overdue: liga.overdue },
    billing_reminders_error:        liga.error,
    player_billing_reminders:       { dueSoon: jugadores.dueSoon, overdue: jugadores.overdue },
    player_billing_reminders_error: jugadores.error,
    monthly_charges_created:        mensualidad.created,
    monthly_charges_error:          mensualidad.error,
    bitacora_podada:                podadas,
  };
}

// Las claves de error del resultado. cron.yml exige que las tres vengan en
// `null` en la raíz de la respuesta del cron.
export const ERRORES_DE_COBRANZA = [
  'billing_reminders_error',
  'player_billing_reminders_error',
  'monthly_charges_error',
];

// Si alguna fase falló, el día no terminó: `runOncePerDay` lo deja abierto para
// que la siguiente llamada lo reintente (PD-33). Hasta el 2026-12-06 un error
// capturado cerraba el día igual y esos recordatorios se perdían.
export function cobranzaTerminada(resultado) {
  return ERRORES_DE_COBRANZA.every((clave) => !resultado?.[clave]);
}
