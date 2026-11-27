import React, { useState } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import type { ConnectionState, RoomClient } from '../../../../packages/multiplayer/client';
import { rolesReady, teamsReady, type RoomCommand } from '../../../../packages/multiplayer/room';
import type { Role, Team } from '../../../../packages/games/codenames/engine/game';
import { Icon } from './Marks';
import { RoomVisibilitySettings } from './RoomVisibility';
import { RoomInvitation } from './RoomInvitation';
import { HostQueue } from './HostQueue';
import { TimeLimitSettings } from './TimeLimitSettings';
import { ActionButton, Label, RoomHeader, roomStyles as s } from './RoomUI';
import { fonts, type Theme } from '../theme/tokens';

export function MatchLobby({ client, connection, theme: t, dark, onToggleTheme }: { client: RoomClient; connection: ConnectionState; theme: Theme; dark: boolean; onToggleTheme: () => void }) {
  const room = connection.room!; const me = room.players.find(p => p.id === room.youId)!;
  const isHost = me.id === room.hostId; const choosingRoles = room.phase === 'roles';
  const compact = useWindowDimensions().width < 760;
  const [timersDirty, setTimersDirty] = useState(false);
  const [customFormat, setCustomFormat] = useState('9'); const [copyMessage, setCopyMessage] = useState('');
  const disabled = connection.busy || connection.status !== 'connected';
  const run = (command: RoomCommand) => { void client.command(command).catch(() => {}); };
  const ready = rolesReady(room) && (choosingRoles || teamsReady(room) && !timersDirty);
  const otherSpymaster = room.players.find(p => p.team === me.team && p.id !== me.id && p.role === 'spymaster');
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
      <View style={{ paddingVertical: compact ? 26 : 34, gap: 12 }}><Label color={t.red}>{choosingRoles ? `ROUND ${room.round} · CHOOSE YOUR COVER` : 'THE ROOM IS OPEN'}</Label><Text accessibilityRole="header" style={[s.title, { color: t.ink, fontSize: compact ? 38 : 50, lineHeight: compact ? 44 : 59 }]}>{choosingRoles ? 'Same team. A new disguise.' : 'Pick a side. Lock it in.'}</Text><Text style={[s.body, { color: t.secondary }]}>{choosingRoles ? 'Your team and role are carried forward. Keep your role or change it, then lock in for this round.' : 'Click the Red or Blue team area to join. Choose and lock your role in your player panel. You can change roles before each round.'}</Text></View>
      <View style={{ flexDirection: compact ? 'column' : 'row', gap: 20, marginBottom: 24 }}>
        <View style={[s.panel, { borderColor: t.line, backgroundColor: t.surface, flex: 1, gap: 10 }]}><Label color={t.secondary}>SHARE THIS ROOM CODE</Label><View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text testID="hosted-room-code" selectable style={{ fontFamily: fonts.mono, color: t.ink, fontSize: 32, letterSpacing: 6 }}>{room.code}</Text><Pressable accessibilityRole="button" accessibilityLabel="Copy room code" onPress={() => { void copyCode(); }} style={{ padding: 8 }}><Icon name="layers" color={t.secondary}/></Pressable></View><Text style={{ color: t.faint, fontFamily: fonts.sans, fontSize: 12 }}>{copyMessage || 'Share an invitation, or send guests this room code.'}</Text><RoomInvitation code={room.code} serverUrl={connection.serverUrl} theme={t}/><RoomVisibilitySettings client={client} connection={connection} theme={t}/></View>
        <View style={[s.panel, { borderColor: t.line, backgroundColor: t.surface, flex: 1, gap: 8 }]}><Label color={t.secondary}>MATCH TALLY · BEST OF {room.bestOf}</Label><View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ color: t.red, fontFamily: fonts.serif, fontSize: 30 }}>Red {room.score.red}</Text><Text style={{ color: t.faint, fontFamily: fonts.mono, fontSize: 12 }}>FIRST TO {room.winsNeeded}</Text><Text style={{ color: t.blue, fontFamily: fonts.serif, fontSize: 30 }}>Blue {room.score.blue}</Text></View><Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12 }}>{choosingRoles ? `Preparing round ${room.round}` : 'Every finished round adds one win.'}</Text></View>
      </View>
      {isHost && !!room.queue?.length && <View style={[s.panel, { borderColor: t.line, backgroundColor: t.surface, marginBottom: 24 }]}><HostQueue client={client} connection={connection} theme={t}/></View>}
      {connection.error && <Text accessibilityRole="alert" style={[s.body, { color: t.red, marginBottom: 18 }]}>{connection.error}</Text>}
      <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: 'flex-start', gap: 24 }}>
        <View style={{ flex: 1, width: compact ? '100%' : undefined, gap: 20 }}>
          <View style={{ flexDirection: compact ? 'column' : 'row', gap: 18 }}>
            {(['red', 'blue'] as const).map(team => {
              const color = team === 'red' ? t.red : t.blue;
              const name = team === 'red' ? 'Red' : 'Blue';
              const members = room.players.filter(p => p.team === team);
              const selected = me.team === team;
              return <Pressable key={team} testID={`team-${team}`} accessibilityRole={choosingRoles ? undefined : 'radio'}
                accessibilityLabel={choosingRoles ? undefined : `Join ${name} team`}
                accessibilityHint={choosingRoles ? undefined : 'Join this team, then choose your role in your player panel.'}
                accessibilityState={{ checked: selected, disabled: disabled || choosingRoles }} disabled={disabled || choosingRoles}
                onPress={() => { if (me.team !== team || !me.teamLocked) run({ type: 'join-team', team }); }}
                style={({ pressed }) => ({ flex: compact ? undefined : 1, borderWidth: 1, borderColor: selected ? color : t.line, backgroundColor: t.surface, borderRadius: 5, overflow: 'hidden', opacity: pressed ? 0.85 : 1 })}>
                <View style={{ backgroundColor: team === 'red' ? t.redWash : t.blueWash, padding: 20, gap: 9 }}>
                  <Icon name="shield" color={color} size={23}/><Text style={{ fontFamily: fonts.serif, color, fontSize: 31 }}>{name} team</Text>
                  <Label color={color}>{members.length} PLAYERS{choosingRoles ? ' · TEAMS FIXED' : ''}</Label>
                  {!choosingRoles && <Text style={{ color, fontFamily: fonts.sans, fontSize: 14 }}>{selected ? 'Your team' : `Click to join ${name} team`}</Text>}
                </View>
                <View style={{ padding: 18, minHeight: 120, gap: 18 }}>
                  {members.length === 0 && <Text style={[s.body, { color: t.faint }]}>{choosingRoles ? 'No players on this side.' : 'Click anywhere in this area to join.'}</Text>}
                  {members.map(p => <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Icon name={p.role === 'spymaster' ? 'key' : 'eye'} color={color} size={17}/>
                    <View style={{ flex: 1, gap: 4 }}><Text style={{ fontFamily: fonts.sans, color: t.ink, fontSize: 15, fontWeight: '600' }}>{p.name}{p.id === me.id ? ' (you)' : ''}{p.id === room.hostId ? ' · Host' : ''}</Text>
                      <Text style={{ fontFamily: fonts.sans, color: t.secondary, fontSize: 12 }}>{p.role === 'spymaster' ? 'Spymaster' : 'Operative'} · {p.roundReady ? 'Role locked in' : 'Choosing a role'}</Text>{room.presence && !room.presence.onlinePlayerIds.includes(p.id) && <Text style={{ color: t.faint, fontFamily: fonts.sans, fontSize: 12 }}>Disconnected</Text>}</View>
                    <Icon name={p.teamLocked && p.roundReady ? 'check' : 'clock'} size={16} color={p.teamLocked && p.roundReady ? color : t.faint}/>
                    {isHost && (!choosingRoles || !!room.presence?.absentPlayerIds.includes(p.id)) && p.id !== me.id && <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${p.name} from room`} disabled={disabled} onPress={event => { event.stopPropagation(); run({ type: 'remove-player', playerId: p.id }); }}><Icon name="close" color={t.faint} size={16}/></Pressable>}
                  </View>)}
                </View>
              </Pressable>;
            })}
          </View>
          {room.players.some(p => !p.team) && <View style={[s.panel, { borderColor: t.line, gap: 9 }]}><Label color={t.secondary}>CHOOSING A SIDE</Label><Text style={[s.body, { color: t.ink }]}>{room.players.filter(p => !p.team).map(p => p.name).join(', ')}</Text></View>}
          {!choosingRoles && isHost && <View testID="host-match-format" style={[s.panel, { borderColor: t.line, gap: 14 }]}><Label color={t.secondary}>HOST SETTINGS</Label><View style={{ flexDirection: 'row', gap: 9, flexWrap: 'wrap' }}>{[1, 3, 5, 7].map(n => <Pressable key={n} accessibilityRole="button" accessibilityLabel={`Best of ${n}`} disabled={!isHost || disabled} onPress={() => run({ type: 'set-format', bestOf: n })} style={{ paddingHorizontal: 16, paddingVertical: 11, borderWidth: 1, borderRadius: 4, borderColor: room.bestOf === n ? t.ink : t.line, backgroundColor: room.bestOf === n ? t.subtle : 'transparent' }}><Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 13 }}>Best of {n}</Text></Pressable>)}</View>{isHost && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12 }}>Custom odd length</Text><TextInput accessibilityLabel="Custom best-of length" value={customFormat} onChangeText={setCustomFormat} keyboardType="number-pad" maxLength={2} style={[s.input, { width: 62, color: t.ink, borderColor: t.line, textAlign: 'center' }]}/><ActionButton theme={t} secondary disabled={disabled} onPress={() => run({ type: 'set-format', bestOf: Number(customFormat) })}>Set</ActionButton></View>}</View>}
          {!isHost && <View testID="guest-match-format" style={[s.panel, { borderColor: t.line, backgroundColor: t.surface, gap: 8 }]}>
            <Text style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 28 }}>Best of {room.bestOf}</Text>
            <Text style={[s.body, { color: t.secondary }]}>First to {room.winsNeeded} round wins · Chosen by the host</Text>
          </View>}
          <TimeLimitSettings client={client} connection={connection} theme={t} onDirtyChange={setTimersDirty}/>
        </View>
        <View style={[s.panel, { width: compact ? '100%' : 310, backgroundColor: t.surface, borderColor: t.line }]}>
          <Label color={accent}>YOUR PLACE AT THE TABLE</Label><Text style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 31 }}>{me.name}</Text><Text style={[s.body, { color: t.secondary, fontSize: 13 }]}>{isHost ? 'You are hosting this match.' : `Hosted by ${room.players.find(p => p.id === room.hostId)?.name}.`}</Text>
          {!choosingRoles && <View style={{ gap: 9 }}>
            <Text testID="player-team-info" style={{ color: accent, fontFamily: fonts.sans, fontSize: 16, fontWeight: '600' }}>{me.team ? `${me.team === 'red' ? 'Red' : 'Blue'} team · joined` : 'Choose a team on the table'}</Text>
            <Text style={[s.body, { color: t.secondary, fontSize: 13 }]}>{me.team ? 'Click the other team area to switch sides before the match starts. Choose your role below.' : 'Click the Red or Blue team area to join, then choose your role below.'}</Text>
          </View>}
          <>
            <Label color={accent}>{me.team ? `${me.team.toUpperCase()} TEAM · ROUND ${room.round}` : 'YOUR ROLE'}</Label>
            {(['operative', 'spymaster'] as Role[]).map(role => <Pressable key={role} accessibilityRole="radio" accessibilityLabel={`Choose ${role} role`} accessibilityState={{ checked: me.role === role, disabled: disabled || !me.team || role === 'spymaster' && !!otherSpymaster }} disabled={disabled || !me.team || role === 'spymaster' && !!otherSpymaster} onPress={() => run({ type: 'set-role', role })} style={{ borderWidth: 1, borderColor: me.role === role ? accent : t.line, backgroundColor: me.role === role ? (me.team === 'red' ? t.redWash : t.blueWash) : 'transparent', padding: 14, borderRadius: 4, flexDirection: 'row', alignItems: 'center', gap: 10 }}><Icon name={role === 'spymaster' ? 'key' : 'eye'} color={accent} size={17}/><Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 14 }}>{role === 'spymaster' ? 'Spymaster' : 'Operative'}</Text></Pressable>)}
            {otherSpymaster && <Text style={[s.body, { color: t.secondary, fontSize: 13 }]}>{otherSpymaster.name} is your team’s spymaster. They can step down, or your team can shuffle roles.</Text>}
            {!me.teamLocked && <Text style={[s.body, { color: t.secondary, fontSize: 13 }]}>Click a team area to join, then choose and lock your role here. Roles stay fixed during play.</Text>}
            <ActionButton theme={t} secondary onPress={() => run({ type: 'shuffle-roles' })} disabled={disabled || !me.team} icon="refresh">Shuffle our team’s roles</ActionButton>
            <ActionButton theme={t} onPress={() => run({ type: 'lock-role', locked: !me.roundReady })} disabled={disabled || !me.team || !me.teamLocked} icon="check">{me.roundReady ? 'Unlock my role' : 'Lock in my role'}</ActionButton>
          </>
        </View>
      </View>
      <View style={{ marginTop: 26, paddingTop: 23, borderTopWidth: 1, borderColor: t.line, gap: 17, flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center', justifyContent: 'space-between' }}><View style={{ flex: 1, gap: 7 }}><Text accessibilityLiveRegion="polite" style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 25 }}>{timersDirty ? 'Save your time limits before starting.' : ready ? 'Everyone is locked in.' : choosingRoles ? 'Choose your roles for this round.' : 'Waiting for everyone to join a team and lock their role.'}</Text><Text style={[s.body, { color: t.secondary, fontSize: 12 }]}>{choosingRoles ? 'Each team needs one spymaster and at least one operative. All players lock their role.' : 'At least two players per team, exactly one spymaster per team. Everyone chooses and locks their role.'}</Text></View>{isHost ? <View style={{ minWidth: 220 }}><ActionButton theme={t} disabled={disabled || !ready} onPress={() => run({ type: choosingRoles ? 'start-round' : 'start-match' })} icon="flag">{choosingRoles ? `Start round ${room.round}` : 'Start match'}</ActionButton></View> : <Label color={t.secondary}>WAITING FOR THE HOST TO START</Label>}</View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 23 }}><Text style={{ color: connection.status === 'connected' ? t.secondary : t.red, fontFamily: fonts.sans, fontSize: 12 }}>{connection.status === 'connected' ? 'Connected to the shared room' : 'Reconnecting…'}</Text><Pressable accessibilityRole="button" disabled={connection.busy} onPress={client.suspend}><Text style={{ color: t.faint, fontFamily: fonts.sans, fontSize: 12, textDecorationLine: 'underline' }}>Back to menu</Text></Pressable></View>
    </View>
  </ScrollView>;
}
