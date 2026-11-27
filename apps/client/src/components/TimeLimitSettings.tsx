import React, { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import type { ConnectionState, RoomClient } from '../../../../packages/multiplayer/client';
import { DEFAULT_TIME_LIMITS, roomTimeLimits, validTimeLimit } from '../../../../packages/multiplayer/room';
import { ActionButton, roomStyles as s } from './RoomUI';
import { fonts, type Theme } from '../theme/tokens';

export const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export function TimeLimitSettings({ client, connection, theme: t, onDirtyChange }: {
  client: RoomClient; connection: ConnectionState; theme: Theme; onDirtyChange: (dirty: boolean) => void;
}) {
  const room = connection.room!; const saved = roomTimeLimits(room);
  const editable = room.youId === room.hostId && room.phase === 'lobby';
  const [clue, setClue] = useState(String(saved.clueSeconds));
  const [guess, setGuess] = useState(String(saved.guessSeconds));
  useEffect(() => { setClue(String(saved.clueSeconds)); setGuess(String(saved.guessSeconds)); }, [saved.clueSeconds, saved.guessSeconds]);
  const valid = /^\d+$/.test(clue) && /^\d+$/.test(guess) && validTimeLimit(Number(clue)) && validTimeLimit(Number(guess));
  const dirty = editable && (clue !== String(saved.clueSeconds) || guess !== String(saved.guessSeconds));
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  const busy = connection.busy || connection.status !== 'connected';
  const fields = [
    { title: 'Spymaster · clue and number', label: 'Clue time limit in seconds', value: clue, set: setClue, seconds: saved.clueSeconds },
    { title: 'Operatives · guesses and passing', label: 'Guessing time limit in seconds', value: guess, set: setGuess, seconds: saved.guessSeconds },
  ];
  return <View testID="time-limit-settings" style={[s.panel, { borderColor: t.line, backgroundColor: t.surface, gap: 18 }]}>
    <Text style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 28 }}>Time for each turn</Text>
    <Text style={[s.body, { color: t.secondary }]}>A fresh clue timer starts each turn. Submitting the clue starts a separate guessing timer. When time runs out, the turn passes automatically.</Text>
    {fields.map(field => <View key={field.label} style={{ gap: 10 }}>
      <Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 16, fontWeight: '600' }}>{field.title}</Text>
      {editable ? <>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{[60, 90, 120, 180, 0].map(seconds => <Pressable key={seconds}
          accessibilityRole="radio" accessibilityLabel={`${field.label.startsWith('Clue') ? 'Clue' : 'Guessing'} timer ${seconds ? `${seconds} seconds` : 'off'}`}
          accessibilityState={{ checked: field.value === String(seconds), disabled: busy }} disabled={busy} onPress={() => field.set(String(seconds))}
          style={{ paddingVertical: 10, paddingHorizontal: 14, borderWidth: 1, borderRadius: 4, borderColor: field.value === String(seconds) ? t.ink : t.line, backgroundColor: field.value === String(seconds) ? t.subtle : 'transparent' }}>
          <Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 14 }}>{seconds ? formatTime(seconds) : 'Off'}</Text>
        </Pressable>)}</View>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 14 }}>Custom seconds</Text>
          <TextInput accessibilityLabel={field.label} value={field.value} onChangeText={field.set} editable={!busy} keyboardType="number-pad" maxLength={4}
            style={[s.input, { width: 86, color: t.ink, borderColor: t.line, backgroundColor: t.background, textAlign: 'center' }]}/>
        </View>
      </> : <Text style={{ color: t.secondary, fontFamily: fonts.mono, fontSize: 20 }}>{field.seconds ? formatTime(field.seconds) : 'No time limit'}</Text>}
    </View>)}
    {editable && <>
      <Text style={{ color: valid ? t.secondary : t.red, fontFamily: fonts.sans, fontSize: 14 }}>Use 5–1800 seconds, or 0 to turn a timer off. Limits stay fixed for the match.</Text>
      <ActionButton theme={t} disabled={busy || !dirty || !valid} icon="clock" onPress={() => { void client.command({ type: 'set-time-limits', clueSeconds: Number(clue), guessSeconds: Number(guess) }).catch(() => {}); }}>Save time limits</ActionButton>
      {dirty && <ActionButton theme={t} secondary disabled={busy} onPress={() => { setClue(String(saved.clueSeconds)); setGuess(String(saved.guessSeconds)); }}>Discard timer changes</ActionButton>}
      <Text accessibilityLiveRegion="polite" style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 14 }}>{dirty ? 'Save your time limits before starting the match.' : `Saved: clues ${saved.clueSeconds ? formatTime(saved.clueSeconds) : 'off'} · guesses ${saved.guessSeconds ? formatTime(saved.guessSeconds) : 'off'}`}</Text>
      {(saved.clueSeconds !== DEFAULT_TIME_LIMITS.clueSeconds || saved.guessSeconds !== DEFAULT_TIME_LIMITS.guessSeconds) && !dirty && <ActionButton theme={t} secondary disabled={busy} onPress={() => { setClue(String(DEFAULT_TIME_LIMITS.clueSeconds)); setGuess(String(DEFAULT_TIME_LIMITS.guessSeconds)); }}>Use default limits</ActionButton>}
    </>}
  </View>;
}
