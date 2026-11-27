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

Each player chooses Red or Blue and locks in. They may unlock and change sides before the match starts. The host chooses a best-of format (1, 3, 5, 7 or a custom odd number through 99) and starts once everyone has locked in and both teams have at least two players.

Teams remain fixed throughout the match. Before every round, players choose their own roles or shuffle roles within their own team. Each team needs exactly one spymaster and at least one operative. Everyone locks their role, then the host starts the round. Only the assigned spymasters receive the hidden key; only active-team operatives may guess.

Spymasters send a one-word clue and a count. Operatives can select multiple tiles up to their available guesses. Every operative has their own selection, shared live with teammates. Cards show how many people selected them and their names; the team panel lists each player’s choices. Number badges show your reveal order. Confirm reveals your own selection, not every teammate’s nominations. Confirm to reveal the contacts in order. A bystander, opposing agent or assassin stops the queue immediately; unprocessed contacts remain concealed and spend no guesses.

**Cumulative guesses:** new clue count + that team’s unused guesses from earlier turns, with no extra +1. Every revealed contact spends one guess. Unused guesses are banked when the turn ends, including after a wrong contact. Both banks reset for each new round.

The host can restart an active round from **Match details and rules → Restart round**. A restart deals a fresh board and clears that round’s clues, selections and guess banks, preserving teams, roles and the match tally. It does not admit queued players or count as a finished round.

Each finished round adds one win to the match tally. The next round retains the teams and score, reopens role selection, deals fresh words and alternates the starting team. The first team to a majority wins the match. The host can then open a new match in the same room, clearing the tally and allowing teams to change again.

The server persists rooms in `.data/rooms.sqlite`. Rooms expire 24 hours after creation. Browser refresh reconnects the same player using a per-tab session token; separate tabs/devices have separate players. Keep the player’s tab/session to reconnect after a match has started. New arrivals after the match starts enter a waiting queue. They choose and lock a team, and the host approves or declines their request. Approval during a round takes effect automatically when that round ends; waiting players cannot see the board or act in the game. Between rounds, approved arrivals can join immediately and choose their role before the host starts.

## Development

```sh
npm run dev
```

This starts the room service on port 8787 and the Vite UI with an API proxy. Open the Vite address printed in the terminal. `npm run dev:web -- --port 5173` and `npm run server:dev` can run separately. Change the room-service port with `FIELD_OFFICE_PORT` and its database path with `FIELD_OFFICE_DB`.

## Hosted play

The cloud build uses the same room API and rules with a managed D1 database. A shared code connects independent devices opening the same hosted site. Development is currently local/LAN only. The previously hosted copy has been restricted to owner-only access; full unpublishing has not been confirmed. Publish or use a hosted build service only after an explicit user request. Local Wi-Fi play does not depend on cloud access.

`.openai/hosting.json` identifies the existing Site and the `DB` D1 binding. `npm run build` produces `dist/client/` and an ESM Worker at `dist/server/index.js`, with the client assets embedded. Database schema changes are authored in `db/schema.ts` and generated with `npm run db:generate`; commit the `drizzle/` SQL and metadata. The hosting pipeline applies those migrations. A static-only host cannot serve this multiplayer API.

## Expo / native development

```sh
npm start
npm run ios
npm run android
```

Set `EXPO_PUBLIC_ROOM_SERVER` to the shared room server’s full HTTP/HTTPS address, or enter it on the native host/join screen. On a physical phone, localhost points to that phone: use the computer’s LAN address or the hosted site instead. The app shares the rules, connected client, UI, themes and vector artwork with web. Native sessions use encrypted storage and reconnect after app relaunch. Android test APK generation and the generated iPhone project are documented in [docs/mobile-builds.md](docs/mobile-builds.md). Physical-phone testing and Apple signing remain separate from JavaScript export checks.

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

No official Codenames word lists, artwork or logos are bundled. The prototype is an independent interaction study. Regenerate the saved palette and vector exports with `node design/export-assets.mjs`; browser mockups are preserved.
