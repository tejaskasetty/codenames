import React from 'react';
import { Pressable, Text, View } from 'react-native';
import type { ConnectionState, RoomClient } from '../../../../packages/multiplayer/client';
import { roomVisibility, type RoomVisibility } from '../../../../packages/multiplayer/room';
import { fonts, type Theme } from '../theme/tokens';
import { Label, roomStyles as s } from './RoomUI';

export function VisibilityChoice({ value, onChange, disabled, theme: t }: {
  value: RoomVisibility; onChange: (value: RoomVisibility) => void; disabled?: boolean; theme: Theme;
}) {
  return <View testID="room-visibility-choice" style={{ gap: 10 }}>
    <Label color={t.secondary}>ROOM VISIBILITY</Label>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {(['private', 'public'] as const).map(visibility => <Pressable key={visibility} accessibilityRole="radio"
        accessibilityLabel={`${visibility === 'private' ? 'Private' : 'Public'} room`} aria-checked={value === visibility}
        accessibilityState={{ checked: value === visibility, disabled: !!disabled }} disabled={disabled}
        onPress={() => onChange(visibility)} style={{ flex: 1, minWidth: 100, borderWidth: 1, borderRadius: 4,
          padding: 13, borderColor: value === visibility ? t.blue : t.line, backgroundColor: value === visibility ? t.blueWash : 'transparent', opacity: disabled ? 0.5 : 1 }}>
        <Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 14 }}>{visibility === 'private' ? 'Private' : 'Public'}</Text>
      </Pressable>)}
    </View>
    <Text style={[s.body, { color: t.secondary, fontSize: 12 }]}>{value === 'public'
      ? 'Listed for everyone using this room server. Players can find and join it without entering a code.'
      : 'Unlisted. Players need the room code or an invite link to join.'}</Text>
  </View>;
}

export function RoomVisibilitySettings({ client, connection, theme: t }: { client: RoomClient; connection: ConnectionState; theme: Theme }) {
  const room = connection.room!; const visibility = roomVisibility(room);
  return <View testID="room-visibility-settings" style={{ gap: 8 }}>
    {room.youId === room.hostId ? <VisibilityChoice value={visibility} theme={t}
      disabled={connection.busy || connection.status !== 'connected'}
      onChange={value => { if (value !== visibility) void client.command({ type: 'set-visibility', visibility: value }).catch(() => {}); }}/>
      : <><Label color={t.secondary}>{visibility === 'public' ? 'PUBLIC ROOM' : 'PRIVATE ROOM'}</Label>
        <Text style={[s.body, { color: t.secondary, fontSize: 12 }]}>{visibility === 'public' ? 'Listed on this room server.' : 'Join by room code or invite link.'} Only the host can change visibility.</Text></>}
  </View>;
}
