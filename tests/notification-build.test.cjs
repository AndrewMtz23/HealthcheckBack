const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawnSync} = require('node:child_process');
const service = path.resolve(__dirname, '../services/notification-service');

test('a clean notification build removes stale output and preserves delivery policy', t => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'notification-build-'));
  t.after(() => fs.rmSync(fixture, {recursive: true, force: true}));
  fs.cpSync(path.join(service, 'src'), path.join(fixture, 'src'), {recursive: true});
  for (const file of ['build.cjs', 'tsconfig.json']) fs.copyFileSync(path.join(service, file), path.join(fixture, file));
  fs.symlinkSync(path.join(service, 'node_modules'), path.join(fixture, 'node_modules'), 'junction');
  const result = spawnSync(process.execPath, [path.join(fixture, 'build.cjs')], {cwd: fixture, encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(fs.existsSync(path.join(fixture, 'dist/app.js')), true);
  assert.equal(fs.existsSync(path.join(fixture, 'dist/types/delivery.js')), true);
  const stale = path.join(fixture, 'dist/stale-build-file.js');
  fs.writeFileSync(stale, 'throw Error("stale")');
  const rebuilt = spawnSync(process.execPath, [path.join(fixture, 'build.cjs')], {cwd: fixture, encoding: 'utf8'});
  assert.equal(rebuilt.status, 0, rebuilt.stderr || rebuilt.stdout);
  assert.equal(fs.existsSync(stale), false);
  const {deliveryWindow, retryOutcome} = require(path.join(fixture, 'dist/services/delivery-policy'));
  assert.equal(deliveryWindow('diaria', new Date('2026-10-09T15:00:00Z')).until.toISOString(), '2026-10-09T15:00:00.000Z');
  assert.equal(retryOutcome({code:'ETIMEDOUT'}, 1).state, 'uncertain');
});

test('every application module is compiled from TypeScript', () => {
  const files = fs.readdirSync(path.join(service, 'src'), {recursive:true});
  assert.deepEqual(files.filter(file => file.endsWith('.js')), []);
  for (const file of files.filter(file => file.endsWith('.ts'))) {
    assert.ok(fs.existsSync(path.join(service, 'dist', file.replace(/\.ts$/, '.js'))), file);
  }
});
