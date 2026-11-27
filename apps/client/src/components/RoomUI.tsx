import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BrandMark, Icon, type IconName } from './Marks';
import { fonts, type Theme } from '../theme/tokens';

export function Label({ children, color }: { children: React.ReactNode; color: string }) {
  return <Text style={{ color, fontFamily: fonts.mono, fontSize: 10, lineHeight: 16, letterSpacing: 1.6 }}>{children}</Text>;
}
export function ActionButton({ children, theme: t, onPress, disabled, secondary, icon, label }: {
  children: React.ReactNode; theme: Theme; onPress: () => void; disabled?: boolean; secondary?: boolean; icon?: IconName; label?: string;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} accessibilityState={{ disabled: !!disabled }} onPress={onPress}
    style={({ pressed }) => ({ minHeight: 46, paddingHorizontal: 15, paddingVertical: 9, borderWidth: 1, borderColor: secondary ? t.line : t.ink, borderRadius: 4,
      backgroundColor: secondary ? 'transparent' : t.ink, opacity: disabled ? 0.35 : pressed ? 0.75 : 1,
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 })}>
    {icon && <Icon name={icon} size={16} color={secondary ? t.ink : t.background}/>}<Text style={{ color: secondary ? t.ink : t.background, fontFamily: fonts.sans, fontSize: 13, fontWeight: '600', textAlign: 'center' }}>{children}</Text>
  </Pressable>;
}
export function RoomHeader({ theme: t, dark, onToggleTheme, compact, right }: { theme: Theme; dark: boolean; onToggleTheme: () => void; compact: boolean; right?: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderBottomWidth: 1, borderColor: t.line, paddingBottom: 23 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}><BrandMark size={compact ? 35 : 43} color={t.red}/><View><Text style={{ color: t.ink, fontFamily: fonts.sans, fontWeight: '800', fontSize: compact ? 19 : 24, letterSpacing: 1.4 }}>CODENAMES</Text><Text style={{ color: t.secondary, fontFamily: fonts.mono, fontSize: 8, letterSpacing: 2.7, marginTop: 4 }}>THE FIELD OFFICE</Text></View></View>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>{right}<Pressable accessibilityRole="button" accessibilityLabel={dark ? 'Switch to light theme' : 'Switch to dark theme'} onPress={onToggleTheme} style={{ width: 35, height: 36, alignItems: 'center', justifyContent: 'center' }}><Icon name={dark ? 'sun' : 'moon'} color={t.secondary}/></Pressable></View>
  </View>;
}
export const roomStyles = StyleSheet.create({
  title: { fontFamily: fonts.serif, fontSize: 48, lineHeight: 56, letterSpacing: -1.4 },
  body: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 23 },
  panel: { borderWidth: 1, borderRadius: 5, padding: 22, gap: 18 },
  input: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 12, minHeight: 48, fontFamily: fonts.sans, fontSize: 15 },
});
