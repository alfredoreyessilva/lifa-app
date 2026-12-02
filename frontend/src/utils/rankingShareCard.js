// La imagen del ranking de predicciones para compartir: la misma cancha de pie de la
// imagen de la tabla de posiciones, con una end zone arriba y otra abajo, y la tabla
// es la cancha: cada persona es una franja de pasto y lo que separa a una de la
// siguiente es una línea de yarda. README, "La imagen del ranking".
//
// Mismo principio que las otras tarjetas: todo lo que dice viene tal cual de GET
// /predictions/ranking (o /pools/:code/ranking). El orden, los puntos y el lugar
// compartido de un empate ya los resolvió el backend (utils/rankingPredicciones.js);
// aquí no se calcula nada, solo se dibuja, con canvas 2D en el navegador de quien
// la pide. No toca el backend.
//
// Qué columnas lleva y cómo se escribe cada cifra lo decide utils/rankingFormat.js,
// el mismo archivo del que sale la frase de cada fila en pantalla. La tabla se
// acomoda con las mismas reglas que la de posiciones (shareCardField.js, "La tabla
// sobre la cancha"), para que las dos se lean igual.

import {
  FORMATS, readTheme, ensureFonts, loadImage, loadImageWithin, ellipsize, BRAND_LOGO_SRC,
} from './shareCardCommon.js';
import {
  NOCHE, GRIS, GOL, letra, ponerLetra, escribir, medir, altoDeLetra,
  dibujarMarca, dibujarFranjas, dibujarEndZones, dibujarLineasDeYarda, dibujarBandas, dibujarCabecera,
  geometriaDeTabla, acomodarTabla, dibujarResaltado, dibujarEtiquetas, escribirCifras, LINEA_DE_TABLA,
  ALTO_MARCA, MARGEN, BANDA, ORILLA, PADDING_ZONA,
} from './shareCardField.js';
import { imagenAjustada } from './imagenes.js';
import { cutoffLabel } from './standingsFormat.js';
import {
  IMAGE_ROWS, rankingImageColumns, rankingCellText, rankingImageName, rankingImageDetail,
  participantsLabel, SCORING_LEGEND,
} from './rankingFormat.js';

// Un logo que no llega en este tiempo se queda fuera: una imagen sin el logo de la
// liga es mejor que un botón que se queda en "Generando imagen…".
const LOGO_TIMEOUT_MS = 8000;

// Lo que separa el lugar del nombre, en partes de la letra del lugar: es donde la
// tabla de posiciones lleva el casco, y una persona no lo tiene.
const HUECO_LUGAR = 0.5;

// ── La tabla ──

function dibujarTabla(ctx, w, g, d, theme) {
  const { filas, columnas } = d;
  const { zonaArriba: cuerpo, cabeza, renglon, tallaLugar } = g;

  // El lugar va pintado sobre el pasto, como en la tabla de posiciones. Un empate
  // exacto comparte número, y el primero se escribe igual que el décimo.
  const lLugar = letra(400, tallaLugar, theme.fontDisplay);
  const altoLugar = altoDeLetra(ctx, lLugar);
  const lugares = filas.map((r, i) => String(r.position ?? i + 1));
  const anchoLugar = Math.ceil(Math.max(0, ...lugares.map((t) => medir(ctx, t, lLugar))));
  const xLugar = ORILLA + anchoLugar / 2;
  const xTexto = ORILLA + anchoLugar + Math.round(tallaLugar * HUECO_LUGAR);

  const tabla = acomodarTabla(ctx, {
    columnas,
    filas,
    celda: (col, r) => rankingCellText(col.id, r),
    centrada: (col) => col.centered,
    xTexto,
    xFin: w - ORILLA,
    renglon,
  }, theme);
  const { lNombre, tallaNombre, lineasDe, nombreMax } = tabla;

  const yCabeza = cuerpo - GOL - cabeza;
  dibujarResaltado(ctx, w, tabla, yCabeza, cabeza + GOL + renglon * filas.length);
  dibujarLineasDeYarda(ctx, w, { ...g, franja: renglon }, LINEA_DE_TABLA);
  dibujarEtiquetas(ctx, tabla, 'Participante', xTexto, yCabeza, cabeza, theme);

  const altoNombre = altoDeLetra(ctx, lNombre);
  const interlinea = altoNombre + Math.round(tallaNombre * 0.24);
  filas.forEach((r, i) => {
    const midY = cuerpo + i * renglon + renglon / 2;
    escribir(ctx, lugares[i], xLugar, midY + altoLugar / 2, lLugar, '#ffffff');

    const lineas = lineasDe(r);
    const primera = midY + altoNombre / 2 - (interlinea * (lineas.length - 1)) / 2;
    lineas.forEach((texto, j) => {
      ponerLetra(ctx, lNombre);
      escribir(ctx, ellipsize(ctx, texto, nombreMax), xTexto, primera + j * interlinea, lNombre, '#ffffff', 'left');
    });

    escribirCifras(ctx, tabla, r, midY, theme);
  });
}

// ── La end zone de abajo ──

// A la izquierda, la fecha de corte y de cuántos es el ranking; al centro, la marca;
// a la derecha, cómo se reparten los puntos, que es lo que explica que una fila
// lleve más puntos que aciertos. Dos renglones de cada lado, como el pie del bracket.
function dibujarPie(ctx, w, h, g, formatKey, d, theme) {
  const top = h - g.zonaAbajo + GOL;
  const alto = g.zonaAbajo - GOL - MARGEN - BANDA;
  const midY = top + alto / 2;
  const orilla = MARGEN + BANDA + PADDING_ZONA;
  const l = letra(500, formatKey === 'story' ? 22 : 20, theme.fontBody);
  const alturaDe = (renglones, i) => midY + altoDeLetra(ctx, l) / 2 + (i - (renglones.length - 1) / 2) * 28;

  dibujarMarca(ctx, d.marca, w / 2, top + (alto - ALTO_MARCA[formatKey]) / 2, ALTO_MARCA[formatKey], theme);

  const izquierda = [cutoffLabel(d.date), participantsLabel(d.filas.length, d.total)];
  izquierda.forEach((t, i) => escribir(ctx, t, orilla, alturaDe(izquierda, i), l, GRIS, 'left'));
  SCORING_LEGEND.forEach((t, i) => escribir(ctx, t, w - orilla, alturaDe(SCORING_LEGEND, i), l, GRIS, 'right'));
}

/**
 * Genera la imagen del Top 10 del ranking.
 * @param {Array<{userId:number,name:string,total:number,graded:number,correct:number,correctFinalPhase:number,points:number,accuracyPct:number|null,position:number}>} ranking
 *   la lista COMPLETA que devuelve la API, ya ordenada: aquí se toman las primeras 10,
 *   y del resto solo se cuenta cuántas son.
 * @param {'post'|'story'} formatKey
 * @param {{league?:string, tournament?:string, title?:string, year?:number, context?:string, poolName?:string, leagueLogo?:string}} header
 *   Lo mismo que la imagen de la tabla (`tournament`, o `title` como respaldo), más
 *   `poolName` si es una quiniela.
 * @param {{date?:Date}} options  la fecha de corte que se imprime.
 * @returns {Promise<Blob>}
 */
export async function generateRankingCard(ranking, formatKey, header = {}, { date = new Date() } = {}) {
  const format = FORMATS[formatKey] || FORMATS.post;
  const clave = FORMATS[formatKey] ? formatKey : 'post';
  const theme = readTheme();
  const { width: w, height: h } = format;
  const todas = ranking || [];
  const filas = todas.slice(0, IMAGE_ROWS).map((r) => ({ ...r, name: rankingImageName(r.name) }));
  const g = geometriaDeTabla(clave, h, filas.length);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  await ensureFonts();
  const [logo, marca] = await Promise.all([
    loadImageWithin(imagenAjustada(header.leagueLogo, 240), LOGO_TIMEOUT_MS),
    loadImage(BRAND_LOGO_SRC),
  ]);

  const datos = { filas, columnas: rankingImageColumns(filas), total: todas.length, date, marca };

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = NOCHE;
  ctx.fillRect(0, 0, w, h);
  dibujarFranjas(ctx, w, { ...g, franja: g.renglon });
  dibujarEndZones(ctx, w, h, g);
  dibujarTabla(ctx, w, g, datos, theme);
  dibujarBandas(ctx, w, h);
  dibujarCabecera(ctx, w, g, {
    header: { ...header, tournament: header.tournament || header.title },
    logo,
    titulo: 'RANKING DE PREDICCIONES',
    detalle: rankingImageDetail(header),
  }, theme);
  dibujarPie(ctx, w, h, g, clave, datos, theme);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.95));
}

export const SHARE_CARD_FORMATS = FORMATS;
