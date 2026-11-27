import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import type { RoomClient } from '../../../../packages/multiplayer/client';
import type { PublicRoomSummary } from '../../../../packages/multiplayer/room';
import { requireLocalNetworkAccess } from '../native/localNetwork';
import { fonts, type Theme } from '../theme/tokens';
import { ActionButton, Label, roomStyles as s } from './RoomUI';

export function PublicRooms({ client, serverUrl, enabled, canJoin, onJoin, theme: t }: {
  client: RoomClient; serverUrl: string; enabled: boolean; canJoin: boolean; onJoin: (code: string) => void; theme: Theme;
}) {
  const [rooms, setRooms] = useState<PublicRoomSummary[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true; let loading = false; let permissionGranted = false; let accessFailed = false;
    setRooms([]); setError('');
    if (!enabled) { setBusy(false); return; }
    const load = async (silent = false) => {
      if (loading || accessFailed) return; loading = true;
      if (!silent) setBusy(true);
      try {
        if (!permissionGranted) { await requireLocalNetworkAccess(serverUrl); permissionGranted = true; }
        if (!active) return;
        const listed = await client.listPublicRooms();
        if (active) { setRooms(listed); setError(''); }
      } catch (caught) {
        if (!permissionGranted) accessFailed = true;
        if (active) { setRooms([]); setError((caught as Error).message); }
      } finally { loading = false; if (active) setBusy(false); }
    };
    void load(); const timer = setInterval(() => { void load(true); }, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [client, serverUrl, enabled, refresh]);
  return <View testID="public-room-directory" style={{ gap: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: t.line, paddingVertical: 17 }}>
    <Label color={t.blue}>PUBLIC ROOMS</Label>
    <Text style={[s.body, { color: t.secondary, fontSize: 12 }]}>Open the same LAN server address to find games on your Wi-Fi. Private rooms stay unlisted.</Text>
    {!enabled ? <Text style={[s.body, { color: t.secondary }]}>Enter the room server address above, then choose Find public rooms.</Text>
      : <>
        {!!error && <Text accessibilityRole="alert" style={[s.body, { color: t.red }]}>{error}</Text>}
        {!error && !rooms.length && <Text style={[s.body, { color: t.secondary }]}>{busy ? 'Looking for public rooms…' : 'No public rooms yet. Host a public room, or join by code below.'}</Text>}
        {rooms.map(room => <View testID={`public-room-${room.code}`} key={room.code} style={{ borderWidth: 1, borderColor: t.line, borderRadius: 4, padding: 14, gap: 9 }}>
          <Text style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 24 }}>{room.hostName}’s room</Text>
          <Text style={[s.body, { color: t.secondary, fontSize: 12 }]}>{room.playerCount} players · Best of {room.bestOf} · {room.phase === 'lobby' ? 'Lobby open' : room.phase === 'playing' ? `Round ${room.round} in progress` : room.phase === 'complete' ? 'Match finished' : `Preparing round ${room.round}`}</Text>
          {room.phase !== 'lobby' && <Text style={[s.body, { color: t.secondary, fontSize: 12 }]}>Join the waiting queue. The host approves entry for the next round.</Text>}
          <ActionButton theme={t} secondary label={`Join public room ${room.code}`} disabled={!canJoin}
            onPress={() => onJoin(room.code)}>Join room</ActionButton>
        </View>)}
        {!canJoin && !!rooms.length && <Text style={[s.body, { color: t.secondary, fontSize: 12 }]}>Enter your name above to join a public room.</Text>}
        <ActionButton theme={t} secondary disabled={busy} onPress={() => setRefresh(value => value + 1)}>{busy ? 'Refreshing rooms…' : 'Refresh public rooms'}</ActionButton>
      </>}
  </View>;
}
