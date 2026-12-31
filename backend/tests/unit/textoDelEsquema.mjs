// Los archivos de config/schema/ pegados en su orden, para las pruebas que leen el
// esquema como texto. Que el orden del número sea el que de verdad se corre lo
// comprueba esquema.test.mjs.
import fs from 'node:fs';

const CARPETA = new URL('../../src/config/schema/', import.meta.url);

export const archivosDelEsquema = () => fs.readdirSync(CARPETA).filter((f) => f !== 'index.js').sort();

export const textoDelEsquema = () => archivosDelEsquema()
  .map((f) => fs.readFileSync(new URL(f, CARPETA), 'utf8')).join('\n');

export const textoDelIndice = () => fs.readFileSync(new URL('index.js', CARPETA), 'utf8');
