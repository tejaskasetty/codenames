import Bonjour from 'bonjour-service';
import { platform } from 'node:os';
import { existsSync } from 'node:fs';
import { spawn, type ChildProcess } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { LAN_SERVICE_TYPE, LAN_SERVICE_TXT, lanHostFromService, type LanHost } from '../../packages/multiplayer/discovery';

export function parseBonjourBrowse(line: string) {
  const match = line.match(/^\S+\s+(Add|Rmv)\s+\d+\s+(\d+)\s+local\.\s+_fieldoffice\._tcp\.\s+(.+)$/);
  return match ? { added: match[1] === 'Add', interface: match[2], name: match[3].trim() } : null;
}
export function parseBonjourResolve(output: string) {
  const match = output.match(/can be reached at (\S+):(\d+)\s/);
  return match && /(?:^|\s)app=field-office(?:\s|$)/m.test(output) && /(?:^|\s)protocol=1(?:\s|$)/m.test(output)
    ? { host: match[1], port: Number(match[2]) } : null;
}

export function browseLanHosts() {
  const hosts = new Map<string, LanHost>();
  if (platform() !== 'darwin' || !existsSync('/usr/bin/dns-sd')) {
    const bonjour = new Bonjour({}, () => {});
    const browser = bonjour.find({ type: LAN_SERVICE_TYPE, protocol: 'tcp' }, service => {
      const host = lanHostFromService({ ...service, fullName: service.fqdn }); if (host) hosts.set(service.name, host);
    });
    browser.on('down', service => hosts.delete(service.name));
    return { hosts: () => [...hosts.values()], stop: () => { browser.stop(); bonjour.destroy(); } };
  }
  // Use the OS Bonjour daemon on macOS, which owns multicast sockets on each Wi-Fi interface.
  let active = true; let buffer = '';
  const resolvers = new Map<string, ChildProcess>(); const interfaces = new Map<string, Set<string>>();
  const resolve = (name: string) => {
    if (resolvers.has(name) || resolvers.size >= 32) return;
    const child = spawn('/usr/bin/dns-sd', ['-L', name, `_${LAN_SERVICE_TYPE}._tcp`, 'local.'], { stdio: ['ignore', 'pipe', 'ignore'] });
    resolvers.set(name, child); let output = ''; let resolving = false;
    const timer = setTimeout(() => { child.kill(); resolvers.delete(name); }, 7000); timer.unref();
    child.on('error', () => { clearTimeout(timer); resolvers.delete(name); });
    child.stdout!.on('data', data => {
      output = (output + String(data)).slice(-16384); const service = parseBonjourResolve(output);
      if (!service || resolving) return; resolving = true; child.kill(); clearTimeout(timer); resolvers.delete(name);
      void lookup(service.host, { all: true }).then(addresses => {
        if (!active || !interfaces.has(name)) return;
        const host = lanHostFromService({ name, ...service, addresses: addresses.map(a => a.address), txt: LAN_SERVICE_TXT });
        if (host) hosts.set(name, host);
      }).catch(() => {});
    });
  };
  const browser = spawn('/usr/bin/dns-sd', ['-B', `_${LAN_SERVICE_TYPE}._tcp`, 'local.'], { stdio: ['ignore', 'pipe', 'ignore'] });
  browser.on('error', () => {});
  browser.stdout!.on('data', data => {
    buffer += String(data); const lines = buffer.split('\n'); buffer = lines.pop() || '';
    for (const line of lines) {
      const service = parseBonjourBrowse(line); if (!service) continue;
      const found = interfaces.get(service.name) || new Set<string>();
      if (service.added) { found.add(service.interface); interfaces.set(service.name, found); resolve(service.name); }
      else { found.delete(service.interface); if (!found.size) { interfaces.delete(service.name); hosts.delete(service.name); } }
    }
  });
  // Re-resolve to pick up Wi-Fi address changes without restarting the web server.
  const refresh = setInterval(() => { for (const name of interfaces.keys()) resolve(name); }, 30000); refresh.unref();
  return { hosts: () => [...hosts.values()], stop: () => { active = false; clearInterval(refresh); browser.kill(); for (const child of resolvers.values()) child.kill(); hosts.clear(); } };
}
