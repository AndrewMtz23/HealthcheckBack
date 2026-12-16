const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const output = path.join(__dirname, 'dist');
fs.rmSync(output, {recursive: true, force: true});
const result = spawnSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', path.join(__dirname, 'tsconfig.json')], {stdio: 'inherit'});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
// Transitional only: preserve unmigrated modules while consumers use one artifact tree.
function copyLegacy(directory) {
  for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
    const source = path.join(directory, entry.name);
    if (entry.isDirectory()) copyLegacy(source);
    else if (entry.name.endsWith('.js')) {
      const target = path.join(output, path.relative(path.join(__dirname, 'src'), source));
      if (fs.existsSync(target)) throw Error('Duplicate notification module: ' + source);
      fs.mkdirSync(path.dirname(target), {recursive: true});
      fs.copyFileSync(source, target);
    }
  }
}
copyLegacy(path.join(__dirname, 'src'));
