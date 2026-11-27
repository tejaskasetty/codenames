import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import type { RoomClient } from '../../../../packages/multiplayer/client';
import { roomTimerMode, type RoomView } from '../../../../packages/multiplayer/room';
import { fonts, type Theme } from '../theme/tokens';
import { Icon } from './Marks';
import { formatTime } from './TimeLimitSettings';

export function useStageTimer(client: RoomClient, deadline: number | null) {
  const [now, setNow] = useState(() => client.getServerNow());
  useEffect(() => {
    setNow(client.getServerNow());
    if (deadline == null) return;
    const interval = setInterval(() => setNow(client.getServerNow()), 200);
    return () => clearInterval(interval);
  }, [client, deadline]);
  return deadline == null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
}

export function StageTimer({ room, secondsLeft, connected, theme: t }: { room: RoomView; secondsLeft: number | null; connected: boolean; theme: Theme }) {
  const game = room.game!;
  if (room.phase !== 'playing') return null;
  const soft = roomTimerMode(room) === 'soft';
  const stage = game.phase === 'clue' ? 'Clue time' : 'Guessing time';
  const color = secondsLeft !== null && secondsLeft <= 10 ? t.red : game.activeTeam === 'red' ? t.red : t.blue;
  const value = secondsLeft === null ? 'No time limit' : formatTime(secondsLeft);
  const status = !connected ? 'Reconnecting · the timer keeps running' : secondsLeft === 0 ? soft ? game.phase === 'clue' ? 'Time is up · send your clue when ready. Your turn stays active.' : 'Time is up · make your guesses or pass. Your turn stays active.' : 'Time is up · updating the turn…' : secondsLeft !== null && secondsLeft <= 10 ? 'Time is almost up' : game.phase === 'clue' ? 'Spymaster chooses a word and number' : 'Operatives guess or pass the turn';
  return <View testID="stage-timer" style={{ borderWidth: 1, borderColor: t.line, borderRadius: 5, padding: 15, marginBottom: 22, backgroundColor: t.surface, gap: 8 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Icon name="clock" color={color} size={20}/>
      <Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 16, flex: 1 }}>{game.activeTeam === 'red' ? 'Red' : 'Blue'} · {stage}</Text>
      <Text testID="stage-time-remaining" accessibilityLabel={`${stage}: ${value}`} style={{ color, fontFamily: fonts.mono, fontSize: secondsLeft === null ? 15 : 26, fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
    <Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12 }}>{soft ? 'Soft countdown · reference only' : 'Strict countdown · automatic turn passing'}</Text>
    <Text accessibilityLiveRegion="polite" style={{ color: secondsLeft === 0 || !connected ? t.red : t.secondary, fontFamily: fonts.sans, fontSize: 14 }}>{status}</Text>
  </View>;
}
