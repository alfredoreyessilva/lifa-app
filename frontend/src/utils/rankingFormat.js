// El detalle de una fila del ranking de predicciones. Función PURA, sin DOM: la
// usan la pestaña Ranking (CalendarRanking.jsx) y la quiniela (PoolRanking.jsx), y
// lo mismo dicho en columnas lo usa la imagen para compartir (rankingShareCard.js),
// para que las tres digan exactamente lo mismo, y por eso se puede probar con
// node --test.
//
// La fracción son ACIERTOS sobre partidos calificados, no puntos, y por eso no
// tiene que coincidir con los puntos de la fila: un acierto en fase final vale 2.
// Cuántos fueron se dice aparte (README, "La fila dice aciertos"). El dato viene
// del backend: si no viene, la fila simplemente no lo menciona.

import { tableDetail } from './standingsFormat.js';

const fraccion = (r) => `${r.correct}/${r.graded}`;

export function rankingDetail(r) {
  if (r.graded > 0) {
    const partes = [`${fraccion(r)} aciertos`];
    if (r.correctFinalPhase > 0) partes.push(`${r.correctFinalPhase} en fase final`);
    if (r.accuracyPct != null) partes.push(`${r.accuracyPct}%`);
    return partes.join(' · ');
  }
  return `${r.total} ${r.total === 1 ? 'predicción' : 'predicciones'} · sin calificar`;
}

// ── La imagen para compartir ─────────────────────────────────────────────
//
// La imagen es la misma tabla que la de posiciones (README, "La imagen del
// ranking"): lo que la fila dice en una frase, la imagen lo dice en columnas, con
// los puntos —lo que ordena— resaltados.

// Las personas que lleva la imagen.
export const IMAGE_ROWS = 10;

/**
 * Las columnas de la imagen, en el orden de la frase de la fila. "Fase final"
 * solo si alguien de la imagen acertó ahí, como la E de la tabla de posiciones:
 * en la temporada regular sería una columna de ceros. "Predicciones" solo si
 * alguien de la imagen todavía no tiene nada calificado: su fila en pantalla dice
 * cuántas lleva, y es lo único que lo distingue de los demás que van en cero —lo
 * que decide su lugar—. Las que tienen la etiqueta más ancha que sus cifras, o no
 * son una sola cifra, van centradas, como el récord de la tabla.
 *
 * @param {Array<{graded:number, correctFinalPhase?:number}>} rows  las filas que van en la imagen
 * @returns {Array<{id:string,label:string,highlight:boolean,centered:boolean}>}
 */
export function rankingImageColumns(rows) {
  const columnas = [];
  if (rows.some((r) => !(r.graded > 0))) columnas.push({ id: 'total', label: 'PREDICCIONES', centered: true });
  columnas.push({ id: 'correct', label: 'ACIERTOS', centered: true });
  if (rows.some((r) => r.correctFinalPhase > 0)) columnas.push({ id: 'finalPhase', label: 'FASE FINAL', centered: true });
  columnas.push({ id: 'pct', label: '%' }, { id: 'points', label: 'PTS', highlight: true });
  return columnas.map((c) => ({ highlight: false, centered: false, ...c }));
}

// El texto de una celda. Quien todavía no tiene nada calificado lleva "—" donde
// la fila dice "sin calificar": no acertó cero, todavía no se sabe.
export function rankingCellText(id, r) {
  const calificadas = r.graded > 0;
  switch (id) {
    case 'total':      return String(r.total ?? 0);
    case 'correct':    return calificadas ? fraccion(r) : '—';
    case 'finalPhase': return calificadas ? String(r.correctFinalPhase ?? 0) : '—';
    case 'pct':        return calificadas && r.accuracyPct != null ? String(r.accuracyPct) : '—';
    case 'points':     return String(r.points ?? 0);
    default:           return '';
  }
}

// Los nombres van en mayúsculas, como los equipos de la tabla: cada quien escribe
// el suyo como quiere, y en una misma imagen "Alfredo Reyes" junto a "CARMEN
// ARIAS" se ve como un error.
export function rankingImageName(name) {
  return String(name || '').trim().toLocaleUpperCase('es-MX');
}

// Lo que va abajo del título: la quiniela, si es una, y "categoría rama", con la
// misma forma que el detalle de la tabla de posiciones.
export function rankingImageDetail({ poolName, context } = {}) {
  const quiniela = String(poolName || '').trim();
  return [quiniela && `Quiniela «${quiniela}»`, tableDetail({}, context)].filter(Boolean).join(', ');
}

// Cuántos son: la imagen lleva a los primeros, y sin esto no dice de cuántos.
export function participantsLabel(shown, total) {
  const personas = total === 1 ? '1 participante' : `${total} participantes`;
  return shown < total ? `Top ${shown} de ${personas}` : personas;
}

// Cómo se reparten los puntos: es lo que explica que los puntos de una fila sean
// más que sus aciertos.
export const SCORING_LEGEND = ['1 pt por acierto', '2 pts por acierto en fase final'];
