const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const output = path.join(__dirname, 'dist');
fs.rmSync(output, {recursive: true, force: true});
const result = spawnSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', path.join(__dirname, 'tsconfig.json')], {stdio: 'inherit'});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
