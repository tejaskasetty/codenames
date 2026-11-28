import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { RoomClient, ConnectionState } from '../../../../packages/multiplayer/client';
import { fonts, type Theme } from '../theme/tokens';
import { ActionButton, Label, roomStyles as s } from './RoomUI';
import { Icon } from './Marks';

export function HostRecovery({ client, connection, theme: t }: { client: RoomClient; connection: ConnectionState; theme: Theme }) {
  const room = connection.room!; const recovery = room.presence?.hostRecovery;
  const compact = useWindowDimensions().width < 760;
  const [open, setOpen] = useState(false); const [now, setNow] = useState(() => client.getServerNow());
  useEffect(() => { const timer = setInterval(() => setNow(client.getServerNow()), 1000); return () => clearInterval(timer); }, [client]);
  useEffect(() => { setOpen(!!recovery?.canChoose); }, [room.hostId, recovery?.canChoose]);
  if (connection.status !== 'connected') return null;
  const change = room.lastHostChange;
  if (!recovery) {
    if (!change || now - change.at >= 15000) return null;
    const name = room.players.find(p => p.id === room.hostId)?.name || 'A player';
    return <View testID="host-change-notice" style={{ paddingHorizontal: compact ? 16 : 42, paddingTop: 12 }}>
      <Text accessibilityLiveRegion="polite" style={[s.body, { color: t.blue }]}>{room.youId === room.hostId ? 'You are now the host.' : `${name} is now the host.`} Teams and roles stay the same.</Text>
    </View>;
  }
  const remaining = Math.max(0, Math.ceil((recovery.availableAt - Math.max(now, client.getServerNow())) / 1000));
  const candidates = room.players.filter(p => recovery.candidateIds.includes(p.id));
  const hostName = room.players.find(p => p.id === room.hostId)?.name || room.hostDeparture?.name || 'The host';
  const hostLeft = room.hostDeparture?.playerId === room.hostId && room.hostDeparture.reason === 'left';
  return <View testID="host-recovery-notice" style={{ paddingHorizontal: compact ? 16 : 42, paddingTop: 12 }}>
    <View style={{ width: '100%', maxWidth: 1400, alignSelf: 'center', borderWidth: 1, borderColor: t.blue, backgroundColor: t.blueWash, borderRadius: 5, padding: 14, gap: 9 }}>
      <Text accessibilityRole="header" style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 24 }}>{hostLeft ? `${hostName} has left the lobby` : `${hostName} is disconnected`}</Text>
      {remaining > 0 && <Text testID="host-recovery-countdown" accessibilityLabel={`Host selection in ${remaining} seconds`} style={{ color: t.blue, fontFamily: fonts.mono, fontSize: 30 }}>{remaining}s</Text>}
      <Text style={[s.body, { color: t.ink, fontSize: 13 }]}>{remaining > 0 ? candidates.length === 1 ? `Host transfer in ${remaining}s. ${candidates[0].id === room.youId ? 'You will' : `${candidates[0].name} will`} automatically become host if you remain the only connected player.` : `Host selection opens in ${remaining}s. Connected players will vote for a replacement.`
        : recovery.canChoose ? `Choose a new host together. ${recovery.votesNeeded} ${recovery.votesNeeded === 1 ? 'vote is' : 'votes are'} needed.`
        : candidates.length === 1 ? 'Transferring the host role to the remaining connected player…' : 'Connected players in the room can choose a new host.'}</Text>
      {recovery.canChoose && <ActionButton theme={t} icon="flag" onPress={() => setOpen(true)}>Choose a new host</ActionButton>}
    </View>
    <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
      <View style={{ flex: 1, backgroundColor: '#111c17bb', alignItems: 'center', justifyContent: 'center', padding: 14 }}>
        <Pressable accessibilityLabel="Close host selection" style={StyleSheet.absoluteFill} onPress={() => setOpen(false)}/>
        <View style={{ width: compact ? '100%' : 490, maxHeight: '88%', borderWidth: 1, borderColor: t.line, borderRadius: 7, backgroundColor: t.surface, padding: 24 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close host selection" onPress={() => setOpen(false)} style={{ position: 'absolute', top: 7, right: 7, zIndex: 1, padding: 9 }}><Icon name="close" color={t.secondary}/></Pressable>
          <ScrollView contentContainerStyle={{ gap: 17 }}>
            <Label color={t.blue}>KEEP THE TABLE TOGETHER</Label>
            <Text accessibilityRole="header" style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 32 }}>Choose a new host</Text>
            <Text style={[s.body, { color: t.secondary }]}>A majority of connected players must agree. Each player gets one vote and can change it. Your team and role stay the same.</Text>
            {candidates.map(player => <View key={player.id} style={{ gap: 7 }}>
              <ActionButton theme={t} secondary={recovery.yourVote !== player.id} label={`Vote for ${player.name} as host`}
                disabled={connection.busy || !recovery.canChoose} icon="flag"
                onPress={() => { void client.command({ type: 'vote-host', hostId: room.hostId, playerId: player.id }).catch(() => {}); }}>
                {player.name}{player.id === room.youId ? ' (you)' : ''}{recovery.yourVote === player.id ? ' · Your vote' : ''}
              </ActionButton>
              <Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12 }}>{recovery.tallies[player.id] || 0} / {recovery.votesNeeded} votes</Text>
            </View>)}
            {!!connection.error && <Text accessibilityRole="alert" style={[s.body, { color: t.red }]}>{connection.error}</Text>}
            <Text style={[s.body, { color: t.secondary, fontSize: 12 }]}>If the host reconnects before a replacement is chosen, this vote is cancelled.</Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  </View>;
}
