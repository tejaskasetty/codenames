import { readFile, writeFile, mkdir } from 'node:fs/promises';

// Regenerate the editable design assets directly from the implementation tokens.
const base = new URL('./', import.meta.url);
const tokenSource = await readFile(new URL('../apps/client/src/theme/tokens.ts', base), 'utf8');
const marksSource = await readFile(new URL('../apps/client/src/components/Marks.tsx', base), 'utf8');
const extract = name => Object.fromEntries([...tokenSource.match(new RegExp(`${name}: \\{([\\s\\S]*?)\\},`))[1]
  .matchAll(/(\w+):\s*'(#[\da-f]+)'/gi)].map(([, key, value]) => [key, value]));
const themes = { light: extract('light'), dark: extract('dark') };
const cardReveal = { red: '#a5483a', blue: '#3a6175', neutral: '#b3a382', assassin: '#29312a', text: '#fff8e9' };
await mkdir(new URL('palettes/', base), { recursive: true });
await mkdir(new URL('artwork/', base), { recursive: true });

const tokens = {
  title: 'The Field Office', version: '0.1.0', themes, cardReveal,
  typography: { editorial: 'Georgia / system serif', interface: 'DM Sans / system sans-serif', metadata: 'Courier / monospace' },
  layout: { maxWidth: 1512, mobileBelow: 760, stackedBelow: 1080, lobbyWideFrom: 1120, desktopSidebar: 310, desktopGap: 28, gridColumns: 5 },
  motion: { dealDurationMs: 560, dealStaggerMs: 25, flipDurationMs: 640, clueTicket: 'stationary and horizontal', selectedLiftPx: 5, hoverLiftPx: 3 },
};
await writeFile(new URL('palettes/color-tokens.json', base), JSON.stringify(tokens, null, 2) + '\n');
const cssTheme = (selector, colors) => `${selector} {\n${Object.entries(colors).map(([key, value]) => `  --field-${key.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}: ${value};`).join('\n')}\n}`;
await writeFile(new URL('palettes/colors.css', base), '/* Exported from shared theme tokens. */\n' + cssTheme(':root, [data-theme="light"]', themes.light) + '\n\n' + cssTheme('[data-theme="dark"]', themes.dark) + '\n');

const escape = str => String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const text = (x, y, label, color, size = 14, family = 'monospace') => `<text x="${x}" y="${y}" fill="${color}" font-family="${family}" font-size="${size}">${escape(label)}</text>`;
let swatches = '';
for (const [idx, [mode, colors]] of Object.entries(themes).entries()) {
  const x = 32 + idx * 624;
  swatches += `<rect x="${x}" y="142" width="600" height="720" rx="10" fill="${colors.background}"/>`;
  swatches += text(x + 24, 181, mode === 'light' ? 'CLASSIFIED DOSSIER / LIGHT' : 'NIGHT OPERATIONS / DARK', colors.red, 13);
  Object.entries(colors).forEach(([name, hex], i) => {
    const sx = x + 24 + (i % 4) * 140, sy = 210 + Math.floor(i / 4) * 153;
    swatches += `<rect x="${sx}" y="${sy}" width="130" height="84" rx="4" fill="${hex}" stroke="${colors.line}"/>`;
    swatches += text(sx, sy + 106, name, colors.ink, 12) + text(sx, sy + 127, hex.toUpperCase(), colors.secondary, 12);
  });
}
let reveals = '';
Object.entries(cardReveal).filter(([key]) => key !== 'text').forEach(([name, hex], i) => {
  reveals += `<rect x="${32 + i * 312}" y="926" width="290" height="65" rx="4" fill="${hex}"/>`;
  reveals += text(49 + i * 312, 964, `${name.toUpperCase()} / ${hex}`, '#fff8e9', 13);
});
await writeFile(new URL('palettes/color-palettes.svg', base), `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="1040" viewBox="0 0 1280 1040"><title>The Field Office color palettes</title><rect width="1280" height="1040" fill="#f5f2e9"/>${text(32, 44, 'THE FIELD OFFICE / DESIGN ARCHIVE', '#a33d32', 13)}${text(32, 99, 'Two moods. One mission.', '#2b302c', 40, 'Georgia, serif')}${swatches}${text(32, 899, 'SHARED CARD REVEALS / IDENTICAL IN BOTH THEMES', '#666a60', 12)}${reveals}${text(32, 1020, 'Source of truth: apps/client/src/theme/tokens.ts', '#666a60', 12)}</svg>`);

const brand = `<path d="M25 3 47 25 25 47 3 25Z" stroke="currentColor" stroke-width="1.5"/><path d="M25 9 41 25 25 41 9 25Z" stroke="currentColor"/><circle cx="25" cy="22" r="5" fill="currentColor"/><path d="m22 25-3 11h12l-3-11" fill="currentColor"/><path d="M0 25h10m30 0h10M25 0v9m0 32v9" stroke="currentColor"/>`;
await writeFile(new URL('artwork/field-office-mark.svg', base), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50" fill="none" color="#a33d32"><title>The Field Office original keyhole mark</title>${brand}</svg>`);
const agent = `<path d="M31 30h38l-7-15-12 4-12-4Z" fill="currentColor"/><ellipse cx="50" cy="31" rx="28" ry="4" fill="currentColor"/><path d="M36 37c0 18 6 25 14 25s14-7 14-25l-14 6Z" fill="currentColor"/><path d="m40 60-17 9-9 18h72l-9-18-17-9-10 17Z" fill="currentColor"/>`;
const assassin = `<g stroke="currentColor" stroke-width="2"><path d="m29 31 42 42M71 31 29 73"/><circle cx="50" cy="39" r="14"/><path d="M36 36h28M45 46h10M43 52v8h14v-8"/><path d="m28 27 5 8-7-2m48-6-5 8 7-2M27 76l9-3m38 3-9-3"/></g>`;
for (const [name, color] of Object.entries(cardReveal).filter(([key]) => key !== 'text')) {
  await writeFile(new URL(`artwork/${name === 'assassin' ? 'assassin' : name + '-agent'}.svg`, base), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none" color="${color}"><title>Original ${name} field insignia</title><circle cx="50" cy="50" r="44" stroke="currentColor" stroke-width=".6" opacity=".5"/><circle cx="50" cy="50" r="39" stroke="currentColor" stroke-width=".5" opacity=".3" stroke-dasharray="2 4"/>${name === 'assassin' ? assassin : agent}<path d="M0 50h12m76 0h12" stroke="currentColor"/></svg>`);
}
const pathSource = marksSource.match(/const paths:[\s\S]*?= \{([\s\S]*?)\n\};/)[1];
const iconPaths = [...pathSource.matchAll(/(\w+):\s*'([^']*)'/g)];
await writeFile(new URL('artwork/icons.svg', base), `<svg xmlns="http://www.w3.org/2000/svg"><title>Original interface icon sprite</title>${iconPaths.map(([, name, d]) => `<symbol id="${name}" viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></symbol>`).join('')}</svg>`);
await writeFile(new URL('artwork/paper-grain.svg', base), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180"><title>Original procedural paper grain</title><filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".76" numOctaves="3" stitchTiles="stitch"/></filter><rect width="100%" height="100%" opacity=".3" filter="url(#grain)"/></svg>`);
console.log('Exported both palettes, tokens, CSS variables, original insignia, icons and paper grain.');
