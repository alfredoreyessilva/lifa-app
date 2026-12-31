// La cancha de noche de las imágenes para compartir: el pasto, las end zones, los
// cascos y la letra con que se escriben. La imagen de un partido
// (matchShareCard.js) usa la cancha acostada; la de la tabla de posiciones
// (standingsShareCard.js), la del ranking de predicciones (rankingShareCard.js), la
// del bracket (bracketShareCard.js), la de una jornada (weekShareCard.js) y la de la
// temporada de un equipo (seasonShareCard.js), la cancha de pie. Los cascos, la letra
// y las end zones son los mismos, para que se reconozcan como la misma pieza.
//
// Lo único repetido son los estilos de `.mh` en styles/match-page.css (end zones, pasto,
// marcador), que en canvas se escriben a mano: si cambian allá, cambian aquí.

import { drawBallIcon, drawImageContain, ellipsize, initials, roundRect, BRAND_LOGO_RATIO } from './shareCardCommon.js';
import { splitName } from './standingsFormat.js';

export const NOCHE = '#0a1f13';
export const CAL = '#f3f6f1';
export const GRIS = '#aabdb0';
export const LINEA = 'rgba(243, 246, 241, 0.14)';

// La línea de gol, que va pintada aparte de la end zone.
export const GOL = 8;

const YARDAS = [10, 20, 30, 40, 50, 40, 30, 20, 10];
const ANCHO_BALON = 40;

function conAlfa(hex, alfa) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alfa})`;
}

// Una letra con su peso y su espaciado en `em`, como en el CSS.
export const letra = (peso, size, familia, em = 0) => ({
  font: `${peso} ${size}px ${familia}`,
  espaciado: `${(size * em).toFixed(2)}px`,
});

export function ponerLetra(ctx, l) {
  ctx.font = l.font;
  ctx.letterSpacing = l.espaciado;
}

export function escribir(ctx, texto, x, y, l, color, align = 'center') {
  ponerLetra(ctx, l);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(texto, x, y);
}

export function medir(ctx, texto, l) {
  ponerLetra(ctx, l);
  return ctx.measureText(texto).width;
}

// La letra más grande con la que todos los textos caben en `maxW`. El que ni a
// la mínima cabe se recorta al escribirlo.
export function tallaQueCabe(ctx, textos, maxW, base, min, letraDe) {
  let size = base;
  while (size > min && textos.some((t) => medir(ctx, t, letraDe(size)) > maxW)) size -= 1;
  return size;
}

// ── La cancha ──

// Un `radial-gradient` de CSS en forma de elipse. En canvas el color se apaga
// hacia su propio transparente: hacia `transparent`, que es negro sin alfa, el
// resplandor se ensuciaría a medio camino.
function resplandor(ctx, caja, cx, cy, rx, ry, rgba, fin) {
  const ox = caja.x + caja.w * cx;
  const oy = caja.y + caja.h * cy;
  const ex = caja.w * rx;
  const ey = caja.h * ry;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(ex, ey);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, rgba(1));
  g.addColorStop(fin, rgba(0));
  ctx.fillStyle = g;
  ctx.fillRect((caja.x - ox) / ex, (caja.y - oy) / ey, caja.w / ex, caja.h / ey);
  ctx.restore();
}

export function dibujarPasto(ctx, caja, pinturas, theme, tallaYardas = 54) {
  const { x, y, w, h } = caja;
  const franja = w / 10;

  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = i % 2 ? '#125432' : '#17653c';
    ctx.fillRect(x + i * franja, y, franja + 1, h);
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
  for (let i = 1; i < 10; i++) ctx.fillRect(x + i * franja - 3, y, 3, h);

  const noche = ctx.createLinearGradient(0, y, 0, y + h);
  noche.addColorStop(0, 'rgba(6, 22, 13, 0.3)');
  noche.addColorStop(1, 'rgba(6, 22, 13, 0.74)');
  ctx.fillStyle = noche;
  ctx.fillRect(x, y, w, h);

  // El reflejo de cada end zone y, encima, la luz de las torres.
  resplandor(ctx, caja, 0.92, 0.46, 0.4, 0.56, (a) => conAlfa(pinturas.away.fondo, a * 0.3), 0.78);
  resplandor(ctx, caja, 0.08, 0.46, 0.4, 0.56, (a) => conAlfa(pinturas.home.fondo, a * 0.3), 0.78);
  resplandor(ctx, caja, 0.5, -0.08, 0.64, 0.54, (a) => `rgba(233, 255, 226, ${a * 0.3})`, 0.74);

  // Yardas de 10 en 10, de una end zone a la otra.
  const numeros = letra(400, tallaYardas, theme.fontDisplay);
  YARDAS.forEach((yarda, i) => {
    escribir(ctx, String(yarda), x + franja * (i + 1), y + h - (tallaYardas * 26) / 54, numeros, 'rgba(255, 255, 255, 0.22)');
  });
}

// Las franjas diagonales de la pintura.
export function franjasDeEndZone(ctx, x, y, w, h) {
  const banda = 28;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  for (let c = -h; c < w; c += banda * 2) {
    ctx.beginPath();
    ctx.moveTo(x + c, y + h);
    ctx.lineTo(x + c + banda, y + h);
    ctx.lineTo(x + c + banda + h, y);
    ctx.lineTo(x + c + h, y);
    ctx.closePath();
    ctx.fill();
  }
}

// La sombra que hunde a la end zone contra el borde de la imagen.
function sombraDeEndZone(ctx, x, y, w, h, lado) {
  const [desde, hasta] = lado === 'home' ? [x, x + w] : [x + w, x];
  const sombraLado = ctx.createLinearGradient(desde, 0, hasta, 0);
  sombraLado.addColorStop(0, 'rgba(5, 15, 10, 0.42)');
  sombraLado.addColorStop(0.75, 'rgba(5, 15, 10, 0)');
  ctx.fillStyle = sombraLado;
  ctx.fillRect(x, y, w, h);
}

export function dibujarEndZone(ctx, caja, lado, pintura, nombre, theme) {
  const { x, y, w, h } = caja;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.fillStyle = pintura.fondo;
  ctx.fillRect(x, y, w, h);

  franjasDeEndZone(ctx, x, y, w, h);

  const sombraAlto = ctx.createLinearGradient(0, y, 0, y + h);
  sombraAlto.addColorStop(0, 'rgba(5, 15, 10, 0.5)');
  sombraAlto.addColorStop(0.34, 'rgba(5, 15, 10, 0)');
  sombraAlto.addColorStop(0.62, 'rgba(5, 15, 10, 0)');
  sombraAlto.addColorStop(1, 'rgba(5, 15, 10, 0.55)');
  ctx.fillStyle = sombraAlto;
  ctx.fillRect(x, y, w, h);

  sombraDeEndZone(ctx, x, y, w, h, lado);

  // El nombre rotulado llena la end zone sin salirse, sea "OSOS" o "AUTÉNTICOS
  // TIGRES UANL": se mide a 100 px y se escala.
  const anchoA100 = medir(ctx, nombre, letra(400, 100, theme.fontDisplay, 0.03));
  const size = Math.min((h * 0.92 * 100) / anchoA100, w * 0.74);
  const rotulo = letra(400, size, theme.fontDisplay, 0.03);
  ponerLetra(ctx, rotulo);
  const m = ctx.measureText(nombre);
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(lado === 'home' ? -Math.PI / 2 : Math.PI / 2);
  escribir(ctx, nombre, 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2, rotulo, pintura.tinta);
  ctx.restore();

  ctx.fillStyle = CAL;
  ctx.fillRect(lado === 'home' ? x + w : x - GOL, y, GOL, h);
}

// ── Los cascos ──

// Las tres formas de poner un logo, las mismas de `.mh-helmet` (README, "El
// color sale del logo"): el casco directo sobre el pasto, la placa más chica y
// lo que trae fondo propio recortado en disco. Las sombras y el filo están
// medidos para el casco de la portada de un partido: `escala` los lleva a otro
// tamaño.
export function dibujarCasco(ctx, img, nombre, forma, cx, cy, caja, theme, escala = 1) {
  if (!img) {
    const radio = caja * 0.35;
    ctx.beginPath();
    ctx.arc(cx, cy, radio, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(5, 15, 10, 0.5)';
    ctx.fill();
    ctx.lineWidth = 5 * escala;
    ctx.strokeStyle = CAL;
    ctx.stroke();
    const iniciales = initials(nombre);
    const l = letra(400, 100 * escala, theme.fontDisplay);
    ponerLetra(ctx, l);
    const m = ctx.measureText(iniciales);
    escribir(ctx, iniciales, cx, cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2, l, CAL);
    return;
  }

  if (forma === 'disco') {
    const radio = caja * 0.38;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 38 * escala;
    ctx.shadowOffsetY = 20 * escala;
    ctx.beginPath();
    ctx.arc(cx, cy, radio + 5 * escala, 0, Math.PI * 2);
    ctx.fillStyle = CAL;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radio, 0, Math.PI * 2);
    ctx.clip();
    const proporcion = Math.max((radio * 2) / img.width, (radio * 2) / img.height);
    const dw = img.width * proporcion;
    const dh = img.height * proporcion;
    ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
    ctx.restore();
    return;
  }

  const size = forma === 'placa' ? caja * 0.76 : caja;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 30 * escala;
  ctx.shadowOffsetY = 18 * escala;
  drawImageContain(ctx, img, cx - size / 2, cy - size / 2, size, size);
  ctx.restore();
}

// ── Lo que va arriba y abajo de toda imagen ──

// La liga y su torneo, con el logo de la liga de un lado y, del otro, el balón de
// CFBAMX: solo, porque sobre la cancha de noche el recuadro verde del favicon
// sería un parche, y discreto, del alto del texto: esta fila es de la liga.
export function bloqueLiga(ctx, liga, torneo, logo, ancho, theme, escala = 1) {
  const lado = 72 * escala;
  const hueco = 18 * escala;
  const balon = ANCHO_BALON * escala;
  const diagonal = torneo ? ' / ' : '';
  const anchoLogo = logo ? lado + hueco : 0;
  const anchoBalon = balon + hueco;
  const disponible = ancho - anchoLogo - anchoBalon;
  const letraDe = (size) => letra(500, size, theme.fontEyebrow, 0.05);
  const l = letraDe(tallaQueCabe(ctx, [`${liga}${diagonal}${torneo}`], disponible, Math.round(32 * escala), 22, letraDe));
  const color = 'rgba(255, 255, 255, 0.86)';

  return {
    alto: lado,
    pintar(cx, y) {
      ponerLetra(ctx, l);
      const anchoLiga = ctx.measureText(liga).width;
      const anchoDiagonal = ctx.measureText(diagonal).width;
      const finDelTorneo = ellipsize(ctx, torneo, Math.max(0, disponible - anchoLiga - anchoDiagonal));
      const texto = anchoLiga + anchoDiagonal + ctx.measureText(finDelTorneo).width;
      let x = cx - (anchoLogo + texto + anchoBalon) / 2;
      if (logo) drawImageContain(ctx, logo, x, y, lado, lado);
      x += anchoLogo;
      const base = y + 47 * escala;
      escribir(ctx, liga, x, base, l, color, 'left');
      escribir(ctx, diagonal, x + anchoLiga, base, l, 'rgba(255, 255, 255, 0.4)', 'left');
      escribir(ctx, finDelTorneo, x + anchoLiga + anchoDiagonal, base, l, color, 'left');

      // El balón ocupa dos tercios de su recuadro.
      const recuadro = balon * 1.5;
      const centroBalon = x + texto + hueco + balon / 2;
      ctx.save();
      ctx.globalAlpha = 0.8;
      drawBallIcon(ctx, centroBalon - recuadro / 2, y + (lado - recuadro) / 2, recuadro, theme, { recuadro: false });
      ctx.restore();
    },
  };
}

// El logo de la marca: el JPG trae su verde, y se recorta con las esquinas
// redondeadas para que se lea como una placa y no como un recuadro pegado.
export function dibujarMarca(ctx, img, cx, y, alto, theme) {
  if (!img) {
    escribir(ctx, 'CFBAMX', cx, y + alto * 0.7, letra(400, 44, theme.fontDisplay), CAL);
    return;
  }
  const ancho = alto * BRAND_LOGO_RATIO;
  const x = cx - ancho / 2;
  ctx.save();
  roundRect(ctx, x, y, ancho, alto, 12);
  ctx.clip();
  drawImageContain(ctx, img, x, y, ancho, alto);
  ctx.restore();
}

// ── La cancha de pie ──
//
// Con una end zone arriba y otra abajo: la de arriba lleva el título y las etiquetas de
// las columnas, y la de abajo, el pie. Lo que va entre las dos lo pone cada imagen.

// Lo que la barra de Instagram tapa arriba de una historia.
export const ARRIBA = { post: 26, story: 96 };
export const ZONA_ABAJO = { post: 96, story: 124 };
export const ALTO_MARCA = { post: 60, story: 76 };
export const ALTO_CABEZA = { post: 38, story: 46 };

// Lo que queda fuera de la cancha, la banda que la cierra y las marcas de cada yarda.
export const MARGEN = 12;
export const BANDA = 7;
export const MARCA_YARDA = 13;
export const PADDING_ZONA = 26;
// Hasta dónde llega lo que se escribe sobre el pasto.
export const ORILLA = MARGEN + BANDA + MARCA_YARDA + 8;
// El casco de la portada de un partido, para el que están medidas las sombras.
export const CASCO_DE_PORTADA = 388;

const YARDAS_POR_FRANJA = 5;
// Lo que miden la liga, el título y el detalle a escala 1, con sus huecos.
const ALTO_CABECERA = 240;
const HUECO_MAXIMO = 26;
const PASTO = ['#155a37', '#0f482b'];
const ZONA = '#0c2717';
const MARCA_DE_YARDA = 'rgba(255, 255, 255, 0.42)';

const entre = (v, min, max) => Math.max(min, Math.min(max, v));

// La altura de las mayúsculas de una letra: con ella un texto se centra de verdad
// en su renglón, y no el cuadro de la fuente.
export function altoDeLetra(ctx, l) {
  ponerLetra(ctx, l);
  return ctx.measureText('H').actualBoundingBoxAscent;
}

// El corte alternado del pasto. `cancha` es { zonaArriba, franja, franjas }.
export function dibujarFranjas(ctx, w, { zonaArriba: cuerpo, franja, franjas }) {
  for (let i = 0; i < franjas; i++) {
    ctx.fillStyle = PASTO[i % 2];
    ctx.fillRect(MARGEN, cuerpo + i * franja, w - MARGEN * 2, franja);
  }
}

// Las dos end zones son iguales siempre: de un color neutro, de nadie. Son de la
// imagen, no del primer lugar ni de ningún equipo. La excepción es la imagen de la
// temporada de un equipo, que sí es de alguien: `color` es el suyo.
export function dibujarEndZones(ctx, w, h, { zonaArriba, zonaAbajo }, color = ZONA) {
  const zonas = [
    { y: MARGEN, alto: zonaArriba - MARGEN },
    { y: h - zonaAbajo, alto: zonaAbajo - MARGEN },
  ];
  for (const { y, alto } of zonas) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(MARGEN, y, w - MARGEN * 2, alto);
    ctx.clip();
    ctx.fillStyle = color;
    ctx.fillRect(MARGEN, y, w - MARGEN * 2, alto);
    franjasDeEndZone(ctx, MARGEN, y, w - MARGEN * 2, alto);
    ctx.restore();
  }
  ctx.fillStyle = CAL;
  ctx.fillRect(MARGEN, zonaArriba - GOL, w - MARGEN * 2, GOL);
  ctx.fillRect(MARGEN, h - zonaAbajo, w - MARGEN * 2, GOL);
}

// Lo que va en las franjas se queda en la cancha: la sombra del último casco no se
// derrama sobre la end zone de abajo.
export function enLaCancha(ctx, w, h, { zonaArriba, zonaAbajo }, dibujar) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(MARGEN, zonaArriba, w - MARGEN * 2, h - zonaAbajo - zonaArriba);
  ctx.clip();
  dibujar();
  ctx.restore();
}

// Las líneas de yarda, una entre cada dos franjas de banda a banda, y las marcas de
// cada yarda pegadas a las dos bandas.
export function dibujarLineasDeYarda(ctx, w, { zonaArriba: cuerpo, franja, franjas }, color) {
  const xCampo = MARGEN + BANDA;
  const anchoCampo = w - xCampo * 2;
  ctx.fillStyle = color;
  for (let i = 1; i < franjas; i++) ctx.fillRect(xCampo, cuerpo + i * franja - 2, anchoCampo, 3);

  ctx.fillStyle = MARCA_DE_YARDA;
  for (let i = 0; i < franjas; i++) {
    for (let yarda = 1; yarda < YARDAS_POR_FRANJA; yarda++) {
      const y = cuerpo + i * franja + (yarda * franja) / YARDAS_POR_FRANJA - 1;
      ctx.fillRect(xCampo, y, MARCA_YARDA, 2);
      ctx.fillRect(w - xCampo - MARCA_YARDA, y, MARCA_YARDA, 2);
    }
  }
}

// Las bandas cierran la cancha, end zones incluidas.
export function dibujarBandas(ctx, w, h) {
  ctx.fillStyle = CAL;
  ctx.fillRect(MARGEN, MARGEN, BANDA, h - MARGEN * 2);
  ctx.fillRect(w - MARGEN - BANDA, MARGEN, BANDA, h - MARGEN * 2);
  ctx.fillRect(MARGEN, MARGEN, w - MARGEN * 2, BANDA);
  ctx.fillRect(MARGEN, h - MARGEN - BANDA, w - MARGEN * 2, BANDA);
}

function bloqueTitulo(ctx, texto, detalle, ancho, escala, theme) {
  const letraTitulo = (size) => letra(400, size, theme.fontDisplay, 0.02);
  const lTitulo = letraTitulo(tallaQueCabe(ctx, [texto], ancho, Math.round(100 * escala), 44, letraTitulo));
  const letraDetalle = (size) => letra(500, size, theme.fontEyebrow, 0.04);
  const lDetalle = letraDetalle(tallaQueCabe(ctx, [detalle], ancho, Math.round(31 * escala), 20, letraDetalle));
  const altoTitulo = altoDeLetra(ctx, lTitulo);
  const altoDetalle = detalle ? altoDeLetra(ctx, lDetalle) + Math.round(18 * escala) : 0;

  return {
    alto: altoTitulo + altoDetalle,
    pintar(cx, y) {
      escribir(ctx, texto, cx, y + altoTitulo, lTitulo, '#ffffff');
      if (detalle) {
        ponerLetra(ctx, lDetalle);
        escribir(ctx, ellipsize(ctx, detalle, ancho), cx, y + altoTitulo + altoDetalle, lDetalle, 'rgba(255, 255, 255, 0.86)');
      }
    },
  };
}

// La liga, el título y el detalle, centrados en una caja.
export function dibujarTitular(ctx, caja, { header, logo, titulo, detalle }, theme) {
  const escala = entre(caja.h / ALTO_CABECERA, 0.6, 1.1);
  const liga = header.league || 'CFBAMX';
  const torneo = [header.tournament, header.year].filter(Boolean).join(' ');
  const fila = bloqueLiga(ctx, liga, torneo, logo, caja.w, theme, escala);
  const bloque = bloqueTitulo(ctx, titulo, detalle, caja.w, escala, theme);

  const sobra = Math.max(0, caja.h - fila.alto - bloque.alto);
  const hueco = Math.min(HUECO_MAXIMO, sobra / 3);
  const inicio = caja.y + (sobra - hueco) / 2;
  const cx = caja.x + caja.w / 2;
  fila.pintar(cx, inicio);
  bloque.pintar(cx, inicio + fila.alto + hueco);
}

// La end zone de arriba: el titular, y abajo de él queda el lugar de las etiquetas de
// las columnas. `g` trae { arriba, cabeza, zonaArriba }.
export function dibujarCabecera(ctx, w, { arriba, cabeza, zonaArriba }, contenido, theme) {
  const orilla = MARGEN + BANDA + PADDING_ZONA;
  dibujarTitular(ctx, { x: orilla, y: arriba, w: w - orilla * 2, h: zonaArriba - GOL - cabeza - arriba }, contenido, theme);
}

/**
 * El pie, en la end zone de abajo: la marca al centro y, a los lados, lo que hace falta
 * para leer la imagen (la fecha de corte, en qué hora están las horas). Lo que no hay no
 * se escribe.
 */
export function dibujarPieDeZona(ctx, w, h, { zonaAbajo }, formatKey, { marca, izquierda, derecha }, theme, color = GRIS) {
  const top = h - zonaAbajo + GOL;
  const alto = zonaAbajo - GOL - MARGEN - BANDA;
  const orilla = MARGEN + BANDA + PADDING_ZONA;
  const l = letra(500, formatKey === 'story' ? 24 : 22, theme.fontBody);
  const base = top + alto / 2 + altoDeLetra(ctx, l) / 2;
  dibujarMarca(ctx, marca, w / 2, top + (alto - ALTO_MARCA[formatKey]) / 2, ALTO_MARCA[formatKey], theme);
  if (izquierda) escribir(ctx, izquierda, orilla, base, l, color, 'left');
  if (derecha) escribir(ctx, derecha, w - orilla, base, l, color, 'right');
}

// ── La tabla sobre la cancha ──
//
// La imagen de la tabla de posiciones y la del ranking de predicciones son la misma
// tabla: en cada franja, un nombre y sus cifras, y las etiquetas de las columnas
// pegadas a la línea de gol de arriba. Cómo se acomodan vive aquí una sola vez, para
// que las dos se lean igual. Lo que va a la izquierda del nombre (el lugar, el casco)
// y las marcas de cada renglón las pone cada imagen.

// La línea de yarda que separa un renglón del siguiente.
export const LINEA_DE_TABLA = 'rgba(255, 255, 255, 0.55)';

// El alto mínimo de la end zone de arriba, la del título y las etiquetas de las
// columnas: lo justo para lo que lleva escrito.
const ZONA_ARRIBA_DE_TABLA = { post: 220, story: 330 };
// Un renglón no pasa de esto: el ancho de la imagen no crece con él, así que más
// alto ya no lleva letra más grande sino aire. Lo que sobra es de las end zones,
// salvo en una tabla de muy pocos renglones: la cancha nunca se queda con menos de
// esta parte de lo que hay entre las dos, para que el título no se coma la imagen.
const RENGLON_MAXIMO = { post: 170, story: 230 };
const CANCHA_MINIMA = 0.75;

// Todo sale de cuántos renglones hay: la cancha llena lo que dejan las end zones, de
// una línea de gol a la otra, y si un renglón llega a su tope, lo que sobra se lo
// quedan las dos end zones. Renglones y end zones suman exactamente el alto.
export function geometriaDeTabla(formatKey, h, n) {
  const arriba = ARRIBA[formatKey];
  const cabeza = ALTO_CABEZA[formatKey];
  const franjas = Math.max(n, 1);
  const cancha = h - ZONA_ARRIBA_DE_TABLA[formatKey] - ZONA_ABAJO[formatKey];
  const tope = Math.max(RENGLON_MAXIMO[formatKey], (cancha * CANCHA_MINIMA) / franjas);
  const renglon = Math.floor(Math.min(tope, cancha / franjas));
  const sobra = cancha - renglon * franjas;
  const zonaAbajo = ZONA_ABAJO[formatKey] + Math.floor(sobra * 0.4);
  const zonaArriba = h - zonaAbajo - renglon * franjas;
  const tallaLugar = Math.round(entre(renglon * 0.58, 26, 56));
  const casco = Math.round(entre(renglon * 1.04, 40, 110));
  return { arriba, cabeza, franjas, renglon, zonaArriba, zonaAbajo, tallaLugar, casco };
}

const SEPARACION_MINIMA = 14;
const CIFRA_MINIMA = 22;
const CIFRA_MAXIMA = 44;
// La letra de nombre desde la que las cifras dejan de ceder, y lo que mide un nombre
// junto a sus cifras, para que en un renglón alto no se vea chico.
const NOMBRE_LEGIBLE = 26;
const NOMBRE_JUNTO_A_CIFRA = 0.9;
// Desde este alto un nombre largo puede ir en dos líneas.
const RENGLON_DOBLE = 66;

// El ancho de cada columna sale de lo que trae: la cifra más ancha con la letra con
// que se va a escribir, o el encabezado si es más ancho que sus cifras.
function medirColumnas(ctx, columnas, filas, letras, celda) {
  return columnas.map((col) => {
    const cifra = col.highlight ? letras.destacada : letras.cifra;
    const celdas = filas.map((r) => medir(ctx, celda(col, r), cifra));
    return { ...col, ancho: Math.ceil(Math.max(medir(ctx, col.label, letras.cabeza), ...celdas)) };
  });
}

// Lo que ocupa un nombre ya acomodado: lo que va junto a él cuenta solo en su última
// línea.
function anchoDeLineas(lineas, mide, extra) {
  return Math.max(...lineas.map((t, i) => mide(t) + (i === lineas.length - 1 ? extra : 0)));
}

// Con qué letra empieza a probarse un nombre en un renglón de la tabla: en una línea y,
// si el alto da para eso, en dos.
const tallasDeRenglon = (renglon) => ({
  una: Math.round(entre(renglon * 0.58, 24, 44)),
  dos: renglon < RENGLON_DOBLE ? null : Math.round(entre(renglon * 0.38, 24, 44)),
  min: 22,
});

/**
 * La letra más grande con la que caben TODOS los nombres en `maxW`, para que los
 * renglones se vean parejos: en una línea o, si hay alto para eso y conviene, en dos.
 * Lo que va junto al nombre (`extra`) le quita ancho solo a su renglón: la pill del
 * comodín de un equipo no le quita espacio al de arriba. El nombre que ni a la mínima
 * cabe no cuenta —se va a recortar con "…" de todos modos— para que no arrastre a
 * todos los demás.
 *
 * @param {Array<{name:string}>} rows
 * @param {{una:number, dos:number|null, min:number}} tallas  la letra con que se empieza
 *   a probar en una línea y en dos (sin `dos`, solo en una) y la más chica que se acepta.
 */
function acomodarNombres(ctx, rows, maxW, extra, { una, dos, min }, letraDe) {
  const anchoEnUna = (r, l) => medir(ctx, r.name, l) + extra(r);
  const anchoEnDos = (r, l) => anchoDeLineas(splitName(r.name, (t) => medir(ctx, t, l), extra(r)), (t) => medir(ctx, t, l), extra(r));
  const talla = (base, anchoDe) => {
    const medibles = rows.filter((r) => anchoDe(r, letraDe(min)) <= maxW);
    let size = base;
    while (size > min && medibles.some((r) => anchoDe(r, letraDe(size)) > maxW)) size -= 1;
    return size;
  };

  const acomodo = (base, anchoDe, dosLineas) => {
    const size = talla(base, anchoDe);
    return { talla: size, dosLineas, recortados: rows.filter((r) => anchoDe(r, letraDe(size)) > maxW).length };
  };

  const enUna = acomodo(una, anchoEnUna, false);
  if (!dos) return enUna;
  const enDos = acomodo(dos, anchoEnDos, true);
  if (enDos.recortados !== enUna.recortados) return enDos.recortados < enUna.recortados ? enDos : enUna;
  return enDos.talla > enUna.talla ? enDos : enUna;
}

/**
 * Los nombres de una lista que no es una tabla: con qué letra van todos y en cuántas
 * líneas cada uno. `tallas` es la de acomodarNombres().
 */
export function acomodarLista(ctx, nombres, maxW, tallas, theme) {
  const letraDe = (size) => letra(400, size, theme.fontDisplay, 0.01);
  const { talla, dosLineas } = acomodarNombres(ctx, nombres.map((name) => ({ name })), maxW, () => 0, tallas, letraDe);
  const l = letraDe(talla);
  const alto = altoDeLetra(ctx, l);
  const interlinea = alto + Math.round(talla * 0.24);
  const mide = (t) => medir(ctx, t, l);
  const lineasDe = (nombre) => (dosLineas && mide(nombre) > maxW ? splitName(nombre, mide) : [nombre]);
  return {
    ancho: Math.max(0, ...nombres.flatMap(lineasDe).map(mide)),
    altoDe: (nombre) => alto + interlinea * (lineasDe(nombre).length - 1),
    // Lo que sube un acento sobre la mayúscula, si algún nombre lo lleva: en un renglón
    // apretado, sin contarlo, "ÁGUILAS" tocaría la línea de arriba.
    acento: Math.max(0, ...nombres.map((n) => ctx.measureText(lineasDe(n)[0]).actualBoundingBoxAscent - alto)),
    // Centrado en `midY`. La línea que ni a la letra más chica cabe se recorta.
    escribir(nombre, x, midY, color, align = 'left') {
      const lineas = lineasDe(nombre);
      const primera = midY + alto / 2 - (interlinea * (lineas.length - 1)) / 2;
      lineas.forEach((texto, i) => {
        ponerLetra(ctx, l);
        escribir(ctx, ellipsize(ctx, texto, maxW), x, primera + i * interlinea, l, color, align);
      });
    },
  };
}

// Lo que se deja entre un texto y la línea de yarda, como mínimo, y lo que baja una coma, en
// altos de letra. La línea se come dos píxeles de la franja de arriba.
const AIRE_DE_RENGLON = 3;
const COLA = 0.18;
const GRUESO_DE_YARDA = 2;

/**
 * Un nombre y, debajo, su texto chico, en una franja de `alto`. Van centrados por sus
 * mayúsculas, que es lo que se ve; si un acento tocaría la línea de arriba, o una coma la de
 * abajo, se corren lo justo.
 *
 * @returns {{altoChico:number, arriba:(bloque:number) => number}} lo que le queda de alto al
 *   texto chico, y dónde empieza el nombre según lo que midan los dos juntos.
 */
export function centrarEnRenglon(alto, { altoNombre, acento, hueco, altoChica }) {
  const minimo = acento + AIRE_DE_RENGLON;
  const abajo = altoChica * COLA + AIRE_DE_RENGLON + GRUESO_DE_YARDA;
  return {
    altoChico: Math.max(altoChica, alto - minimo - altoNombre - hueco - abajo),
    arriba: (bloque) => Math.max(minimo, Math.min((alto - bloque) / 2, alto - abajo - bloque)),
  };
}

// Dónde se parte una sede en dos: después de una coma, que es donde cambia de lugar a
// ciudad ("CENTRO DEPORTIVO BORREGOS CCM, / CIUDAD DE MÉXICO"), y si no, donde las dos
// líneas queden más parejas. `mide` dice cuánto ocupa un texto con la letra que lleva.
export function partirEnDos(texto, mide, maxW) {
  const cortes = [...texto.matchAll(/, /g)]
    .map(({ index }) => [texto.slice(0, index + 1), texto.slice(index + 2)])
    .filter((par) => par.every((t) => mide(t) <= maxW))
    .sort((a, b) => Math.max(...a.map(mide)) - Math.max(...b.map(mide)));
  return cortes[0] || splitName(texto, mide);
}

// De una línea a la siguiente, en altos de letra.
const PASO_CHICO = 1.6;
// Una línea se prefiere a dos mientras su letra no sea mucho más chica.
const PREFERIR_UNA = 0.86;

/**
 * Un texto chico, como una sede, que se ajusta solo: una de 56 letras no le achica la suya
 * a las demás. Va con la letra más grande que quepa en `maxW` y en `alto`, de `tope` a
 * `min`: en una línea o, si así crece y el renglón da para eso, en dos.
 *
 * @returns {{alto:number, pintar:(x, y, align, color, primero?) => void}}
 *   `alto` es lo que ocupa, y `y` donde empieza. `primero` es lo que va al principio en
 *   otro color: { texto, color }.
 */
export function acomodarChico(ctx, texto, maxW, { tope, min, alto }, letraDe) {
  const capDe = (size) => altoDeLetra(ctx, letraDe(size));
  const mayor = (partir, altoDe) => {
    for (let size = tope; size >= min; size -= 1) {
      const lineas = partir(size);
      if (altoDe(size) <= alto && lineas.every((t) => medir(ctx, t, letraDe(size)) <= maxW)) return { size, lineas };
    }
    return null;
  };
  const enUna = mayor(() => [texto], capDe);
  const enDos = enUna?.size === tope ? null : mayor(
    (size) => partirEnDos(texto, (t) => medir(ctx, t, letraDe(size)), maxW),
    (size) => capDe(size) * (1 + PASO_CHICO),
  );
  const elegido = enDos && (!enUna || enUna.size < enDos.size * PREFERIR_UNA) ? enDos : enUna;
  const { size, lineas } = elegido || { size: min, lineas: [texto] };
  const l = letraDe(size);
  const cap = capDe(size);
  return {
    alto: cap * (1 + PASO_CHICO * (lineas.length - 1)),
    pintar(x, y, align, color, primero) {
      lineas.forEach((linea, i) => {
        ponerLetra(ctx, l);
        const recortada = ellipsize(ctx, linea, maxW);
        const base = y + cap * (1 + PASO_CHICO * i);
        if (i > 0 || !primero) {
          escribir(ctx, recortada, x, base, l, color, align);
          return;
        }
        escribir(ctx, primero.texto, x, base, l, primero.color, 'left');
        escribir(ctx, recortada.slice(primero.texto.length), x + medir(ctx, primero.texto, l), base, l, color, 'left');
      });
    },
  };
}

/**
 * Acomoda una tabla entre `xTexto` y `xFin`: con qué letra van las cifras y los
 * nombres, en cuántas líneas va cada nombre y dónde cae cada columna.
 *
 * Las cifras son lo primero que se lee, pero ceden ante el nombre: bajan de letra
 * hasta que los nombres caben sin recortarse y no se ven chicos junto a ellas. Solo
 * el que ni con la letra más chica cabe se queda sin contar: no arrastra a los demás.
 *
 * @param {{columnas:Array<{id:string,label:string,highlight?:boolean}>, filas:Array<{name:string}>,
 *   celda:(col, fila) => string, extra?:(fila) => number, centrada?:(col) => boolean,
 *   xTexto:number, xFin:number, renglon:number}} tabla
 *   `extra` es lo que va pegado al final del nombre de una fila (la pill de comodín), y
 *   `centrada` dice qué columnas van centradas en vez de a la derecha.
 */
export function acomodarTabla(ctx, { columnas, filas, celda, extra = () => 0, centrada = () => false, xTexto, xFin, renglon }, theme) {
  const letraNombre = (size) => letra(400, size, theme.fontDisplay, 0.01);
  const lCabeza = letra(500, Math.round(entre(renglon * 0.4, 18, 24)), theme.fontEyebrow, 0.06);

  // Lo que ocupa cada columna se mide con cada letra que se prueba.
  const conCifra = (cifra) => {
    const letrasDe = {
      cabeza: lCabeza,
      cifra: letra(500, cifra, theme.fontEyebrow),
      destacada: letra(600, cifra, theme.fontEyebrow),
    };
    const medidas = medirColumnas(ctx, columnas, filas, letrasDe, celda);
    const sobra = xFin - xTexto - medidas.reduce((suma, col) => suma + col.ancho, 0);
    return {
      letras: letrasDe,
      medidas,
      libre: sobra,
      nombres: acomodarNombres(ctx, filas, sobra - SEPARACION_MINIMA * medidas.length, extra, tallasDeRenglon(renglon), letraNombre),
    };
  };

  const alMinimo = conCifra(CIFRA_MINIMA);
  let acomodo = alMinimo;
  for (let cifra = Math.round(entre(renglon * 0.52, CIFRA_MINIMA, CIFRA_MAXIMA)); cifra > CIFRA_MINIMA; cifra -= 1) {
    const prueba = conCifra(cifra);
    const legible = prueba.nombres.talla >= Math.max(NOMBRE_LEGIBLE, cifra * NOMBRE_JUNTO_A_CIFRA);
    if (legible && prueba.nombres.recortados <= alMinimo.nombres.recortados) {
      acomodo = prueba;
      break;
    }
  }
  const { letras, medidas, libre, nombres } = acomodo;

  const lNombre = letraNombre(nombres.talla);
  const mideNombre = (t) => medir(ctx, t, lNombre);
  const lineasDe = (r) => {
    if (!nombres.dosLineas || mideNombre(r.name) + extra(r) <= libre - SEPARACION_MINIMA * medidas.length) return [r.name];
    return splitName(r.name, mideNombre, extra(r));
  };

  // Lo que sobra a lo ancho se reparte entre las columnas, con tope: en una tabla
  // de nombres cortos no deben quedar las cifras regadas por toda la imagen.
  const nombreReal = Math.max(0, ...filas.map((r) => anchoDeLineas(lineasDe(r), mideNombre, extra(r))));
  const separacion = entre((libre - nombreReal) / Math.max(medidas.length, 1), SEPARACION_MINIMA, Math.max(26, renglon * 0.6));

  let x = xFin;
  const posiciones = [...medidas].reverse().map((col) => {
    const pos = { ...col, fin: x, centro: x - col.ancho / 2, centrada: centrada(col) };
    x -= col.ancho + separacion;
    return pos;
  }).reverse();

  return {
    letras,
    posiciones,
    separacion,
    celda,
    lNombre,
    tallaNombre: nombres.talla,
    lineasDe,
    nombreMax: libre - separacion * medidas.length,
    altoCifra: altoDeLetra(ctx, letras.cifra),
  };
}

// La columna que ordena la tabla lleva su propia franja, de arriba abajo. Va debajo
// de las líneas, que siguen de corrido: se pinta antes que ellas. Toma la mitad de la
// separación de cada lado, y nunca más de lo que le queda hasta la banda: con pocas
// columnas la separación crece, y en el ranking, donde PTS va en la orilla, la franja
// se salía de la cancha.
export function dibujarResaltado(ctx, w, { posiciones, separacion }, y, alto) {
  for (const col of posiciones.filter((c) => c.highlight)) {
    const aire = Math.min(separacion / 2, w - MARGEN - BANDA - col.fin);
    ctx.fillStyle = 'rgba(255, 210, 63, 0.1)';
    ctx.fillRect(col.fin - col.ancho - aire, y, col.ancho + aire * 2, alto);
  }
}

// Las etiquetas de las columnas, en la franja de `alto` que empieza en `y`; la del
// nombre, `primera`, va a la izquierda.
export function dibujarEtiquetas(ctx, { letras, posiciones }, primera, xTexto, y, alto, theme) {
  const base = y + alto / 2 + altoDeLetra(ctx, letras.cabeza) / 2;
  escribir(ctx, primera, xTexto, base, letras.cabeza, GRIS, 'left');
  for (const col of posiciones) {
    const color = col.highlight ? theme.flag : GRIS;
    if (col.centrada) escribir(ctx, col.label, col.centro, base, letras.cabeza, color);
    else escribir(ctx, col.label, col.fin, base, letras.cabeza, color, 'right');
  }
}

// Las cifras de una fila, a media altura de su renglón. Van a la derecha, para que
// unidades y decenas caigan unas sobre otras, salvo las columnas centradas.
export function escribirCifras(ctx, { letras, posiciones, celda, altoCifra }, fila, midY, theme) {
  const base = midY + altoCifra / 2;
  for (const col of posiciones) {
    const texto = celda(col, fila);
    const l = col.highlight ? letras.destacada : letras.cifra;
    const color = col.highlight ? theme.flag : CAL;
    if (col.centrada) escribir(ctx, texto, col.centro, base, l, color);
    else escribir(ctx, texto, col.fin, base, l, color, 'right');
  }
}
