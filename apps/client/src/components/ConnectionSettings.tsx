import React, { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import type { RoomClient } from '../../../../packages/multiplayer/client';
import { ActionButton, Label, roomStyles as s } from './RoomUI';
import { fonts, type Theme } from '../theme/tokens';

/** Override the hosted default or connect to a local game server. */
export function ConnectionSettings({ client, serverUrl, disabled, theme: t }: { client: RoomClient; serverUrl: string; disabled: boolean; theme: Theme }) {
  const [expanded, setExpanded] = useState(false);
  const [address, setAddress] = useState(serverUrl);
  const [error, setError] = useState('');
  useEffect(() => { setAddress(serverUrl); }, [serverUrl]);
  return <View style={{ marginTop: 20, gap: 12 }}>
    <Pressable accessibilityRole="button" accessibilityLabel="Connection settings" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)}
      style={{ minHeight: 44, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 10 }}>
      <Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12 }}>Connection settings</Text>
    </Pressable>
    {expanded && <View testID="connection-settings" style={[s.panel, { borderColor: t.line, backgroundColor: t.surface }]}>
      <Label color={t.secondary}>ADVANCED CONNECTION</Label>
      <Text style={[s.body, { color: t.secondary, fontSize: 12 }]}>Games use the online server by default. Enter another server address to play there, including a host on your Wi-Fi.</Text>
      <TextInput accessibilityLabel="Room server address" value={address} onChangeText={setAddress} autoCapitalize="none" autoCorrect={false} placeholder="http://your-host.local:8787"
        placeholderTextColor={t.faint} style={[s.input, { color: t.ink, borderColor: t.line }]}/>
      {!!error && <Text accessibilityRole="alert" style={[s.body, { color: t.red }]}>{error}</Text>}
      <ActionButton theme={t} secondary disabled={disabled} onPress={() => {
        try { client.setServerUrl(address); setAddress(client.getSnapshot().serverUrl); setError(''); setExpanded(false); }
        catch (caught) { setError((caught as Error).message); }
      }}>Use this connection</ActionButton>
    </View>}
  </View>;
}
