import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const [targetDir, scriptName] = process.argv.slice(2);
if (!targetDir || !scriptName) {
  console.error('Usage: node scripts/run-if-present.mjs <dir> <npm-script>');
  process.exit(1);
}

const pkgPath = path.join(process.cwd(), targetDir, 'package.json');
if (!fs.existsSync(pkgPath)) {
  console.log(`SKIP: ${targetDir}/package.json not created yet (skipping "${scriptName}")`);
  process.exit(0);
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
if (!pkg.scripts || !pkg.scripts[scriptName]) {
  console.log(`SKIP: "${scriptName}" script not defined in ${targetDir}/package.json`);
  process.exit(0);
}

const result = spawnSync('npm', ['run', scriptName], {
  cwd: path.join(process.cwd(), targetDir),
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

process.exit(result.status ?? 1);
