import { readFile, mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const original = await readFile(new URL('../design/artwork/field-office-mark.svg', import.meta.url), 'utf8');
const drawing = original.replace(/<svg[^>]*>/, '').replace('</svg>', '').replace(/<title>.*?<\/title>/, '').replaceAll('currentColor', '#a33d32');
await mkdir(new URL('../assets/native/', import.meta.url), { recursive: true });
for (const [name, background] of [['icon', '<rect width="1024" height="1024" fill="#eeebe3"/>'], ['adaptive-icon', '']]) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${background}<g transform="translate(192 192) scale(12.8)" fill="none">${drawing}</g></svg>`;
  await writeFile(new URL(`../assets/native/${name}.svg`, import.meta.url), svg);
  await sharp(Buffer.from(svg)).png().toFile(new URL(`../assets/native/${name}.png`, import.meta.url).pathname);
}
console.log('Generated phone icons from the saved original Field Office artwork.');
