import type { Role, Team } from '../games/codenames/engine/game';

export interface Player { id: string; name: string; team: Team; role: Role }
export const SAMPLE_PLAYERS: Player[] = [
  { id: 'sample-r1', name: 'Alex', team: 'red', role: 'spymaster' },
  { id: 'sample-r2', name: 'Sam', team: 'red', role: 'operative' },
  { id: 'sample-b1', name: 'Taylor', team: 'blue', role: 'spymaster' },
  { id: 'sample-b2', name: 'Jordan', team: 'blue', role: 'operative' },
];

export function validatePlayer(players: readonly Player[], player: Player): string | null {
  const name = player.name.trim();
  if (!name || name.length > 24) return 'Use a name between 1 and 24 characters.';
  if (players.some(p => p.id !== player.id && p.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return 'That name is already at this table.';
  if (player.role === 'spymaster' && players.some(p => p.id !== player.id && p.team === player.team && p.role === 'spymaster'))
    return 'This team already has a spymaster. Switch their role first.';
  return null;
}

export function teamReadiness(players: readonly Player[], team: Team) {
  const members = players.filter(p => p.team === team);
  const spymasters = members.filter(p => p.role === 'spymaster');
  const operatives = members.filter(p => p.role === 'operative');
  return { members, spymasters, operatives, ready: spymasters.length === 1 && operatives.length > 0 };
}
export const canStart = (players: readonly Player[]) => teamReadiness(players, 'red').ready && teamReadiness(players, 'blue').ready;

/** Restore only a valid local roster, never arbitrary persisted game/role authority. */
export function parseRoster(input: unknown): Player[] {
  if (!Array.isArray(input) || input.length > 40) return [];
  const players: Player[] = [];
  for (const value of input) {
    if (!value || typeof value !== 'object') return [];
    const p = value as Partial<Player>;
    if (typeof p.id !== 'string' || typeof p.name !== 'string' || !['red', 'blue'].includes(p.team || '') || !['operative', 'spymaster'].includes(p.role || '')) return [];
    const player = { ...p, name: p.name.trim() } as Player;
    if (players.some(existing => existing.id === player.id) || validatePlayer(players, player)) return [];
    players.push(player);
  }
  return players;
}
