import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, AppState, Appearance, KeyboardAvoidingView, Platform, StatusBar, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { RoomClient } from '../../packages/multiplayer/client';
import { readRoomInvite, roomInviteUrl } from '../../packages/multiplayer/invites';
import { HostRecovery } from './src/components/HostRecovery';
import { RoomEntry } from './src/components/RoomEntry';
import { MatchLobby } from './src/components/MatchLobby';
import { GameTable } from './src/components/GameTable';
import { WaitingRoom } from './src/components/WaitingRoom';
import { palette } from './src/theme/tokens';
import { nativeSessionStorage } from './src/native/sessionStore';
import { getDeviceHostSnapshot, subscribeDeviceHost, restoreDeviceHost } from './src/native/deviceHost';
import { isLocalRoomServer } from '../../packages/platform/network';

function initialDark() {
  if (Platform.OS === 'web') { try { const saved = localStorage.getItem('field-office-theme'); if (saved) return saved === 'dark'; } catch {} }
  return Appearance.getColorScheme() === 'dark';
}
function makeClient() {
  let storage: Storage | typeof nativeSessionStorage | null = nativeSessionStorage;
  if (Platform.OS === 'web') { try { storage = window.sessionStorage; } catch {} }
  return new RoomClient({ storage, allowRelative: Platform.OS === 'web', serverUrl: Platform.OS === 'web' ? '' : process.env.EXPO_PUBLIC_ROOM_SERVER || 'https://codenames-field-office-tk.nettedkelp129.chatgpt.site',
    prepareServer: Platform.OS === 'web' ? undefined : async serverUrl => {
      if (isLocalRoomServer(serverUrl)) { try { await restoreDeviceHost(); } catch {} }
    } });
}
export default function App() {
  const [client] = useState(makeClient);
  const deviceHost = useSyncExternalStore(subscribeDeviceHost, getDeviceHostSnapshot, getDeviceHostSnapshot);
  const connection = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  const [dark, setDark] = useState(initialDark); const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => { void client.resume(Platform.OS === 'web' ? readRoomInvite(window.location.href) : undefined); return () => { client.dispose(); }; }, [client]);
  useEffect(() => {
    if (Platform.OS === 'web') {
      const away = () => client.setActive(false); const back = () => client.setActive(true);
      window.addEventListener('pagehide', away); window.addEventListener('pageshow', back);
      return () => { window.removeEventListener('pagehide', away); window.removeEventListener('pageshow', back); };
    }
    const listener = AppState.addEventListener('change', state => { client.setActive(state === 'active'); });
    return () => listener.remove();
  }, [client]);
  useEffect(() => {
    if (Platform.OS === 'web' && connection.room) window.history.replaceState(null, '', roomInviteUrl(window.location.href, connection.room.code));
  }, [connection.room?.code]);
  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setReducedMotion); const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion); return () => listener.remove(); }, []);
  useEffect(() => {
    if (Platform.OS === 'web') { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; try { localStorage.setItem('field-office-theme', dark ? 'dark' : 'light'); } catch {} }
  }, [dark]);
  const theme = dark ? palette.dark : palette.light;
  const props = { client, connection, theme, dark, onToggleTheme: () => setDark(value => !value) };
  return <SafeAreaProvider><StatusBar barStyle={dark ? 'light-content' : 'dark-content'}/><SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
    {deviceHost.active && <View style={{ paddingHorizontal: 16, paddingVertical: 9, backgroundColor: theme.surface, borderBottomWidth: 1, borderColor: theme.line }}><Text style={{ color: theme.secondary, fontSize: 12 }}>This device hosts the game. Keep Codenames open.{deviceHost.warning ? ` ${deviceHost.warning}` : ''}</Text></View>}
    {!!connection.room && <HostRecovery client={client} connection={connection} theme={theme}/>}
    {!connection.room ? <RoomEntry {...props}/> : connection.room.queue?.some(p => p.id === connection.room!.youId) ? <WaitingRoom {...props}/> : connection.room.game ? <GameTable {...props} reducedMotion={reducedMotion} onToggleMotion={() => setReducedMotion(value => !value)}/> : <MatchLobby {...props}/>}
  </KeyboardAvoidingView></SafeAreaView></SafeAreaProvider>;
}
