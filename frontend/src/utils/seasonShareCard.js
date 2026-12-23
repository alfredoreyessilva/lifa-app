// La imagen de la temporada completa de un equipo: su cancha, vista desde arriba y de
// pie. README, "Las imágenes del calendario".
//
// Las demás imágenes son de una competencia y sus end zones son de nadie. Esta es de un
// equipo, así que la cancha es la suya: las dos end zones van de su color, con su nombre
// rotulado en la de arriba, y su casco en grande sobre el pasto —nunca sobre su color,
// que un casco guinda en una end zone guinda se pierde—. Sale igual para todos, con el
// color que la app ya lee de su logo.
//
// Abajo, un renglón por partido, en el orden del calendario: cuándo, contra quién, dónde
// y cómo quedó, con los puntos del equipo primero. No lleva récord: qué partidos cuentan
// para él lo sabe la tabla de posiciones, no esta lista (los playoffs y los scrimmages no
// cuentan), y una imagen con otro número que la tabla sería peor que una sin número.

import {
  FORMATS, readTheme, ensureFonts, loadImage, loadImageWithin, roundRect,
  BRAND_LOGO_SRC,
} from './shareCardCommon.js';
import {
  NOCHE, CAL, GRIS, GOL, letra, ponerLetra, escribir, medir, altoDeLetra,
  dibujarCasco, dibujarFranjas, dibujarEndZones, dibujarLineasDeYarda, dibujarBandas,
  dibujarTitular, dibujarPieDeZona, acomodarLista, acomodarChico, centrarEnRenglon, enLaCancha,
  ARRIBA, ZONA_ABAJO, MARGEN, BANDA, ORILLA, PADDING_ZONA, CASCO_DE_PORTADA, LINEA_DE_TABLA,
} from './shareCardField.js';
import { imagenAjustada } from './imagenes.js';
import { pinturaDelLogo } from './useTeamPaint.js';
import { cutoffLabel, tableDetail } from './standingsFormat.js';
import { alcanceDelEquipo, faltaAlgo, filasDeTemporada, zonaDeLasHoras } from './calendarImageFormat.js';

// Un escudo que no llega en este tiempo sale con iniciales: una imagen con un logo de
// menos es mejor que un botón que se queda en "Generando imagen…".
const LOGO_TIMEOUT_MS = 8000;

// El alto mínimo de la end zone del nombre y de la portada, la franja del casco.
const ZONA_ARRIBA = { post: 168, story: 256 };
const PORTADA = { post: 210, story: 296 };
// Un renglón no pasa de esto: más alto ya no lleva letra más grande sino aire. Lo que
// sobra es de la portada, hasta su tope, y después de las end zones.
const RENGLON_MAXIMO = { post: 126, story: 160 };
const PORTADA_MAXIMA = { post: 470, story: 620 };
// Desde este alto un renglón lleva dos líneas: abajo de la fecha, su jornada, y abajo del
// rival, dónde se juega. Con más partidos lo de abajo pasa a un lado.
const RENGLON_DOBLE = 48;
const SEPARACION = 12;

const VIVO = '#ff5252';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/** Las medidas: end zones, portada y renglones suman exactamente el alto. */
export function geometriaDeTemporada(formatKey, h, n) {
  const franjas = Math.max(1, n);
  const libre = h - ZONA_ARRIBA[formatKey] - PORTADA[formatKey] - ZONA_ABAJO[formatKey];
  const renglon = Math.floor(Math.min(RENGLON_MAXIMO[formatKey], libre / franjas));
  const sobra = libre - renglon * franjas;
  const portada = Math.min(PORTADA_MAXIMA[formatKey], PORTADA[formatKey] + sobra);
  const resto = sobra - (portada - PORTADA[formatKey]);
  const zonaAbajo = ZONA_ABAJO[formatKey] + Math.floor(resto * 0.4);
  const zonaArriba = h - zonaAbajo - portada - renglon * franjas;
  return {
    arriba: ARRIBA[formatKey], zonaArriba, zonaAbajo, portada, renglon, franjas,
    primera: zonaArriba + portada,
  };
}

// ── La end zone del nombre ──

// El nombre rotulado de banda a banda, como en una cancha de verdad: el largo se ajusta
// al ancho, y el corto, que ya no crece más que el alto de su end zone, se abre entre
// letras. Se centra con todo y su acento.
const AIRE_ENTRE_LETRAS = { min: 0.02, max: 0.34 };

// Va letra por letra y no con el `letterSpacing` del canvas, que Safari no tiene: en un
// iPhone el nombre saldría junto.
function rotularNombre(ctx, w, g, nombre, pintura, theme) {
  const ancho = w - (MARGEN + BANDA + PADDING_ZONA) * 2;
  const alto = g.zonaArriba - GOL - g.arriba;
  const letraDe = (size) => letra(400, size, theme.fontDisplay);
  const { min, max } = AIRE_ENTRE_LETRAS;

  // Todo en altos de letra: se mide a 100 px y se escala.
  const letras = [...nombre.normalize('NFC')];
  const anchos = letras.map((c) => medir(ctx, c, letraDe(100)) / 100);
  const juntas = anchos.reduce((suma, a) => suma + a, 0);
  const huecos = Math.max(letras.length - 1, 0);
  const size = Math.min(ancho / (juntas + min * huecos), (alto * 62) / altoDeLetra(ctx, letraDe(100)));
  const aire = huecos ? clamp(((ancho * 0.94) / size - juntas) / huecos, min, max) : 0;

  const l = letraDe(size);
  ponerLetra(ctx, l);
  const m = ctx.measureText(nombre);
  const base = g.arriba + (alto + m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
  let x = (w - (juntas + aire * huecos) * size) / 2;
  letras.forEach((c, i) => {
    escribir(ctx, c, x, base, l, pintura.tinta, 'left');
    x += (anchos[i] + aire) * size;
  });
}

// ── La portada ──

function dibujarPortada(ctx, w, g, { equipo, logo, header, liga, detalle }, theme) {
  const casco = Math.min(g.portada, 440);
  const cy = g.zonaArriba + g.portada / 2;
  const xCasco = ORILLA + 14 + casco / 2;
  dibujarCasco(ctx, logo.img, equipo, logo.pintura.forma, xCasco, cy, casco, theme, Math.min(1, (casco / CASCO_DE_PORTADA) * 1.4));
  const x = xCasco + casco / 2 + 30;
  const aire = clamp(g.portada * 0.08, 12, 60);
  dibujarTitular(ctx, { x, y: g.zonaArriba + aire, w: w - ORILLA - 14 - x, h: g.portada - aire * 2 }, {
    header: { ...header, year: null },
    logo: liga,
    titulo: ['TEMPORADA', header.year].filter(Boolean).join(' '),
    detalle,
  }, theme);
}

// ── Los renglones ──

// G, P o E, con las mismas tres formas que los resultados recientes de la página de un
// partido: llena la que ganó, en contorno la que perdió y punteada la que empató.
function dibujarLetra(ctx, valor, x, midY, lado, l, theme) {
  const y = midY - lado / 2;
  ctx.save();
  roundRect(ctx, x, y, lado, lado, Math.round(lado * 0.16));
  if (valor === 'G') {
    ctx.fillStyle = theme.flag;
    ctx.fill();
  } else {
    ctx.lineWidth = 2;
    ctx.strokeStyle = valor === 'E' ? 'rgba(243, 246, 241, 0.7)' : 'rgba(243, 246, 241, 0.4)';
    if (valor === 'E') ctx.setLineDash([6, 5]);
    ctx.stroke();
  }
  ctx.restore();
  escribir(ctx, valor, x + lado / 2, midY + altoDeLetra(ctx, l) / 2, l, valor === 'G' ? NOCHE : valor === 'E' ? CAL : GRIS);
}

function dibujarRenglones(ctx, w, g, { filas, logos, zona }, theme) {
  const alto = g.renglon;
  const doble = alto >= RENGLON_DOBLE;
  const letraChica = (size) => letra(500, size, theme.fontEyebrow, 0.03);
  const elMasAncho = (textos, l) => Math.max(0, ...textos.map((t) => medir(ctx, t, l)));
  const xFin = w - ORILLA;

  // La fecha y su jornada.
  const lFecha = letra(600, Math.round(clamp(alto * 0.34, 17, 34)), theme.fontEyebrow, 0.02);
  const lRonda = letraChica(Math.round(clamp(alto * 0.25, 13, 22)));
  const altoFecha = altoDeLetra(ctx, lFecha);
  const altoRonda = altoDeLetra(ctx, lRonda);
  const fechaDe = (f) => (f.fecha || 'Por definir').toUpperCase();
  const anchoFecha = elMasAncho(filas.map(fechaDe), lFecha);
  const anchoRonda = elMasAncho(filas.map((f) => f.ronda.toUpperCase()), lRonda);
  const xRonda = doble ? ORILLA : ORILLA + anchoFecha + SEPARACION;

  // El resultado: la letra y el marcador, con los guiones uno debajo del otro.
  const lMarcador = letra(400, Math.round(clamp(alto * 0.54, 22, 60)), theme.fontDisplay);
  const lHora = letra(400, Math.round(clamp(alto * 0.44, 20, 52)), theme.fontDisplay);
  const lSufijo = letra(500, Math.round(clamp(alto * 0.23, 13, 26)), theme.fontEyebrow);
  const lNota = letraChica(Math.round(clamp(alto * 0.22, 13, 20)));
  const altoMarcador = altoDeLetra(ctx, lMarcador);
  const altoHora = altoDeLetra(ctx, lHora);
  const altoNota = altoDeLetra(ctx, lNota);
  const cuadro = Math.round(clamp(alto * 0.5, 22, 54));
  const lLetra = letra(600, Math.round(cuadro * 0.62), theme.fontEyebrow);
  const cifra = elMasAncho(filas.flatMap((f) => [f.propio, f.ajeno]).filter(Number.isFinite).map(String), lMarcador);
  const aire = clamp(alto * 0.13, 5, 14);
  const xGuion = xFin - cifra - aire * 1.5;
  const xCifras = xGuion - aire * 1.5 - cifra;
  const xLetra = xCifras - clamp(alto * 0.2, 8, 20) - cuadro;
  const espacio = alto * 0.08;
  const hueco = clamp(alto * 0.11, 6, 18);

  const conCifras = (f) => Number.isFinite(f.propio);
  const anchoHora = (f) => medir(ctx, f.cifra, lHora) + espacio + medir(ctx, f.sufijo, lSufijo);
  // Lo que aclara al número: que se está jugando, o que su hora no es la que dice el pie.
  // Va abajo de él o, en un renglón de una línea, a su izquierda.
  const notaDe = (f) => {
    if (f.momento === 'vivo') return 'EN VIVO';
    if (f.momento === 'hora' && f.zona !== zona) return f.zona.toUpperCase();
    if (f.momento === 'sinMarcador') return doble ? 'POR CAPTURAR' : 'MARCADOR POR CAPTURAR';
    return '';
  };
  const anchoResultado = Math.max(...filas.map((f) => {
    if (f.momento === 'final') return xFin - xLetra;
    const nota = medir(ctx, notaDe(f), lNota);
    const numero = f.momento === 'hora' ? anchoHora(f) : conCifras(f) ? xFin - xCifras : 0;
    return doble || !numero || !nota ? Math.max(numero, nota) : numero + SEPARACION + nota;
  }));

  const casco = Math.round(Math.min(alto * 1.02, 132));
  const xCasco = (doble ? ORILLA + Math.max(anchoFecha, anchoRonda) : xRonda + anchoRonda) + 20 + casco / 2;
  const xRival = xCasco + casco / 2 + 14;
  const maxW = xFin - anchoResultado - 24 - xRival;
  const nombres = acomodarLista(ctx, filas.map((f) => f.rival), doble ? maxW : maxW * 0.55, {
    una: Math.round(clamp(alto * (doble ? 0.38 : 0.52), 15, 56)), dos: null, min: doble ? 18 : 13,
  }, theme);
  const tope = Math.round(clamp(alto * 0.26, 14, 23));
  const altoChica = altoDeLetra(ctx, letraChica(tope));
  const altoNombre = nombres.altoDe(filas[0].rival);
  const lugar = centrarEnRenglon(alto, { altoNombre, acento: nombres.acento, hueco, altoChica });

  const dibujarCuando = (f, midY) => {
    const conRonda = doble && f.ronda ? hueco + altoRonda : 0;
    escribir(ctx, fechaDe(f), ORILLA, midY - (altoFecha + conRonda) / 2 + altoFecha, lFecha, f.fecha ? '#ffffff' : GRIS, 'left');
    const base = doble ? midY + (altoFecha + conRonda) / 2 : midY + altoRonda / 2;
    if (f.ronda) escribir(ctx, f.ronda.toUpperCase(), xRonda, base, lRonda, GRIS, 'left');
  };

  // "LOCAL · GASPAR MASS, MONTERREY": si recibe o visita, que es lo primero, y dónde.
  const dibujarRival = (f, y) => {
    const donde = f.deLocal ? 'LOCAL' : 'VISITA';
    const texto = f.sede ? `${donde} · ${f.sede.toUpperCase()}` : donde;
    const primero = { texto: donde, color: CAL };
    if (!doble) {
      const x = xRival + nombres.ancho + SEPARACION;
      const sede = acomodarChico(ctx, texto, xFin - anchoResultado - 24 - x, { tope, min: 13, alto: altoChica }, letraChica);
      nombres.escribir(f.rival, xRival, y + alto / 2, '#ffffff', 'left');
      sede.pintar(x, y + (alto - sede.alto) / 2, 'left', GRIS, primero);
      return;
    }
    const sede = acomodarChico(ctx, texto, maxW, { tope, min: 13, alto: lugar.altoChico }, letraChica);
    const arriba = y + lugar.arriba(altoNombre + hueco + Math.max(altoChica, sede.alto));
    nombres.escribir(f.rival, xRival, arriba + altoNombre / 2, '#ffffff', 'left');
    sede.pintar(xRival, arriba + altoNombre + hueco, 'left', GRIS, primero);
  };

  const dibujarResultado = (f, midY) => {
    const nota = notaDe(f);
    const colorNota = f.momento === 'vivo' ? VIVO : f.momento === 'hora' ? CAL : GRIS;
    if (f.momento === 'final') dibujarLetra(ctx, f.letra, xLetra, midY, cuadro, lLetra, theme);
    if (f.momento === 'sinMarcador' && doble) {
      escribir(ctx, 'MARCADOR', xFin, midY - altoNota * 0.25, lNota, GRIS, 'right');
      escribir(ctx, nota, xFin, midY + altoNota * 1.25, lNota, GRIS, 'right');
      return;
    }
    if (f.momento !== 'hora' && !conCifras(f)) {
      if (nota) escribir(ctx, nota, xFin, midY + altoNota / 2, lNota, colorNota, 'right');
      return;
    }

    const altoNumero = f.momento === 'hora' ? altoHora : altoMarcador;
    // La hora lleva "p.m.", que baja; el marcador es más alto y no deja tanto.
    const debajo = doble && nota ? hueco * (f.momento === 'hora' ? 1 : 0.7) + altoNota : 0;
    const base = midY - (altoNumero + debajo) / 2 + altoNumero;
    if (f.momento === 'hora') {
      escribir(ctx, f.sufijo, xFin, base, lSufijo, GRIS, 'right');
      escribir(ctx, f.cifra, xFin - medir(ctx, f.sufijo, lSufijo) - espacio, base, lHora, '#ffffff', 'right');
    } else {
      escribir(ctx, String(f.propio), xGuion - aire * 1.5, base, lMarcador, '#ffffff', 'right');
      escribir(ctx, String(f.ajeno), xGuion + aire * 1.5, base, lMarcador, '#ffffff', 'left');
      ctx.fillStyle = GRIS;
      ctx.fillRect(xGuion - aire / 2, base - altoMarcador / 2 - 2, aire, 4);
    }
    if (!nota) return;
    if (doble) {
      const enVivo = f.momento === 'vivo';
      escribir(ctx, nota, enVivo ? xGuion : xFin, base + debajo, lNota, colorNota, enVivo ? 'center' : 'right');
    } else {
      const x = (f.momento === 'hora' ? xFin - anchoHora(f) : xCifras) - SEPARACION;
      escribir(ctx, nota, x, midY + altoNota / 2, lNota, colorNota, 'right');
    }
  };

  filas.forEach((f, i) => {
    const y = g.primera + i * alto;
    const midY = y + alto / 2;
    const logo = logos.get(f.rival);
    dibujarCasco(ctx, logo?.img, f.rival, logo?.pintura.forma || 'disco', xCasco, midY, casco, theme, (casco / CASCO_DE_PORTADA) * 2);
    dibujarCuando(f, midY);
    dibujarRival(f, y);
    dibujarResultado(f, midY);
  });
}

/**
 * Genera la imagen de la temporada de un equipo.
 * @param {{name:string, logo?:string, color?:string}} equipo
 * @param {Array} matches  sus partidos, en el orden del calendario
 * @param {'post'|'story'} formatKey
 * @param {{header?:{league?:string, tournament?:string, year?:number, context?:string, leagueLogo?:string}, equipos?:Array, date?:Date}} options
 *   `equipos` son los del calendario, con su logo de local: el de visitante mira hacia el
 *   otro lado, y en una lista los cascos saldrían encontrados. `date` es la fecha de corte.
 * @returns {Promise<Blob>}
 */
export async function generateSeasonCard(equipo, matches, formatKey, { header = {}, equipos = [], date = new Date() } = {}) {
  const format = FORMATS[formatKey] || FORMATS.post;
  const clave = FORMATS[formatKey] ? formatKey : 'post';
  const theme = readTheme();
  const { width: w, height: h } = format;
  const now = date.getTime();
  const filas = filasDeTemporada(equipo.name, matches, now);
  const g = geometriaDeTemporada(clave, h, filas.length);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  await ensureFonts();
  const urlDe = new Map(equipos.map((e) => [e.name, e.logo]));
  const rivales = [...new Set(filas.map((f) => f.rival))];
  const ladoEscudo = g.renglon > 64 ? 320 : 160;
  const cargar = async (url, lado, color) => {
    const [img, pintura] = await Promise.all([
      loadImageWithin(imagenAjustada(url, lado), LOGO_TIMEOUT_MS),
      pinturaDelLogo(url, color, LOGO_TIMEOUT_MS),
    ]);
    return { img, pintura };
  };
  const [liga, marca, logo, ...deRivales] = await Promise.all([
    loadImageWithin(imagenAjustada(header.leagueLogo, 240), LOGO_TIMEOUT_MS),
    loadImage(BRAND_LOGO_SRC),
    cargar(equipo.logo, 640, equipo.color),
    ...rivales.map((r) => cargar(urlDe.get(r), ladoEscudo, null)),
  ]);
  const logos = new Map(rivales.map((r, i) => [r, deRivales[i]]));
  const zona = zonaDeLasHoras(matches, now);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = NOCHE;
  ctx.fillRect(0, 0, w, h);
  const portada = { zonaArriba: g.zonaArriba, franja: g.portada, franjas: 1 };
  const renglones = { zonaArriba: g.primera, franja: g.renglon, franjas: g.franjas };
  dibujarFranjas(ctx, w, portada);
  dibujarFranjas(ctx, w, renglones);
  dibujarLineasDeYarda(ctx, w, portada, LINEA_DE_TABLA);
  dibujarLineasDeYarda(ctx, w, renglones, LINEA_DE_TABLA);
  ctx.fillStyle = CAL;
  ctx.fillRect(MARGEN + BANDA, g.primera - 2, w - (MARGEN + BANDA) * 2, 4);
  dibujarEndZones(ctx, w, h, g, logo.pintura.fondo);
  dibujarBandas(ctx, w, h);

  rotularNombre(ctx, w, g, equipo.name, logo.pintura, theme);
  dibujarPortada(ctx, w, g, {
    equipo: equipo.name,
    logo,
    header,
    liga,
    detalle: [alcanceDelEquipo(matches), tableDetail({}, header.context)].filter(Boolean).join(', '),
  }, theme);
  if (filas.length) enLaCancha(ctx, w, h, g, () => dibujarRenglones(ctx, w, g, { filas, logos, zona }, theme));
  dibujarPieDeZona(ctx, w, h, g, clave, {
    marca,
    izquierda: faltaAlgo(matches, now) ? cutoffLabel(date) : '',
    derecha: zona,
  }, theme, logo.pintura.tinta);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.95));
}
