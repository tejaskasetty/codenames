import type { LanHost } from '../../../../packages/multiplayer/discovery';
const discovery = { hosts: [] as LanHost[], ready: true, searching: false, error: '', restart: () => {} };
export function useLanDiscovery(_enabled: boolean) { return discovery; }
