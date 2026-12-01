// Pruebas de las reglas de un mensaje de CFBAMX a una persona
// (utils/mensajeDeCfbamx.js; README, "Un mensaje de CFBAMX a una persona").
//
// Lo que se fija aquí es lo que se rompe en silencio:
//
//   1. El link del botón. Se pinta como `href` en la bandeja de alguien: solo
//      WhatsApp o una pantalla de la app, y nada que pueda correr código o
//      sacar a la persona a un sitio de fuera.
//   2. El .json que escribe quien lo manda: un campo de más o uno que falta es
//      un error, no se adivina.
//   3. Lo que se guarda en `notifications.data`, que es lo que lee la bandeja
//      (routes/notifications.js) y pinta el frontend (NotificationCard.jsx).

import test from 'node:test';
import assert from 'node:assert/strict';

import { LIMITES, claveValida, linkDelBoton, validarMensaje } from '../../src/utils/mensajeDeCfbamx.js';

const BASE = {
  clave: 'premio-ranking-2026',
  icono: '🏆',
  titulo: '¡Felicidades! Ganaste el ranking de predicciones',
  cuerpo: 'Te llevas el premio.\n\nEscríbenos por WhatsApp.',
  boton: { texto: 'Escribir por WhatsApp →', url: 'https://wa.me/5215512345678?text=Hola%2C%20soy%20Ana' },
};

// ── 1. El link del botón ──────────────────────────────────────────────────

test('el botón lleva a WhatsApp o a una pantalla de la app', () => {
  assert.equal(linkDelBoton('https://wa.me/5215512345678'), 'https://wa.me/5215512345678');
  assert.equal(linkDelBoton('https://wa.me/529981234567?text=Hola%2C%20soy%20Ana'), 'https://wa.me/529981234567?text=Hola%2C%20soy%20Ana');
  assert.equal(linkDelBoton('  /premios  '), '/premios', 'se recorta');
  assert.equal(linkDelBoton('/torneos/7?rama=17&tab=ranking'), '/torneos/7?rama=17&tab=ranking');
});

test('cualquier otro link no sale', () => {
  for (const malo of [
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:text/html,hola',
    'http://wa.me/5215512345678',          // sin https
    'https://wa.me.evil.com/5215512345678', // no es wa.me
    'https://wa.me/12345',                  // número corto
    'https://wa.me/5215512345678?text=con espacios',
    'https://ejemplo.mx/',
    '//evil.com',                           // relativo al protocolo: sale de la app
    '/\\evil.com',
    'premios',                              // sin la diagonal
    '',
    null,
    undefined,
    42,
  ]) {
    assert.equal(linkDelBoton(malo), null, `«${malo}» no debería salir`);
  }
});

// ── 2. El .json ───────────────────────────────────────────────────────────

test('un mensaje completo pasa, y lo que se guarda es la clave, el ícono y el botón', () => {
  const { errores, mensaje } = validarMensaje(BASE);
  assert.deepEqual(errores, []);
  assert.equal(mensaje.clave, 'premio-ranking-2026');
  assert.equal(mensaje.titulo, BASE.titulo);
  assert.equal(mensaje.cuerpo, BASE.cuerpo);
  assert.deepEqual(mensaje.data, {
    clave: 'premio-ranking-2026',
    icon: '🏆',
    url: BASE.boton.url,
    cta: 'Escribir por WhatsApp →',
  });
});

test('sin ícono ni botón también es un mensaje, y no guarda lo que no trae', () => {
  const { errores, mensaje } = validarMensaje({ clave: 'aviso-1', titulo: 'Hola', cuerpo: 'Un texto.' });
  assert.deepEqual(errores, []);
  assert.deepEqual(mensaje.data, { clave: 'aviso-1' });
});

test('los saltos de línea de Windows se vuelven \\n, y se recortan las orillas', () => {
  const { mensaje } = validarMensaje({ ...BASE, cuerpo: '  Uno.\r\n\r\nDos.  ', titulo: '  Hola  ' });
  assert.equal(mensaje.cuerpo, 'Uno.\n\nDos.');
  assert.equal(mensaje.titulo, 'Hola');
});

test('un campo de más es un error: la cuenta va en --para, no en el .json', () => {
  const { errores, mensaje } = validarMensaje({ ...BASE, usuario: 42 });
  assert.equal(mensaje, null);
  assert.equal(errores.length, 1);
  assert.match(errores[0], /«usuario» no va/);
  assert.match(errores[0], /--para/);

  const conBotonDeMas = validarMensaje({ ...BASE, boton: { ...BASE.boton, color: 'rojo' } });
  assert.match(conBotonDeMas.errores.join(' '), /«boton\.color» no va/);
});

test('lo que falta o se pasa es un error, uno por cosa', () => {
  const vacio = validarMensaje({ clave: '', titulo: '', cuerpo: '' });
  assert.equal(vacio.mensaje, null);
  assert.equal(vacio.errores.length, 3, 'clave, título y cuerpo');

  assert.match(validarMensaje({ ...BASE, titulo: 'Uno\nDos' }).errores[0], /un solo renglón/);
  assert.match(validarMensaje({ ...BASE, titulo: 'x'.repeat(LIMITES.titulo + 1) }).errores[0], /título pasa/);
  assert.match(validarMensaje({ ...BASE, cuerpo: 'x'.repeat(LIMITES.cuerpo + 1) }).errores[0], /texto pasa/);
  assert.match(validarMensaje({ ...BASE, icono: 'dos palabras' }).errores[0], /emoji/);
  assert.match(validarMensaje({ ...BASE, boton: { texto: 'Abrir', url: 'javascript:alert(1)' } }).errores[0], /wa\.me/);
  assert.match(validarMensaje({ ...BASE, boton: { texto: '', url: '/premios' } }).errores[0], /texto del botón/);
  assert.match(validarMensaje({ ...BASE, boton: 'https://wa.me/5215512345678' }).errores[0], /objeto/);
});

test('el mensaje es un objeto', () => {
  for (const malo of [null, undefined, 'hola', 3, ['clave']]) {
    const { errores, mensaje } = validarMensaje(malo);
    assert.equal(mensaje, null);
    assert.equal(errores.length, 1);
  }
});

test('la clave: minúsculas, números y guiones', () => {
  assert.equal(claveValida('premio-ranking-2026'), true);
  assert.equal(claveValida('aviso1'), true);
  for (const mala of ['Premio', 'premio ranking', 'premio--doble', '-premio', 'premio-', 'premio_2026', '', 'x'.repeat(LIMITES.clave + 1), null]) {
    assert.equal(claveValida(mala), false, `«${mala}» no es una clave`);
  }
});
