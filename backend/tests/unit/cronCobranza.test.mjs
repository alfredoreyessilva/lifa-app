// El bloque diario del cron no puede cerrar el día si una fase falló (PD-33).
// Hasta el 2026-12-06 los dos recordatorios de cobranza se tragaban su error y
// `runOncePerDay` marcaba el día como hecho: esos avisos se perdían sin que
// nadie se enterara. Aquí se prueba con una base de mentira que anota cada
// consulta; el SQL de verdad se corrió contra desarrollo-local dentro de una
// transacción con ROLLBACK (ver docs/CHANGELOG.md, 2026-12-06).

import test from 'node:test';
import assert from 'node:assert/strict';

import { runOncePerDay, MOTIVO_SIN_TERMINAR } from '../../src/utils/cronSchedule.js';
import { runBillingReminders, runPlayerBillingReminders } from '../../src/utils/billingReminders.js';
import { cobranzaDiaria, cobranzaTerminada, ERRORES_DE_COBRANZA } from '../../src/utils/cobranzaDiaria.js';

// Una base que contesta lo que se le pide y anota qué se le mandó.
function baseDeMentira({ reclama = true, falla = null } = {}) {
  const consultas = [];
  const responder = (sql, params) => {
    consultas.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
    if (falla && falla.test(sql)) throw new Error('Connection terminated unexpectedly');
  };
  return {
    consultas,
    prepare(sql) {
      return {
        async get(...params) {
          responder(sql, params);
          if (/INSERT INTO cron_runs \(phase, ran_on\)/.test(sql)) return reclama ? { id: 7 } : undefined;
          return undefined;
        },
        async all(...params) { responder(sql, params); return []; },
        async run(...params) { responder(sql, params); return { changes: 1 }; },
      };
    },
  };
}

const cierres = (db) => db.consultas.filter((c) => /^UPDATE cron_runs SET/.test(c.sql));

test('una corrida que terminó cierra el día con su resultado', async () => {
  const db = baseDeMentira();
  const r = await runOncePerDay(db, 'cobranza', async () => ({ monthly_charges_error: null }), {
    terminada: (res) => !res.monthly_charges_error,
  });
  assert.deepEqual(r, { corrio: true, motivo: null, resultado: { monthly_charges_error: null } });
  const [cierre] = cierres(db);
  assert.match(cierre.sql, /finished_at = NOW\(\)/);
  assert.deepEqual(cierre.params, [JSON.stringify({ monthly_charges_error: null }), 7]);
});

test('una corrida que volvió con un error guarda el resultado pero deja el día abierto', async () => {
  const db = baseDeMentira();
  const resultado = { billing_reminders_error: 'Connection terminated unexpectedly' };
  const r = await runOncePerDay(db, 'cobranza', async () => resultado, {
    terminada: (res) => !res.billing_reminders_error,
  });
  assert.deepEqual(r, { corrio: true, motivo: MOTIVO_SIN_TERMINAR, resultado });
  const [guardado, ...otros] = cierres(db);
  assert.equal(otros.length, 0);
  assert.doesNotMatch(guardado.sql, /finished_at/, 'sin finished_at, la siguiente llamada la retoma');
  assert.deepEqual(guardado.params, [JSON.stringify(resultado), 7]);
  assert.ok(!db.consultas.some((c) => /^DELETE/.test(c.sql)), 'no se borra: el panel enseña el error');
});

test('sin `terminada`, una corrida que no lanza cierra el día como antes', async () => {
  const db = baseDeMentira();
  await runOncePerDay(db, 'otra', async () => ({ error: 'lo que sea' }));
  assert.match(cierres(db)[0].sql, /finished_at = NOW\(\)/);
});

test('una tarea que lanza suelta la reclamación y el error sigue subiendo', async () => {
  const db = baseDeMentira();
  await assert.rejects(
    runOncePerDay(db, 'cobranza', async () => { throw new Error('se cayó'); }),
    /se cayó/,
  );
  assert.ok(db.consultas.some((c) => /^DELETE FROM cron_runs WHERE id = \? AND finished_at IS NULL/.test(c.sql)));
  assert.equal(cierres(db).length, 0);
});

test('si alguien más ya corrió hoy, no se corre la tarea', async () => {
  const db = baseDeMentira({ reclama: false });
  let corrio = false;
  const r = await runOncePerDay(db, 'cobranza', async () => { corrio = true; return {}; });
  assert.equal(corrio, false);
  assert.deepEqual(r, { corrio: false, motivo: 'ya corrió hoy', resultado: null });
});

test('los recordatorios de la liga devuelven su error en vez de tragárselo', async () => {
  const bien = await runBillingReminders(baseDeMentira());
  assert.deepEqual(bien, { dueSoon: 0, overdue: 0, error: null });

  const db = baseDeMentira({ falla: /FROM team_ledger_entries/ });
  const mal = await runBillingReminders(db);
  assert.deepEqual(mal, { dueSoon: 0, overdue: 0, error: 'Connection terminated unexpectedly' });
});

test('los recordatorios de cuotas del club también', async () => {
  const bien = await runPlayerBillingReminders(baseDeMentira());
  assert.deepEqual(bien, { dueSoon: 0, overdue: 0, error: null });

  const mal = await runPlayerBillingReminders(baseDeMentira({ falla: /FROM club_ledger_entries/ }));
  assert.deepEqual(mal, { dueSoon: 0, overdue: 0, error: 'Connection terminated unexpectedly' });
});

test('el bloque diario corre las tres fases aunque una falle, y dice cuál', async () => {
  // Falla solo la de la liga; las cuotas del club y la mensualidad siguen.
  const db = baseDeMentira({ falla: /FROM team_ledger_entries/ });
  const r = await cobranzaDiaria(db);
  assert.equal(r.billing_reminders_error, 'Connection terminated unexpectedly');
  assert.equal(r.player_billing_reminders_error, null);
  assert.deepEqual(r.billing_reminders, { dueSoon: 0, overdue: 0 }, 'los conteos van sin el error');
  assert.ok(db.consultas.some((c) => /FROM club_ledger_entries/.test(c.sql)), 'corrieron las cuotas del club');
  assert.ok(db.consultas.some((c) => /DELETE FROM cron_runs WHERE ran_on </.test(c.sql)), 'y la poda');
  assert.equal(cobranzaTerminada(r), false);
  for (const clave of ERRORES_DE_COBRANZA) assert.ok(clave in r, `el resultado trae ${clave}`);
});

test('el día termina solo si ninguna de las tres fases devolvió error', () => {
  assert.equal(cobranzaTerminada({ billing_reminders_error: null, player_billing_reminders_error: null, monthly_charges_error: null }), true);
  for (const clave of ERRORES_DE_COBRANZA) {
    assert.equal(cobranzaTerminada({ [clave]: 'falló' }), false, clave);
  }
  // Una corrida guardada antes del 2026-12-06 no trae las dos claves nuevas.
  assert.equal(cobranzaTerminada({ monthly_charges_error: null }), true);
});
