// Las rutas de `/api/manage` viven en seis archivos (routes/manage/, PD-28).
// Express atiende con la PRIMERA que coincide: si dos archivos definieran la
// misma, uno taparía al otro sin error, y ya no se ve de un vistazo como cuando
// estaban juntas. Esto lo ve por nosotros, y de paso que ninguna se quede sin
// montar ni sin pedir sesión.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Solo para poder importar las rutas: aquí no se firma ni se consulta nada.
process.env.JWT_SECRET ??= 'solo-para-la-prueba';

const { default: manage } = await import('../../src/routes/manage.js');
const { authRequired } = await import('../../src/middleware/auth.js');

const CARPETA = new URL('../../src/routes/manage/', import.meta.url);

const rutasDe = (router) => router.stack.flatMap((capa) => (capa.route
  ? Object.keys(capa.route.methods).map((metodo) => ({
    metodo,
    path: capa.route.path,
    partes: capa.route.path.split('/'),
    pasos: capa.route.stack.map((s) => s.handle),
  }))
  : rutasDe(capa.handle)));

// `/teams/:id` y `/teams/nuevo` también chocan: la primera atiende a las dos.
const chocan = (a, b) => a.metodo === b.metodo
  && a.partes.length === b.partes.length
  && a.partes.every((p, i) => p === b.partes[i] || p.startsWith(':') || b.partes[i].startsWith(':'));

const rutas = rutasDe(manage);
const nombre = (r) => `${r.metodo.toUpperCase()} ${r.path}`;

test('el detector de choques sí ve uno', () => {
  const ruta = (path) => ({ metodo: 'get', path, partes: path.split('/') });
  assert.ok(chocan(ruta('/teams/:id'), ruta('/teams/nuevo')));
  assert.ok(!chocan(ruta('/teams/:id'), ruta('/venues/:id')));
});

test('ninguna ruta de /api/manage tapa a otra', () => {
  const choques = rutas.flatMap((a, i) => rutas.slice(i + 1)
    .filter((b) => chocan(a, b)).map((b) => `${nombre(a)} ↔ ${nombre(b)}`));
  assert.deepEqual(choques, []);
});

test('todo lo que se escribe en routes/manage/ queda montado', () => {
  const escritas = fs.readdirSync(CARPETA)
    .map((archivo) => fs.readFileSync(new URL(archivo, CARPETA), 'utf8'))
    .flatMap((texto) => texto.match(/^router\.(get|post|put|patch|delete)\(/gm) ?? []);
  assert.ok(escritas.length > 0);
  assert.equal(rutas.length, escritas.length);
});

test('todas piden sesión antes que nada', () => {
  assert.deepEqual(rutas.filter((r) => r.pasos[0] !== authRequired).map(nombre), []);
});
