import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  AccessibilityInfo, Appearance, Modal, Platform, Pressable, SafeAreaView,
  ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
  type StyleProp, type ViewStyle,
} from 'react-native';
import { LocalGameSession } from '../../packages/multiplayer/session';
import { validateSelection, type GameAction, type GameView, type Role, type Team } from '../../packages/games/codenames/engine/game';
import { canStart, parseRoster, type Player } from '../../packages/platform/lobby';
import { AgentCard } from './src/components/AgentCard';
import { TeamLobby } from './src/components/TeamLobby';
import { AgentArt, BrandMark, Icon, type IconName } from './src/components/Marks';
import { fonts, palette, type Theme } from './src/theme/tokens';

type Overlay = 'help' | 'privacy' | 'new' | 'log' | 'result' | 'teams' | null;
const teamName = (team: Team) => team === 'red' ? 'Red' : 'Blue';

function initialDark() {
  if (Platform.OS === 'web') {
    try { const saved = localStorage.getItem('field-office-theme'); if (saved) return saved === 'dark'; } catch { /* Storage can be disabled. */ }
  }
  return Appearance.getColorScheme() === 'dark';
}

function savedRoster(): Player[] {
  if (Platform.OS === 'web') {
    try { return parseRoster(JSON.parse(localStorage.getItem('field-office-roster') || '[]')); } catch { /* Start with an empty local table. */ }
  }
  return [];
}

function Button({ children, onPress, theme: t, icon, secondary = false, disabled = false, style, label }: {
  children: React.ReactNode; onPress: () => void; theme: Theme; icon?: IconName; secondary?: boolean;
  disabled?: boolean; style?: StyleProp<ViewStyle>; label?: string;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.button, {
      backgroundColor: secondary ? 'transparent' : t.ink, borderColor: secondary ? t.line : t.ink,
      opacity: disabled ? 0.4 : pressed ? 0.75 : 1, transform: [{ translateY: pressed ? 1 : 0 }],
    }, style]}>
    {icon && <Icon name={icon} size={17} color={secondary ? t.ink : t.background}/>}
    <Text style={[styles.buttonText, { color: secondary ? t.ink : t.background }]}>{children}</Text>
  </Pressable>;
}

function SmallLabel({ children, color, style }: { children: React.ReactNode; color: string; style?: object }) {
  return <Text style={[styles.label, { color }, style]}>{children}</Text>;
}

function TeamScore({ team, view, theme: t, compact }: { team: Team; view: GameView; theme: Theme; compact: boolean }) {
  const active = view.activeTeam === team && view.phase !== 'finished';
  const color = team === 'red' ? t.red : t.blue;
  const total = view.startingTeam === team ? 9 : 8;
  return <View style={[styles.teamScore, { borderColor: active ? color + '75' : t.line,
    backgroundColor: active ? (team === 'red' ? t.redWash : t.blueWash) : 'transparent', paddingHorizontal: compact ? 13 : 20 }]}>
    <View style={{ flex: 1, gap: 9 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: compact ? 5 : 7 }}><Icon name="shield" color={color} size={compact ? 12 : 16}/><Text numberOfLines={1} adjustsFontSizeToFit style={[styles.teamName, { color, fontSize: compact ? 10 : 12, letterSpacing: compact ? 0.8 : 1.5, flexShrink: 1 }]}>{teamName(team).toUpperCase()} TEAM</Text></View>
      <View style={{ flexDirection: 'row', gap: compact ? 4 : 5 }}>
        {Array.from({ length: total }, (_, i) => <View key={i} style={{ width: compact ? 5 : 7, height: compact ? 5 : 7, borderRadius: 1,
          backgroundColor: i < view.remaining[team] ? color : 'transparent', borderWidth: 1, borderColor: color, opacity: i < view.remaining[team] ? 0.8 : 0.25 }}/>) }
      </View>
      {view.guessBank[team] > 0 && <Text style={{ color, fontSize: 10, fontFamily: fonts.mono }}>{view.guessBank[team]} guesses banked</Text>}
    </View>
    <View style={{ alignItems: 'flex-end' }}><Text style={{ color, fontFamily: fonts.serif, fontSize: compact ? 34 : 42, lineHeight: compact ? 37 : 46 }}>{String(view.remaining[team]).padStart(2, '0')}</Text><Text style={{ color: t.secondary, fontSize: 10, fontFamily: fonts.mono }}>remaining</Text></View>
  </View>;
}

export default function App() {
  const { width } = useWindowDimensions();
  const narrow = width < 760;
  const tiny = width < 420;
  const stacked = width < 1080;
  const [dark, setDark] = useState(initialDark);
  const t = dark ? palette.dark : palette.light;
  const [session] = useState(() => new LocalGameSession());
  const [stage, setStage] = useState<'lobby' | 'game'>('lobby');
  const [players, setPlayers] = useState<Player[]>(savedRoster);
  const [role, setRole] = useState<Role>('operative');
  const snapshot = useCallback(() => session.getView(role), [session, role]);
  const view = useSyncExternalStore(session.subscribe, snapshot, snapshot);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [clueWord, setClueWord] = useState('');
  const [clueCount, setClueCount] = useState(2);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('Pass the device to your first spymaster.');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [dealing, setDealing] = useState(false);
  const [boardWidth, setBoardWidth] = useState(0);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const busyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dealTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const revealRun = useRef(0);
  const selectedCards = selectedIds.map(id => view.cards.find(card => card.id === id)!).filter(Boolean);
  const activeSpy = players.find(p => p.team === view.activeTeam && p.role === 'spymaster')?.name || 'your spymaster';
  const color = view.activeTeam === 'red' ? t.red : t.blue;
  const wash = view.activeTeam === 'red' ? t.redWash : t.blueWash;
  const cardHeight = narrow ? (tiny ? 66 : 78) : width < 1250 ? 100 : 112;

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReducedMotion);
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    return () => listener.remove();
  }, []);
  useEffect(() => {
    if (Platform.OS === 'web') {
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      try { localStorage.setItem('field-office-theme', dark ? 'dark' : 'light'); } catch { /* Memory-only preference. */ }
    }
  }, [dark]);
  useEffect(() => {
    if (Platform.OS === 'web') {
      try { localStorage.setItem('field-office-roster', JSON.stringify(players)); } catch { /* Memory-only roster. */ }
    }
  }, [players]);
  useEffect(() => {
    setSelectedIds([]); setError(''); setClueWord('');
    setClueCount(Math.min(2, view.remaining[view.activeTeam]));
  }, [view.turn, view.phase === 'finished', view.id]);
  useEffect(() => { if (view.phase === 'finished' && !revealing && stage === 'game') setOverlay('result'); }, [view.phase, revealing, stage]);
  useEffect(() => () => { revealRun.current++; clearTimeout(busyTimer.current); clearTimeout(dealTimer.current); }, []);

  const dispatch = (action: GameAction) => {
    try { session.dispatch(action, role); setError(''); return true; }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Please try again.'); return false; }
  };
  const switchRole = (next: Role) => {
    if (next === role || revealing) return;
    setSelectedIds([]); setError('');
    if (next === 'spymaster') setOverlay('privacy');
    else { setRole('operative'); setStatus('Identities concealed. The table is ready for your operatives.'); }
  };
  const reveal = () => {
    if (revealing) return;
    try { validateSelection(view, selectedIds, role); } catch (caught) { setError((caught as Error).message); return; }
    const queue = [...selectedIds];
    const turn = view.turn;
    const run = ++revealRun.current;
    setRevealing(true); setError('');
    const step = (index: number) => {
      if (run !== revealRun.current) return;
      const before = session.getView('operative');
      if (before.phase !== 'guess' || before.turn !== turn) { setSelectedIds([]); setRevealing(false); return; }
      if (!dispatch({ type: 'guess', cardId: queue[index] })) { setSelectedIds([]); setRevealing(false); return; }
      const next = session.getView('operative');
      const card = next.cards.find(candidate => candidate.id === queue[index])!;
      const continuing = next.phase === 'guess' && next.turn === turn;
      setSelectedIds(ids => ids.filter(id => id !== card.id));
      setStatus(`${card.word}: ${card.identity === 'neutral' ? 'a bystander' : card.identity === 'assassin' ? 'the assassin' : `${card.identity} agent`}.${next.phase === 'clue' ? ` Turn over. ${next.guessBank[before.activeTeam]} unused guesses banked for ${teamName(before.activeTeam)}.` : next.phase === 'finished' ? ` ${teamName(next.winner!)} team wins.` : ` ${next.guessesRemaining} guesses left.`}${!continuing && index < queue.length - 1 ? ' The remaining selected contacts stay concealed.' : ''}`);
      busyTimer.current = setTimeout(() => {
        if (run !== revealRun.current) return;
        if (continuing && index + 1 < queue.length) step(index + 1);
        else { setSelectedIds([]); setRevealing(false); }
      }, reducedMotion ? 0 : 700);
    };
    step(0);
  };
  const selectCard = (id: string) => {
    if (revealing) return;
    setError('');
    if (selectedIds.includes(id)) { setSelectedIds(ids => ids.filter(value => value !== id)); setStatus(`${selectedIds.length - 1} contacts selected. Choose in reveal order.`); return; }
    if (selectedIds.length >= view.guessesRemaining) {
      setError(`You can select up to ${view.guessesRemaining} contacts. Deselect one to choose another.`);
      setStatus(`Selection limit reached: ${view.guessesRemaining} guesses available.`); return;
    }
    setSelectedIds(ids => [...ids, id]);
    setStatus(`${selectedIds.length + 1} contacts selected. Choose in reveal order.`);
  };
  const clearSelection = () => { setSelectedIds([]); setError(''); setStatus('Selection cleared. Your guesses are still available.'); };
  const sendClue = () => {
    if (dispatch({ type: 'clue', word: clueWord, count: clueCount })) {
      setRole('operative'); setStatus('Clue delivered. Pass the device to your operatives.');
      if (narrow) scrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  };
  const rematch = () => {
    setOverlay(null); setSelectedIds([]); setRole('operative'); setError('');
    revealRun.current++; setRevealing(false); clearTimeout(busyTimer.current);
    setDealing(!reducedMotion); session.rematch();
    setStatus('A fresh mission. Pass the device to the spymaster.');
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    dealTimer.current = setTimeout(() => setDealing(false), reducedMotion ? 0 : 1180);
  };
  const startGame = () => {
    if (!canStart(players)) return;
    revealRun.current++; clearTimeout(busyTimer.current); clearTimeout(dealTimer.current);
    session.start(); setSelectedIds([]); setRole('operative'); setOverlay(null); setStage('game'); setRevealing(false);
    setStatus('Teams assembled. Pass the device to the Red spymaster for the opening clue.');
  };
  const returnToSetup = () => {
    revealRun.current++; clearTimeout(busyTimer.current); clearTimeout(dealTimer.current);
    setSelectedIds([]); setRevealing(false); setOverlay(null); setRole('operative'); setStage('lobby');
  };

  const legend = <View style={[styles.legend, { borderColor: t.line }]}>
    {([{ label: 'Red agent', color: t.red }, { label: 'Blue agent', color: t.blue }, { label: 'Bystander', color: t.neutral }, { label: 'Assassin', color: dark ? '#b9c1b4' : t.assassin }]).map(item =>
      <View key={item.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={{ width: 7, height: 7, borderRadius: 1, backgroundColor: item.color }}/><Text style={{ fontFamily: fonts.sans, fontSize: narrow ? 10 : 12, color: t.secondary }}>{item.label}</Text></View>)}
    {!narrow && <Text style={{ marginLeft: 'auto', color: t.faint, fontFamily: fonts.mono, fontSize: 11 }}>Every word is a possibility.</Text>}
  </View>;

  const actionPanel = <View testID="action-panel" style={[styles.intelPanel, { backgroundColor: t.surface, borderColor: t.line }]}>
    <View style={[styles.panelHeader, { borderBottomColor: t.line }]}><Icon name="radio" color={color} size={17}/><SmallLabel color={t.secondary}>{view.phase === 'finished' ? 'MISSION REPORT' : view.phase === 'clue' ? 'AWAITING TRANSMISSION' : 'INCOMING INTELLIGENCE'}</SmallLabel><View style={{ marginLeft: 'auto', width: 5, height: 5, backgroundColor: color, borderRadius: 3 }}/></View>
    <View style={{ padding: 23, gap: 20 }}>
      {view.phase === 'finished' ? <>
        <View style={{ alignItems: 'center', paddingVertical: 8, gap: 12 }}><AgentArt size={100} color={view.winner === 'red' ? t.red : t.blue}/><Text style={[styles.panelTitle, { color: t.ink }]}>{teamName(view.winner!)} team wins.</Text><Text style={[styles.body, { color: t.secondary, textAlign: 'center' }]}>{view.finishReason === 'assassin' ? 'One contact too far. The assassin ended the mission.' : 'All agents accounted for. That’s a well-connected team.'}</Text></View>
        <Button theme={t} onPress={rematch} icon="refresh">Play again</Button>
        <Button theme={t} onPress={() => setOverlay('result')} secondary>Mission debrief</Button>
      </> : view.phase === 'clue' ? <>
        <View><SmallLabel color={color}>{teamName(view.activeTeam).toUpperCase()} TEAM’S TURN</SmallLabel><Text style={[styles.panelTitle, { color: t.ink, marginTop: 10 }]}>Make a connection.</Text><Text style={[styles.body, { color: t.secondary, marginTop: 8 }]}>{role === 'spymaster' ? 'One word. One number. Bring your agents home.' : `Pass the device to ${activeSpy} for the next clue.`}</Text></View>
        <View style={{ backgroundColor: wash, borderRadius: 4, padding: 12, gap: 5 }}><Text style={{ color, fontFamily: fonts.sans, fontSize: 13, fontWeight: '600' }}>{view.guessBank[view.activeTeam]} banked guesses</Text><Text style={[styles.finePrint, { color: t.secondary }]}>Unused guesses from your previous turns will be added to this clue.</Text></View>
        {role === 'spymaster' ? <>
          <View style={{ gap: 8 }}><SmallLabel color={t.secondary}>YOUR ONE-WORD CLUE</SmallLabel><TextInput testID="clue-input" value={clueWord} onChangeText={value => { setClueWord(value); setError(''); }} placeholder="Find the connection…" placeholderTextColor={t.faint} autoCapitalize="characters" autoCorrect={false} maxLength={25} accessibilityLabel="One-word clue" onSubmitEditing={sendClue} style={[styles.input, { color: t.ink, backgroundColor: t.background, borderColor: error ? t.red : t.line }]}/></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><SmallLabel color={t.secondary}>AGENTS TO FIND</SmallLabel><View style={[styles.stepper, { borderColor: t.line }]}>
            <Pressable accessibilityRole="button" accessibilityLabel="Fewer agents" disabled={clueCount <= 1} onPress={() => setClueCount(n => Math.max(1, n - 1))} style={styles.stepButton}><Icon name="minus" size={15} color={clueCount <= 1 ? t.faint : t.ink}/></Pressable><Text style={{ color: t.ink, fontSize: 20, fontFamily: fonts.serif, minWidth: 22, textAlign: 'center' }}>{clueCount}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="More agents" disabled={clueCount >= view.remaining[view.activeTeam]} onPress={() => setClueCount(n => Math.min(view.remaining[view.activeTeam], n + 1))} style={styles.stepButton}><Icon name="plus" size={15} color={clueCount >= view.remaining[view.activeTeam] ? t.faint : t.ink}/></Pressable></View></View>
          {!!error && <Text accessibilityRole="alert" style={[styles.body, { color: t.red }]}>{error}</Text>}
          <Text testID="clue-budget-preview" style={{ color, fontFamily: fonts.sans, fontSize: 13 }}>{clueCount} new + {view.guessBank[view.activeTeam]} banked = {clueCount + view.guessBank[view.activeTeam]} guesses</Text>
          <Button theme={t} onPress={sendClue} icon="radio" disabled={!clueWord.trim()}>Send clue</Button>
          <Text style={[styles.finePrint, { color: t.secondary }]}>Avoid words on the table. Both teams agree on whether a clue is related to a word.</Text>
        </> : <Button theme={t} onPress={() => switchRole('spymaster')} icon="key">I’m the spymaster</Button>}
      </> : <>
        <View style={{ gap: 8 }}><SmallLabel color={t.secondary}>YOUR SPYMASTER’S CLUE</SmallLabel>
          <View testID="clue-ticket" style={[styles.clueTicket, { borderColor: color + '60', backgroundColor: wash }]}>
            <Text selectable style={{ fontFamily: fonts.serif, fontSize: 34, letterSpacing: 1, color, flex: 1, minWidth: 0 }} adjustsFontSizeToFit numberOfLines={1}>{view.clue?.word}</Text><View style={{ width: 1, height: 35, backgroundColor: color, opacity: 0.25 }}/><View style={{ width: 37, alignItems: 'center' }}><Text style={{ color, fontFamily: fonts.serif, fontSize: 38 }}>{view.clue?.count}</Text></View>
          </View>
        </View>
        <View style={{ gap: 5 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ color: t.secondary, fontSize: 13, fontFamily: fonts.sans }}>Guesses available</Text><Text testID="guesses-remaining" style={{ color, fontFamily: fonts.serif, fontSize: 25 }}>{view.guessesRemaining}<Text style={{ color: t.faint, fontSize: 16 }}> / {view.guessAllowance}</Text></Text></View><Text style={[styles.finePrint, { color: t.secondary }]}>{view.clue!.count} from this clue + {view.clue!.carriedGuesses} carried over</Text></View>
        <View style={{ height: 1, backgroundColor: t.line }}/>
        {role === 'spymaster' ? <>
          <Text style={[styles.panelTitle, { color: t.ink }]}>Your work here is done.</Text><Text style={[styles.body, { color: t.secondary }]}>Keep a poker face. Hide the key before passing the device to your operatives.</Text>
          <Button theme={t} onPress={() => switchRole('operative')} icon="eye">Hide key & pass device</Button>
        </> : <>
          <View><Text style={[styles.panelTitle, { color: t.ink, fontSize: selectedCards.length ? 24 : 26 }]}>{selectedCards.length ? `${selectedCards.length} contact${selectedCards.length === 1 ? '' : 's'} selected.` : 'Trust your instincts.'}</Text><Text style={[styles.body, { color: t.secondary, marginTop: 8 }]}>{selectedCards.length ? 'Contacts reveal in the order you chose them. A wrong contact ends the turn.' : `Select up to ${view.guessesRemaining} words that connect to your clue.`}</Text></View>
          {selectedCards.length > 0 && <View testID="selection-queue" style={{ gap: 8 }}>{selectedCards.map((card, i) => <View key={card.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}><Text style={{ color, fontFamily: fonts.mono, fontSize: 12 }}>{String(i + 1).padStart(2, '0')}</Text><Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 13, flex: 1 }}>{card.word}</Text><Pressable accessibilityRole="button" accessibilityLabel={`Deselect ${card.word}`} disabled={revealing} onPress={() => { setSelectedIds(ids => ids.filter(id => id !== card.id)); setError(""); }} style={{ padding: 5 }}><Icon name="close" color={t.faint} size={14}/></Pressable></View>)}</View>}
          <Button theme={t} onPress={reveal} disabled={selectedCards.length === 0 || revealing || dealing} icon={selectedCards.length ? 'check' : undefined}>{revealing ? 'Revealing contacts…' : selectedCards.length ? `Reveal ${selectedCards.length} contact${selectedCards.length === 1 ? '' : 's'}` : 'Select words on the table'}</Button>
          {selectedCards.length > 0 && <Pressable accessibilityRole="button" disabled={revealing} onPress={clearSelection} style={{ alignSelf: 'center', padding: 3 }}><Text style={{ color: t.secondary, fontSize: 12, textDecorationLine: 'underline' }}>Clear selection</Text></Pressable>}
          <Button theme={t} onPress={() => { const banked = view.guessesRemaining; if (dispatch({ type: 'end-turn' })) setStatus(`${banked} unused guesses banked for ${teamName(view.activeTeam)}. ${teamName(session.getView('operative').activeTeam)} team, prepare your clue.`); }} secondary disabled={revealing} icon="flag">Bank guesses & end turn</Button>
          {!!error && <Text accessibilityRole="alert" style={[styles.body, { color: t.red }]}>{error}</Text>}
          <Text style={[styles.finePrint, { color: t.faint, textAlign: 'center' }]}>Unused guesses stay with your team for its next turn. No extra +1 guess.</Text>
        </>}
      </>}
    </View>
    <View style={[styles.panelFoot, { borderTopColor: t.line }]}><Icon name="shield" size={13} color={t.faint}/><Text style={{ color: t.faint, fontSize: 10, fontFamily: fonts.mono, letterSpacing: 1 }}>DISCRETION IS PART OF THE GAME</Text></View>
  </View>;

  if (stage === 'lobby') return <SafeAreaView style={{ flex: 1, backgroundColor: t.background }}><TeamLobby players={players} onChange={setPlayers} onStart={startGame} theme={t} dark={dark} onToggleTheme={() => setDark(value => !value)}/></SafeAreaView>;

  return <SafeAreaView style={{ flex: 1, backgroundColor: t.background }}>
    <ScrollView ref={scrollRef} testID="game-screen" contentContainerStyle={{ flexGrow: 1 }} style={{ backgroundColor: t.background }}>
      <View style={{ width: '100%', maxWidth: 1512, alignSelf: 'center', paddingHorizontal: narrow ? 16 : width < 1250 ? 32 : 56, paddingTop: narrow ? 19 : 28, paddingBottom: 18 }}>
        <View style={[styles.header, { borderBottomColor: t.line, paddingBottom: narrow ? 18 : 25 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: narrow ? 10 : 13 }}><BrandMark size={narrow ? 36 : 45} color={t.red}/><View><Text accessibilityRole="header" style={[styles.wordmark, { color: t.ink, fontSize: narrow ? 20 : 24 }]}>CODENAMES</Text><Text style={{ color: t.secondary, fontFamily: fonts.mono, fontSize: narrow ? 8 : 9, letterSpacing: narrow ? 2.5 : 3.2, marginTop: 3 }}>THE FIELD OFFICE</Text></View></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: narrow ? 5 : 13 }}>
            {!narrow && <Pressable accessibilityRole="button" accessibilityLabel="View teams" onPress={() => setOverlay('teams')} style={[styles.localPill, { borderColor: t.line }]}><Icon name="shield" color={t.secondary} size={13}/><Text style={{ color: t.secondary, fontSize: 12, fontFamily: fonts.sans }}>{players.length} at the table</Text></Pressable>}
            <Pressable testID="help-button" accessibilityRole="button" accessibilityLabel="How to play and settings" onPress={() => setOverlay('help')} style={styles.iconButton}><Icon name="help" color={t.secondary} size={20}/></Pressable>
            <Pressable testID="theme-toggle" accessibilityRole="button" accessibilityLabel={dark ? 'Switch to light theme' : 'Switch to dark theme'} onPress={() => setDark(value => !value)} style={styles.iconButton}><Icon name={dark ? 'sun' : 'moon'} color={t.secondary} size={20}/></Pressable>
            {!narrow && <View style={{ width: 1, height: 22, backgroundColor: t.line, marginHorizontal: 5 }}/>}
            <Pressable testID="new-game" accessibilityRole="button" accessibilityLabel="Start new game" onPress={() => setOverlay('new')} style={[styles.newGame, { borderColor: t.line, paddingHorizontal: narrow ? 11 : 16 }]}><Icon name="refresh" color={t.ink} size={16}/>{!narrow && <Text style={{ color: t.ink, fontSize: 12, fontWeight: '600', fontFamily: fonts.sans }}>New game</Text>}</Pressable>
          </View>
        </View>

        <View style={{ paddingTop: narrow ? 24 : 32, paddingBottom: narrow ? 22 : 29, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <View style={{ gap: 9, flex: 1 }}><SmallLabel color={t.red}>A GAME OF WORDS & WELL-KEPT SECRETS</SmallLabel><Text accessibilityRole="header" style={{ color: t.ink, fontFamily: fonts.serif, fontSize: narrow ? 36 : 51, lineHeight: narrow ? 43 : 61, letterSpacing: -1.6 }}>Read between the words.</Text></View>
          {!narrow && <View style={{ alignItems: 'flex-end', gap: 7, paddingBottom: 5 }}><View style={[styles.classifiedStamp, { borderColor: t.red + '75' }]}><Text style={{ fontFamily: fonts.mono, fontSize: 10, letterSpacing: 3, color: t.red }}>CLASSIFIED</Text></View><Text style={{ color: t.faint, fontSize: 10, fontFamily: fonts.mono, letterSpacing: 1 }}>CLASSIC / 25 CONTACTS</Text></View>}
        </View>

        <View style={{ flexDirection: stacked ? 'column' : 'row', gap: narrow ? 22 : 28, alignItems: 'flex-start' }}>
          <View style={{ flex: stacked ? undefined : 1, width: stacked ? '100%' : undefined, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', gap: narrow ? 10 : 16, marginBottom: narrow ? 20 : 27 }}><TeamScore team="red" view={view} theme={t} compact={narrow}/><TeamScore team="blue" view={view} theme={t} compact={narrow}/></View>

            {narrow && view.phase !== 'finished' && <View testID="mobile-clue" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: wash, borderColor: color + '40', borderWidth: 1, borderRadius: 4, paddingHorizontal: 13, paddingVertical: 11, marginBottom: 17, gap: 10 }}>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', flex: 1 }}><Icon name="radio" size={16} color={color}/><Text numberOfLines={1} adjustsFontSizeToFit style={{ color, fontFamily: view.clue ? fonts.serif : fonts.sans, fontSize: view.clue ? 21 : 12, flexShrink: 1 }}>{view.clue ? `${view.clue.word} · ${view.clue.count}` : `${teamName(view.activeTeam)} team: prepare a clue`}</Text></View>
              {view.clue ? <Text style={{ color, fontFamily: fonts.mono, fontSize: 10 }}>{view.guessesRemaining} guesses</Text> : role === 'operative' && <Pressable accessibilityRole="button" accessibilityLabel="Open spymaster handoff" onPress={() => switchRole('spymaster')} style={{ padding: 4 }}><Text style={{ fontFamily: fonts.sans, color, fontSize: 12, fontWeight: '600' }}>Show key</Text></Pressable>}
            </View>}

            <View style={[styles.boardToolbar, { borderBottomColor: t.line, marginBottom: narrow ? 17 : 20 }]}>
              <View style={[styles.roleTabs, { backgroundColor: t.subtle, padding: 3 }]}>
                {(['operative', 'spymaster'] as const).map(tab => <Pressable key={tab} testID={`role-${tab}`} accessibilityRole="tab" accessibilityState={{ selected: role === tab }} accessibilityLabel={`${tab} view`} onPress={() => switchRole(tab)} style={{ flexDirection: 'row', gap: 7, alignItems: 'center', paddingVertical: 9, paddingHorizontal: narrow ? 11 : 15, borderRadius: 3, backgroundColor: role === tab ? t.surface : 'transparent', boxShadow: role === tab ? `0 1px 3px ${t.shadow}12` : 'none' }}><Icon name={tab === 'operative' ? 'eye' : 'key'} size={14} color={role === tab ? t.ink : t.secondary}/><Text style={{ color: role === tab ? t.ink : t.secondary, fontFamily: fonts.sans, fontWeight: role === tab ? '600' : '400', fontSize: 12 }}>{tab === 'operative' ? 'Operative' : 'Spymaster'}</Text></Pressable>)}
              </View>
              <View style={{ alignItems: 'flex-end', gap: 5 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: view.phase === 'finished' ? t.faint : color }}/><Text style={{ color: view.phase === 'finished' ? t.secondary : color, fontSize: narrow ? 11 : 12, fontWeight: '600', fontFamily: fonts.sans }}>{view.phase === 'finished' ? 'Mission complete' : `${teamName(view.activeTeam)} team’s turn`}</Text></View>{!narrow && <Text style={{ fontSize: 10, fontFamily: fonts.mono, color: t.faint }}>TURN {String(view.turn).padStart(2, '0')}</Text>}</View>
            </View>

            {role === 'operative' && view.phase === 'guess' && <View testID="selection-count" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 15, gap: 10 }}><Text style={{ fontFamily: fonts.sans, color: t.secondary, fontSize: 12 }}>{selectedIds.length} / {view.guessesRemaining} selected · Choose in reveal order</Text>{selectedIds.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Clear all selected tiles" disabled={revealing} onPress={clearSelection}><Text style={{ color, fontFamily: fonts.sans, fontSize: 12, textDecorationLine: 'underline' }}>Clear</Text></Pressable>}</View>}
            {role === 'spymaster' && <View testID="spymaster-banner" style={{ backgroundColor: wash, borderWidth: 1, borderColor: color + '44', borderRadius: 4, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 17, flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="key" color={color} size={15}/><Text style={{ color, fontFamily: fonts.sans, fontSize: 12, flex: 1 }}>{activeSpy}’s spymaster key. Keep this screen private.</Text></View>}

            <View testID="game-board" accessibilityLabel="25 word contacts" onLayout={event => setBoardWidth(event.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: narrow ? 7 : 12 }}>
              {view.cards.map((card, i) => <View key={`${view.id}-${card.id}`} style={{ width: boardWidth ? (boardWidth - (narrow ? 7 : 12) * 4 - 1) / 5 : '18%', minWidth: 0 }}>
                <AgentCard card={card} index={i} height={cardHeight} width={boardWidth ? (boardWidth - (narrow ? 7 : 12) * 4 - 1) / 5 : 70} theme={t} dark={dark} gameId={view.id} reducedMotion={reducedMotion} selected={selectedIds.includes(card.id)} selectionOrder={selectedIds.indexOf(card.id) + 1} accent={color} interactive={role === 'operative' && view.phase === 'guess' && !card.revealed && !revealing && !dealing} onSelect={() => selectCard(card.id)} />
              </View>)}
            </View>
            {legend}
            <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 17, alignItems: 'flex-start' }}><Icon name={role === 'spymaster' ? 'key' : 'radio'} color={t.faint} size={15}/><Text testID="game-status" accessibilityLiveRegion="polite" style={{ color: t.secondary, fontSize: 12, fontFamily: fonts.sans, flex: 1, lineHeight: 18 }}>{role === 'spymaster' ? 'Give a clue that connects your team’s words. Avoid the assassin.' : status}</Text></View>
          </View>

          <View style={{ width: stacked ? '100%' : 310, gap: 20, flexDirection: stacked && !narrow ? 'row' : 'column', alignItems: 'flex-start' }}>
            <View style={{ width: stacked && !narrow ? '55%' : '100%', flexShrink: 1 }}>{actionPanel}</View>
            <View style={{ flex: stacked && !narrow ? 1 : undefined, width: stacked && !narrow ? undefined : '100%', gap: 20 }}>
              <View style={{ paddingHorizontal: 5, paddingTop: 3, gap: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><SmallLabel color={t.secondary}>FIELD NOTES</SmallLabel><Pressable accessibilityRole="button" accessibilityLabel="View full mission log" onPress={() => setOverlay('log')} style={{ padding: 3 }}><Text style={{ color: t.faint, fontSize: 11, fontFamily: fonts.sans, textDecorationLine: 'underline' }}>Full log</Text></Pressable></View>
                {view.history.slice(-3).reverse().map(entry => <View key={entry.id} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><View style={{ width: 23, height: 23, borderRadius: 12, backgroundColor: entry.team === 'red' ? t.redWash : t.blueWash, alignItems: 'center', justifyContent: 'center' }}><Icon name={entry.kind === 'clue' ? 'radio' : entry.kind === 'guess' ? 'check' : 'flag'} size={12} color={entry.team === 'red' ? t.red : t.blue}/></View><View style={{ flex: 1 }}><Text style={{ color: t.ink, fontSize: 12, fontFamily: fonts.sans }}>{entry.kind === 'clue' ? `${teamName(entry.team)} sent “${entry.text}”` : entry.kind === 'guess' ? `${entry.text} · ${entry.identity === 'neutral' ? 'bystander' : entry.identity === 'assassin' ? 'assassin' : `${entry.identity} agent`}` : entry.text}</Text></View></View>)}
                {view.history.length === 0 && <Text style={[styles.body, { color: t.faint }]}>A clean file. A fresh start.</Text>}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="View team roster" onPress={() => setOverlay('teams')} style={{ padding: 17, borderColor: t.line, borderTopWidth: 1, gap: 8 }}><View style={{ flexDirection: 'row', gap: 7, alignItems: 'center' }}><Icon name="layers" color={t.secondary} size={15}/><Text style={{ color: t.secondary, fontFamily: fonts.serif, fontSize: 17 }}>At the table.</Text></View>{(['red', 'blue'] as const).map(team => <Text key={team} style={{ color: team === 'red' ? t.red : t.blue, fontFamily: fonts.sans, fontSize: 12, lineHeight: 19 }}>{teamName(team)}: {players.filter(p => p.team === team).map(p => p.name).join(', ')}</Text>)}<Text style={[styles.finePrint, { color: t.faint, textDecorationLine: 'underline' }]}>View roles & team setup</Text></Pressable>
            </View>
          </View>
        </View>

        <View style={[styles.footer, { borderTopColor: t.line, marginTop: narrow ? 24 : 28 }]}><Text style={{ color: t.faint, fontSize: 10, fontFamily: fonts.mono, letterSpacing: 1.5 }}>THE FIELD OFFICE<Text style={{ letterSpacing: 0 }}>  /  </Text>LOCAL PROTOTYPE</Text><Pressable accessibilityRole="button" onPress={() => setOverlay('help')}><Text style={{ color: t.secondary, fontSize: 11, fontFamily: fonts.sans }}>A little help with your mission?</Text></Pressable></View>
      </View>
    </ScrollView>

    {narrow && selectedCards.length > 0 && role === 'operative' && view.phase === 'guess' && <View testID="mobile-confirm" style={{ backgroundColor: t.surface, borderTopWidth: 1, borderColor: t.line, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, gap: 10, boxShadow: '0 -6px 20px #00000012' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text numberOfLines={1} style={{ fontFamily: fonts.sans, color: t.secondary, fontSize: 12, flex: 1 }}>{selectedCards.length} selected · {view.guessesRemaining} guesses available</Text><Pressable accessibilityRole="button" accessibilityLabel="Clear selected contacts" disabled={revealing} onPress={clearSelection} style={{ padding: 3 }}><Icon name="close" size={17} color={t.secondary}/></Pressable></View>
      <Button theme={t} onPress={reveal} disabled={revealing} icon="check" label="Confirm selected contacts">{revealing ? 'Revealing contacts…' : `Reveal ${selectedCards.length} selected contact${selectedCards.length === 1 ? '' : 's'}`}</Button>
    </View>}

    <Modal transparent visible={overlay !== null} animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={() => setOverlay(null)}>
      <View style={styles.scrim}><Pressable accessibilityLabel="Close dialog" onPress={() => setOverlay(null)} style={StyleSheet.absoluteFill}/>
        <View testID={`dialog-${overlay}`} accessibilityViewIsModal style={[styles.modal, { backgroundColor: t.surface, borderColor: t.line, padding: narrow ? 24 : 34, maxHeight: '88%', width: narrow ? '94%' : 480 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close dialog" onPress={() => setOverlay(null)} style={[styles.iconButton, { position: 'absolute', top: 10, right: 10, zIndex: 1 }]}><Icon name="close" color={t.secondary}/></Pressable>
          <ScrollView contentContainerStyle={{ gap: 20 }} showsVerticalScrollIndicator={false}>
            {overlay === 'privacy' && <>
              <BrandMark size={56} color={color}/><SmallLabel color={color}>EYES ONLY · {teamName(view.activeTeam).toUpperCase()} TEAM</SmallLabel><Text accessibilityRole="header" style={[styles.modalTitle, { color: t.ink }]}>Some secrets are{ '\n' }worth keeping.</Text><Text style={[styles.body, { color: t.secondary }]}>Pass the device to {activeSpy}. The next screen reveals every agent’s identity. Only this team’s spymaster should see it.</Text><Button theme={t} onPress={() => { setRole('spymaster'); setSelectedIds([]); setOverlay(null); }} icon="key">I’m the spymaster. Show the key.</Button><Button theme={t} onPress={() => setOverlay(null)} secondary>Stay undercover</Button>
            </>}
            {overlay === 'new' && <>
              <Icon name="refresh" color={t.red} size={34}/><SmallLabel color={t.red}>A NEW OPERATION</SmallLabel><Text accessibilityRole="header" style={[styles.modalTitle, { color: t.ink }]}>Fresh words.{ '\n' }Fresh possibilities.</Text><Text style={[styles.body, { color: t.secondary }]}>Shuffle the table and start a new mission. Your current board and clues will be cleared. {teamName(view.startingTeam === 'red' ? 'blue' : 'red')} team will go first.</Text><Button theme={t} onPress={rematch} icon="refresh">Deal a new game</Button><Button theme={t} onPress={() => setOverlay(null)} secondary>Keep this mission</Button>
            </>}
            {overlay === 'help' && <>
              <BrandMark size={48} color={t.red}/><SmallLabel color={t.red}>YOUR FIELD MANUAL</SmallLabel><Text accessibilityRole="header" style={[styles.modalTitle, { color: t.ink }]}>Good connections.{ '\n' }Better instincts.</Text>
              {[
                ['01', 'Split into two teams.', 'Each team needs a spymaster and one or more operatives. This local prototype uses one shared device.'],
                ['02', 'One word. One number.', 'The spymaster sees the key and gives a single-word clue plus the number of related agents. No unrevealed table words as clues.'],
                ['03', 'Choose your contacts.', 'Select multiple words, up to your available guesses. Numbered selections reveal in order when confirmed. The queue stops at the first wrong contact.'],
                ['04', 'Watch your step.', 'A bystander or opposing agent ends your turn. The assassin loses the game immediately. Find all your agents to win.'],
              ].map(([number, title, body]) => <View key={number} style={{ flexDirection: 'row', gap: 13 }}><Text style={{ color: t.red, fontFamily: fonts.mono, fontSize: 12, marginTop: 3 }}>{number}</Text><View style={{ flex: 1, gap: 4 }}><Text style={{ color: t.ink, fontFamily: fonts.sans, fontWeight: '600', fontSize: 15 }}>{title}</Text><Text style={[styles.body, { color: t.secondary, fontSize: 13 }]}>{body}</Text></View></View>)}
              <View style={{ padding: 14, backgroundColor: t.subtle, gap: 7 }}><Text style={{ color: t.ink, fontFamily: fonts.sans, fontWeight: '600', fontSize: 14 }}>Your guess bank</Text><Text style={[styles.body, { color: t.secondary, fontSize: 13 }]}>Every turn adds the new clue count to that team’s unused guesses from earlier turns. No extra +1. Each reveal spends one guess; all unused guesses carry over, even when a wrong contact ends the turn. Rematches reset both banks.</Text></View>
              <Button theme={t} secondary onPress={() => setOverlay('teams')} icon="shield">View teams</Button>
              <View style={{ height: 1, backgroundColor: t.line }}/><Text style={[styles.finePrint, { color: t.secondary }]}>Set up your teams before the game, then share this device between spymasters and operatives. LAN and online rooms are planned.</Text>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: reducedMotion }} onPress={() => setReducedMotion(value => !value)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}><View style={{ width: 23, height: 23, borderRadius: 4, backgroundColor: reducedMotion ? t.ink : 'transparent', borderWidth: 1, borderColor: t.line, justifyContent: 'center', alignItems: 'center' }}>{reducedMotion && <Icon name="check" color={t.background} size={16}/>}</View><Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 14 }}>Reduce card animations</Text></Pressable><Button theme={t} onPress={() => setOverlay(null)}>Back to the table</Button>
            </>}
            {overlay === 'log' && <>
              <SmallLabel color={t.red}>THE PAPER TRAIL</SmallLabel><Text accessibilityRole="header" style={[styles.modalTitle, { color: t.ink }]}>Mission log.</Text><Text style={[styles.body, { color: t.secondary }]}>Every clue. Every contact. In order.</Text>
              {view.history.length === 0 && <Text style={[styles.body, { color: t.faint }]}>No transmissions yet. Your story starts with a clue.</Text>}
              {view.history.map(entry => <View key={entry.id} style={{ borderBottomWidth: 1, borderColor: t.line, paddingBottom: 14, gap: 5 }}><SmallLabel color={entry.team === 'red' ? t.red : t.blue}>{teamName(entry.team).toUpperCase()} TEAM / {entry.kind.toUpperCase()}</SmallLabel><Text style={[styles.body, { color: t.ink }]}>{entry.text}{entry.identity ? ` — ${entry.identity === 'neutral' ? 'bystander' : entry.identity}` : ''}</Text></View>)}
              <Button theme={t} onPress={() => setOverlay(null)} secondary>Close the file</Button>
            </>}
            {overlay === 'teams' && <>
              <SmallLabel color={t.red}>THE PEOPLE BEHIND THE MISSION</SmallLabel><Text accessibilityRole="header" style={[styles.modalTitle, { color: t.ink }]}>At the table.</Text>
              {(['red', 'blue'] as const).map(team => <View key={team} style={{ gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: t.line }}><Text style={{ fontFamily: fonts.serif, fontSize: 27, color: team === 'red' ? t.red : t.blue }}>{teamName(team)} team · {view.guessBank[team]} banked</Text>{players.filter(p => p.team === team).map(player => <View key={player.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Icon name={player.role === 'spymaster' ? 'key' : 'eye'} color={t.secondary} size={17}/><Text style={{ color: t.ink, fontFamily: fonts.sans, fontSize: 14, flex: 1 }}>{player.name}</Text><Text style={{ color: t.secondary, fontFamily: fonts.sans, fontSize: 12 }}>{player.role}</Text></View>)}</View>)}
              <Text style={[styles.body, { color: t.secondary }]}>Return to setup to change names, teams or roles. Starting again from setup deals a new board and clears both guess banks.</Text><Button theme={t} onPress={returnToSetup} secondary>Return to team setup</Button><Button theme={t} onPress={() => setOverlay(null)}>Back to the mission</Button>
            </>}
            {overlay === 'result' && view.winner && <>
              <View style={{ alignItems: 'center', gap: 18, paddingTop: 10 }}><AgentArt size={145} color={view.winner === 'red' ? t.red : t.blue}/><SmallLabel color={view.winner === 'red' ? t.red : t.blue}>OPERATION COMPLETE</SmallLabel><Text accessibilityRole="header" style={[styles.modalTitle, { color: t.ink, textAlign: 'center' }]}>{teamName(view.winner)} team.{ '\n' }Well connected.</Text><Text style={[styles.body, { color: t.secondary, textAlign: 'center' }]}>{view.finishReason === 'assassin' ? 'The other team made contact with the assassin. Your secrets are safe.' : 'Every one of your agents made it home. A mission worth remembering.'}</Text></View>
              <View style={{ flexDirection: 'row', paddingVertical: 15, justifyContent: 'space-around', borderTopWidth: 1, borderBottomWidth: 1, borderColor: t.line }}>{(['red', 'blue'] as const).map(team => <View key={team} style={{ alignItems: 'center', gap: 5 }}><Text style={{ fontFamily: fonts.serif, fontSize: 30, color: team === 'red' ? t.red : t.blue }}>{(view.startingTeam === team ? 9 : 8) - view.remaining[team]}</Text><SmallLabel color={t.secondary}>{teamName(team).toUpperCase()} AGENTS FOUND</SmallLabel></View>)}</View><Button theme={t} onPress={rematch} icon="refresh">One more mission</Button><Button theme={t} onPress={() => setOverlay(null)} secondary>Inspect the table</Button>
            </>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1 },
  wordmark: { fontFamily: fonts.sans, fontWeight: '800', letterSpacing: 1.5 },
  label: { fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1.6, lineHeight: 15 },
  localPill: { flexDirection: 'row', gap: 7, alignItems: 'center', borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 7 },
  iconButton: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 4 },
  newGame: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, height: 36, borderRadius: 4 },
  classifiedStamp: { borderWidth: 1, paddingHorizontal: 13, paddingVertical: 7, transform: [{ rotate: '-5deg' }], marginBottom: 5 },
  teamScore: { flex: 1, flexDirection: 'row', borderWidth: 1, borderRadius: 5, paddingVertical: 14, alignItems: 'center', minWidth: 0 },
  teamName: { fontFamily: fonts.sans, fontWeight: '700', letterSpacing: 1.5 },
  boardToolbar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 15, borderBottomWidth: 1 },
  roleTabs: { flexDirection: 'row', borderRadius: 5 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 15, paddingTop: 21, paddingBottom: 16, borderBottomWidth: 1 },
  intelPanel: { borderWidth: 1, borderRadius: 5, width: '100%', overflow: 'hidden' },
  panelHeader: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1 },
  panelTitle: { fontFamily: fonts.serif, fontSize: 28, lineHeight: 32, letterSpacing: -0.5 },
  body: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 22 },
  finePrint: { fontFamily: fonts.sans, fontSize: 11, lineHeight: 18 },
  clueTicket: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 15, borderWidth: 1, borderStyle: 'dashed', borderRadius: 2, paddingHorizontal: 18, paddingVertical: 15, marginVertical: 4 },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 12, minHeight: 46, borderWidth: 1, borderRadius: 4 },
  buttonText: { fontFamily: fonts.sans, fontWeight: '600', fontSize: 13, textAlign: 'center' },
  panelFoot: { borderTopWidth: 1, padding: 14, flexDirection: 'row', justifyContent: 'center', gap: 7, alignItems: 'center' },
  input: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 12, paddingVertical: 13, fontFamily: fonts.mono, fontSize: 15, minHeight: 48 },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 4 },
  stepButton: { width: 35, height: 38, alignItems: 'center', justifyContent: 'center' },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, paddingTop: 19 },
  scrim: { flex: 1, backgroundColor: '#111c17b8', alignItems: 'center', justifyContent: 'center', padding: 12 },
  modal: { borderWidth: 1, borderRadius: 8, boxShadow: '0 24px 80px #00000040' },
  modalTitle: { fontFamily: fonts.serif, fontSize: 38, lineHeight: 44, letterSpacing: -1 },
});
