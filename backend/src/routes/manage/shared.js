// Lo que usan varios archivos de routes/manage/: cómo se escribe un campo que no
// vino en la petición y cómo se revisa una lista de links.
import { isValidUrl } from '../../utils/validation.js';

export function toNull(value) {
  return value === undefined ? null : value;
}

// Convierte un array de URLs a texto JSON para guardarlo en una columna
// jsonb — si el valor no vino en la petición, devuelve null (para que el
// COALESCE en el UPDATE conserve el valor que ya existía).
export function toLinksJson(value) {
  if (value === undefined) return null;
  return JSON.stringify(Array.isArray(value) ? value.filter((u) => typeof u === 'string' && u.trim()) : []);
}

// Valida que cada elemento de una lista de links sea una URL válida.
export function validateLinksList(links, label) {
  if (links === undefined) return null;
  if (!Array.isArray(links)) return `${label} debe ser una lista de direcciones web`;
  for (const url of links) {
    if (url && !isValidUrl(url)) return `Uno de los links de ${label} no es una dirección web válida`;
  }
  return null;
}
