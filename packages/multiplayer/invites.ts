/** Invitations carry a public room code, never a player's session credentials. */
export function readRoomInvite(address: string): string {
  try {
    const code = new URL(address).searchParams.get('room')?.trim().toUpperCase() || '';
    return /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(code) ? code : '';
  } catch { return ''; }
}

export function roomInviteUrl(address: string, code: string): string {
  const normalized = code.trim().toUpperCase();
  if (!/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(normalized)) throw new Error('Invalid room code.');
  const url = new URL(address);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Use the game’s http:// or https:// address.');
  url.search = ''; url.hash = '';
  url.searchParams.set('room', normalized);
  return url.toString();
}
