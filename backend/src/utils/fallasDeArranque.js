// Qué se dice cuando falla un paso del arranque (README, "Cuando falla un paso
// del arranque"). Solo la decisión y el texto: no toca la base ni Sentry, para
// que el CI lo pueda probar. Lo manda config/avisoDeArranque.js.
//
// Un "paso" es cada llamada a run() dentro de initSchema(). Hasta el 2026-12-31
// el error de un paso se tiraba sin dejar rastro, y así estuvo días muerto el
// relleno de `league_teams`.
import { createHash } from 'node:crypto';

// Lo que contesta Postgres a todo lo que venga después de que la transacción se
// echó a perder. No es otra falla: es el eco de la primera.
const TRANSACCION_ABORTADA = '25P02';

const LARGO_DEL_PASO = 140;
const PASOS_EN_EL_AVISO = 20;

// El paso en un renglón: sin comentarios, sin saltos y recortado.
export function describirPaso(sql) {
  const texto = String(sql).replace(/--[^\n]*/g, ' ').replace(/\s+/g, ' ').trim();
  return texto.length > LARGO_DEL_PASO ? `${texto.slice(0, LARGO_DEL_PASO - 1)}…` : texto;
}

// Por qué falló, SIN datos de nadie: esto sale hacia un servicio de fuera.
//   · `err.detail` nunca se usa: en un índice único trae el valor repetido, y
//     en el del padrón ese valor es el CURP de un menor.
//   · La clase 22 ("dato inválido") cita el dato en el propio mensaje.
export function motivoDe(err) {
  const codigo = err?.code ?? 'sin código';
  if (/^22/.test(codigo)) return `[${codigo}] un dato no tiene el formato que el paso espera`;
  return `[${codigo}] ${err?.message ?? 'sin mensaje'}`;
}

// La falla que se anota, o null si no hay nada que anotar. `seEspera` es el
// código con el que ese paso falla siempre y no importa; con cualquier otro
// código, el mismo paso sí se avisa.
export function anotarFalla(sql, err, seEspera) {
  if (seEspera && err?.code === seEspera) return null;
  if (err?.code === TRANSACCION_ABORTADA) return null;
  return { paso: describirPaso(sql), motivo: motivoDe(err) };
}

// Sentry junta en una sola ficha los avisos con la misma huella, y escribe un
// correo por ficha nueva. Render arranca varias veces al día: con la huella
// hecha de QUÉ falló, la misma falla avisa una vez y una distinta vuelve a avisar.
function huellaDe(tipo, partes) {
  return ['arranque', tipo, createHash('sha256').update(partes.join('\n')).digest('hex').slice(0, 16)];
}

// El arranque terminó. `guardado` es false cuando Postgres contestó ROLLBACK al
// COMMIT, que no lanza error: ahí no se guardó nada. initSchema() está hecho para que
// no pase; si pasa, es lo más grave que puede decir este aviso.
export function avisoDeFallas({ fallas, guardado }) {
  if (guardado && fallas.length === 0) return null;

  // Si no se guardó nada, la culpable es la ÚLTIMA anotada: después de ella ya
  // solo hubo ecos (25P02), que no se anotan.
  const laQueSeDice = guardado ? fallas[0] : fallas.at(-1);
  const causa = laQueSeDice ? `${laQueSeDice.paso} — ${laQueSeDice.motivo}` : 'sin causa anotada';
  const resto = fallas.length - 1;

  let mensaje;
  if (!guardado) mensaje = `El arranque no guardó NINGÚN paso, por este: ${causa}`;
  else if (resto === 0) mensaje = `Falló un paso del arranque: ${causa}`;
  else mensaje = `Fallaron ${fallas.length} pasos del arranque: ${causa}, y ${resto} más`;

  return {
    nivel: guardado ? 'error' : 'fatal',
    mensaje,
    huella: huellaDe(guardado ? 'pasos' : 'nada-guardado', fallas.map((f) => `${f.paso} ${f.motivo}`)),
    pasos: fallas.slice(0, PASOS_EN_EL_AVISO).map((f) => `${f.paso} — ${f.motivo}`),
  };
}

// El arranque ni siquiera terminó: el servidor se apaga y la API no contesta.
export function avisoDeCaida(err) {
  const motivo = motivoDe(err);
  return {
    nivel: 'fatal',
    mensaje: `La API no arrancó: ${motivo}`,
    huella: huellaDe('caida', [motivo]),
    pasos: [],
  };
}

// Solo avisa el arranque de Render, que define RENDER=true en todos sus
// servicios. El .env local también trae SENTRY_DSN: sin esto, cada rama vieja o
// suite e2e le escribiría a Alfredo. No se usa NODE_ENV por lo mismo que en
// prodGuard.js: nada en el repositorio garantiza que Render lo defina.
export function seAvisa(env) {
  return env.RENDER === 'true';
}
