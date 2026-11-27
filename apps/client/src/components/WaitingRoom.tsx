import React from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import type { ConnectionState, RoomClient } from '../../../../packages/multiplayer/client';
import { fonts, type Theme } from '../theme/tokens';
import { ActionButton, Label, RoomHeader, roomStyles as s } from './RoomUI';

export function WaitingRoom({ client, connection, theme: t, dark, onToggleTheme }: { client: RoomClient; connection: ConnectionState; theme: Theme; dark: boolean; onToggleTheme: () => void }) {
  const room = connection.room!; const me = room.queue.find(p => p.id === room.youId)!;
  const compact = useWindowDimensions().width < 760;
  const disabled = connection.busy || connection.status !== 'connected';
  const act = (command: Parameters<RoomClient['command']>[0]) => { void client.command(command).catch(() => {}); };
  return <ScrollView testID="waiting-room" style={{ backgroundColor: t.background }} contentContainerStyle={{ padding: compact ? 16 : 42, paddingBottom: 36 }}><View style={{ width: '100%', maxWidth: 940, alignSelf: 'center', gap: 25 }}>
    <RoomHeader theme={t} dark={dark} onToggleTheme={onToggleTheme} compact={compact}/>
    <Label color={t.blue}>ROOM {room.code} · WAITING TO JOIN</Label>
    <Text accessibilityRole="header" style={[s.title, { color: t.ink, fontSize: compact ? 38 : 48 }]}>Your next mission awaits.</Text>
    <Text accessibilityLiveRegion="polite" style={[s.body, { color: t.secondary, fontSize: 16 }]}>{me.approved ? 'The host approved you. You’ll join your team when this round ends.' : 'Choose and lock a team, then wait for the host to approve your entry.'}</Text>
    <View style={[s.panel, { backgroundColor: t.surface, borderColor: t.line, gap: 18 }]}>
      <Text style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 30 }}>{me.name}</Text>
      <View style={{ flexDirection: 'row', gap: 12 }}>{(['red', 'blue'] as const).map(team => <Pressable key={team} accessibilityRole="radio" accessibilityLabel={`Choose ${team} team`} accessibilityState={{ checked: me.team === team, disabled: disabled || me.teamLocked }} disabled={disabled || me.teamLocked} onPress={() => act({ type: 'set-team', team })} style={{ flex: 1, borderWidth: 1, borderRadius: 4, padding: 16, borderColor: me.team === team ? team === 'red' ? t.red : t.blue : t.line, backgroundColor: me.team === team ? team === 'red' ? t.redWash : t.blueWash : 'transparent' }}><Text style={{ color: team === 'red' ? t.red : t.blue, fontFamily: fonts.sans, fontSize: 16 }}>{team === 'red' ? 'Red' : 'Blue'} team · {room.players.filter(p => p.team === team).length} players</Text></Pressable>)}</View>
      <ActionButton theme={t} disabled={disabled || !me.team} icon={me.teamLocked ? 'refresh' : 'check'} onPress={() => act({ type: 'lock-team', locked: !me.teamLocked })}>{me.teamLocked ? 'Change team request' : 'Lock team & request entry'}</ActionButton>
      {me.approved && <Text style={[s.body, { color: t.secondary }]}>Changing your team request will require the host’s approval again.</Text>}
      {!!connection.error && <Text accessibilityRole="alert" style={[s.body, { color: t.red }]}>{connection.error}</Text>}
    </View>
    <View style={[s.panel, { borderColor: t.line, gap: 12 }]}><Label color={t.secondary}>MATCH IN PROGRESS · ROUND {room.round}</Label><Text style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 28 }}>Red {room.score.red} · Blue {room.score.blue}</Text><Text style={[s.body, { color: t.secondary, fontSize: 14 }]}>Your seat, role selection and board appear automatically after admission. The current board stays private while you wait.</Text></View>
    <Text style={[s.body, { color: t.secondary }]}>{connection.status === 'connected' ? 'Connected · checking your place in the queue' : 'Reconnecting…'}</Text>
    <ActionButton theme={t} secondary disabled={connection.busy} onPress={client.suspend}>Back to menu</ActionButton>
  </View></ScrollView>;
}
