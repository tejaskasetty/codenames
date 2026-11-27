import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, cpSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const env = { ...process.env, EXPO_NO_TELEMETRY: '1' };
const run = (file, args, cwd = root) => {
  const result = spawnSync(file, args, { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
};
run(process.execPath, ['scripts/native-assets.mjs']);
run(process.execPath, ['node_modules/expo/bin/cli', 'prebuild', '--platform', 'ios', '--no-install', '--no-clean']);
const xcode = spawnSync('xcodebuild', ['-version'], { env, encoding: 'utf8' });
if (xcode.status !== 0) {
  console.error('The iOS project is generated, but a compiled iPhone app requires full Xcode. Only Command Line Tools are installed here. Install/select Xcode, then rerun this command. Physical iPhone installation also needs Apple signing. See docs/mobile-builds.md.');
  process.exit(2);
}
if (process.argv.includes('--device')) {
  // A Release device build embeds JavaScript and runs without the development server.
  run(process.execPath, ['node_modules/expo/bin/cli', 'run:ios', '--device', '--configuration', 'Release', '--no-bundler', '--output', resolve(root, 'builds/ios/device')]);
  process.exit(0);
}
run('pod', ['install'], resolve(root, 'ios'));
const derived = resolve(root, 'builds/ios/DerivedData');
run('xcodebuild', ['-workspace', 'ios/TheFieldOffice.xcworkspace', '-scheme', 'TheFieldOffice', '-configuration', 'Release', '-sdk', 'iphonesimulator', '-destination', 'generic/platform=iOS Simulator', '-derivedDataPath', derived, 'CODE_SIGNING_ALLOWED=NO', 'build']);
const app = resolve(derived, 'Build/Products/Release-iphonesimulator/TheFieldOffice.app');
if (!existsSync(app)) throw new Error('The iOS build finished without the expected app bundle.');
const output = resolve(root, 'builds/ios/field-office-simulator.app'); mkdirSync(resolve(root, 'builds/ios'), { recursive: true }); cpSync(app, output, { recursive: true });
console.log(`iOS Simulator app: ${output}`);
console.log('A simulator app cannot install on an iPhone. Use Xcode signing for a physical device, as described in docs/mobile-builds.md.');
