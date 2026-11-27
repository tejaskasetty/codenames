import { Platform } from 'react-native';

export const palette = {
  light: {
    background: '#eeebe3', surface: '#f8f6f0', card: '#faf7ef', ink: '#2b302c',
    secondary: '#666a60', faint: '#8c8d80', line: '#d6d3c7', subtle: '#e5e1d5',
    red: '#a33d32', redWash: '#f1e2d9', blue: '#365c70', blueWash: '#dde6e7',
    neutral: '#a38e65', neutralWash: '#e8e1cf', assassin: '#30332e', shadow: '#423927',
  },
  dark: {
    background: '#1c2422', surface: '#26302b', card: '#eee8d9', ink: '#eee9dc',
    secondary: '#b3b9ab', faint: '#8e9a8d', line: '#414c42', subtle: '#303b32',
    red: '#e38d7a', redWash: '#4d3430', blue: '#89b2c2', blueWash: '#2c444c',
    neutral: '#c5b589', neutralWash: '#494738', assassin: '#111a17', shadow: '#000000',
  },
};
export type Theme = typeof palette.light;
export const fonts = {
  serif: Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia, "Times New Roman", serif' }),
  sans: Platform.select({ ios: 'System', android: 'sans-serif', default: '"DM Sans", "Helvetica Neue", Arial, sans-serif' }),
  mono: Platform.select({ ios: 'Courier', android: 'monospace', default: '"Courier New", monospace' }),
};
