import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Appearance, Platform, SafeAreaView } from 'react-native';
import { RoomClient } from '../../packages/multiplayer/client';
import { readRoomInvite, roomInviteUrl } from '../../packages/multiplayer/invites';
import { RoomEntry } from './src/components/RoomEntry';
import { MatchLobby } from './src/components/MatchLobby';
import { GameTable } from './src/components/GameTable';
import { WaitingRoom } from './src/components/WaitingRoom';
import { palette } from './src/theme/tokens';

function initialDark() {
  if (Platform.OS === 'web') { try { const saved = localStorage.getItem('field-office-theme'); if (saved) return saved === 'dark'; } catch {} }
  return Appearance.getColorScheme() === 'dark';
}
function makeClient() {
  let storage: Storage | null = null;
  if (Platform.OS === 'web') { try { storage = window.sessionStorage; } catch {} }
  return new RoomClient({ storage, allowRelative: Platform.OS === 'web', serverUrl: Platform.OS === 'web' ? '' : process.env.EXPO_PUBLIC_ROOM_SERVER || '' });
}
export default function App() {
  const [client] = useState(makeClient);
  const connection = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  const [dark, setDark] = useState(initialDark); const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => { void client.resume(Platform.OS === 'web' ? readRoomInvite(window.location.href) : undefined); return () => client.dispose(); }, [client]);
  useEffect(() => {
    if (Platform.OS === 'web' && connection.room) window.history.replaceState(null, '', roomInviteUrl(window.location.href, connection.room.code));
  }, [connection.room?.code]);
  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setReducedMotion); const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion); return () => listener.remove(); }, []);
  useEffect(() => {
    if (Platform.OS === 'web') { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; try { localStorage.setItem('field-office-theme', dark ? 'dark' : 'light'); } catch {} }
  }, [dark]);
  const theme = dark ? palette.dark : palette.light;
  const props = { client, connection, theme, dark, onToggleTheme: () => setDark(value => !value) };
  return <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
    {!connection.room ? <RoomEntry {...props}/> : connection.room.queue?.some(p => p.id === connection.room!.youId) ? <WaitingRoom {...props}/> : connection.room.game ? <GameTable {...props} reducedMotion={reducedMotion} onToggleMotion={() => setReducedMotion(value => !value)}/> : <MatchLobby {...props}/>}
  </SafeAreaView>;
}
