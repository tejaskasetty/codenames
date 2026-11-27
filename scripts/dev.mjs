import { spawn } from 'node:child_process';
const commands = [
  ['node_modules/tsx/dist/cli.mjs', 'watch', 'apps/server/local.ts'],
  ['node_modules/vite/bin/vite.js', '--host', '0.0.0.0'],
];
const children = commands.map(args => spawn(process.execPath, args, { stdio: 'inherit', env: process.env }));
let stopping = false;
function stop(code = 0) { if (stopping) return; stopping = true; for (const child of children) child.kill('SIGTERM'); setTimeout(() => process.exit(code), 250).unref(); }
for (const child of children) child.on('exit', code => { if (!stopping) stop(code || 0); });
process.on('SIGINT', () => stop()); process.on('SIGTERM', () => stop());
