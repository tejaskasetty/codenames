import { applyAction, createGame, projectGame, type GameAction, type GameState, type GameView, type Role, type Team } from '../games/codenames/engine/game';

/** A future LAN/cloud adapter must implement this interface, not change the UI. */
export interface GameSession {
  readonly mode: 'local' | 'lan' | 'cloud';
  getView(role: Role): GameView;
  dispatch(action: GameAction, role: Role): void;
  start(): void;
  rematch(): void;
  subscribe(listener: () => void): () => void;
}

/** In-memory only. Both roles share one trusted device; this is not multiplayer. */
export class LocalGameSession implements GameSession {
  readonly mode = 'local' as const;
  private state: GameState;
  private listeners = new Set<() => void>();
  private views: Record<Role, GameView>;

  constructor(initialState: GameState = createGame()) {
    this.state = initialState;
    this.views = this.makeViews();
  }

  private makeViews() { return {
    operative: projectGame(this.state, 'operative'),
    spymaster: projectGame(this.state, 'spymaster'),
  }; }
  private emit() { this.views = this.makeViews(); this.listeners.forEach(listener => listener()); }
  getView = (role: Role) => this.views[role];
  dispatch = (action: GameAction, role: Role) => { this.state = applyAction(this.state, action, role); this.emit(); };
  start = () => { this.state = createGame(); this.emit(); };
  rematch = () => {
    const nextStarter: Team = this.state.startingTeam === 'red' ? 'blue' : 'red';
    this.state = createGame(Math.random, nextStarter); this.emit();
  };
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
}

export interface ClientCommand {
  gameId: string;
  expectedRevision: number;
  commandId: string;
  action: GameAction;
}
// Server authenticates actor/team/role from the connection, never from a client
// command. It stores the full board, validates revision, applies rules, then sends
// only projectGame(state, authorizedRole) to each client. No socket is connected yet.
