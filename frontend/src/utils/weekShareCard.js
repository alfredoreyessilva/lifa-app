// La imagen de una jornada completa: la cancha de pie de la tabla de posiciones, con un
// partido en cada franja y sus días separados. README, "Las imágenes del calendario".
//
// Un partido se lee como en su tarjeta del calendario: el local a la izquierda, el
// visitante a la derecha y en medio la hora o el marcador. Con dieciséis partidos cada
// uno es un renglón; con tres o cuatro hay alto para poner cada nombre debajo de su
// casco, y la franja es la tarjeta en grande.
//
// Es la imagen de una competencia, no de un equipo: las end zones son neutras y todos
// los partidos van iguales. Lo que dice sale de calendarImageFormat.js, y aquí solo se
// dibuja, con canvas 2D en el navegador de quien la pide. No toca el backend.

import {
  FORMATS, readTheme, ensureFonts, loadImage, loadImageWithin, ellipsize,
  BRAND_LOGO_SRC,
} from './shareCardCommon.js';
import {
  NOCHE, CAL, GRIS, letra, ponerLetra, escribir, medir, altoDeLetra,
  dibujarCasco, dibujarFranjas, dibujarEndZones, dibujarLineasDeYarda, dibujarBandas,
  dibujarCabecera, dibujarPieDeZona, acomodarLista, acomodarChico, centrarEnRenglon, partirEnDos, enLaCancha,
  ARRIBA, ZONA_ABAJO, MARGEN, BANDA, ORILLA, CASCO_DE_PORTADA, LINEA_DE_TABLA,
} from './shareCardField.js';
import { imagenAjustada } from './imagenes.js';
import { pinturaDelLogo } from './useTeamPaint.js';
import { cutoffLabel, tableDetail } from './standingsFormat.js';
import { jornadaLabel, sedeDelPartido } from './matchDisplay.js';
import { matchScopeLabel } from './matchScope.js';
import { faltaAlgo, momentoDelPartido, partidosPorDia, zonaDeLasHoras } from './calendarImageFormat.js';

// Un escudo que no llega en este tiempo sale con iniciales: una imagen con un logo de
// menos es mejor que un botón que se queda en "Generando imagen…".
const LOGO_TIMEOUT_MS = 8000;

// El alto mínimo de la end zone de arriba, la del título, y el de la banda de cada día.
const ZONA_ARRIBA = { post: 208, story: 310 };
const BANDA_DE_DIA = { post: 38, story: 48 };
// Desde este alto un partido se apila: el nombre va debajo de su casco. Y desde este
// otro, la sede tiene su propia línea debajo del marcador.
const FRANJA_APILADA = 250;
const FRANJA_CON_PLACA = 88;
// Una franja no pasa de esto, y la cancha nunca se queda con menos de esta parte de lo
// que hay entre las dos end zones: lo mismo que en la tabla.
const FRANJA_MAXIMA = { post: 330, story: 400 };
const CANCHA_MINIMA = 0.75;
// Por debajo de esto ya no cabe el renglón chico con la sede.
const FRANJA_CON_SEDE = 46;
// Una franja muy alta se corta en varias, para que el pasto no se vea liso.
const CORTE_DEL_PASTO = 170;

const YARDA_TENUE = 'rgba(255, 255, 255, 0.1)';
const VIVO = '#ff5252';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/**
 * Las medidas. `porDia` es cuántos partidos hay cada día: bandas, franjas y end zones
 * suman exactamente el alto. La banda de un día nunca es más alta que un partido: con
 * cuarenta repartidos en ocho días, las bandas se quedarían con el espacio.
 */
export function geometriaDeJornada(formatKey, h, porDia) {
  const n = Math.max(1, porDia.reduce((suma, k) => suma + k, 0));
  const cancha = h - ZONA_ARRIBA[formatKey] - ZONA_ABAJO[formatKey];
  const banda = Math.min(BANDA_DE_DIA[formatKey], Math.floor(cancha / (n + porDia.length)));
  const bandas = banda * porDia.length;
  const tope = Math.max(FRANJA_MAXIMA[formatKey], (cancha * CANCHA_MINIMA - bandas) / n);
  const franja = Math.floor(Math.min(tope, (cancha - bandas) / n));
  const alto = bandas + franja * n;
  const zonaAbajo = ZONA_ABAJO[formatKey] + Math.floor((cancha - alto) * 0.4);
  const zonaArriba = h - zonaAbajo - alto;

  let y = zonaArriba;
  const dias = porDia.map((partidos) => {
    const dia = { y, partidos, primera: y + banda };
    y += banda + franja * partidos;
    return dia;
  });
  return {
    arriba: ARRIBA[formatKey], cabeza: 0, zonaArriba, zonaAbajo, banda, franja, dias,
  };
}

// ── Los textos chicos de un partido ──

const PUNTO = ' · ';
const textoDe = (partes) => partes.map((p) => p.texto).join(PUNTO);

// Las partes seguidas y centradas en `cx`. La última, la sede, es la que se recorta si ni
// a la letra más chica cabe todo.
function escribirPartes(ctx, partes, cx, base, l, maxW) {
  if (!partes.length) return;
  const previas = partes.slice(0, -1);
  const ultima = partes[partes.length - 1];
  ponerLetra(ctx, l);
  const anchoAntes = ctx.measureText(previas.map((p) => p.texto + PUNTO).join('')).width;
  const fin = ellipsize(ctx, ultima.texto, maxW - anchoAntes);
  let x = cx - (anchoAntes + ctx.measureText(fin).width) / 2;
  for (const p of previas) {
    escribir(ctx, p.texto, x, base, l, p.color, 'left');
    x += ctx.measureText(p.texto).width;
    escribir(ctx, PUNTO, x, base, l, GRIS, 'left');
    x += ctx.measureText(PUNTO).width;
  }
  escribir(ctx, fin, x, base, l, ultima.color, 'left');
}

// La letra chica más grande con la que caben todos los que caben a la mínima.
function tallaChica(ctx, textos, maxW, base, min, letraDe) {
  const medibles = textos.filter((t) => medir(ctx, t, letraDe(min)) <= maxW);
  let size = Math.round(base);
  while (size > min && medibles.some((t) => medir(ctx, t, letraDe(size)) > maxW)) size -= 1;
  return size;
}

// ── El centro: la hora o el marcador ──

function letrasDelCentro(alto, theme) {
  return {
    marcador: letra(400, Math.round(alto), theme.fontDisplay),
    hora: letra(400, Math.round(alto * 0.84), theme.fontDisplay),
    sufijo: letra(500, Math.max(13, Math.round(alto * 0.42)), theme.fontEyebrow),
    nota: letra(500, Math.round(clamp(alto * 0.4, 14, 26)), theme.fontEyebrow, 0.04),
    // Del guion a cada cifra, y de la hora a su "p.m."
    aire: alto * 0.34,
    espacio: alto * 0.12,
    guion: alto * 0.26,
    grueso: Math.max(3, Math.round(alto * 0.07)),
  };
}

const NOTA = ['MARCADOR', 'POR CAPTURAR'];

function anchoDelCentro(ctx, c, l) {
  if (c.momento === 'hora') return medir(ctx, c.cifra, l.hora) + (c.sufijo ? l.espacio + medir(ctx, c.sufijo, l.sufijo) : 0);
  if (c.momento === 'sinMarcador') return Math.max(...NOTA.map((t) => medir(ctx, t, l.nota)));
  if (c.momento === 'porDefinir' || c.local === null) return medir(ctx, 'VS', l.hora);
  return 2 * (l.aire + Math.max(medir(ctx, String(c.local), l.marcador), medir(ctx, String(c.visita), l.marcador)));
}

function dibujarCentro(ctx, c, cx, midY, l, theme) {
  if (c.momento === 'hora') {
    const cifra = medir(ctx, c.cifra, l.hora);
    const x = cx - anchoDelCentro(ctx, c, l) / 2;
    const base = midY + altoDeLetra(ctx, l.hora) / 2;
    escribir(ctx, c.cifra, x, base, l.hora, '#ffffff', 'left');
    if (c.sufijo) escribir(ctx, c.sufijo, x + cifra + l.espacio, base, l.sufijo, GRIS, 'left');
    return;
  }
  if (c.momento === 'sinMarcador') {
    const alto = altoDeLetra(ctx, l.nota);
    const paso = alto * 1.5;
    NOTA.forEach((t, i) => escribir(ctx, t, cx, midY + alto / 2 + (i - 0.5) * paso, l.nota, GRIS));
    return;
  }
  if (c.momento === 'porDefinir' || c.local === null) {
    escribir(ctx, 'VS', cx, midY + altoDeLetra(ctx, l.hora) / 2, l.hora, GRIS);
    return;
  }

  // Al terminar, el que ganó va en amarillo y el que perdió se apaga. En vivo no: el que
  // va abajo sigue jugando.
  const base = midY + altoDeLetra(ctx, l.marcador) / 2;
  const cifra = (lado, texto, x, align) => {
    const perdio = c.momento === 'final' && c.gana && c.gana !== lado;
    const color = c.momento === 'final' && c.gana === lado ? theme.flag : '#ffffff';
    ctx.save();
    if (perdio) ctx.globalAlpha = 0.5;
    escribir(ctx, texto, x, base, l.marcador, color, align);
    ctx.restore();
  };
  cifra('home', String(c.local), cx - l.aire, 'right');
  cifra('away', String(c.visita), cx + l.aire, 'left');
  ctx.fillStyle = GRIS;
  ctx.fillRect(cx - l.guion / 2, midY - l.grueso / 2, l.guion, l.grueso);
}

// ── Un partido en un renglón ──
//
// Los cascos en las orillas, cada nombre junto al suyo y el marcador en medio.

const letraChica = (theme) => (size) => letra(500, size, theme.fontEyebrow, 0.03);

// Con el doble de sombra de lo que le tocaría por tamaño, para que se despegue del pasto,
// igual que en la tabla.
function dibujarCascos(ctx, w, p, x, cy, casco, theme, escala = (casco / CASCO_DE_PORTADA) * 2) {
  dibujarCasco(ctx, p.logos.home.img, p.home, p.logos.home.forma, x, cy, casco, theme, escala);
  dibujarCasco(ctx, p.logos.away.img, p.away, p.logos.away.forma, w - x, cy, casco, theme, escala);
}

// Muchos partidos: la sede va debajo del local, que es quien recibe, y la conferencia
// debajo del visitante. Así el marcador se queda con todo el alto del renglón.
function acomodarEnRenglon(ctx, w, g, partidos, theme) {
  const alto = g.franja;
  const conChicos = alto >= FRANJA_CON_SEDE;
  const casco = Math.round(Math.min(alto * 1.04, 110));
  const letras = letrasDelCentro(clamp(alto * 0.64, 20, 62), theme);
  const lAclara = letraChica(theme)(Math.round(clamp(alto * 0.24, 13, 18)));
  const centro = Math.max(...partidos.map((p) => Math.max(
    anchoDelCentro(ctx, p.centro, letras),
    p.aclara && conChicos ? medir(ctx, p.aclara.texto, lAclara) : 0,
  ))) + 28;
  const xTexto = ORILLA + casco + 12;
  const maxW = w / 2 - centro / 2 - xTexto;
  const nombres = acomodarLista(ctx, partidos.flatMap((p) => [p.home, p.away]), maxW, {
    una: Math.round(clamp(alto * (conChicos ? 0.42 : 0.56), 14, 46)), dos: null, min: conChicos ? 16 : 13,
  }, theme);
  const hueco = clamp(alto * 0.12, 6, 14);
  const tope = Math.round(clamp(alto * 0.27, 15, 22));
  const altoChica = altoDeLetra(ctx, letraChica(theme)(tope));
  const altoNombre = nombres.altoDe(partidos[0].home);
  const lugar = centrarEnRenglon(alto, { altoNombre, acento: nombres.acento, hueco, altoChica });
  const paraChico = { tope, min: 13, alto: lugar.altoChico };
  const chico = (texto) => (texto && conChicos ? acomodarChico(ctx, texto, maxW, paraChico, letraChica(theme)) : null);

  // Los dos nombres van a la misma altura, aunque a uno le falte su texto de abajo.
  const dibujarLados = (p, y) => {
    const sede = chico(p.sede);
    const alcance = chico(p.alcance);
    const deAbajo = [sede, alcance].filter(Boolean).map((c) => Math.max(altoChica, c.alto));
    const arriba = y + lugar.arriba(altoNombre + (deAbajo.length ? hueco + Math.max(...deAbajo) : 0));
    nombres.escribir(p.home, xTexto, arriba + altoNombre / 2, '#ffffff', 'left');
    nombres.escribir(p.away, w - xTexto, arriba + altoNombre / 2, '#ffffff', 'right');
    sede?.pintar(xTexto, arriba + altoNombre + hueco, 'left', GRIS);
    alcance?.pintar(w - xTexto, arriba + altoNombre + hueco, 'right', GRIS);
  };

  return function pintar(p, y) {
    const midY = y + alto / 2;
    dibujarCascos(ctx, w, p, ORILLA + casco / 2, midY, casco, theme);
    dibujarLados(p, y);
    if (!p.aclara || !conChicos) {
      dibujarCentro(ctx, p.centro, w / 2, midY, letras, theme);
      return;
    }
    const altoCentro = altoDeLetra(ctx, p.centro.momento === 'hora' ? letras.hora : letras.marcador);
    // La hora lleva "p.m.", que baja; el marcador es más alto y no deja tanto.
    const bloque = altoCentro + hueco * (p.centro.momento === 'hora' ? 1 : 0.7) + altoDeLetra(ctx, lAclara);
    const arriba = midY - 1 - bloque / 2;
    dibujarCentro(ctx, p.centro, w / 2, arriba + altoCentro / 2, letras, theme);
    escribir(ctx, p.aclara.texto, w / 2, arriba + bloque, lAclara, p.aclara.color);
  };
}

// Unos cuantos: el renglón alcanza para la sede en su propia línea, de casco a casco.
function acomodarConPlaca(ctx, w, g, partidos, theme) {
  const alto = g.franja;
  const conPlaca = partidos.some((p) => p.placa.length);
  const casco = Math.round(clamp(alto * 0.94, 90, 176));
  const letras = letrasDelCentro(clamp(alto * (conPlaca ? 0.5 : 0.56), 50, 104), theme);
  const centro = Math.max(...partidos.map((p) => anchoDelCentro(ctx, p.centro, letras))) + 40;
  const xTexto = ORILLA + casco + 14;
  const nombres = acomodarLista(ctx, partidos.flatMap((p) => [p.home, p.away]), w / 2 - centro / 2 - xTexto, {
    una: Math.round(clamp(alto * 0.36, 34, 60)), dos: Math.round(clamp(alto * 0.27, 28, 52)), min: 20,
  }, theme);
  const anchoPlaca = w - xTexto * 2;
  const lPlaca = letraChica(theme)(tallaChica(ctx, partidos.map((p) => textoDe(p.placa)), anchoPlaca, clamp(alto * 0.15, 20, 26), 16, letraChica(theme)));
  const altoPlaca = altoDeLetra(ctx, lPlaca);
  const altoArriba = Math.max(altoDeLetra(ctx, letras.marcador), ...partidos.flatMap((p) => [p.home, p.away]).map(nombres.altoDe));
  const hueco = clamp(alto * 0.12, 12, 26);

  return function pintar(p, y) {
    const bloque = altoArriba + (p.placa.length ? hueco + altoPlaca : 0);
    const arriba = y + (alto - bloque) / 2;
    const midY = arriba + altoArriba / 2;
    dibujarCascos(ctx, w, p, ORILLA + casco / 2, y + alto / 2, casco, theme);
    nombres.escribir(p.home, xTexto, midY, '#ffffff', 'left');
    nombres.escribir(p.away, w - xTexto, midY, '#ffffff', 'right');
    dibujarCentro(ctx, p.centro, w / 2, midY, letras, theme);
    escribirPartes(ctx, p.placa, w / 2, arriba + bloque, lPlaca, anchoPlaca);
  };
}

// ── Un partido apilado ──

// Con pocos partidos cada uno es la tarjeta en grande: el casco, debajo su nombre, y en
// medio el marcador.
function acomodarApilado(ctx, w, g, partidos, theme) {
  const alto = g.franja;
  const aire = clamp(alto * 0.05, 12, 30);
  const letras = letrasDelCentro(clamp(alto * 0.36, 76, 150), theme);
  const centro = Math.max(240, ...partidos.map((p) => anchoDelCentro(ctx, p.centro, letras) + 40));
  const lado = (w - ORILLA * 2 - centro) / 2;
  const nombres = acomodarLista(ctx, partidos.flatMap((p) => [p.home, p.away]), lado - 12, {
    una: Math.round(clamp(alto * 0.15, 32, 54)),
    dos: Math.round(clamp(alto * 0.13, 28, 48)),
    min: 22,
  }, theme);
  const altoNombres = Math.max(...partidos.flatMap((p) => [p.home, p.away]).map(nombres.altoDe));

  // La conferencia y la sede van seguidas si caben; si no, la sede baja a su propia línea,
  // y una que ni sola cabe se parte en dos.
  const anchoChico = w - ORILLA * 2 - 20;
  const lChica = letraChica(theme)(Math.round(clamp(alto * 0.075, 20, 28)));
  const altoChica = altoDeLetra(ctx, lChica);
  const pasoChico = altoChica * 1.7;
  const mide = (t) => medir(ctx, t, lChica);
  const lineasDe = (p) => {
    if (!p.placa.length) return [];
    if (mide(textoDe(p.placa)) <= anchoChico) return [p.placa];
    const previas = p.placa.slice(0, -1);
    const ultima = p.placa[p.placa.length - 1];
    const suyas = mide(ultima.texto) <= anchoChico ? [ultima.texto] : partirEnDos(ultima.texto, mide, anchoChico);
    return [...(previas.length ? [previas] : []), ...suyas.map((texto) => [{ ...ultima, texto }])];
  };
  const masLineas = Math.max(...partidos.map((p) => lineasDe(p).length));
  const altoChicas = masLineas ? aire * 1.6 + altoChica + pasoChico * (masLineas - 1) : 0;

  // Un casco no llena su cuadro: el PNG trae vacío arriba y abajo.
  const casco = clamp((alto - aire * 3.9 - altoNombres - altoChicas) / 0.9, 80, Math.min(lado * 0.94, 340));
  const aireNombre = aire * 1.3;
  const bloque = casco * 0.9 + aireNombre + altoNombres + altoChicas;
  const escala = Math.min(1, (casco / CASCO_DE_PORTADA) * 1.5);

  return function pintar(p, y) {
    const arriba = y + (alto - bloque) / 2;
    const cy = arriba + casco * 0.45;
    const midNombre = arriba + casco * 0.9 + aireNombre + altoNombres / 2;
    const xLocal = ORILLA + lado / 2;
    dibujarCascos(ctx, w, p, xLocal, cy, casco, theme, escala);
    nombres.escribir(p.home, xLocal, midNombre, '#ffffff', 'center');
    nombres.escribir(p.away, w - xLocal, midNombre, '#ffffff', 'center');
    dibujarCentro(ctx, p.centro, w / 2, cy, letras, theme);
    lineasDe(p).forEach((partes, i) => {
      const base = arriba + bloque - pasoChico * (masLineas - 1 - i);
      escribirPartes(ctx, partes, w / 2, base, lChica, anchoChico);
    });
  };
}

// ── El día ──

// El día corta la cancha de banda a banda, sobre la noche y con su línea de cal, igual
// que el encabezado de una jornada en el calendario.
function dibujarDia(ctx, w, { y }, alto, titulo, theme) {
  const x = MARGEN + BANDA;
  ctx.fillStyle = NOCHE;
  ctx.fillRect(x, y, w - x * 2, alto);
  ctx.fillStyle = CAL;
  ctx.fillRect(x, y + alto - 3, w - x * 2, 3);
  const l = letra(500, Math.round(alto * 0.6), theme.fontEyebrow, 0.08);
  escribir(ctx, titulo.toUpperCase(), w / 2, y + (alto - 3) / 2 + altoDeLetra(ctx, l) / 2, l, CAL);
}

/**
 * Genera la imagen de una jornada.
 * @param {string} jornada   su `week_label`: "5", "SEMIFINAL"
 * @param {Array} matches    sus partidos, en el orden del calendario
 * @param {'post'|'story'} formatKey
 * @param {{header?:{league?:string, tournament?:string, year?:number, context?:string, leagueLogo?:string}, date?:Date}} options
 *   `date` es la fecha de corte, y la hora contra la que se mide en qué va cada partido.
 * @returns {Promise<Blob>}
 */
export async function generateWeekCard(jornada, matches, formatKey, { header = {}, date = new Date() } = {}) {
  const format = FORMATS[formatKey] || FORMATS.post;
  const clave = FORMATS[formatKey] ? formatKey : 'post';
  const theme = readTheme();
  const { width: w, height: h } = format;
  const now = date.getTime();
  const dias = partidosPorDia(matches, { conAnio: !header.year, now });
  const g = geometriaDeJornada(clave, h, dias.map((d) => d.partidos.length));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  await ensureFonts();
  // Los escudos se le piden a Cloudinary al tamaño en que se pintan, cada uno una vez.
  const ladoEscudo = g.franja >= FRANJA_APILADA ? 640 : g.franja > 64 ? 320 : 160;
  const urls = [...new Set(matches.flatMap((m) => [m.home_logo_url, m.away_logo_url]).filter(Boolean))];
  const [liga, marca, ...resto] = await Promise.all([
    loadImageWithin(imagenAjustada(header.leagueLogo, 240), LOGO_TIMEOUT_MS),
    loadImage(BRAND_LOGO_SRC),
    ...urls.map((u) => loadImageWithin(imagenAjustada(u, ladoEscudo), LOGO_TIMEOUT_MS)),
    // De la lectura del logo solo importa cómo se pone sobre el pasto.
    ...urls.map((u) => pinturaDelLogo(u, null, LOGO_TIMEOUT_MS)),
  ]);
  const logoDe = (url) => {
    const i = urls.indexOf(url);
    return i < 0 ? { img: null, forma: 'disco' } : { img: resto[i], forma: resto[urls.length + i].forma };
  };

  const zona = zonaDeLasHoras(matches, now);
  const partidoDe = (m) => {
    const centro = momentoDelPartido(m, now);
    const alcance = (matchScopeLabel(m) || '').toUpperCase();
    const sede = sedeDelPartido(m).toUpperCase();
    // Lo que aclara al número del centro: que se está jugando, o que su hora no es la
    // que dice el pie.
    let aclara = null;
    if (centro.momento === 'vivo') aclara = { texto: 'EN VIVO', color: VIVO };
    else if (centro.momento === 'hora' && centro.zona !== zona) aclara = { texto: centro.zona.toUpperCase(), color: CAL };
    return {
      home: m.home_team || 'Por definir',
      away: m.away_team || 'Por definir',
      centro,
      aclara,
      alcance,
      sede,
      placa: [aclara, alcance && { texto: alcance, color: CAL }, sede && { texto: sede, color: GRIS }].filter(Boolean),
      logos: { home: logoDe(m.home_logo_url), away: logoDe(m.away_logo_url) },
    };
  };
  const partidos = dias.map((d) => d.partidos.map(partidoDe));

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = NOCHE;
  ctx.fillRect(0, 0, w, h);
  const cortes = Math.max(1, Math.round(g.franja / CORTE_DEL_PASTO));
  for (const dia of g.dias) {
    const pasto = { zonaArriba: dia.primera, franja: g.franja / cortes, franjas: dia.partidos * cortes };
    dibujarFranjas(ctx, w, pasto);
    if (cortes > 1) dibujarLineasDeYarda(ctx, w, pasto, YARDA_TENUE);
    dibujarLineasDeYarda(ctx, w, { zonaArriba: dia.primera, franja: g.franja, franjas: dia.partidos }, LINEA_DE_TABLA);
  }
  dibujarEndZones(ctx, w, h, g);
  g.dias.forEach((dia, i) => dibujarDia(ctx, w, dia, g.banda, dias[i].titulo, theme));
  dibujarBandas(ctx, w, h);

  const acomodar = g.franja >= FRANJA_APILADA ? acomodarApilado
    : g.franja >= FRANJA_CON_PLACA ? acomodarConPlaca : acomodarEnRenglon;
  if (matches.length) {
    const pintar = acomodar(ctx, w, g, partidos.flat(), theme);
    enLaCancha(ctx, w, h, g, () => {
      g.dias.forEach((dia, i) => partidos[i].forEach((p, j) => pintar(p, dia.primera + j * g.franja)));
    });
  }

  dibujarCabecera(ctx, w, g, {
    header,
    logo: liga,
    titulo: jornadaLabel(jornada).toUpperCase(),
    detalle: tableDetail({}, header.context),
  }, theme);
  dibujarPieDeZona(ctx, w, h, g, clave, {
    marca,
    izquierda: faltaAlgo(matches, now) ? cutoffLabel(date) : '',
    derecha: zona,
  }, theme);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.95));
}
