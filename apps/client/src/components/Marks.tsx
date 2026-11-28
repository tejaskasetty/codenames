import React from 'react';
import Svg, { Circle, Ellipse, G, Line, Path } from './SvgPrimitives';

export type IconName = 'sun' | 'moon' | 'help' | 'refresh' | 'eye' | 'key' | 'check' | 'close' | 'radio' | 'chevron' | 'flag' | 'plus' | 'minus' | 'shield' | 'layers' | 'clock' | 'disconnected';
const paths: Record<IconName, string> = {
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  moon: 'M20.5 13.4A8.5 8.5 0 0 1 10.6 3.5a8.5 8.5 0 1 0 9.9 9.9Z',
  help: 'M9.5 9a2.5 2.5 0 0 1 5 0c0 2-2.5 2-2.5 4m0 3h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  refresh: 'M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  key: 'M14 4a6 6 0 1 1-3 11l-7 7H1v-4l7-7a6 6 0 0 1 6-7Zm3 4h.01',
  check: 'm5 12 4 4L19 6', close: 'm6 6 12 12M6 18 18 6',
  radio: 'M8 8a6 6 0 0 0 0 8m8-8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M12 11v.01M12 15v7',
  chevron: 'm8 5 7 7-7 7', flag: 'M4 22V3m0 0c6-5 10 5 16 0v10c-6 5-10-5-16 0',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  shield: 'M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6Z',
  layers: 'm2 8 10-6 10 6-10 6Zm0 5 10 6 10-6M2 18l10 6 10-6',
  disconnected: 'M12 7v6m0 4h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  clock: 'M12 7v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
};
export function Icon({ name, size = 20, color = 'currentColor', stroke = 1.6 }: { name: IconName; size?: number; color?: string; stroke?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round"><Path d={paths[name]} /></Svg>;
}
export function BrandMark({ size = 44, color = '#a33d32' }: { size?: number; color?: string }) {
  return <Svg width={size} height={size} viewBox="0 0 50 50" fill="none"><Path d="M25 3 47 25 25 47 3 25Z" stroke={color} strokeWidth="1.5"/><Path d="M25 9 41 25 25 41 9 25Z" stroke={color} strokeWidth="1"/><Circle cx="25" cy="22" r="5" fill={color}/><Path d="m22 25-3 11h12l-3-11" fill={color}/><Path d="M0 25h10m30 0h10M25 0v9m0 32v9" stroke={color}/></Svg>;
}
/** Original geometric field-agent illustration, drawn for this prototype. */
export function AgentArt({ size = 100, color = '#fff', assassin = false }: { size?: number; color?: string; assassin?: boolean }) {
  return <Svg width={size} height={size} viewBox="0 0 100 100" fill="none">
    <Circle cx="50" cy="50" r="44" stroke={color} strokeWidth="0.6" opacity="0.5"/>
    <Circle cx="50" cy="50" r="39" stroke={color} strokeWidth="0.5" opacity="0.3" strokeDasharray="2 4"/>
    {assassin ? <G stroke={color} strokeWidth="2"><Path d="m29 31 42 42M71 31 29 73"/><Circle cx="50" cy="39" r="14"/><Path d="M36 36h28M45 46h10M43 52v8h14v-8"/><Path d="m28 27 5 8-7-2m48-6-5 8 7-2M27 76l9-3m38 3-9-3"/></G> : <G>
      <Path d="M31 30h38l-7-15-12 4-12-4Z" fill={color}/>
      <Ellipse cx="50" cy="31" rx="28" ry="4" fill={color}/>
      <Path d="M36 37c0 18 6 25 14 25s14-7 14-25l-14 6Z" fill={color}/>
      <Path d="m40 60-17 9-9 18h72l-9-18-17-9-10 17Z" fill={color}/>
      <Path d="m37 65 5 12-8 2 10 8m19-22-5 12 8 2-10 8" stroke="currentColor" strokeWidth="1.2" opacity="0.3"/>
      <Path d="m47 69 3-5 3 5-3 14Z" fill="currentColor" opacity="0.4"/>
    </G>}
    <Line x1="0" y1="50" x2="12" y2="50" stroke={color}/><Line x1="88" y1="50" x2="100" y2="50" stroke={color}/>
  </Svg>;
}
