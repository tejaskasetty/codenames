# Architecture and multiplayer

## Boundaries

The Expo entry and Vite entry render the same React Native TypeScript interface. The UI talks to `RoomClient`, a platform-independent HTTP client. The server owns canonical room and game state. Pure modules in `packages/games/codenames/engine/game.ts` and `packages/multiplayer/room.ts` contain rules and permissions without importing UI, database or networking code.

`apps/server/api.ts` serves the same protocol for the Node LAN server and cloud Worker. A `RoomStore` interface isolates persistence: SQLite on the host computer, D1 in the cloud, and memory in tests. Both persistent stores use the versioned schema in `drizzle/`. The local server applies migrations at startup; the hosting pipeline applies cloud migrations. Request handlers never create migration-owned tables.

The production Worker bundles the Vite client assets alongside the API. This avoids requiring separate static and API deployments or exposing a room service on another origin. Native clients use a configured full server address.

## Match lifecycle

`lobby → roles → playing → between-rounds → roles` repeats until a team reaches the majority, then `complete → lobby` starts a new match in the same room.

The server generates six-character room codes using cryptographic randomness. Codes are scoped to a room service, not a global discovery network. A room expires 24 hours after creation; expiration denies subsequent access. Expired data is not automatically purged from the database.

Lobby arrivals join the active roster. After the match starts, arrivals receive an authenticated waiting session instead. The queue is separate from the active roster and cannot affect role readiness or the current round. Queued players choose and lock their own team request; only the host may approve or reject it. Approval during play waits until `recordResult` finishes the current round; approval between rounds admits immediately. Admission retains the chosen team and opens operative/round readiness for the next role-selection stage. Unlocking a queued team revokes approval. Queued projections contain no board or team selections, and queued commands cannot give clues, select cards, or use host controls. A player may edit only their own team. The lobby’s `join-team` command atomically joins and confirms the clicked team, allowing a switch before the match while resetting that player’s role readiness. Queued requests retain their explicit team lock and host approval flow. The host chooses the odd best-of format and starts after all players lock in, with at least two on each team. Team membership remains fixed until the completed match is reset.

Players can choose and lock roles in the initial lobby after choosing a team. Starting the match retains both their roles and role locks. Changing teams resets that player to operative and clears readiness, preventing a second spymaster on the destination team. Every later round carries role assignments forward and reopens role readiness. Players choose their own role, or shuffle their own team’s roles, then confirm readiness. Exactly one spymaster per team and everyone’s readiness are required. The host alone starts the round. Fresh boards alternate the starting team and reset both guess banks. Round results are recorded once, update the shared tally, and end a match as soon as one side has a majority. The host alone advances rounds or resets a completed match. A host-only `restart-round` command deals a fresh board for the same active round while preserving teams, roles, tally and queued players. It clears history, clues, nominations and both guess banks without recording a result or admitting the queue.

## Authorization and hidden information

Creating or joining a room issues a separate random 256-bit bearer token. Only its SHA-256 hash is persisted on the server. The token identifies the player; client-supplied actor, team or role fields cannot authorize an action. A room code lets a new player join a lobby, but is not an existing player’s authentication token.

`projectRoom` removes token hashes and command deduplication records. `projectGame` sends unrevealed identities only to the assigned spymaster; operative snapshots omit the secret key. The UI’s show/hide-key control is an additional privacy curtain for a spymaster’s own device. Finished rounds disclose the board for inspection.

Only the active team’s spymaster may send clues and only its operatives may reveal or end a turn. Host-only and phase checks happen server-side. Do not replace these projections or permissions with hidden styles or client-provided roles.

Browser credentials use per-tab session storage, allowing several independent players in separate tabs while a reload reconnects the same player. The native client currently retains credentials in memory. No accounts, identity recovery, host transfer or true online-presence tracking are implemented. Late arrivals wait for approval and a round boundary.

## Synchronization and concurrency

Clients poll their own authorized projection every second, backing off to eight seconds during connection failures. Controls pause until reconnected. Polling works on LAN and cloud without a simulated socket indicator. A lower-revision snapshot cannot replace newer state in the client.

Commands carry a revision and unique ID. A compare-and-swap write prevents two mutations from overwriting each other. The server deduplicates the last 100 scoped player command IDs before checking revisions, making a retry after a lost response safe. Global and game commands reject stale revisions and return the current authorized snapshot. Absolute personal team/role choices can safely rebase against unrelated changes; permissions and phase are revalidated on each retry.

Each operative’s selections are stored independently in the room and spend no guesses. The server projects these nominations only to the player’s own team, including its spymaster. Cards and the team panel show counts and names. Absolute selection updates safely rebase during concurrent teammate choices; every update revalidates role, turn, unrevealed tiles and the current budget. Clearing changes only the actor’s choices. Reveals prune invalid choices across the team; a turn/round change clears them. Confirmation reveals only the confirming player’s numbered selection. A confirmed ordered batch is validated against the canonical allowance and resolved atomically on the server. Processing stops at the first wrong contact, turn change or result. `lastReveal` lets all clients animate the actual revealed contacts in order; animation does not dispatch delayed game actions. Multiple operatives submitting at the same revision cannot both spend the same allowance.

## Game rules

The board has 9 agents for the starting team, 8 for the opponent, 7 bystanders and 1 assassin. Pure rules validate clue spelling/count and exact unrevealed-word restrictions. Players adjudicate semantic clue legality.

Each team’s budget is its new clue count plus its own unused bank, without an extra +1. Each reveal consumes one. Ending a turn voluntarily or through a wrong contact banks the balance. The opposing team cannot spend or overwrite it. `guessAllowance` and `clue.carriedGuesses` support the UI breakdown. New rounds reset the banks.

## Presentation and verification

Cards deal with staggered physical movement, lift on selection and flip on reveal. The final result waits for the reveal animation. System reduced motion and a manual override remove movement. Selection, key curtain, modal, theme and motion state are outside canonical rules.

The layout adapts from a desktop table/sidebar to a five-column mobile board with clue strip and a confirmation dock. Light/dark palettes, original SVG artwork and revisioned browser captures live in `design/`. Native and browser SVG renderers share the same original paths.

Automated coverage includes game rules, room permissions, match scoring, role rotation, independent API sessions, stale requests, deduplication, concurrent personal changes and SQLite persistence after restart. Web build and iOS/Android exports verify compilation; native hardware QA and release packaging remain future work.
