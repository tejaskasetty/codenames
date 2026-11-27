# Codenames · The Field Office

A local, pass-and-play UI prototype with a premium tabletop / vintage espionage style. One React Native + TypeScript screen is shared by the Vite web entry and the Expo iOS/Android entry. Original geometric artwork and an independently assembled everyday-word pack are included.

## Run locally

```sh
cd /Users/tejaskasetty/mind_palace/work/games
npm install
npm run dev
```

Open the printed localhost URL. `npm run dev -- --port 5173` selects a port. Other devices on the same Wi-Fi can open the printed Network URL, but **each device has its own independent game**. No multiplayer server is implemented.

The opening board has the clue **ORBIT · 2**, ready for operative guesses. Select a word, then **Confirm contact**. A correct contact leaves the turn open; a bystander or opposing agent ends it. After the turn, pass the device to the next spymaster, open the key, enter a clue and number, then pass back to the operatives. A rematch deals a fresh board and alternates the starting team.

**New game** begins from clue entry. The game is held in memory; reloading resets the table. Theme preference is saved in the browser when storage is available. Help includes reduced-motion controls and a field manual.

## Expo / native development

```sh
npm start
npm run ios
npm run android
```

The shared entry is `index.ts`, and configuration is in `app.json`. Use a compatible Expo Go client or native development build. The web prototype is browser-tested; native bundle checks do not replace testing on iPhone and Android hardware. There are no app-store packages or native release builds yet.

## Checks and web build

```sh
npm test
npm run typecheck
npm run build
npm run preview
```

The static build is `dist/`. It can be served by any static host. Vite resolves React Native to React Native Web. Original vector drawings use a small browser/native SVG backend with the same paths; Metro uses react-native-svg on mobile.

## Structure

```text
apps/client/App.tsx                   shared game screen and local UI state
apps/client/src/components/           tactile cards and original SVG artwork
apps/client/src/theme/                shared light/dark tokens and web enhancement
packages/games/codenames/engine/      pure rules, role projections, rule tests
packages/games/codenames/wordpacks/   independently assembled word pack
packages/multiplayer/session.ts       session interface and in-memory local adapter
docs/architecture.md                  boundaries and future multiplayer plan
design/                              palettes, editable SVG art, UI captures, design notes
```

No official Codenames word lists, artwork, or logos are included. This prototype is an independent interaction study and is not affiliated with the commercial game.

Both themes, reusable color tokens, original illustrations, desktop/mobile mockups, and the motion/layout specifications are saved in `design/`. Regenerate the palette and vector exports with `node design/export-assets.mjs`.
