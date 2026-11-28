import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import Zeroconf from 'react-native-zeroconf';
import { lanHostFromService, LAN_SERVICE_TYPE, type LanHost } from '../../../../packages/multiplayer/discovery';

export function useLanDiscovery(enabled: boolean) {
  const [hosts, setHosts] = useState<LanHost[]>([]);
  const [ready, setReady] = useState(false); const [searching, setSearching] = useState(false);
  const [error, setError] = useState(''); const [attempt, setAttempt] = useState(0);
  const restart = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    if (!enabled) return;
    let active = true; let scanning = false; let starting = false; let generation = 0;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const zeroconf = new Zeroconf(); const found = new Map<string, LanHost>();
    const stop = () => { generation++; scanning = false; clearTimeout(timeout); zeroconf.stop(); };
    const start = async () => {
      if (!active || scanning || starting) return;
      starting = true; const current = ++generation;
      setError(''); setSearching(true); setReady(false);
      try {
        const permission = await zeroconf.checkLocalNetworkAccess({ type: LAN_SERVICE_TYPE });
        if (!active || generation !== current) return;
        if (permission === 'denied') throw new Error('Allow Nearby devices or Local network in phone settings to find games on your Wi-Fi.');
        setReady(true); scanning = true;
        zeroconf.scan({ type: LAN_SERVICE_TYPE, protocol: 'tcp', domain: 'local.' });
        timeout = setTimeout(() => { if (active) setSearching(false); }, 8000);
      } catch (caught) { if (active && generation === current) { setError((caught as Error).message); setSearching(false); } }
      finally { starting = false; if (active && current !== generation && AppState.currentState === 'active') void start(); }
    };
    zeroconf.on('resolved', service => {
      if (!active) return; const host = lanHostFromService(service); if (!host) return;
      if (JSON.stringify(found.get(service.name)) === JSON.stringify(host)) return;
      found.set(service.name, host); setHosts([...found.values()]); setSearching(false);
    });
    zeroconf.on('remove', name => { if (active && found.delete(name)) setHosts([...found.values()]); });
    zeroconf.on('error', caught => { if (active) { setError('Games on this Wi-Fi could not be found. Check the host is online, then refresh.'); setSearching(false); } });
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void start(); else stop(); });
    setHosts([]); void start();
    return () => { active = false; stop(); listener.remove(); zeroconf.removeAllListeners(); zeroconf.removeDeviceListeners(); };
  }, [enabled, attempt]);
  return { hosts, ready, searching, error, restart };
}
