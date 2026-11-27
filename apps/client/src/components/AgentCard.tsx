import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { CardView, Identity } from '../../../../packages/games/codenames/engine/game';
import { fonts, type Theme } from '../theme/tokens';
import { AgentArt, Icon } from './Marks';

interface Props {
  card: CardView; index: number; height: number; width: number; theme: Theme; dark: boolean;
  selected: boolean; interactive: boolean; reducedMotion: boolean; gameId: string;
  selectionOrder?: number; accent: string;
  revealDelay?: number;
  selectedBy?: string[];
  onSelect: () => void;
}

export function AgentCard({ card, index, height, width, theme: t, dark, selected, selectionOrder, accent, interactive, reducedMotion, gameId, onSelect, revealDelay = 0, selectedBy = [] }: Props) {
  const deal = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const flip = useRef(new Animated.Value(card.revealed ? 1 : 0)).current;
  const [hover, setHover] = useState(false);
  const native = Platform.OS !== 'web';
  useEffect(() => {
    deal.setValue(reducedMotion ? 1 : 0);
    const animation = Animated.timing(deal, { toValue: 1, duration: 560, delay: reducedMotion ? 0 : index * 25,
      easing: Easing.out(Easing.back(1.12)), useNativeDriver: native });
    animation.start(); return () => animation.stop();
  }, [gameId, reducedMotion, deal, index, native]);
  useEffect(() => {
    const animation = Animated.timing(flip, { toValue: card.revealed ? 1 : 0,
      duration: reducedMotion ? 0 : 640, delay: card.revealed && !reducedMotion ? revealDelay : 0, easing: Easing.inOut(Easing.cubic), useNativeDriver: native });
    animation.start(); return () => animation.stop();
  }, [card.revealed, reducedMotion, flip, native, revealDelay]);

  const face = card.identity;
  const wash = face === 'red' ? t.redWash : face === 'blue' ? t.blueWash : face === 'neutral' ? t.neutralWash : face === 'assassin' ? t.assassin : t.card;
  const faceInk = face === 'assassin' ? '#e7e2d5' : face === 'red' ? t.red : face === 'blue' ? t.blue : face === 'neutral' ? (dark ? t.neutral : '#7c6a47') : '#34392f';
  const solid: Record<Identity, string> = { red: '#a5483a', blue: '#3a6175', neutral: '#b3a382', assassin: '#29312a' };
  const revealedColor = solid[card.identity || 'neutral'];
  const label = face ? `${face === 'neutral' ? 'BYSTANDER' : face === 'assassin' ? 'ASSASSIN' : `${face.toUpperCase()} AGENT`}` : 'FIELD INTELLIGENCE';
  const compact = height < 80;
  const wordSize = compact ? Math.min(11, (width - 12) / (card.word.length * 0.8)) : height < 100 ? 15 : 18;
  return <Animated.View style={{ height, opacity: deal,
    transform: [{ translateY: deal.interpolate({ inputRange: [0, 1], outputRange: [45, 0] }) },
      { rotate: deal.interpolate({ inputRange: [0, 1], outputRange: [`${(index % 3 - 1) * 5}deg`, '0deg'] }) }] }}>
    <Pressable testID={`card-${card.word.toLowerCase()}`} onPress={onSelect} disabled={!interactive}
      onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
      accessibilityRole="button" accessibilityLabel={`${card.word}${card.revealed ? `, revealed ${label.toLowerCase()}` : face ? `, ${label.toLowerCase()}` : ''}${selected ? `, selected ${selectionOrder}` : ''}${selectedBy.length && !card.revealed ? `, ${selectedBy.length} selected: ${selectedBy.join(', ')}` : ''}`}
      accessibilityState={{ selected, disabled: !interactive }}
      style={{ flex: 1, transform: [{ translateY: selected ? -5 : hover && interactive && !reducedMotion ? -3 : 0 }] }}>
      <Animated.View aria-hidden={card.revealed} accessibilityElementsHidden={card.revealed} importantForAccessibility={card.revealed ? 'no-hide-descendants' : 'auto'} style={[styles.face, { backgroundColor: wash, borderColor: selected ? accent : face ? faceInk + '55' : '#d3cebf',
        borderWidth: selected ? 2 : 1, boxShadow: selected ? `0 7px 14px ${t.shadow}24` : `0 3px 0 ${dark ? '#111a15' : '#d5d0c1'}, 0 5px 9px ${t.shadow}0a`,
        transform: [{ perspective: 900 }, { rotateY: flip.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }],
      }]}>
        {!compact && <View style={styles.cardMeta}><Text style={[styles.micro, { color: face ? faceInk : '#9b9c8e' }]}>{String(index + 1).padStart(2, '0')}</Text>
          {face ? <Icon name={face === 'assassin' ? 'close' : face === 'neutral' ? 'shield' : 'key'} size={13} color={faceInk}/> : <View style={styles.tinyCross}><View style={{ width: 9, height: 1, backgroundColor: '#b1b0a0' }}/><View style={{ width: 1, height: 9, backgroundColor: '#b1b0a0', position: 'absolute' }}/></View>}
        </View>}
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={[styles.word, { fontSize: wordSize, letterSpacing: compact ? 0 : 0.7, color: faceInk, marginTop: compact ? 0 : 3 }]}>{card.word}</Text>
        {selectedBy.length > 0 ? <View style={{ position: 'absolute', bottom: compact ? 5 : 10, left: 4, right: 4, alignItems: 'center' }}><Text numberOfLines={1} style={{ color: accent, fontFamily: fonts.sans, fontWeight: '600', fontSize: compact ? 7 : 10 }}>{selectedBy.length} · {selectedBy.join(', ')}</Text></View> : !compact && <View style={styles.cardBottom}><View style={{ height: 1, width: 15, backgroundColor: faceInk, opacity: 0.15 }}/><Text style={[styles.micro, { color: faceInk, opacity: face ? 0.8 : 0.38, fontSize: 8, letterSpacing: 1.1 }]}>{label}</Text><View style={{ height: 1, width: 15, backgroundColor: faceInk, opacity: 0.15 }}/></View>}
        {selected && <View style={[styles.selected, { backgroundColor: accent }]}><Text style={{ color: dark ? '#1c2422' : '#fff8e9', fontFamily: fonts.mono, fontSize: 11, fontWeight: '700' }}>{selectionOrder}</Text></View>}
        {compact && face && <View style={{ position: 'absolute', bottom: 5, width: 15, height: 2, backgroundColor: faceInk, opacity: 0.65 }}/>}
      </Animated.View>
      <Animated.View aria-hidden={!card.revealed} accessibilityElementsHidden={!card.revealed} importantForAccessibility={!card.revealed ? 'no-hide-descendants' : 'auto'} style={[styles.face, { borderColor: revealedColor, backgroundColor: revealedColor,
        boxShadow: `0 3px 0 ${dark ? '#111a15' : '#c8c2b2'}`,
        transform: [{ perspective: 900 }, { rotateY: flip.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '360deg'] }) }],
      }]}>
        <View style={{ position: 'absolute', right: compact ? -4 : 0, top: -6, opacity: 0.16 }}><AgentArt size={height + 13} color="#fff" assassin={card.identity === 'assassin'}/></View>
        {!compact && <View style={styles.cardMeta}><Text style={[styles.micro, { color: '#fff', opacity: 0.65 }]}>{String(index + 1).padStart(2, '0')}</Text><Icon name={card.identity === 'assassin' ? 'close' : 'check'} size={14} color="#f5efe1"/></View>}
        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.word, { fontSize: wordSize, letterSpacing: compact ? 0 : 0.7, color: '#fff8e9', marginTop: compact ? 0 : 3 }]}>{card.word}</Text>
        {!compact && <Text style={[styles.micro, { color: '#fff8e9', opacity: 0.8, marginTop: 10, fontSize: 8, letterSpacing: 1.4 }]}>{label}</Text>}
      </Animated.View>
    </Pressable>
  </Animated.View>;
}
const styles = StyleSheet.create({
  face: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: 5, borderWidth: 1, backfaceVisibility: 'hidden', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  word: { fontFamily: fonts.sans, fontWeight: '700', letterSpacing: 0.7, textAlign: 'center', paddingHorizontal: 5 },
  micro: { fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1 },
  cardMeta: { position: 'absolute', top: 10, left: 11, right: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardBottom: { flexDirection: 'row', alignItems: 'center', gap: 7, position: 'absolute', bottom: 13 },
  tinyCross: { alignItems: 'center', justifyContent: 'center', width: 10, height: 10 },
  selected: { position: 'absolute', width: 22, height: 22, borderRadius: 11, top: 5, right: 5, alignItems: 'center', justifyContent: 'center' },
});
