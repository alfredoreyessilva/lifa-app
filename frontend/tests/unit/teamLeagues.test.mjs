// Pruebas de utils/teamLeagues.js: en qué ligas juega un equipo, como lo dice su
// propio panel. Correr con: npm test
//
// Lo que importa: que la liga que lo creó (`league_id`) no se confunda con las
// ligas en las que juega, y que el panel no se quede sin pestañas durante los
// minutos en que el frontend nuevo le habla al backend anterior.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  choosesHome, hasLeagueAccount, isIndependent, leagueAccountSummary, leaguesLabel, leaguesOf,
} from '../../src/utils/teamLeagues.js';

const ONEFA = { id: 1, name: 'ONEFA', slug: 'onefa' };
const LFA = { id: 2, name: 'LFA', slug: 'lfa' };

test('las ligas son en las que juega, no la que lo creó', () => {
  const equipo = { league_id: 1, league_name: 'ONEFA', leagues: [LFA] };
  assert.deepEqual(leaguesOf(equipo), [LFA]);
  assert.equal(leaguesLabel(equipo), 'LFA');
  assert.equal(isIndependent(equipo), false);
});

test('si la que lo creó lo sacó y no juega en ninguna, es independiente', () => {
  const equipo = { league_id: 1, league_name: 'ONEFA', leagues: [] };
  assert.equal(isIndependent(equipo), true);
  assert.equal(leaguesLabel(equipo), 'Equipo independiente');
});

test('con el backend anterior, que no manda la lista, vale la de siempre', () => {
  const equipo = { league_id: 1, league_name: 'ONEFA', league_slug: 'onefa' };
  assert.deepEqual(leaguesOf(equipo), [ONEFA]);
  assert.equal(hasLeagueAccount(equipo), true);
  assert.equal(leaguesLabel({ league_id: null }), 'Equipo independiente');
  assert.equal(hasLeagueAccount({ league_id: null }), false);
  // Con liga pero sin su nombre no se dice independiente: no se dice nada.
  assert.equal(leaguesLabel({ league_id: 1, league_name: null }), '');
  assert.deepEqual(leaguesOf(null), []);
});

test('salir en el home lo decide el equipo, mientras no juegue en una liga publicada', () => {
  const publicada = { ...ONEFA, is_public: true }, privada = { ...LFA, is_public: false };
  assert.equal(choosesHome({ leagues: [] }), true);
  assert.equal(choosesHome({ leagues: [privada] }), true, 'entrar a una liga sin publicar no le quita la decisión');
  assert.equal(choosesHome({ leagues: [privada, publicada] }), false, 'por una publicada ya sale');
  // El backend anterior no dice si la liga es pública: no se ofrece un botón que
  // podría no hacer nada.
  assert.equal(choosesHome({ leagues: [ONEFA] }), false);
  assert.equal(choosesHome({ league_id: 1, league_name: 'ONEFA' }), false);
  assert.equal(choosesHome({ league_id: null }), true);
});

test('varias ligas se dicen todas', () => {
  assert.equal(leaguesLabel({ leagues: [LFA, ONEFA] }), 'LFA y ONEFA');
  assert.equal(leaguesLabel({ leagues: [LFA, ONEFA, { id: 3, name: 'PFL' }] }), 'LFA, ONEFA y PFL');
});

test('a quien sacaron de una liga y le quedó cuenta, la sigue viendo', () => {
  assert.equal(hasLeagueAccount({ leagues: [], has_league_account: true }), true);
  assert.equal(hasLeagueAccount({ leagues: [], has_league_account: false }), false);
});

test('la cifra "Con tu liga": una sola, sin decir cuál', () => {
  assert.equal(leagueAccountSummary(null), null);
  assert.equal(leagueAccountSummary([]), null);
  assert.deepEqual(leagueAccountSummary([{ name: 'ONEFA', balance: '-1500.50' }]), { label: 'Con tu liga', balance: -1500.5, with: '' });
  assert.deepEqual(leagueAccountSummary([{ name: 'ONEFA', balance: 0 }]), { label: 'Con tu liga', balance: 0, with: '' });
});

test('con varias, lo que debe no se tapa con lo que otra le tenga a favor', () => {
  const cuentas = [
    { name: 'LFA', balance: '2000' }, { name: 'ONEFA', balance: '-1500.10' }, { name: 'PFL', balance: '-0.20' },
  ];
  assert.deepEqual(leagueAccountSummary(cuentas), { label: 'Con tus ligas', balance: -1500.3, with: 'ONEFA y PFL' });
  assert.deepEqual(
    leagueAccountSummary([{ name: 'LFA', balance: 300 }, { name: 'ONEFA', balance: 0 }]),
    { label: 'Con tus ligas', balance: 300, with: 'LFA' },
  );
  assert.deepEqual(
    leagueAccountSummary([{ name: 'LFA', balance: 0 }, { name: 'ONEFA', balance: 0 }]),
    { label: 'Con tus ligas', balance: 0, with: '' },
  );
});
