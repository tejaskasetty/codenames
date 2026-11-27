import React from 'react';
import { Text, View } from 'react-native';
import type { ConnectionState, RoomClient } from '../../../../packages/multiplayer/client';
import { fonts, type Theme } from '../theme/tokens';
import { ActionButton, Label } from './RoomUI';

export function HostQueue({ client, connection, theme: t }: { client: RoomClient; connection: ConnectionState; theme: Theme }) {
  const room = connection.room!;
  const waiting = room.queue || [];
  if (room.youId !== room.hostId || !waiting.length) return null;
  const disabled = connection.busy || connection.status !== 'connected';
  const act = (type: 'approve-player' | 'reject-player', playerId: string) => { void client.command({ type, playerId }).catch(() => {}); };
  return <View testID="host-waiting-queue" style={{ gap: 16 }}>
    <Label color={t.red}>WAITING TO JOIN · {waiting.length}</Label>
    <Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 14, lineHeight: 22 }}>{room.phase === 'playing' ? 'Approve players now. They join after this round ends, then choose a role for the next round.' : 'Approve players to add them before the next round begins.'}</Text>
    {waiting.map(p => <View key={p.id} style={{ borderWidth: 1, borderColor: t.line, borderRadius: 4, padding: 14, gap: 10 }}>
      <Text style={{ color: t.ink, fontFamily: fonts.sans, fontWeight: '600', fontSize: 16 }}>{p.name}</Text>
      <Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 14 }}>{p.team ? `${p.team === 'red' ? 'Red' : 'Blue'} team` : 'Choosing a team'} · {p.approved ? 'Approved · waiting for round end' : p.teamLocked ? 'Ready for your approval' : 'Not locked in yet'}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 9 }}><View style={{ flex: 1, minWidth: 110 }}><ActionButton theme={t} disabled={disabled || p.approved || !p.teamLocked} onPress={() => act('approve-player', p.id)} icon="check">{p.approved ? 'Approved' : 'Approve entry'}</ActionButton></View><View style={{ minWidth: 90 }}><ActionButton theme={t} secondary disabled={disabled} onPress={() => act('reject-player', p.id)}>Decline</ActionButton></View></View>
    </View>)}
    {!!connection.error && <Text accessibilityRole="alert" style={{ color: t.red, fontFamily: fonts.sans, fontSize: 14 }}>{connection.error}</Text>}
  </View>;
}
