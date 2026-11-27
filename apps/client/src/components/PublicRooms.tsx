import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { RoomClient } from '../../../../packages/multiplayer/client';
import type { PublicRoomSummary } from '../../../../packages/multiplayer/room';
import { requireLocalNetworkAccess } from '../native/localNetwork';
import { fonts, type Theme } from '../theme/tokens';
import { ActionButton, roomStyles as s } from './RoomUI';
import { Icon } from './Marks';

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
    {!enabled ? <Text style={[s.body, { color: t.secondary }]}>Enter the room server address above, then choose Find public rooms.</Text>
      : <>
        {!!error && <Text accessibilityRole="alert" style={[s.body, { color: t.red }]}>{error}</Text>}
        {!error && !rooms.length && <Text style={[s.body, { color: t.secondary }]}>{busy ? 'Looking for public rooms…' : 'No public rooms yet. Host a public room, or join by code below.'}</Text>}
        {rooms.map(room => <View testID={`public-room-${room.code}`} key={room.code} style={{ borderWidth: 1, borderColor: t.line, borderLeftWidth: 4, borderLeftColor: t.blue, backgroundColor: t.surface, borderRadius: 4, padding: 16, gap: 12 }}>
          <Text style={{ color: t.blue, fontFamily: fonts.sans, fontSize: 12, fontWeight: '700' }}>{room.phase === 'lobby' ? 'LOBBY OPEN' : room.phase === 'playing' ? `ROUND ${room.round} IN PROGRESS` : room.phase === 'complete' ? 'MATCH FINISHED' : `PREPARING ROUND ${room.round}`}</Text>
          <Text style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 27, lineHeight: 33 }}>{room.hostName}’s room</Text>
          <Text style={[s.body, { color: t.secondary, fontSize: 14 }]}>{room.playerCount} {room.playerCount === 1 ? 'player' : 'players'} · Best of {room.bestOf}</Text>
          {room.phase !== 'lobby' && <Text style={[s.body, { color: t.secondary, fontSize: 12 }]}>Join the waiting queue. The host approves entry for the next round.</Text>}
          <ActionButton theme={t} icon="chevron" label={`Join public room ${room.code}`} disabled={!canJoin}
            onPress={() => onJoin(room.code)}>Join room</ActionButton>
        </View>)}
        {!canJoin && !!rooms.length && <Text style={[s.body, { color: t.ink, fontSize: 13 }]}>Enter your name above to join a public room.</Text>}
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy}
          onPress={() => setRefresh(value => value + 1)}
          style={({ pressed }) => ({ minHeight: 44, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, opacity: busy ? 0.5 : pressed ? 0.7 : 1 })}>
          <Icon name="refresh" size={15} color={t.secondary}/>
          <Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 13 }}>{busy ? 'Refreshing rooms…' : 'Refresh public rooms'}</Text>
        </Pressable>
      </>}
  </View>;
}
