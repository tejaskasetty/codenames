import React, { useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, Text, View } from 'react-native';
import type { RoomClient } from '../../../../packages/multiplayer/client';
import { discoverPublicRooms, discoverWebRooms, type ListedRoom } from '../../../../packages/multiplayer/discovery';
import { useLanDiscovery } from '../native/lanDiscovery';
import { fonts, type Theme } from '../theme/tokens';
import { ActionButton, roomStyles as s } from './RoomUI';
import { Icon } from './Marks';
import { isLocalRoomServer } from '../../../../packages/platform/network';

export function PublicRooms({ client, serverUrl, enabled, canJoin, onJoin, onServers, theme: t }: {
  client: RoomClient; serverUrl: string; enabled: boolean; canJoin: boolean;
  onJoin: (code: string, serverUrl: string) => void; onServers?: (servers: string[]) => void; theme: Theme;
}) {
  const native = Platform.OS !== 'web';
  const hosted = !!serverUrl && !isLocalRoomServer(serverUrl);
  const lan = useLanDiscovery(native && enabled && !hosted);
  const [rooms, setRooms] = useState<ListedRoom[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [foundHost, setFoundHost] = useState(false); const [refresh, setRefresh] = useState(0);
  const serversCallback = useRef(onServers); serversCallback.current = onServers;
  useEffect(() => {
    let active = true; let loading = false;
    if (!enabled || native && !serverUrl && !lan.ready) { setBusy(native && lan.searching); setError(lan.error); return; }
    const load = async (silent = false) => {
      if (loading) return; loading = true;
      if (!silent) setBusy(true);
      try {
        const result = native ? await discoverPublicRooms(lan.hosts, serverUrl || null) : await discoverWebRooms(window.location.origin);
        if (active) {
          setRooms(result.rooms); setFoundHost(result.servers.length > 0);
          setError(result.servers.length ? '' : native && !hosted ? lan.error : 'Games could not be loaded. Check your connection, then refresh.');
          serversCallback.current?.(result.servers);
        }
      } catch { if (active) setError('Games could not be loaded. Refresh to try again.'); }
      finally { loading = false; if (active) setBusy(false); }
    };
    void load(); const timer = setInterval(() => { void load(true); }, 10_000);
    const foreground = () => { void load(true); };
    const appState = AppState.addEventListener('change', state => { if (state === 'active') foreground(); });
    if (!native) window.addEventListener('focus', foreground);
    return () => { active = false; clearInterval(timer); appState.remove(); if (!native) window.removeEventListener('focus', foreground); };
  }, [serverUrl, enabled, native, hosted, lan.ready, lan.hosts, lan.error, lan.searching, refresh]);

  return <View testID="public-room-directory" style={{ gap: 16, borderWidth: 1, borderColor: t.blue, backgroundColor: t.blueWash, borderRadius: 6, padding: 18 }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon name="radio" size={24} color={t.blue}/>
        <Text accessibilityRole="header" style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 29, lineHeight: 35 }}>Public rooms</Text>
      </View>
      {enabled && !busy && !error && rooms.length > 0 && <View testID="public-room-count" style={{ backgroundColor: t.blue, borderRadius: 20, paddingHorizontal: 11, paddingVertical: 6 }}>
        <Text accessibilityLabel={`${rooms.length} public ${rooms.length === 1 ? 'room' : 'rooms'} available`} style={{ color: t.background, fontFamily: fonts.sans, fontSize: 12, fontWeight: '700' }}>{rooms.length} {rooms.length === 1 ? 'room' : 'rooms'}</Text>
      </View>}
    </View>
    <Text style={[s.body, { color: t.ink, fontSize: 14 }]}>Find an open table. Choose a room below to join the game.</Text>
    {!enabled ? <Text style={[s.body, { color: t.secondary }]}>Looking for games on your Wi-Fi…</Text>
      : <>
        {!!error && <Text accessibilityRole="alert" style={[s.body, { color: t.red }]}>{error}</Text>}
        {!error && !rooms.length && <Text style={[s.body, { color: t.secondary }]}>{busy || lan.searching ? 'Looking for public rooms…' : native && !foundHost ? 'No game hosts found on this Wi-Fi. Host a public room on any phone or computer, then refresh.' : 'No public rooms yet. Host a public room, or join by code below.'}</Text>}
        {rooms.map(room => <View testID={`public-room-${room.code}`} key={`${room.serverUrl}/${room.code}`} style={{ borderWidth: 1, borderColor: t.line, borderLeftWidth: 4, borderLeftColor: t.blue, backgroundColor: t.surface, borderRadius: 4, padding: 16, gap: 12 }}>
          <Text style={{ color: t.blue, fontFamily: fonts.sans, fontSize: 12, fontWeight: '700' }}>{room.phase === 'lobby' ? 'LOBBY OPEN' : room.phase === 'playing' ? `ROUND ${room.round} IN PROGRESS` : room.phase === 'complete' ? 'MATCH FINISHED' : `PREPARING ROUND ${room.round}`}</Text>
          <Text style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 27, lineHeight: 33 }}>{room.hostName}’s room</Text>
          <Text style={[s.body, { color: t.secondary, fontSize: 14 }]}>{room.playerCount} {room.playerCount === 1 ? 'player' : 'players'} · Best of {room.bestOf}</Text>
          {room.phase !== 'lobby' && <Text style={[s.body, { color: t.secondary, fontSize: 12 }]}>Join the waiting queue. The host approves entry for the next round.</Text>}
          <ActionButton theme={t} icon="chevron" label={`Join public room ${room.code}`} disabled={!canJoin}
            onPress={() => onJoin(room.code, room.serverUrl)}>Join room</ActionButton>
        </View>)}
        {!canJoin && !!rooms.length && <Text style={[s.body, { color: t.ink, fontSize: 13 }]}>Enter your name above to join a public room.</Text>}
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy}
          onPress={() => { setRefresh(value => value + 1); lan.restart(); }}
          style={({ pressed }) => ({ minHeight: 44, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, opacity: busy ? 0.5 : pressed ? 0.7 : 1 })}>
          <Icon name="refresh" size={15} color={t.secondary}/>
          <Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 13 }}>{busy ? 'Refreshing rooms…' : 'Refresh public rooms'}</Text>
        </Pressable>
      </>}
  </View>;
}
