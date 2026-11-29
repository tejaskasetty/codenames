# Standard and Extended word lists

Implemented November 28, 2026. In the lobby, the host chooses a two-option **Standard / Extended** toggle. Guests see the saved selection. It stays fixed throughout the match, including restarts and later rounds, and can be changed after opening a new match.

- **Standard** (new-room default): the original 400-word English Codenames base collection.
- **Extended (Field Notes)**: the automatic union of Standard and the independently assembled 132-word Field Notes collection: **499 unique words** after overlapping entries are removed. The user explicitly chose combined lists rather than an extra-only pool.
- There is no manual word-entry field, upload, Save custom words step or required host/player input. Choosing the toggle is sufficient.
- Each round draws 25 distinct entries from the selected pool. Identities are shuffled independently. This is collection selection, not a difficulty mode.
- Existing active boards are not changed. Legacy room records without a selection resolve to Extended, retaining access to their Field Notes words; future boards use the combined pool.
- Room settings persist with the canonical room JSON, so the server, browser and native clients share one pool across reconnects and server restarts. No external word service is needed during play.
- Clue checks cover compounds in the official collection such as ICE CREAM and their components; joining the words or using common forms of a component does not bypass unrevealed-card restrictions.

## Previous behavior

Before word-list selection, each new multiplayer round randomly drew 25 entries from the built-in 132-word Field Notes collection. Team identities were shuffled separately. Nobody supplied words. The new Extended mode preserves automatic dealing while adding the standard collection to that pool.

Persisted manual-entry fields from the intermediate draft are ignored when resolving the selected pool and are stripped from room projections and subsequent commands. They cannot add entries to either collection. Existing dealt boards remain unchanged.

## Standard pack provenance

The snapshot is the `Codenames` base-pack array served by [CGE's official online game](https://codenames.game/), retrieved November 28, 2026. It contains 400 distinct entries. Duet and bonus collections in the same asset are excluded. It is the original online base pack, not a claim to contain the revised 2025 tabletop collection.

Public English data asset:

https://cdn2.codenames.game/cno/84e7e08c8f098fae259cc9849b641ab3e14ee49f/_next/static/chunks/2fey_6jumjw2k.js

The official pack manifest identified `./words/en.json` and the base-pack name `Codenames`. The list is checked into `packages/games/codenames/wordpacks/standard.ts` as data; no publisher artwork, scripts, application code, Duet or bonus packs are copied.

SHA-256 of the ordered words joined with line breaks and a trailing line break:

`d681d6af295938eb3a1bb1dec53045df11fdcd9e1251c657fdbc07c9c2c9aed9`

See [gameplay-roadmap.md](gameplay-roadmap.md) for deferred difficulty, vocabulary and history proposals.
