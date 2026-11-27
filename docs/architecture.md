# Architecture and multiplayer handoff

## Implemented

- React Native UI rendered on the web through React Native Web, with an Expo entry for iOS/Android.
- Shared light/dark tokens, reactive layouts, touch/mouse controls, and keyboard-operable buttons.
- Pure TypeScript rules: 9 starting-team agents, 8 opposing agents, 7 bystanders, 1 assassin; clue count plus one guess; turn changes; either team's final-agent victory; assassin loss; rematch.
- A session interface and a local in-memory implementation. The UI renders `GameView`, not canonical `GameState`.
- `projectGame` removes hidden identities from operative render models. Finished games disclose the key for inspection.
- Original inline vector artwork and a separately maintained word pack. No image or font downloads are required for the game rules or native UI.

The opening example is intentionally seeded, with ORBIT · 2 supplied. All rematches use a fresh shuffle, begin at clue entry, and alternate the starter. UI selections, modal state, theme and animation preferences remain outside the rules engine.

## Local privacy boundary

This is a trusted single-device prototype. Both teams' identities exist in local memory. The spymaster switch has a privacy interstitial, but it is not authorization or a security boundary. Operatives cannot use the UI to guess from spymaster mode. Clue spelling/count and exact unrevealed-word restrictions are validated; whether a clue is semantically legal is decided by players.

Do not deploy this local adapter as a competitive network game's source of truth. Merely hiding identities with styles would expose the key. The future authoritative server must own all identities and send only authorized projections.

## Planned LAN / cloud implementation — not built

1. Implement a server-backed `GameSession` using the same rules and view types. Keep room/connection logic out of the game screen.
2. Authenticate each participant and assign team/role on the server. Derive authorization from the connection, never from client-supplied role or team fields.
3. Validate every `ClientCommand` against a game revision, deduplicate command IDs, and reject stale/unauthorized actions. Use cryptographic shuffling for competitive games.
4. Broadcast redacted operative projections and full spymaster projections only to the authorized clients. Treat rematch as a server command too.
5. Add rooms, host/join, reconnect snapshots, player presence and readiness. The same service can listen on a LAN address or behind HTTPS/WSS in the cloud.
6. Add invitations/QR codes after room hosting exists. A Vite network preview is not a synchronized LAN game.

No sockets, cloud storage, accounts, room codes, QR invitations, online presence, or background servers are simulated in the UI.

## Motion and presentation

Cards deal with staggered eased motion, lift on selection, and rotate around their vertical axes on reveal. Artwork is original geometric SVG. The UI respects the system's reduced-motion preference and exposes a session override. A rematch mounts a new board to replay the deal. Native components and Animated are used rather than web-only card components.

The web stylesheet adds paper grain, focus rings and progressive hover effects. System fonts provide offline fallbacks. Browser-only APIs are platform guarded. Native fonts use platform families. Native apps still need device QA, safe-area/keyboard review, haptics, and packaging before release.
