import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

const sdk = process.env.ANDROID_HOME || resolve(homedir(), 'Library/Android/sdk');
const emulator = resolve(sdk, 'emulator/emulator');
if (!existsSync(emulator)) throw new Error('Install the Android SDK emulator first. See docs/mobile-builds.md.');
const result = spawnSync(emulator, ['-avd', process.env.FIELD_OFFICE_ANDROID_AVD || 'FieldOffice_API37', '-memory', '4096', '-gpu', 'software', '-no-snapshot', '-no-boot-anim', '-no-audio'], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exit(result.status || 0);
