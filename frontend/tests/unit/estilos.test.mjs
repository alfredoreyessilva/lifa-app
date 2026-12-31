// Los estilos de la app viven por tema en src/styles/ y styles.css solo dice en qué
// orden se cargan (PD-28). Un archivo que nadie agregó a la lista no da error: la
// pantalla sale sin sus estilos. Y una regla suelta en styles.css quedaría después de
// todos los archivos, sin que se note.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = new URL('../../src/', import.meta.url);
const hoja = fs.readFileSync(new URL('styles.css', SRC), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const cargados = [...hoja.matchAll(/@import '\.\/styles\/([\w-]+\.css)';/g)].map((m) => m[1]);

test('cada archivo de src/styles/ se carga, y una sola vez', () => {
  assert.deepEqual([...cargados].sort(), fs.readdirSync(new URL('styles/', SRC)).sort());
});

test('styles.css no tiene reglas: solo el orden', () => {
  assert.equal(hoja.replace(/@import '[^']+';/g, '').trim(), '');
});

test('los colores y las medidas se cargan antes que todo lo demás', () => {
  assert.equal(cargados[0], 'base.css');
});
