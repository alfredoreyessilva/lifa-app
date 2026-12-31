// El esquema vive en varios archivos (config/schema/, PD-28) y se corre en el orden de
// su index.js. Lo que se arriesga al partirlo no da error al arrancar: un archivo que
// nadie importó no se corre, y uno fuera de lugar pide una columna de una tabla que
// todavía no existe. run() anota la falla y el servidor sirve igual. Esto lo ve antes.
//
// Los pasos se piden con un `run` de mentira que solo los guarda: no hace falta Postgres.

import test from 'node:test';
import assert from 'node:assert/strict';
import ESQUEMA from '../../src/config/schema/index.js';
import { archivosDelEsquema, textoDelIndice } from './textoDelEsquema.mjs';

const pasosDe = async (tramos) => {
  const pasos = [];
  for (const tramo of tramos) await tramo(async (sql) => { pasos.push(sql); });
  return pasos;
};

const sinComentarios = (sql) => sql.replace(/--[^\n]*/g, ' ');

// Las tablas que un paso toca antes de que exista la suya. Dentro de un mismo paso el
// orden también cuenta: 01-base.js crea veinte de un jalón.
function fueraDeLugar(pasos) {
  const existen = new Set();
  const malas = [];
  const PIEZA = /CREATE TABLE IF NOT EXISTS (\w+)|(?:ALTER TABLE(?: IF EXISTS)?|REFERENCES|INSERT INTO|\bON(?= \w+ ?\())\s+(\w+)/g;
  for (const paso of pasos) {
    for (const [, nace, usa] of sinComentarios(paso).matchAll(PIEZA)) {
      if (nace) existen.add(nace);
      else if (usa !== 'CONFLICT' && !existen.has(usa)) malas.push(usa);
    }
  }
  return malas;
}

test('todos los archivos de config/schema/ se corren, en el orden de su número', () => {
  const indice = textoDelIndice();
  const importados = [...indice.matchAll(/^import (\w+) from '\.\/(.+)';/gm)].map(([, nombre, archivo]) => ({ nombre, archivo }));
  assert.deepEqual(importados.map((i) => i.archivo), archivosDelEsquema());

  const lista = [...indice.split('export default [')[1].matchAll(/^\s+(\w+),/gm)].map((m) => m[1]);
  assert.deepEqual(lista, importados.map((i) => i.nombre));
  assert.equal(ESQUEMA.length, lista.length);

  // Dos archivos con el mismo número dejarían el orden al azar del nombre.
  const numeros = importados.map((i) => Number(i.archivo.slice(0, 2)));
  assert.deepEqual(numeros, numeros.map((_, i) => i + 1));
});

test('ningún paso usa una tabla que todavía no existe', async () => {
  const pasos = await pasosDe(ESQUEMA);
  assert.ok(pasos.length >= 300, `solo hay ${pasos.length} pasos`);
  assert.deepEqual(fueraDeLugar(pasos), []);
});

test('el detector sí ve un archivo fuera de lugar', async () => {
  const [base, ...resto] = ESQUEMA;
  assert.ok(fueraDeLugar(await pasosDe([...resto, base])).includes('teams'));
  assert.ok(fueraDeLugar(await pasosDe([base, ...resto.slice(1).reverse()])).length > 0);
});
