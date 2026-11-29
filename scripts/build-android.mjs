import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

const root = process.cwd();
const env = { ...process.env, EXPO_NO_TELEMETRY: '1' };
env.JAVA_HOME ||= '/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home';
env.ANDROID_HOME ||= resolve(homedir(), 'Library/Android/sdk');
if (!existsSync(resolve(env.JAVA_HOME, 'bin/java')) || !existsSync(env.ANDROID_HOME)) {
  throw new Error('Android build tools are missing. Set JAVA_HOME to JDK 21 and ANDROID_HOME to the Android SDK. See docs/mobile-builds.md.');
}
const run = (file, args, cwd = root) => {
  const result = spawnSync(file, args, { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
};
run(process.execPath, ['scripts/native-assets.mjs']);
run(process.execPath, ['scripts/build-host-assets.mjs']);
run(process.execPath, ['node_modules/expo/bin/cli', 'prebuild', '--platform', 'android', '--no-install', '--no-clean']);
const abis = process.env.FIELD_OFFICE_ANDROID_ABIS || 'arm64-v8a';
run('./gradlew', ['assembleRelease', '--no-daemon', '--max-workers=2', `-PreactNativeArchitectures=${abis}`], resolve(root, 'android'));
const output = resolve(root, 'builds/android'); mkdirSync(output, { recursive: true });
const artifact = resolve(output, `field-office-android-${abis.replaceAll(',', '-')}-preview.apk`);
copyFileSync(resolve(root, 'android/app/build/outputs/apk/release/app-release.apk'), artifact);
run(resolve(env.ANDROID_HOME, 'build-tools/37.0.0/apksigner'), ['verify', '--verbose', artifact]);
console.log(`Installable test APK: ${artifact}`);
console.log('This APK embeds the game client and uses the generated debug signing key for internal testing. It is not a store release.');
