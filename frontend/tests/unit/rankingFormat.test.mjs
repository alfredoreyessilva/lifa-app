// Pruebas del detalle de una fila del ranking de predicciones y de lo que dice su
// imagen para compartir (utils/rankingFormat.js).
//
// Lo que importa: la fracción siempre son aciertos, nunca puntos, y lo que hace
// que los puntos sean más que los aciertos se dice en la misma fila. La imagen
// dice lo mismo en columnas.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  rankingDetail, rankingImageColumns, rankingCellText, rankingImageName, rankingImageDetail,
  participantsLabel, SCORING_LEGEND, IMAGE_ROWS,
} from '../../src/utils/rankingFormat.js';

const fila = (extra) => ({ total: 135, graded: 129, correct: 99, correctFinalPhase: 0, accuracyPct: 77, ...extra });

test('los aciertos en fase final se dicen entre la fracción y el porcentaje', () => {
  assert.equal(rankingDetail(fila({ correctFinalPhase: 2 })), '99/129 aciertos · 2 en fase final · 77%');
});

test('uno solo se escribe igual: la frase no cambia con el número', () => {
  assert.equal(rankingDetail(fila({ correctFinalPhase: 1 })), '99/129 aciertos · 1 en fase final · 77%');
});

test('sin aciertos en fase final, la fila no los menciona', () => {
  assert.equal(rankingDetail(fila()), '99/129 aciertos · 77%');
});

test('un backend que todavía no manda el dato deja la fila como estaba', () => {
  const { correctFinalPhase, ...sinElDato } = fila();
  assert.equal(rankingDetail(sinElDato), '99/129 aciertos · 77%');
});

test('la fracción nunca lleva puntos, aunque la fila los traiga', () => {
  assert.equal(rankingDetail(fila({ points: 101, correctFinalPhase: 2 })), '99/129 aciertos · 2 en fase final · 77%');
});

test('sin porcentaje, tampoco queda un separador suelto', () => {
  assert.equal(rankingDetail(fila({ correctFinalPhase: 2, accuracyPct: null })), '99/129 aciertos · 2 en fase final');
});

test('nada calificado todavía: cuenta las predicciones, en singular y en plural', () => {
  assert.equal(rankingDetail({ total: 1, graded: 0, correct: 0, correctFinalPhase: 0, accuracyPct: null }), '1 predicción · sin calificar');
  assert.equal(rankingDetail({ total: 6, graded: 0, correct: 0, correctFinalPhase: 0, accuracyPct: null }), '6 predicciones · sin calificar');
  assert.equal(rankingDetail({ total: 0, graded: 0, correct: 0, correctFinalPhase: 0, accuracyPct: null }), '0 predicciones · sin calificar');
});

// ── La imagen ──

const ids = (columnas) => columnas.map((c) => c.id);
// Las primeras filas del ranking de ONEFA 2026 al terminar la temporada, tal como
// las manda la API pública.
const campeona = { name: 'CARMEN ARIAS', total: 145, graded: 145, correct: 110, correctFinalPhase: 10, points: 120, accuracyPct: 76, position: 1 };
const sinFaseFinal = { name: 'JORGE ACOSTA', total: 132, graded: 132, correct: 99, correctFinalPhase: 0, points: 99, accuracyPct: 75, position: 8 };
const sinCalificar = { name: 'PILI', total: 6, graded: 0, correct: 0, correctFinalPhase: 0, points: 0, accuracyPct: null, position: 9 };

test('la imagen lleva lo mismo que la frase de la fila, en columnas, con los puntos resaltados', () => {
  const columnas = rankingImageColumns([campeona, sinFaseFinal]);
  assert.deepEqual(ids(columnas), ['correct', 'finalPhase', 'pct', 'points']);
  assert.deepEqual(columnas.map((c) => c.label), ['ACIERTOS', 'FASE FINAL', '%', 'PTS']);
  assert.deepEqual(columnas.filter((c) => c.highlight).map((c) => c.id), ['points']);
  // La fracción y la fase final van centradas, como el récord de la tabla.
  assert.deepEqual(columnas.filter((c) => c.centered).map((c) => c.id), ['correct', 'finalPhase']);
});

test('"Fase final" solo sale si alguien de la imagen acertó ahí', () => {
  assert.deepEqual(ids(rankingImageColumns([sinFaseFinal])), ['correct', 'pct', 'points']);
  // Un backend que todavía no manda el dato tampoco la pone.
  const { correctFinalPhase, ...sinElDato } = sinFaseFinal;
  assert.deepEqual(ids(rankingImageColumns([sinElDato])), ['correct', 'pct', 'points']);
});

test('cada celda dice lo mismo que la frase: aciertos sobre calificadas, nunca puntos', () => {
  assert.equal(rankingDetail(campeona), '110/145 aciertos · 10 en fase final · 76%');
  assert.equal(rankingCellText('correct', campeona), '110/145');
  assert.equal(rankingCellText('finalPhase', campeona), '10');
  assert.equal(rankingCellText('pct', campeona), '76');
  assert.equal(rankingCellText('points', campeona), '120');
  // En la columna, un cero sí se escribe: es una cifra de la tabla.
  assert.equal(rankingCellText('finalPhase', sinFaseFinal), '0');
});

test('quien no tiene nada calificado lleva "—", no un cero que diría que falló todo', () => {
  assert.equal(rankingCellText('correct', sinCalificar), '—');
  assert.equal(rankingCellText('finalPhase', sinCalificar), '—');
  assert.equal(rankingCellText('pct', sinCalificar), '—');
  assert.equal(rankingCellText('points', sinCalificar), '0');
});

test('con alguien sin calificar, la imagen dice cuántas predicciones lleva cada quien, como su fila', () => {
  assert.equal(rankingDetail(sinCalificar), '6 predicciones · sin calificar');
  assert.deepEqual(ids(rankingImageColumns([campeona, sinCalificar])), ['total', 'correct', 'finalPhase', 'pct', 'points']);
  assert.deepEqual(ids(rankingImageColumns([sinCalificar])), ['total', 'correct', 'pct', 'points']);
  assert.equal(rankingImageColumns([sinCalificar])[0].label, 'PREDICCIONES');
  assert.equal(rankingCellText('total', sinCalificar), '6');
  assert.equal(rankingCellText('total', campeona), '145');
  // Con todo calificado no hace falta: la fracción ya lo dice.
  assert.ok(!ids(rankingImageColumns([campeona, sinFaseFinal])).includes('total'));
});

test('los nombres van en mayúsculas, con sus acentos', () => {
  assert.equal(rankingImageName('Alfredo Reyes'), 'ALFREDO REYES');
  assert.equal(rankingImageName('  gae sánchez sotelo '), 'GAE SÁNCHEZ SOTELO');
  assert.equal(rankingImageName('IVÁN Cuevas Lara'), 'IVÁN CUEVAS LARA');
  assert.equal(rankingImageName(null), '');
});

test('el detalle dice la categoría y la rama, y la quiniela si es una', () => {
  assert.equal(rankingImageDetail({ context: 'COLEGIAL UNIVERSITARIO · Varonil' }), 'COLEGIAL UNIVERSITARIO Varonil');
  assert.equal(
    rankingImageDetail({ poolName: 'La banda del coach', context: 'COLEGIAL UNIVERSITARIO · Varonil' }),
    'Quiniela «La banda del coach», COLEGIAL UNIVERSITARIO Varonil',
  );
  assert.equal(rankingImageDetail({ poolName: ' Oficina ' }), 'Quiniela «Oficina»');
  assert.equal(rankingImageDetail({}), '');
  assert.equal(rankingImageDetail(), '');
});

test('el pie dice de cuántos es el ranking, y si la imagen lleva solo a los primeros', () => {
  assert.equal(IMAGE_ROWS, 10);
  assert.equal(participantsLabel(10, 38), 'Top 10 de 38 participantes');
  assert.equal(participantsLabel(8, 8), '8 participantes');
  assert.equal(participantsLabel(1, 1), '1 participante');
});

test('la leyenda explica por qué los puntos pueden ser más que los aciertos', () => {
  assert.deepEqual(SCORING_LEGEND, ['1 pt por acierto', '2 pts por acierto en fase final']);
  // 110 aciertos, 10 de ellos en fase final: 110 + 10 = 120 puntos.
  assert.equal(campeona.correct + campeona.correctFinalPhase, campeona.points);
});
