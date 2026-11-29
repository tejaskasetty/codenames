import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { ConnectionState, RoomClient } from '../../../../packages/multiplayer/client';
import { roomWordList, wordListLabel, wordPool, type WordListMode } from '../../../../packages/games/codenames/wordpacks/catalog';
import { roomStyles as s } from './RoomUI';
import { fonts, type Theme } from '../theme/tokens';

export function WordListSettings({ client, connection, theme: t }: {
  client: RoomClient; connection: ConnectionState; theme: Theme;
}) {
  const room = connection.room!; const saved = roomWordList(room);
  const editable = room.youId === room.hostId && room.phase === 'lobby';
  const [error, setError] = useState('');
  const busy = connection.busy || connection.status !== 'connected';
  const save = async (mode: WordListMode) => {
    setError('');
    try { await client.command({ type: 'set-word-list', mode }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save the word list.'); }
  };
  return <View testID="word-list-settings" style={[s.panel, { borderColor: t.line, backgroundColor: t.surface, gap: 14 }]}>
    <Text style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 28 }}>Word list</Text>
    {editable ? <View accessibilityRole="radiogroup" accessibilityLabel="Word list" style={{ flexDirection: 'row', gap: 10 }}>
      {(['standard', 'extended'] as const).map(mode => <Pressable key={mode} testID={`word-list-${mode}`}
        accessibilityRole="radio" accessibilityLabel={`${wordListLabel({ mode })} word list`}
        aria-checked={saved.mode === mode} accessibilityState={{ checked: saved.mode === mode, disabled: busy }} disabled={busy}
        onPress={() => { if (mode !== saved.mode) void save(mode); }}
        style={{ flex: 1, padding: 14, borderWidth: 1, borderRadius: 4, borderColor: saved.mode === mode ? t.ink : t.line, backgroundColor: saved.mode === mode ? t.subtle : 'transparent', gap: 4 }}>
        <Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 16, fontWeight: '600' }}>{mode === 'standard' ? 'Standard' : 'Extended'}</Text>
        {mode === 'extended' && <Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 14 }}>Field Notes</Text>}
      </Pressable>)}
    </View> : <Text testID="saved-word-list" style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 16 }}>{wordListLabel(saved)} · Chosen by the host</Text>}
    <Text testID="word-list-summary" style={[s.body, { color: t.secondary }]}>{saved.mode === 'standard'
      ? '400 words from the original English Codenames collection.'
      : `Standard + our built-in Field Notes collection · ${wordPool(saved).length} unique words.`}</Text>
    <Text style={[s.body, { color: t.secondary }]}>25 words are dealt automatically each round. The word list stays fixed once the match starts.</Text>
    {!!error && <Text accessibilityRole="alert" style={[s.body, { color: t.red }]}>{error}</Text>}
  </View>;
}
