import React, { useState } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import type { ConnectionState, RoomClient } from '../../../../packages/multiplayer/client';
import { rolesReady, teamsReady, type RoomCommand } from '../../../../packages/multiplayer/room';
import type { Role, Team } from '../../../../packages/games/codenames/engine/game';
import { Icon } from './Marks';
import { RoomInvitation } from './RoomInvitation';
import { HostQueue } from './HostQueue';
import { ActionButton, Label, RoomHeader, roomStyles as s } from './RoomUI';
import { fonts, type Theme } from '../theme/tokens';

export function MatchLobby({ client, connection, theme: t, dark, onToggleTheme }: { client: RoomClient; connection: ConnectionState; theme: Theme; dark: boolean; onToggleTheme: () => void }) {
  const room = connection.room!; const me = room.players.find(p => p.id === room.youId)!;
  const isHost = me.id === room.hostId; const choosingRoles = room.phase === 'roles';
  const compact = useWindowDimensions().width < 760;
  const [customFormat, setCustomFormat] = useState('9'); const [copyMessage, setCopyMessage] = useState('');
  const disabled = connection.busy || connection.status !== 'connected';
  const run = (command: RoomCommand) => { void client.command(command).catch(() => {}); };
  const ready = choosingRoles ? rolesReady(room) : teamsReady(room);
  const accent = me.team === 'blue' ? t.blue : t.red;
  const copyCode = async () => {
    if (Platform.OS === 'web' && navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(room.code); setCopyMessage('Code copied.'); return; } catch {}
    }
    setCopyMessage('Select the code to copy it.');
  };
  return <ScrollView testID="match-lobby" style={{ backgroundColor: t.background }} contentContainerStyle={{ paddingHorizontal: compact ? 16 : 42, paddingTop: compact ? 20 : 29, paddingBottom: 30 }}>
    <View style={{ width: '100%', maxWidth: 1400, alignSelf: 'center' }}>
      <RoomHeader theme={t} dark={dark} onToggleTheme={onToggleTheme} compact={compact} right={!compact && <Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12 }}>{me.name}{isHost ? ' · Host' : ''}</Text>}/>
      <View style={{ paddingVertical: compact ? 26 : 34, gap: 12 }}><Label color={t.red}>{choosingRoles ? `ROUND ${room.round} · CHOOSE YOUR COVER` : 'THE ROOM IS OPEN'}</Label><Text accessibilityRole="header" style={[s.title, { color: t.ink, fontSize: compact ? 38 : 50, lineHeight: compact ? 44 : 59 }]}>{choosingRoles ? 'Same team. A new disguise.' : 'Pick a side. Lock it in.'}</Text><Text style={[s.body, { color: t.secondary }]}>{choosingRoles ? 'Your team stays the same. Choose who will be spymaster this round, then lock your role.' : 'Each player chooses their own team. You can unlock and change sides until the host starts the match.'}</Text></View>
      <View style={{ flexDirection: compact ? 'column' : 'row', gap: 20, marginBottom: 24 }}>
        <View style={[s.panel, { borderColor: t.line, backgroundColor: t.surface, flex: 1, gap: 10 }]}><Label color={t.secondary}>SHARE THIS ROOM CODE</Label><View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text testID="hosted-room-code" selectable style={{ fontFamily: fonts.mono, color: t.ink, fontSize: 32, letterSpacing: 6 }}>{room.code}</Text><Pressable accessibilityRole="button" accessibilityLabel="Copy room code" onPress={() => { void copyCode(); }} style={{ padding: 8 }}><Icon name="layers" color={t.secondary}/></Pressable></View><Text style={{ color: t.faint, fontFamily: fonts.sans, fontSize: 12 }}>{copyMessage || 'Share an invitation, or send guests this room code.'}</Text><RoomInvitation code={room.code} serverUrl={connection.serverUrl} theme={t}/></View>
        <View style={[s.panel, { borderColor: t.line, backgroundColor: t.surface, flex: 1, gap: 8 }]}><Label color={t.secondary}>MATCH TALLY · BEST OF {room.bestOf}</Label><View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ color: t.red, fontFamily: fonts.serif, fontSize: 30 }}>Red {room.score.red}</Text><Text style={{ color: t.faint, fontFamily: fonts.mono, fontSize: 12 }}>FIRST TO {room.winsNeeded}</Text><Text style={{ color: t.blue, fontFamily: fonts.serif, fontSize: 30 }}>Blue {room.score.blue}</Text></View><Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12 }}>{choosingRoles ? `Preparing round ${room.round}` : 'Every finished round adds one win.'}</Text></View>
      </View>
      {isHost && !!room.queue?.length && <View style={[s.panel, { borderColor: t.line, backgroundColor: t.surface, marginBottom: 24 }]}><HostQueue client={client} connection={connection} theme={t}/></View>}
      {connection.error && <Text accessibilityRole="alert" style={[s.body, { color: t.red, marginBottom: 18 }]}>{connection.error}</Text>}
      <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: 'flex-start', gap: 24 }}>
        <View style={{ flex: 1, width: compact ? '100%' : undefined, gap: 20 }}>
          <View style={{ flexDirection: compact ? 'column' : 'row', gap: 18 }}>
            {(['red', 'blue'] as const).map(team => {
              const color = team === 'red' ? t.red : t.blue; const members = room.players.filter(p => p.team === team);
              return <View key={team} testID={`team-${team}`} style={{ flex: compact ? undefined : 1, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, borderRadius: 5, overflow: 'hidden' }}>
                <View style={{ backgroundColor: team === 'red' ? t.redWash : t.blueWash, padding: 20, gap: 9 }}><Icon name="shield" color={color} size={23}/><Text style={{ fontFamily: fonts.serif, color, fontSize: 31 }}>{team === 'red' ? 'Red' : 'Blue'} team</Text><Label color={color}>{members.length} PLAYERS{choosingRoles ? ' · TEAMS FIXED' : ''}</Label></View>
                <View style={{ padding: 18, minHeight: 120, gap: 18 }}>{members.length === 0 && <Text style={[s.body, { color: t.faint }]}>Waiting for players to choose this side.</Text>}{members.map(p => <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Icon name={choosingRoles && p.role === 'spymaster' ? 'key' : 'eye'} color={color} size={17}/><View style={{ flex: 1, gap: 4 }}><Text style={{ fontFamily: fonts.sans, color: t.ink, fontSize: 15, fontWeight: '600' }}>{p.name}{p.id === me.id ? ' (you)' : ''}{p.id === room.hostId ? ' · Host' : ''}</Text><Text style={{ fontFamily: fonts.sans, color: t.secondary, fontSize: 12 }}>{choosingRoles ? p.role === 'spymaster' ? 'Spymaster' : 'Operative' : p.teamLocked ? 'Team locked in' : 'Choosing a team'}</Text></View><Icon name={(choosingRoles ? p.roundReady : p.teamLocked) ? 'check' : 'clock'} size={16} color={(choosingRoles ? p.roundReady : p.teamLocked) ? color : t.faint}/>{isHost && !choosingRoles && p.id !== me.id && <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${p.name} from room`} disabled={disabled} onPress={() => run({ type: 'remove-player', playerId: p.id })}><Icon name="close" color={t.faint} size={16}/></Pressable>}</View>)}</View>
              </View>;
            })}
          </View>
          {room.players.some(p => !p.team) && <View style={[s.panel, { borderColor: t.line, gap: 9 }]}><Label color={t.secondary}>CHOOSING A SIDE</Label><Text style={[s.body, { color: t.ink }]}>{room.players.filter(p => !p.team).map(p => p.name).join(', ')}</Text></View>}
          {!choosingRoles && <View style={[s.panel, { borderColor: t.line, gap: 14 }]}><Label color={t.secondary}>{isHost ? 'HOST SETTINGS' : 'MATCH FORMAT'}</Label><View style={{ flexDirection: 'row', gap: 9, flexWrap: 'wrap' }}>{[1, 3, 5, 7].map(n => <Pressable key={n} accessibilityRole="button" accessibilityLabel={`Best of ${n}`} disabled={!isHost || disabled} onPress={() => run({ type: 'set-format', bestOf: n })} style={{ paddingHorizontal: 16, paddingVertical: 11, borderWidth: 1, borderRadius: 4, borderColor: room.bestOf === n ? t.ink : t.line, backgroundColor: room.bestOf === n ? t.subtle : 'transparent' }}><Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 13 }}>Best of {n}</Text></Pressable>)}</View>{isHost && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12 }}>Custom odd length</Text><TextInput accessibilityLabel="Custom best-of length" value={customFormat} onChangeText={setCustomFormat} keyboardType="number-pad" maxLength={2} style={[s.input, { width: 62, color: t.ink, borderColor: t.line, textAlign: 'center' }]}/><ActionButton theme={t} secondary disabled={disabled} onPress={() => run({ type: 'set-format', bestOf: Number(customFormat) })}>Set</ActionButton></View>}</View>}
        </View>
        <View style={[s.panel, { width: compact ? '100%' : 310, backgroundColor: t.surface, borderColor: t.line }]}>
          <Label color={accent}>YOUR PLACE AT THE TABLE</Label><Text style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 31 }}>{me.name}</Text><Text style={[s.body, { color: t.secondary, fontSize: 13 }]}>{isHost ? 'You are hosting this match.' : `Hosted by ${room.players.find(p => p.id === room.hostId)?.name}.`}</Text>
          {!choosingRoles ? <>
            <Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 13 }}>Choose one team</Text><View style={{ flexDirection: 'row', gap: 9 }}>{(['red', 'blue'] as const).map(team => <Pressable key={team} accessibilityRole="radio" accessibilityLabel={`Choose ${team} team`} accessibilityState={{ checked: me.team === team, disabled: disabled || me.teamLocked }} disabled={disabled || me.teamLocked} onPress={() => run({ type: 'set-team', team })} style={{ flex: 1, padding: 12, borderWidth: 1, borderRadius: 4, borderColor: me.team === team ? team === 'red' ? t.red : t.blue : t.line, backgroundColor: me.team === team ? team === 'red' ? t.redWash : t.blueWash : 'transparent' }}><Text style={{ fontFamily: fonts.sans, fontSize: 14, textAlign: 'center', color: team === 'red' ? t.red : t.blue }}>{team === 'red' ? 'Red' : 'Blue'}</Text></Pressable>)}</View>
            <ActionButton theme={t} onPress={() => run({ type: 'lock-team', locked: !me.teamLocked })} disabled={disabled || !me.team} icon={me.teamLocked ? 'refresh' : 'check'}>{me.teamLocked ? 'Unlock team choice' : 'Lock in my team'}</ActionButton><Text style={[s.body, { color: t.faint, fontSize: 12 }]}>You may unlock before the match starts. Team membership stays fixed afterward.</Text>
          </> : <>
            <Label color={accent}>{me.team?.toUpperCase()} TEAM · ROUND {room.round}</Label>
            {(['operative', 'spymaster'] as Role[]).map(role => <Pressable key={role} accessibilityRole="radio" accessibilityLabel={`Choose ${role} role`} accessibilityState={{ checked: me.role === role }} disabled={disabled} onPress={() => run({ type: 'set-role', role })} style={{ borderWidth: 1, borderColor: me.role === role ? accent : t.line, backgroundColor: me.role === role ? (me.team === 'red' ? t.redWash : t.blueWash) : 'transparent', padding: 14, borderRadius: 4, flexDirection: 'row', alignItems: 'center', gap: 10 }}><Icon name={role === 'spymaster' ? 'key' : 'eye'} color={accent} size={17}/><Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 14 }}>{role === 'spymaster' ? 'Spymaster' : 'Operative'}</Text></Pressable>)}
            <ActionButton theme={t} secondary onPress={() => run({ type: 'shuffle-roles' })} disabled={disabled} icon="refresh">Shuffle our team’s roles</ActionButton>
            <ActionButton theme={t} onPress={() => run({ type: 'lock-role', locked: !me.roundReady })} disabled={disabled} icon="check">{me.roundReady ? 'Unlock my role' : 'Lock in my role'}</ActionButton>
          </>}
        </View>
      </View>
      <View style={{ marginTop: 26, paddingTop: 23, borderTopWidth: 1, borderColor: t.line, gap: 17, flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center', justifyContent: 'space-between' }}><View style={{ flex: 1, gap: 7 }}><Text accessibilityLiveRegion="polite" style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 25 }}>{ready ? 'Everyone is locked in.' : choosingRoles ? 'Choose your roles for this round.' : 'Waiting for the teams to lock in.'}</Text><Text style={[s.body, { color: t.secondary, fontSize: 12 }]}>{choosingRoles ? 'Each team needs one spymaster and at least one operative. All players lock their role.' : 'At least two players per team. Everyone chooses and locks their own team.'}</Text></View>{isHost ? <View style={{ minWidth: 220 }}><ActionButton theme={t} disabled={disabled || !ready} onPress={() => run({ type: choosingRoles ? 'start-round' : 'start-match' })} icon="flag">{choosingRoles ? `Start round ${room.round}` : 'Start match'}</ActionButton></View> : <Label color={t.secondary}>WAITING FOR THE HOST TO START</Label>}</View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 23 }}><Text style={{ color: connection.status === 'connected' ? t.secondary : t.red, fontFamily: fonts.sans, fontSize: 12 }}>{connection.status === 'connected' ? 'Connected to the shared room' : 'Reconnecting…'}</Text><Pressable accessibilityRole="button" onPress={client.suspend}><Text style={{ color: t.faint, fontFamily: fonts.sans, fontSize: 12, textDecorationLine: 'underline' }}>Back to menu</Text></Pressable></View>
    </View>
  </ScrollView>;
}
