import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { canStart, SAMPLE_PLAYERS, teamReadiness, validatePlayer, type Player } from '../../../../packages/platform/lobby';
import type { Role, Team } from '../../../../packages/games/codenames/engine/game';
import { BrandMark, Icon } from './Marks';
import { fonts, type Theme } from '../theme/tokens';

interface Props { players: Player[]; onChange: (players: Player[]) => void; onStart: () => void; theme: Theme; dark: boolean; onToggleTheme: () => void }

export function TeamLobby({ players, onChange, onStart, theme: t, dark, onToggleTheme }: Props) {
  const { width } = useWindowDimensions();
  const compact = width < 760;
  const wide = width >= 1120;
  const [name, setName] = useState('');
  const [team, setTeam] = useState<Team>('red');
  const [role, setRole] = useState<Role>('operative');
  const [error, setError] = useState('');
  const ready = canStart(players);
  const color = team === 'red' ? t.red : t.blue;

  const update = (next: Player) => {
    const invalid = validatePlayer(players, next);
    if (invalid) { setError(invalid); return; }
    setError(''); onChange(players.map(p => p.id === next.id ? next : p));
  };
  const join = () => {
    const next: Player = { id: `player-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name: name.trim(), team, role };
    const invalid = players.length >= 40 ? 'This local table supports up to 40 players.' : validatePlayer(players, next);
    if (invalid) { setError(invalid); return; }
    onChange([...players, next]); setName(''); setRole('operative'); setError('');
  };
  const chooseTeam = (next: Team) => { setTeam(next); setError(''); if (players.some(p => p.team === next && p.role === 'spymaster')) setRole('operative'); };

  const joinForm = <View style={[s.form, { backgroundColor: t.surface, borderColor: t.line }]}>
    <Text style={[s.eyebrow, { color }]}>TAKE YOUR PLACE</Text><Text style={[s.formTitle, { color: t.ink }]}>Join the operation.</Text>
    <View style={{ gap: 8 }}><Text style={[s.fieldLabel, { color: t.secondary }]}>Your name</Text><TextInput testID="player-name" accessibilityLabel="Player name" value={name} onChangeText={value => { setName(value); setError(''); }} placeholder="What should we call you?" placeholderTextColor={t.faint} autoCorrect={false} maxLength={24} onSubmitEditing={join} style={[s.input, { color: t.ink, backgroundColor: t.background, borderColor: t.line }]}/></View>
    <View style={{ gap: 8 }}><Text style={[s.fieldLabel, { color: t.secondary }]}>Choose your team</Text><View style={{ flexDirection: 'row', gap: 10 }}>
      {(['red', 'blue'] as const).map(value => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={`Join ${value} team`} accessibilityState={{ checked: team === value }} onPress={() => chooseTeam(value)} style={[s.choice, { borderColor: team === value ? value === 'red' ? t.red : t.blue : t.line, backgroundColor: team === value ? value === 'red' ? t.redWash : t.blueWash : 'transparent' }]}><Icon name="shield" size={17} color={value === 'red' ? t.red : t.blue}/><Text style={{ fontFamily: fonts.sans, color: value === 'red' ? t.red : t.blue, fontSize: 14, fontWeight: '600' }}>{value === 'red' ? 'Red team' : 'Blue team'}</Text></Pressable>)}
    </View></View>
    <View style={{ gap: 8 }}><Text style={[s.fieldLabel, { color: t.secondary }]}>Choose your role</Text>
      {(['operative', 'spymaster'] as const).map(value => {
        const taken = value === 'spymaster' && players.some(p => p.team === team && p.role === 'spymaster');
        return <Pressable key={value} accessibilityRole="radio" accessibilityLabel={`Join as ${value}`} accessibilityState={{ checked: role === value, disabled: taken }} disabled={taken} onPress={() => { setRole(value); setError(''); }} style={[s.roleChoice, { borderColor: role === value ? color : t.line, backgroundColor: role === value ? (team === 'red' ? t.redWash : t.blueWash) : 'transparent', opacity: taken ? 0.45 : 1 }]}><Icon name={value === 'spymaster' ? 'key' : 'eye'} size={19} color={color}/><View style={{ flex: 1, gap: 4 }}><Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 14, fontWeight: '600' }}>{value === 'spymaster' ? 'Spymaster' : 'Operative'}</Text><Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12, lineHeight: 18 }}>{taken ? 'Already assigned on this team' : value === 'spymaster' ? 'See the key. Give the clues.' : 'Read the clues. Make contact.'}</Text></View><View style={{ width: 14, height: 14, borderRadius: 8, borderWidth: 1, borderColor: role === value ? color : t.faint, backgroundColor: role === value ? color : 'transparent' }}/></Pressable>;
      })}
    </View>
    {!!error && <Text accessibilityRole="alert" style={{ color: t.red, fontFamily: fonts.sans, fontSize: 13, lineHeight: 20 }}>{error}</Text>}
    <Pressable testID="join-team" accessibilityRole="button" onPress={join} style={[s.primary, { backgroundColor: color }]}><Icon name="plus" size={18} color={t.background}/><Text style={{ color: t.background, fontFamily: fonts.sans, fontWeight: '600', fontSize: 14 }}>Join {team === 'red' ? 'Red' : 'Blue'} team</Text></Pressable>
    {players.length === 0 && <Pressable accessibilityRole="button" onPress={() => { onChange(SAMPLE_PLAYERS.map(p => ({ ...p }))); setError(''); }} style={{ padding: 8, alignItems: 'center' }}><Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12, textDecorationLine: 'underline' }}>Try sample teams</Text></Pressable>}
  </View>;

  const teams = <View style={{ flexDirection: compact ? 'column' : 'row', flex: 1, gap: 20, width: '100%' }}>
    {(['red', 'blue'] as const).map(value => {
      const state = teamReadiness(players, value);
      const accent = value === 'red' ? t.red : t.blue;
      const title = value === 'red' ? 'Red' : 'Blue';
      return <View key={value} testID={`team-${value}`} style={[s.teamCard, { flex: compact ? undefined : 1, backgroundColor: t.surface, borderColor: t.line }]}>
        <View style={{ padding: 22, backgroundColor: value === 'red' ? t.redWash : t.blueWash, borderBottomWidth: 1, borderColor: t.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><View style={{ gap: 10 }}><Icon name="shield" size={25} color={accent}/><Text style={{ color: accent, fontFamily: fonts.serif, fontSize: 32 }}>{title} team</Text><Text style={[s.eyebrow, { color: accent }]}>{state.members.length} AT THE TABLE</Text></View><Text style={{ color: accent, fontFamily: fonts.serif, fontSize: 56, opacity: 0.45 }}>{String(state.members.length).padStart(2, '0')}</Text></View>
        <View style={{ padding: 18, minHeight: 177, gap: 16 }}>
          {state.members.length === 0 && <View style={{ padding: 14, gap: 8 }}><Text style={{ color: t.ink, fontFamily: fonts.serif, fontSize: 22 }}>A team in the making.</Text><Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 13, lineHeight: 21 }}>Join this side as a spymaster or an operative.</Text></View>}
          {state.members.map(player => <View key={player.id} style={{ gap: 8, borderBottomWidth: 1, borderColor: t.line, paddingBottom: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><View style={{ width: 31, height: 31, borderRadius: 16, backgroundColor: value === 'red' ? t.redWash : t.blueWash, alignItems: 'center', justifyContent: 'center' }}><Icon name={player.role === 'spymaster' ? 'key' : 'eye'} size={15} color={accent}/></View><View style={{ flex: 1, gap: 4 }}><Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 15, fontWeight: '600' }}>{player.name}</Text><Text style={[s.eyebrow, { color: accent, fontSize: 9, letterSpacing: 1 }]}>{player.role.toUpperCase()}</Text></View><Pressable accessibilityRole="button" accessibilityLabel={`Remove ${player.name}`} onPress={() => { onChange(players.filter(p => p.id !== player.id)); setError(''); }} style={s.iconButton}><Icon name="close" size={16} color={t.faint}/></Pressable></View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 13, paddingLeft: 41 }}><Pressable accessibilityRole="button" accessibilityLabel={`Make ${player.name} ${player.role === 'spymaster' ? 'operative' : 'spymaster'}`} onPress={() => update({ ...player, role: player.role === 'spymaster' ? 'operative' : 'spymaster' })}><Text style={{ color: t.secondary, fontSize: 11, fontFamily: fonts.sans, textDecorationLine: 'underline' }}>Change role</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel={`Move ${player.name} to ${value === 'red' ? 'blue' : 'red'} team`} onPress={() => update({ ...player, team: value === 'red' ? 'blue' : 'red' })}><Text style={{ color: t.secondary, fontSize: 11, fontFamily: fonts.sans, textDecorationLine: 'underline' }}>Switch team</Text></Pressable></View>
          </View>)}
        </View>
        <View style={{ borderTopWidth: 1, borderColor: t.line, padding: 18, gap: 9 }}>
          {[{ label: 'One spymaster', done: state.spymasters.length === 1 }, { label: 'At least one operative', done: state.operatives.length > 0 }].map(item => <View key={item.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}><Icon name={item.done ? 'check' : 'clock'} size={14} color={item.done ? accent : t.faint}/><Text style={{ color: item.done ? t.ink : t.faint, fontFamily: fonts.sans, fontSize: 12 }}>{item.label}</Text></View>)}
        </View>
      </View>;
    })}
  </View>;

  return <ScrollView testID="team-lobby" style={{ backgroundColor: t.background }} contentContainerStyle={{ paddingHorizontal: compact ? 16 : 42, paddingTop: compact ? 20 : 30, paddingBottom: 28 }}>
    <View style={{ width: '100%', maxWidth: 1400, alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 24, borderBottomWidth: 1, borderColor: t.line }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}><BrandMark size={40} color={t.red}/><View><Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: compact ? 20 : 24, fontWeight: '800', letterSpacing: 1.5 }}>CODENAMES</Text><Text style={[s.eyebrow, { color: t.secondary, fontSize: 8, marginTop: 5 }]}>THE FIELD OFFICE</Text></View></View><Pressable accessibilityRole="button" accessibilityLabel={dark ? 'Switch to light theme' : 'Switch to dark theme'} onPress={onToggleTheme} style={s.iconButton}><Icon name={dark ? 'sun' : 'moon'} color={t.secondary}/></Pressable></View>
      <View style={{ paddingVertical: compact ? 27 : 36, gap: 12 }}><Text style={[s.eyebrow, { color: t.red }]}>BEFORE WE GO UNDERCOVER</Text><Text accessibilityRole="header" style={{ color: t.ink, fontFamily: fonts.serif, fontSize: compact ? 38 : 52, lineHeight: compact ? 44 : 60, letterSpacing: -1.5 }}>Every mission starts{compact ? '\n' : ' '}with the right people.</Text><Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 14, lineHeight: 23 }}>Choose a side. Assign a spymaster. Gather your operatives.</Text></View>
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: 25, alignItems: 'flex-start' }}>{!wide && <View style={{ width: '100%' }}>{joinForm}</View>}{teams}{wide && <View style={{ width: 330 }}>{joinForm}</View>}</View>
      <View style={{ marginTop: 28, borderTopWidth: 1, borderColor: t.line, paddingTop: 24, gap: 20, flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center', justifyContent: 'space-between' }}>
        <View style={{ flex: 1, gap: 7 }}><Text testID="lobby-readiness" accessibilityLiveRegion="polite" style={{ color: ready ? t.ink : t.secondary, fontFamily: fonts.serif, fontSize: 24 }}>{ready ? 'Both teams are ready.' : 'A few seats to fill.'}</Text><Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12, lineHeight: 20 }}>{ready ? 'Your first spymaster will give the opening clue.' : 'Each team needs one spymaster and at least one operative.'}</Text></View>
        <Pressable testID="start-game" accessibilityRole="button" accessibilityLabel="Start mission" accessibilityState={{ disabled: !ready }} disabled={!ready} onPress={onStart} style={[s.primary, { minWidth: 210, backgroundColor: t.ink, opacity: ready ? 1 : 0.35 }]}><Icon name="flag" size={18} color={t.background}/><Text style={{ color: t.background, fontFamily: fonts.sans, fontWeight: '600', fontSize: 14 }}>Start mission</Text></Pressable>
      </View>
      <Text style={{ color: t.faint, fontFamily: fonts.sans, fontSize: 12, lineHeight: 21, marginTop: 24 }}>Local pass & play · Add everyone on this device. Each browser has its own table.</Text>
    </View>
  </ScrollView>;
}
const s = StyleSheet.create({
  eyebrow: { fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1.8, lineHeight: 15 },
  form: { borderWidth: 1, borderRadius: 5, padding: 23, gap: 20 },
  formTitle: { fontFamily: fonts.serif, fontSize: 29, letterSpacing: -0.5 },
  fieldLabel: { fontFamily: fonts.sans, fontSize: 13 },
  input: { borderWidth: 1, borderRadius: 4, minHeight: 48, fontFamily: fonts.sans, fontSize: 14, paddingHorizontal: 12 },
  choice: { flex: 1, minHeight: 46, borderWidth: 1, borderRadius: 4, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center' },
  roleChoice: { minHeight: 68, padding: 12, borderWidth: 1, borderRadius: 4, flexDirection: 'row', alignItems: 'center', gap: 12 },
  primary: { minHeight: 48, paddingHorizontal: 20, borderRadius: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  teamCard: { borderWidth: 1, borderRadius: 5, overflow: 'hidden', minWidth: 0 },
  iconButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
