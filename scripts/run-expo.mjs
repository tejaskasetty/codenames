import { spawnSync, spawn } from 'node:child_process';
const assets = spawnSync(process.execPath, ['scripts/build-host-assets.mjs'], { stdio: 'inherit' });
if (assets.status !== 0) process.exit(assets.status || 1);
const expo = spawn(process.execPath, ['node_modules/expo/bin/cli', ...process.argv.slice(2)], { stdio: 'inherit' });
expo.on('exit', code => process.exit(code || 0));
