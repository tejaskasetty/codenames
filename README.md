# Codenames · The Field Office

A connected multiplayer word game with premium tabletop materials and a vintage espionage style. The React Native + TypeScript interface is shared by the Vite web client and the Expo iOS/Android entry. Original geometric artwork, palettes and an independently assembled word pack are included.

## Play together on Wi-Fi

Use Node 24 or newer (the local room store uses Node’s built-in SQLite).

```sh
cd /Users/tejaskasetty/mind_palace/work/games/codenames
npm install
npm run build
npm run start:lan
```

Open the printed LAN address on every device connected to the same network. The host enters a name and chooses **Host game**. Use **Copy invite link** (or **Share invite** on supported phones) to send a URL such as `https://your-game-site/?room=ABC234`. The link includes only the public room code. Opening it puts the join form first and pre-fills that code; guests still enter their own name. You can also share the generated six-character room code. Other players open the same address, enter their own names and that code, and choose **Join game**. Codes identify rooms on that server; everyone must use the same server address.

**Public and private rooms:** rooms are private by default and stay out of discovery; guests need a code or invite link. Choose Public when hosting to list the room in the join screen on the same server. Guests enter their name and choose Join room without typing a code. The directory refreshes automatically and lists basic room details only, never a board, roster or player session. Active public rooms use the same host approval queue, with admission at the round boundary. The host can switch visibility in the lobby or under Match details and rules during play. Existing rooms remain private. Discovery is per server: open the printed LAN address in a browser, or enter that address in the native app and choose Find public rooms. It does not scan other computers or networks. Expired and full rooms are omitted.

Clicking anywhere in the Red or Blue team area immediately joins and confirms that team. Players can switch sides by clicking the other team area until the host starts the match. The player panel shows their team and still contains Operative/Spymaster selection and the role lock. Changing teams resets their role to operative and requires a fresh role lock. The host chooses a best-of format (1, 3, 5, 7 or a custom odd number through 99) and starts once everyone has locked in and both teams have at least two players.

Teams remain fixed throughout the match. Lobby roles and their locks carry into the first round without being reset. Later rounds retain the same roles and reopen readiness: players can keep their role, change it, or shuffle roles within their own team before locking in again. Roles cannot change during an active round. Each team needs exactly one spymaster and at least one operative. Everyone locks their role, then the host starts the round. Only the assigned spymasters receive the hidden key; only active-team operatives may guess.

Spymasters send a one-word clue and a count. The server rejects unrevealed card words, a card word embedded inside the clue, a clue that is part of a card word, and common plural/verb forms (for example MOON/MOONLIGHT, WAVE/WAVING and CHERRY/CHERRIES). The restriction covers unrevealed cards on either team, bystanders and the assassin. Revealed words are no longer restricted. Rejected clues leave the turn, guess banks and deadline unchanged. These are spelling checks; clues that connect by meaning remain allowed. Operatives can select multiple tiles up to their available guesses. Every operative has their own selection, shared live with teammates. Cards show how many people selected them and their names; the team panel lists each player’s choices. Number badges show your reveal order. Confirm reveals your own selection, not every teammate’s nominations. Confirm to reveal the contacts in order. A bystander, opposing agent or assassin stops the queue immediately; unprocessed contacts remain concealed and spend no guesses.

**Cumulative guesses:** new clue count + that team’s unused guesses from earlier turns, with no extra +1. Every revealed contact spends one guess. Unused guesses are banked when the turn ends, including after a wrong contact. Both banks reset for each new round.

**Word lists:** the host chooses **Standard / Extended** before starting the match. Standard uses the original 400-word English Codenames base pack. Extended (Field Notes) automatically combines Standard with our built-in Field Notes words, giving 499 unique words. Neither mode asks anyone to supply words. Guests see the selection, and all rounds use the same saved pool. See [docs/word-lists.md](docs/word-lists.md) for pool details and source attribution. Difficulty and history proposals are saved for future implementation in [docs/gameplay-roadmap.md](docs/gameplay-roadmap.md).

**Turn timers:** before starting the match, the host configures separate clue and guessing limits. Defaults are **90 seconds for the spymaster’s word and number** and **120 seconds for the operatives’ guesses and passing**. Use a preset, enter 5–1800 seconds, or set either timer to 0 for untimed play, then save the limits before starting. Limits stay fixed for the match. Each turn starts a fresh clue timer; submitting a clue starts a fresh guessing timer. Selecting or revealing a contact does not restart that timer. Choose **Strict** (the default) to pass automatically at zero and clear pending selections. Choose **Soft** to use zero as a reminder: the turn stays active, selections remain, and players can still submit a clue, reveal contacts or pass manually. The **Soft / Strict** toggle saves immediately before the match, without a separate save step. It preserves saved limits and any unsaved duration edits; saving or discarding those edits retains the selected mode. Duration changes still use Save time limits. The mode stays fixed during the match. Strict guessing expiry banks the unused balance; strict clue expiry preserves any guesses already banked for that team. All devices follow the same persisted server deadline, including after refresh or a server restart. Queued players still wait until the round finishes. Existing rooms created before this feature remain untimed until the host configures their next match.

The host can restart an active round from **Match details and rules → Restart round**. A restart deals a fresh board and clears that round’s clues, selections and guess banks, preserving teams, roles and the match tally. It does not admit queued players or count as a finished round.

Each finished round adds one win to the match tally. The next round retains the teams and score, reopens role selection, deals fresh words and alternates the starting team. The first team to a majority wins the match. The host can then open a new match in the same room, clearing the tally and allowing teams to change again.

**Leaving and rejoining:** Back to menu immediately releases a lobby visitor who has not chosen a team, including their name. Closing the tab or losing connection releases an unassigned seat after a 15-second reconnect grace period (the background sweep runs every five seconds). Selecting a team reserves the seat, team and role, whether or not the role is confirmed; returning to the menu or disconnecting shows an exclamation badge and keeps that seat. **Exit lobby** explicitly releases a reserved seat before the match or before a round. Participants in an active round keep their seats. Clicking the selected team area again unselects it and clears the role and readiness, returning the player to an individual bubble in **Choosing a side**. The main menu shows a prominent Rejoin room card with the room code and saved name. It survives a reload without automatically putting the player back in the lobby. Rejoining a released seat creates a fresh player if the name is still free; rejoining a reserved seat restores the existing player. Typing the same saved name and room code also resumes a reserved session. A name currently held by another player remains protected. If the host explicitly exits, the room announces their departure and starts the host recovery countdown. When the final player explicitly clicks Exit lobby, the room closes immediately and cannot be reopened with its code or invite. The final player’s saved Rejoin room card is cleared, and earlier leavers’ cards are removed on the next main-menu status check. Returning to the menu without explicitly exiting retains the existing seat/rejoin rules.

**Host recovery and inactivity:** when the host exits, the remaining players see “has left the lobby”; a lost connection is shown as “is disconnected.” Both start a visible 60-second countdown before host selection. If exactly one admitted player remains connected when it finishes, that player automatically becomes host. With several connected players, the host voting prompt opens after the countdown and a majority must vote for the same connected candidate. Waiting players cannot vote or become host. Returning with the saved player session before a replacement is chosen restores the original host and cancels the countdown or unfinished vote, including after an explicit exit; returning afterward restores the old host's player seat with its original team and role. Hosting does not reveal a spymaster key or change roles. Before a later round, the host can remove a player who has stayed disconnected for at least 60 seconds.

The public-room list refreshes every 10 seconds and when the app returns to the foreground. A room with no connected admitted players is hidden immediately on an explicit disconnect, or after the 15-second heartbeat window for a lost connection. Reserved seats can still rejoin by their saved session or room code during the reconnect window, and the room reappears when a player returns.

If nobody sends a player heartbeat for five minutes, the room ends and disappears from discovery. Rejoin and new-join attempts then report that the room ended, so players must start a new room. Public-directory browsing does not keep a room alive. The local server checks inactivity in the background even when nobody is polling. Presence and pending votes persist across server restarts; existing rooms get a migration grace period.

The server persists rooms in `.data/rooms.sqlite`. Rooms have a 24-hour maximum lifetime and also end after five minutes without player heartbeats. Browser refresh reconnects the same player using a per-tab session token; separate tabs/devices have separate players. Keep the player’s tab/session to reconnect after a match has started. New arrivals after the match starts enter a waiting queue. They choose and lock a team, and the host approves or declines their request. Approval during a round takes effect automatically when that round ends; waiting players cannot see the board or act in the game. Between rounds, approved arrivals can join immediately and choose their role before the host starts.

## Development

```sh
npm run dev
```

This starts the room service on port 8787 and the Vite UI with an API proxy. Open the Vite address printed in the terminal. `npm run dev:web -- --port 5173` and `npm run server:dev` can run separately. Change the room-service port with `FIELD_OFFICE_PORT` and its database path with `FIELD_OFFICE_DB`.

## Hosted play

The existing Site is hosted at `https://codenames-field-office-tk.nettedkelp129.chatgpt.site` under the user's November 28, 2026 hosting request. The cloud build uses the same room API and rules with a managed D1 database. Web and native clients on that server share room codes and public rooms. The Site allows anonymous connections so native apps can use it without ChatGPT sign-in; player session tokens still authorize room actions. Local Wi-Fi play remains available through Connection settings. Future publication and audience changes still require an explicit request.

`.openai/hosting.json` identifies the existing Site and the `DB` D1 binding. `npm run build` produces `dist/client/` and an ESM Worker at `dist/server/index.js`, with the client assets embedded. Database schema changes are authored in `db/schema.ts` and generated with `npm run db:generate`; commit the `drizzle/` SQL and metadata. The hosting pipeline applies those migrations. A static-only host cannot serve this multiplayer API.

## Expo / native development

```sh
npm start
npm run ios
npm run android
```

New native builds default to the hosted Site, so hosting, joining by code and public rooms work across internet connections. `EXPO_PUBLIC_ROOM_SERVER` can override that default at build time. Connection settings accepts another hosted or LAN address; local connections retain Wi-Fi discovery and phone hosting. The app shares the rules, connected client, UI, themes and vector artwork with web. Native sessions use encrypted storage and reconnect after app relaunch. Already installed apps need an updated build to receive the new default and connection flow. Android test APK generation and the generated iPhone project are documented in [docs/mobile-builds.md](docs/mobile-builds.md). Physical-phone testing and Apple signing remain separate from JavaScript export checks.

Build an installable Android test client with `npm run build:android`. Generate both native projects with `npm run native:generate`. Full Xcode is required to compile the generated iPhone project.

## Checks

```sh
npm test
npm run typecheck
npm run build
```

Tests cover banked guesses, ordered selections, host permissions, team/role locks, match tallies, majority wins, redacted views, independent player sessions, retries, concurrent changes and SQLite restart persistence.

## Structure

```text
apps/client/                         shared React Native UI and Vite entry
apps/server/                         HTTP API, SQLite LAN server, D1 Worker
packages/games/codenames/engine/      pure game rules and role projections
packages/games/codenames/wordpacks/   original word pack
packages/multiplayer/room.ts          pure rooms, permissions and match lifecycle
packages/multiplayer/client.ts        shared HTTP polling client and reconnect
packages/multiplayer/session.ts       legacy local adapter retained for tests
packages/platform/                   legacy local roster helpers/tests
db/ and drizzle/                     schema and versioned migrations
design/                              saved palettes, art, mockups and motion notes
```

Word-pack contents and source attribution are documented in [docs/word-lists.md](docs/word-lists.md). The prototype is an independent interaction study with original palettes and vector artwork. Regenerate the saved palette and vector exports with `node design/export-assets.mjs`; browser mockups are preserved.
