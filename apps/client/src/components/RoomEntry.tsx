import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import type { ConnectionState, RoomClient } from '../../../../packages/multiplayer/client';
import type { RoomVisibility } from '../../../../packages/multiplayer/room';
import { PublicRooms } from './PublicRooms';
import { ConnectionSettings } from './ConnectionSettings';
import { findRoomServer } from '../../../../packages/multiplayer/discovery';
import { startDeviceHost } from '../native/deviceHost';
import { VisibilityChoice } from './RoomVisibility';
import { AgentArt } from './Marks';
import { readRoomInvite, roomInviteUrl } from '../../../../packages/multiplayer/invites';
import { ActionButton, Label, RoomHeader, roomStyles as s } from './RoomUI';
import { fonts, type Theme } from '../theme/tokens';
import { requireLocalNetworkAccess } from '../native/localNetwork';
import { isLocalRoomServer } from '../../../../packages/platform/network';

export function RoomEntry({ client, connection, theme: t, dark, onToggleTheme }: { client: RoomClient; connection: ConnectionState; theme: Theme; dark: boolean; onToggleTheme: () => void }) {
  const compact = useWindowDimensions().width < 760;
  const entryServerUrl = client.getEntryServerUrl();
  useEffect(() => {
    if (!connection.previousRoom || !connection.resumable) return;
    void client.checkPreviousRoom();
    const timer = setInterval(() => { void client.checkPreviousRoom(); }, 5000);
    return () => clearInterval(timer);
  }, [client, connection.previousRoom?.code, connection.resumable]);
  const [visibility, setVisibility] = useState<RoomVisibility>('private');
  const [hostName, setHostName] = useState(''); const [joinName, setJoinName] = useState(() => Platform.OS === 'web' ? (new URL(window.location.href).searchParams.get('name') || '').slice(0, 24) : '');
  const [inviteCode] = useState(() => Platform.OS === 'web' ? readRoomInvite(window.location.href) : '');
  const [roomCode, setRoomCode] = useState(inviteCode);
  const [error, setError] = useState('');
  const [lanServers, setLanServers] = useState<string[]>([]);
  const [checkingAccess, setCheckingAccess] = useState(false);
  const connect = async (hosting: boolean, publicCode?: string, selectedServer?: string) => {
    if (connection.busy || checkingAccess) return;
    setCheckingAccess(true);
    try {
      if (Platform.OS !== 'web') {
        let target = selectedServer;
        if (!target && hosting) {
          if (entryServerUrl && !isLocalRoomServer(entryServerUrl)) target = entryServerUrl;
          else {
            await requireLocalNetworkAccess('http://field-office.local');
            target = await startDeviceHost();
          }
        }
        if (!target) target = await findRoomServer(publicCode || roomCode, [entryServerUrl, ...lanServers].filter(Boolean)) ?? undefined;
        if (!target) throw new Error(hosting ? 'The game host could not start. Check your connection.' : 'That room was not found. Check the code and your server connection.');
        await requireLocalNetworkAccess(target);
        client.setServerUrl(target);
      }
      if (Platform.OS === 'web' && !hosting) {
        let target = selectedServer;
        if (target === undefined) {
          const response = await fetch(`/api/lan/resolve?code=${encodeURIComponent(publicCode || roomCode)}`, { cache: 'no-store' });
          if (response.ok) target = (await response.json()).serverUrl;
        }
        if (target && new URL(target).origin !== window.location.origin) {
          const invite = new URL(roomInviteUrl(target, publicCode || roomCode));
          invite.searchParams.set('name', joinName); window.location.assign(invite.href); return;
        }
      }
      setError(''); await client.connect(hosting ? hostName : joinName, hosting ? undefined : publicCode || roomCode, visibility);
    }
    catch (caught) { setError((caught as Error).message); }
    finally { setCheckingAccess(false); }
  };
  const nameField = (value: string, set: (value: string) => void, label: string) => <View style={{ gap: 8 }}><Text style={[s.body, { color: t.secondary, fontSize: 13 }]}>Your name</Text><TextInput accessibilityLabel={label} value={value} onChangeText={set} maxLength={24} autoCorrect={false} placeholder="What should we call you?" placeholderTextColor={t.faint} style={[s.input, { color: t.ink, backgroundColor: t.background, borderColor: t.line }]}/></View>;
  const hostPanel = <View key="host" style={[s.panel, { borderColor: t.line, backgroundColor: t.surface, flex: compact ? undefined : 1 }]}>
          <Label color={t.red}>OPEN A NEW OPERATION</Label><View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 34 }}>Host a match.</Text><AgentArt size={65} color={t.red}/></View>
          <Text style={[s.body, { color: t.secondary }]}>You set the match length and start each round. We’ll generate a room code for your guests.</Text>
          {nameField(hostName, setHostName, 'Host name')}
          <VisibilityChoice value={visibility} onChange={setVisibility} disabled={checkingAccess || connection.busy} theme={t}/>
          <ActionButton theme={t} onPress={() => connect(true)} disabled={checkingAccess || connection.busy || !hostName.trim()} icon="flag">{checkingAccess || connection.busy ? 'Connecting…' : 'Host game'}</ActionButton>
        </View>;
  const joinPanel = <View key="join" style={[s.panel, { borderColor: t.line, backgroundColor: t.surface, flex: compact ? undefined : 1 }]}>
          <Label color={t.blue}>FIND YOUR TABLE</Label><Text style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 34, marginTop: 9 }}>Join the table.</Text><Text style={[s.body, { color: t.secondary }]}>{inviteCode ? 'Your invitation includes the room code. Enter your name to join, then choose your team and role.' : 'Choose a public room below, or enter a room code from your host. Choose your team and role, then lock in.'}</Text>
          {nameField(joinName, setJoinName, 'Joining player name')}
          <PublicRooms client={client} serverUrl={entryServerUrl}
            enabled={true}
            canJoin={!checkingAccess && !connection.busy && !!joinName.trim()}
            onJoin={(code, serverUrl) => { setRoomCode(code); void connect(false, code, serverUrl); }}
            onServers={servers => {
              if (Platform.OS === 'web') return;
              setLanServers(current => current.join('|') === servers.join('|') ? current : servers);
            }} theme={t}/>
          <Label color={t.secondary}>JOIN BY ROOM CODE OR INVITE</Label>
          <View style={{ gap: 8 }}><Text style={[s.body, { color: t.secondary, fontSize: 13 }]}>Room code</Text><TextInput testID="room-code-input" accessibilityLabel="Room code" value={roomCode} onChangeText={value => setRoomCode(value.toUpperCase().replace(/\s/g, ''))} maxLength={6} autoCapitalize="characters" autoCorrect={false} placeholder="ABC234" placeholderTextColor={t.faint} style={[s.input, { color: t.blue, borderColor: t.line, backgroundColor: t.background, fontFamily: fonts.mono, fontSize: 22, letterSpacing: 6 }]}/></View>
          <ActionButton theme={t} onPress={() => connect(false)} disabled={checkingAccess || connection.busy || !joinName.trim() || roomCode.length !== 6} icon="radio">{checkingAccess || connection.busy ? 'Connecting…' : 'Join game'}</ActionButton>
        </View>;
  return <ScrollView keyboardShouldPersistTaps="handled" testID="room-entry" style={{ backgroundColor: t.background }} contentContainerStyle={{ padding: compact ? 16 : 42, paddingTop: compact ? 20 : 29, paddingBottom: 32 }}>
    <View style={{ width: '100%', maxWidth: 1360, alignSelf: 'center' }}>
      <RoomHeader theme={t} dark={dark} onToggleTheme={onToggleTheme} compact={compact}/>
      {connection.resumable && connection.previousRoom && <View testID="previous-room" style={[s.panel, { marginTop: 24, borderColor: t.blue, backgroundColor: t.blueWash, gap: 12 }]}>
        <Label color={t.blue}>YOUR PREVIOUS ROOM</Label>
        <Text accessibilityRole="header" style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 29 }}>Return to room {connection.previousRoom.code}</Text>
        <Text style={[s.body, { color: t.ink }]}>{connection.previousRoom.name ? `Continue as ${connection.previousRoom.name}. ` : ''}{connection.previousRoom.seatReserved
          ? 'Your seat, team and role are saved.' : 'Your seat was released. Join again with the same name if it is still available.'}</Text>
        <ActionButton theme={t} onPress={() => { void client.rejoin(); }} disabled={connection.busy || connection.status === 'connecting'} icon="radio">Rejoin room {connection.previousRoom.code}</ActionButton>
      </View>}
      <View style={{ paddingTop: compact ? 30 : 49, paddingBottom: 34, gap: 12 }}><Label color={t.red}>GOOD COMPANY. WELL-KEPT SECRETS.</Label><Text accessibilityRole="header" style={[s.title, { color: t.ink, fontSize: compact ? 39 : 56, lineHeight: compact ? 46 : 65 }]}>One room.{compact ? '\n' : ' '}A thousand connections.</Text><Text style={[s.body, { color: t.secondary, maxWidth: 620 }]}>Host a match, share the code and gather your team. Every device joins the same table.</Text></View>
      {(connection.error || error) && <Text accessibilityRole="alert" style={[s.body, { color: t.red, marginBottom: 17 }]}>{error || connection.error}</Text>}
      {inviteCode && <View testID="room-invite-banner" style={[s.panel, { borderColor: t.line, backgroundColor: t.blueWash, marginBottom: 22, gap: 7 }]}><Label color={t.blue}>YOU’RE INVITED · ROOM {inviteCode}</Label><Text style={[s.body, { color: t.ink }]}>Your place at the table is one name away.</Text></View>}
      <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: 'stretch', gap: 25 }}>
        {inviteCode ? [joinPanel, hostPanel] : [hostPanel, joinPanel]}
      </View>
      <Text style={[s.body, { color: t.faint, fontSize: 12, marginTop: 24 }]}>Teams stay together for the match. Keep your role or change it before the next round. First to the majority wins.</Text>
      {Platform.OS !== 'web' && <ConnectionSettings client={client} serverUrl={entryServerUrl} disabled={checkingAccess || connection.busy} theme={t}/>}
    </View>
  </ScrollView>;
}
