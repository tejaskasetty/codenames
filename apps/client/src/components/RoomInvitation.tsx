import React, { useState } from 'react';
import { Platform, Share, Text, View } from 'react-native';
import { roomInviteUrl } from '../../../../packages/multiplayer/invites';
import { fonts, type Theme } from '../theme/tokens';
import { ActionButton } from './RoomUI';

export function RoomInvitation({ code, serverUrl, theme: t }: { code: string; serverUrl: string; theme: Theme }) {
  const [message, setMessage] = useState('');
  const link = roomInviteUrl(Platform.OS === 'web' ? window.location.href : serverUrl, code);
  const canShare = Platform.OS !== 'web' || typeof navigator.share === 'function';
  const copy = async () => {
    try {
      if (Platform.OS !== 'web' || !navigator.clipboard?.writeText) throw new Error();
      await navigator.clipboard.writeText(link); setMessage('Invitation link copied.');
    } catch { setMessage('Select the invitation link below to copy it.'); }
  };
  const share = async () => {
    try {
      setMessage('');
      const title = 'Join my Codenames game';
      const text = `Join my Codenames game. Room code: ${code}.`;
      if (Platform.OS === 'web') await navigator.share({ title, text, url: link });
      else await Share.share(Platform.OS === 'ios' ? { title, message: text, url: link } : { title, message: `${text}\n${link}` });
    } catch (error) {
      if ((error as Error).name !== 'AbortError') setMessage('Sharing is unavailable. Select the invitation link below to copy it.');
    }
  };
  return <View testID="room-invitation" style={{ gap: 9 }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 9 }}>
      {Platform.OS === 'web' && <View style={{ flex: 1, minWidth: 145 }}><ActionButton theme={t} secondary onPress={() => { void copy(); }} icon="layers">Copy invite link</ActionButton></View>}
      {canShare && <View style={{ flex: 1, minWidth: 145 }}><ActionButton theme={t} secondary onPress={() => { void share(); }} icon="radio">Share invite</ActionButton></View>}
    </View>
    <Text testID="room-invite-link" selectable style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12, lineHeight: 19 }}>{link}</Text>
    {!!message && <Text accessibilityLiveRegion="polite" style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12, lineHeight: 19 }}>{message}</Text>}
  </View>;
}
