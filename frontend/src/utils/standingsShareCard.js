// La imagen de UNA tabla de posiciones para compartir: una cancha vista desde
// arriba y parada, con una end zone arriba y otra abajo, y la tabla es la cancha:
// cada equipo es una franja de pasto y lo que separa a un equipo del siguiente es
// una línea de yarda. README, "Tabla de posiciones".
//
// Mismo principio que las otras tarjetas (partido, jugador, ranking): todo lo que
// dice la imagen viene tal cual de GET /leagues/branches/:id/standings. El orden,
// los récords y los desempates ya los resolvió el backend (utils/standings.js);
// aquí no se calcula nada, solo se dibuja, con canvas 2D en el navegador de quien
// la pide. No toca el backend.
//
// Qué columnas lleva y cómo se escribe cada cifra lo decide
// utils/standingsFormat.js, el mismo archivo que usa la tabla en pantalla.
// Lo que la tabla marca —quién clasifica, el empate que el reglamento no
// resolvió— la imagen también lo marca: una imagen que lo callara haría pasar
// por resuelto algo que no lo está, y esa imagen circula sin la página al lado.

import {
  FORMATS, readTheme, ensureFonts, loadImage, loadImageWithin, ellipsize, roundRect,
  BRAND_LOGO_SRC,
} from './shareCardCommon.js';
import {
  NOCHE, GRIS, GOL, letra, ponerLetra, escribir, medir, altoDeLetra,
  dibujarCasco, dibujarMarca, dibujarFranjas, dibujarEndZones, dibujarLineasDeYarda, dibujarBandas, dibujarCabecera,
  geometriaDeTabla, acomodarTabla, dibujarResaltado, dibujarEtiquetas, escribirCifras, LINEA_DE_TABLA,
  ALTO_MARCA, MARGEN, BANDA, ORILLA, PADDING_ZONA, CASCO_DE_PORTADA,
} from './shareCardField.js';
import { imagenAjustada } from './imagenes.js';
import { pinturaDelLogo } from './useTeamPaint.js';
import {
  imageColumns, cellText, cutoffLabel, rowQualifies, tableMarks, tableDetail,
} from './standingsFormat.js';

// Un escudo que no llega en este tiempo sale con iniciales: una imagen con un
// logo de menos es mejor que un botón que se queda en "Generando imagen…".
const LOGO_TIMEOUT_MS = 8000;

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// Los renglones de los que clasifican llevan la banda izquierda en amarillo.
function marcarClasificados(ctx, g, d, theme) {
  const { zonaArriba: cuerpo, renglon } = g;
  ctx.fillStyle = theme.flag;
  d.rows.forEach((r, i) => {
    if (rowQualifies(r, d.qualifyingCount)) ctx.fillRect(MARGEN, cuerpo + i * renglon, BANDA, renglon);
  });
}

// ── La tabla ──
//
// Cómo se acomodan las cifras, los nombres y las columnas vive en shareCardField.js
// ("La tabla sobre la cancha"), porque la imagen del ranking de predicciones es la
// misma tabla. Aquí va lo que es de la tabla de posiciones: el lugar, el casco y las
// marcas.

// "Comodín": clasifica por lugar extra. Mismo aviso que la tabla en pantalla,
// porque sin él la línea de ese renglón se ve arbitraria.
function pildoraComodin(ctx, x, midY, l, alto, theme) {
  const pad = alto * 0.42;
  const ancho = medir(ctx, 'COMODÍN', l) + pad * 2;
  roundRect(ctx, x, midY - alto / 2, ancho, alto, alto / 2);
  ctx.strokeStyle = theme.flag;
  ctx.lineWidth = 2;
  ctx.stroke();
  escribir(ctx, 'COMODÍN', x + pad, midY + altoDeLetra(ctx, l) / 2, l, theme.flag, 'left');
}

function dibujarTabla(ctx, w, g, d, theme) {
  const { rows, columns, logos, pinturas, qualifyingCount } = d;
  const { zonaArriba: cuerpo, cabeza, renglon, tallaLugar, casco } = g;
  const n = rows.length;
  const xCampo = MARGEN + BANDA;
  const xFin = w - ORILLA;

  // El lugar va pintado sobre el pasto, donde una cancha lleva sus números.
  const lLugar = letra(400, tallaLugar, theme.fontDisplay);
  const altoLugar = altoDeLetra(ctx, lLugar);
  const anchoLugar = Math.ceil(Math.max(0, ...rows.map((r) => medir(ctx, String(r.rank), lLugar))));
  const xLugar = ORILLA + anchoLugar / 2;
  const xCasco = ORILLA + anchoLugar + 6 + casco / 2;
  const xTexto = xCasco + casco / 2 + 10;

  const tallaMarca = Math.round(clamp(renglon * 0.3, 14, 20));
  const lMarca = letra(600, tallaMarca, theme.fontEyebrow, 0.05);
  const altoPildora = tallaMarca * 1.5;
  const anchoPildora = medir(ctx, 'COMODÍN', lMarca) + altoPildora * 0.84;
  const extra = (r) => (r.unresolved_tie ? 20 : 0) + (r.qualified_as === 'wildcard' ? anchoPildora + 14 : 0);

  // El récord dentro del alcance y la racha van centrados: no son una sola cifra.
  const tabla = acomodarTabla(ctx, {
    columnas: columns,
    filas: rows,
    celda: (col, r) => cellText(col.id, r),
    extra,
    centrada: (col) => col.id === 'scope' || col.id === 'streak',
    xTexto,
    xFin,
    renglon,
  }, theme);
  const { lNombre, tallaNombre, lineasDe, nombreMax } = tabla;

  const yCabeza = cuerpo - GOL - cabeza;
  dibujarResaltado(ctx, w, tabla, yCabeza, cabeza + GOL + renglon * n);
  dibujarLineasDeYarda(ctx, w, { ...g, franja: g.renglon }, LINEA_DE_TABLA);
  dibujarEtiquetas(ctx, tabla, 'Equipo', xTexto, yCabeza, cabeza, theme);

  const altoNombre = altoDeLetra(ctx, lNombre);
  rows.forEach((r, i) => {
    const y = cuerpo + i * renglon;
    const midY = y + renglon / 2;

    ctx.save();
    ctx.globalAlpha = r.played === 0 ? 0.55 : 1;
    escribir(ctx, String(r.rank), xLugar, midY + altoLugar / 2, lLugar, '#ffffff');
    // Con el doble de sombra de lo que le tocaría por tamaño, para que se despegue del
    // pasto.
    dibujarCasco(ctx, logos.equipos[i], r.name, pinturas[i].forma, xCasco, midY, casco, theme, (casco / CASCO_DE_PORTADA) * 2);

    const lineas = lineasDe(r);
    const interlinea = altoNombre + Math.round(tallaNombre * 0.24);
    const primera = midY + altoNombre / 2 - (interlinea * (lineas.length - 1)) / 2;
    let xMarca = xTexto;
    let yMarca = primera;
    lineas.forEach((texto, j) => {
      const ultima = j === lineas.length - 1;
      ponerLetra(ctx, lNombre);
      const linea = ellipsize(ctx, texto, nombreMax - (ultima ? extra(r) : 0));
      yMarca = primera + j * interlinea;
      escribir(ctx, linea, xTexto, yMarca, lNombre, '#ffffff', 'left');
      // Una última línea vacía quiere decir que la pill va sola, al ras del nombre.
      xMarca = linea ? xTexto + ctx.measureText(linea).width + 14 : xTexto;
    });
    if (r.unresolved_tie) {
      escribir(ctx, '*', xMarca - 6, yMarca, lNombre, theme.flag, 'left');
      xMarca += 20;
    }
    if (r.qualified_as === 'wildcard') pildoraComodin(ctx, xMarca, yMarca - altoNombre / 2, lMarca, altoPildora, theme);

    escribirCifras(ctx, tabla, r, midY, theme);
    ctx.restore();
  });

  // El corte: la línea amarilla que en la tele marca hasta dónde hay que llegar.
  if (qualifyingCount > 0 && qualifyingCount < n) {
    ctx.fillStyle = theme.flag;
    ctx.fillRect(xCampo, cuerpo + qualifyingCount * renglon - 3, w - xCampo * 2, 6);
  }
}

// ── La end zone de abajo ──

function dibujarPie(ctx, w, h, g, formatKey, d, theme) {
  const { table, date, marca } = d;
  const top = h - g.zonaAbajo + GOL;
  const alto = g.zonaAbajo - GOL - MARGEN - BANDA;
  const midY = top + alto / 2;
  const orilla = MARGEN + BANDA + PADDING_ZONA;
  const l = letra(500, formatKey === 'story' ? 24 : 22, theme.fontBody);
  const base = midY + altoDeLetra(ctx, l) / 2;

  dibujarMarca(ctx, marca, w / 2, top + (alto - ALTO_MARCA[formatKey]) / 2, ALTO_MARCA[formatKey], theme);
  escribir(ctx, cutoffLabel(date), orilla, base, l, GRIS, 'left');

  // Del lado derecho, solo lo que la tabla trae: una leyenda de cosas ausentes es
  // ruido.
  const marcas = tableMarks(table);
  let x = w - orilla;
  if (marcas.unresolvedTie) {
    escribir(ctx, 'Empate sin resolver', x, base, l, GRIS, 'right');
    x -= medir(ctx, 'Empate sin resolver', l) + 8;
    escribir(ctx, '*', x, base + 4, letra(600, 30, theme.fontEyebrow), theme.flag, 'right');
    x -= 34;
  }
  if (marcas.qualifies) {
    escribir(ctx, 'Clasifica', x, base, l, GRIS, 'right');
    x -= medir(ctx, 'Clasifica', l) + 12;
    ctx.fillStyle = theme.flag;
    ctx.fillRect(x - BANDA, midY - 13, BANDA, 26);
  }
}

/**
 * Genera la imagen de una tabla.
 * @param {object} table   una de `tables` de GET /leagues/branches/:id/standings
 * @param {'post'|'story'} formatKey
 * @param {{usesPoints?:boolean, header?:{league?:string, tournament?:string, year?:number, context?:string, leagueLogo?:string}, date?:Date}} options
 *   `usesPoints` sale de `branch.uses_points`; `date` es la fecha de corte que se imprime.
 * @returns {Promise<Blob>}
 */
export async function generateStandingsCard(table, formatKey, { usesPoints = false, header = {}, date = new Date() } = {}) {
  const format = FORMATS[formatKey] || FORMATS.post;
  const clave = FORMATS[formatKey] ? formatKey : 'post';
  const theme = readTheme();
  const { width: w, height: h } = format;
  const rows = table.rows || [];
  const g = geometriaDeTabla(clave, h, rows.length);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  await ensureFonts();
  // Los escudos se le piden a Cloudinary al tamaño en que se pintan: dieciocho
  // logos completos son megas que nadie va a ver.
  const ladoEscudo = g.casco > 64 ? 240 : 128;
  const [league, marca, ...restantes] = await Promise.all([
    loadImageWithin(imagenAjustada(header.leagueLogo, 240), LOGO_TIMEOUT_MS),
    loadImage(BRAND_LOGO_SRC),
    ...rows.map((r) => loadImageWithin(imagenAjustada(r.logo_url, ladoEscudo), LOGO_TIMEOUT_MS)),
    // De la lectura del logo solo importa cómo se pone sobre el pasto: la cancha es
    // la misma para todos.
    ...rows.map((r) => pinturaDelLogo(r.logo_url, null, LOGO_TIMEOUT_MS)),
  ]);
  const logosEquipos = restantes.slice(0, rows.length);
  const pinturas = restantes.slice(rows.length);

  const datos = {
    table,
    header,
    date,
    marca,
    rows,
    pinturas,
    columns: imageColumns(table, usesPoints),
    qualifyingCount: table.qualifying_count || 0,
    logos: { league, equipos: logosEquipos },
  };

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = NOCHE;
  ctx.fillRect(0, 0, w, h);
  dibujarFranjas(ctx, w, { ...g, franja: g.renglon });
  dibujarEndZones(ctx, w, h, g);
  dibujarTabla(ctx, w, g, datos, theme);
  dibujarBandas(ctx, w, h);
  marcarClasificados(ctx, g, datos, theme);
  dibujarCabecera(ctx, w, g, {
    header,
    logo: datos.logos.league,
    titulo: 'TABLA DE POSICIONES',
    detalle: tableDetail(table, header.context),
  }, theme);
  dibujarPie(ctx, w, h, g, clave, datos, theme);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.95));
}

export const SHARE_CARD_FORMATS = FORMATS;
