import Bonjour from 'bonjour-service';
import { hostname, platform } from 'node:os';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { LAN_SERVICE_TYPE, LAN_SERVICE_TXT } from '../../packages/multiplayer/discovery';

/** Announces the room service, never private room codes, player names, tokens or board keys. */
export function announceLanHost(port: number) {
  const computer = hostname().replace(/\.local\.?$/i, '');
  const name = `Field Office ${computer}:${port}`.slice(0, 63);
  // macOS already owns the multicast sockets in mDNSResponder. Register through its Bonjour API.
  if (platform() === 'darwin' && existsSync('/usr/bin/dns-sd')) {
    const publisher = spawn('/usr/bin/dns-sd', ['-R', name, `_${LAN_SERVICE_TYPE}._tcp`, 'local.', String(port), ...Object.entries(LAN_SERVICE_TXT).map(([key, value]) => `${key}=${value}`)], { stdio: ['ignore', 'ignore', 'pipe'] });
    publisher.on('error', error => console.warn(`LAN discovery: ${error.message}`));
    publisher.stderr.on('data', data => console.warn(`LAN discovery: ${String(data).trim()}`));
    return { stop: () => new Promise<void>(resolve => {
      if (publisher.exitCode !== null || publisher.killed) { resolve(); return; }
      publisher.once('exit', () => resolve()); publisher.kill('SIGTERM');
      setTimeout(resolve, 500).unref();
    }) };
  }
  const bonjour = new Bonjour({}, (error: Error) => console.warn(`LAN discovery: ${error.message}`));
  const service = bonjour.publish({ name, host: `${computer}.local`, type: LAN_SERVICE_TYPE, protocol: 'tcp', port, txt: LAN_SERVICE_TXT });
  service.on('error', (error: Error) => console.warn(`LAN discovery: ${error.message}`));
  return { stop: () => new Promise<void>(resolve => {
    let stopped = false;
    const finish = () => { if (stopped) return; stopped = true; bonjour.destroy(); resolve(); };
    bonjour.unpublishAll(finish); setTimeout(finish, 500).unref();
  }) };
}
