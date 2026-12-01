// Un mensaje de CFBAMX a una persona (README, "Un mensaje de CFBAMX a una
// persona", 2026-12-01). Le llega a "Mis notificaciones" de esa cuenta y de
// nadie más. Nada lo manda solo: cada mensaje es distinto —el primero fue el
// premio de quien ganó el ranking de predicciones de ONEFA 2026— y lo escribe
// quien lo manda, en un .json FUERA del repositorio, porque lleva datos de
// contacto y el repositorio es público.
//
// Aquí viven las reglas PURAS de lo que se puede mandar. Las usan
// scripts/mandar-mensaje.mjs, que lo escribe, y routes/notifications.js, que lo
// lee.

// Lo que trae el .json. Un campo que no está aquí es un error, no se ignora:
// así un .json de otra versión —con la cuenta adentro, por ejemplo— no se manda
// a medias.
const CAMPOS = ['clave', 'icono', 'titulo', 'cuerpo', 'boton'];
const CAMPOS_DEL_BOTON = ['texto', 'url'];

export const LIMITES = { clave: 60, icono: 8, titulo: 120, cuerpo: 1500, boton: 40 };

// Una por mensaje: la misma clave a la misma persona es el mismo mensaje, y
// mandarlo otra vez corrige el texto en vez de mandar otro.
export function claveValida(valor) {
  return typeof valor === 'string'
    && valor.length <= LIMITES.clave
    && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(valor);
}

// El botón solo puede llevar a WhatsApp o a una pantalla de la app. Se pinta
// como `href` en la bandeja, así que cualquier otra cosa —un `javascript:`, un
// sitio de fuera— no sale, aunque haya llegado a la base.
export function linkDelBoton(valor) {
  const url = typeof valor === 'string' ? valor.trim() : '';
  if (/^https:\/\/wa\.me\/\d{10,15}(\?text=[^\s]*)?$/.test(url)) return url;
  if (/^\/(?![/\\])\S*$/.test(url)) return url;
  return null;
}

const texto = (valor) => (typeof valor === 'string' ? valor.replace(/\r\n?/g, '\n').trim() : '');

/**
 * Revisa el .json de un mensaje.
 *
 * @returns {{ errores: string[], mensaje: null | { clave, titulo, cuerpo, data } }}
 *   `data` es lo que se guarda en `notifications.data`: la clave, y el ícono,
 *   el link y el texto del botón cuando los trae.
 */
export function validarMensaje(entrada) {
  const errores = [];
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) {
    return { errores: ['El mensaje tiene que ser un objeto: { "clave", "titulo", "cuerpo", … }.'], mensaje: null };
  }

  for (const campo of Object.keys(entrada)) {
    if (!CAMPOS.includes(campo)) errores.push(`«${campo}» no va en el mensaje. Los campos son: ${CAMPOS.join(', ')}. La cuenta se dice con --para.`);
  }

  const clave = typeof entrada.clave === 'string' ? entrada.clave.trim() : '';
  if (!claveValida(clave)) {
    errores.push(`La clave va en minúsculas, números y guiones, de hasta ${LIMITES.clave} caracteres (ej. "premio-ranking-2026").`);
  }

  const titulo = texto(entrada.titulo);
  if (!titulo) errores.push('Falta el título.');
  else if (titulo.includes('\n')) errores.push('El título va en un solo renglón.');
  else if (titulo.length > LIMITES.titulo) errores.push(`El título pasa de ${LIMITES.titulo} caracteres.`);

  const cuerpo = texto(entrada.cuerpo);
  if (!cuerpo) errores.push('Falta el texto (cuerpo).');
  else if (cuerpo.length > LIMITES.cuerpo) errores.push(`El texto pasa de ${LIMITES.cuerpo} caracteres.`);

  let icono = null;
  if (entrada.icono != null) {
    icono = texto(entrada.icono);
    if (!icono || icono.length > LIMITES.icono || /\s/.test(icono)) errores.push('El ícono es un emoji, sin espacios.');
  }

  let boton = null;
  if (entrada.boton != null) {
    const b = entrada.boton;
    if (typeof b !== 'object' || Array.isArray(b)) {
      errores.push('El botón es un objeto: { "texto", "url" }.');
    } else {
      for (const campo of Object.keys(b)) {
        if (!CAMPOS_DEL_BOTON.includes(campo)) errores.push(`«boton.${campo}» no va. El botón lleva: ${CAMPOS_DEL_BOTON.join(', ')}.`);
      }
      const etiqueta = texto(b.texto);
      const url = linkDelBoton(b.url);
      if (!etiqueta) errores.push('Falta el texto del botón.');
      else if (etiqueta.length > LIMITES.boton) errores.push(`El texto del botón pasa de ${LIMITES.boton} caracteres.`);
      if (!url) errores.push('El botón solo puede llevar a https://wa.me/<número> o a una pantalla de la app (/…).');
      boton = { texto: etiqueta, url };
    }
  }

  if (errores.length > 0) return { errores, mensaje: null };

  const data = { clave };
  if (icono) data.icon = icono;
  if (boton) {
    data.url = boton.url;
    data.cta = boton.texto;
  }
  return { errores, mensaje: { clave, titulo, cuerpo, data } };
}
