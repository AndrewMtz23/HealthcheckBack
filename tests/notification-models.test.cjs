const {test} = require('node:test');
const assert = require('node:assert/strict');
const dist = '../services/notification-service/dist';
const pool = {};
require.cache[require.resolve(dist + '/config/database')] = {exports: {pool}, loaded: true};
require.cache[require.resolve(dist + '/utils/logger')] = {exports: {error() {}}, loaded: true};
const notifications = require(dist + '/models/notification.model');
const preferences = require(dist + '/models/preference.model');

function database(...responses) {
  const calls = [];
  async function query(sql, params) {
    calls.push([sql.trim().split(/\s+/)[0], params]);
    const rows = responses.shift();
    if (rows instanceof Error) throw rows;
    return {rows};
  }
  pool.query = query;
  pool.connect = async () => ({query, release: () => calls.push(['release'])});
  return calls;
}

test('pagination binds the user and offset and converts PostgreSQL counts', async () => {
  const calls = database([], [{count: '11'}]);
  assert.deepEqual(await notifications.getByUser({userId: 7, page: 2, limit: 5}), {
    data: [], pagination: {total: 11, page: 2, limit: 5, total_pages: 3}
  });
  assert.deepEqual(calls, [['SELECT', [7, 5, 5]], ['SELECT', [7]]]);
  database([], [{count: '11x'}]);
  await assert.rejects(notifications.getByUser({userId: 7}), TypeError);
});

const news = {usuario_id: 7, noticia_id: 9, titulo: 'Alerta', mensaje: 'Aviso', tipo: 'email'};

test('bulk creation skips duplicates and commits only new notifications', async () => {
  const calls = database([], [{id: 5}], [], [{id: 8}], []);
  assert.deepEqual(await notifications.createBulkForFalseNews([{...news, usuario_id: 2}, news]),
    [{id: 8, ...news}]);
  assert.deepEqual(calls, [
    ['BEGIN', undefined], ['SELECT', [2, 9]], ['SELECT', [7, 9]],
    ['INSERT', [7, 9, 'Alerta', 'Aviso', 'email']], ['COMMIT', undefined], ['release']
  ]);
});

test('bulk creation rolls back and releases the client on invalid inserted IDs', async () => {
  const calls = database([], [], [{id: null}], []);
  assert.deepEqual(await notifications.createBulkForFalseNews([news]), []);
  assert.deepEqual(calls.slice(-2), [['ROLLBACK', undefined], ['release']]);
});

test('preferences preserve missing rows and topics', async () => {
  const topic = {id: 1, tema_id: 3, tema_nombre: 'Salud'};
  database([], [topic]);
  assert.deepEqual(await preferences.getByUserId(7), {preferences: null, topics: [topic]});
});

test('active users cannot trigger a topic lookup with an invalid ID', async () => {
  const calls = database([{id: null}], []);
  assert.deepEqual(await preferences.getUsersWithActiveNotifications(), []);
  assert.deepEqual(calls, [['SELECT', undefined], ['release']]);
});

test('failed preference updates roll back, release and propagate the original error', async () => {
  const error = new Error('update failed');
  const calls = database([], [{id: 2}], error, []);
  await assert.rejects(preferences.updatePreferences(7, {
    recibir_notificaciones: false, frecuencia_notificaciones: 'diaria', tipo_notificacion: 'email'
  }), error);
  assert.deepEqual(calls.slice(2), [
    ['UPDATE', [false, 'diaria', 'email', 7]], ['ROLLBACK', undefined], ['release']
  ]);
});
