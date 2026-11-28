import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const root = process.cwd();
if (!existsSync(join(root, 'ios')) || !readdirSync(join(root, 'ios')).some(name => name.endsWith('.xcodeproj'))) throw new Error('Generate the native project with npm run native:generate first.');
const run = (file, args, options = {}) => {
  const result = spawnSync(file, args, { cwd: root, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr?.toString() || `${file} failed`);
  return result.stdout;
};
const revision = run('git', ['rev-parse', 'HEAD']).trim();
const temporary = mkdtempSync(join(tmpdir(), 'field-office-ios-'));
const source = join(temporary, 'field-office-ios-source');
const output = resolve(root, 'builds/ios/field-office-ios-source.zip');
mkdirSync(source); mkdirSync(resolve(root, 'builds/ios'), { recursive: true });
try {
  // Package one committed revision, excluding unrelated edits in the shared workspace.
  const archive = run('git', ['archive', '--format=tar', revision], { encoding: null });
  run('tar', ['-xf', '-', '-C', source], { input: archive });
  cpSync(join(root, 'ios'), join(source, 'ios'), { recursive: true, filter: path => !['Pods', 'build', '.xcode.env.local', 'xcuserdata'].includes(basename(path)) });
  writeFileSync(join(source, 'BUILD-SOURCE.json'), JSON.stringify({ revision, generatedAt: new Date().toISOString(), artifact: 'iOS source project; not an installable IPA', deviceBuild: 'npm ci && npm run build:ios:device', simulatorBuild: 'npm ci && npm run build:ios' }, null, 2) + '\n');
  const archivePath = join(temporary, 'field-office-ios-source.zip');
  run('zip', ['-q', '-r', archivePath, 'field-office-ios-source'], { cwd: temporary });
  renameSync(archivePath, output);
} finally { rmSync(temporary, { recursive: true, force: true }); }
console.log(`iOS source archive: ${output}\nSource revision: ${revision}\nUncommitted workspace edits are not included. Xcode and Apple signing are required for a standalone iPhone app.`);
