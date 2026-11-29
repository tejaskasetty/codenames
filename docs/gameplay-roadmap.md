# Gameplay proposals for future implementation

Recorded November 28, 2026. These difficulty, vocabulary and history changes are deferred; they are not active game rules. Standard / Extended word-list selection is implemented separately in [word-lists.md](word-lists.md).

## Strategic difficulty

- Easy: include some useful same-team pairs or triples, without making the entire team one obvious theme. Keep unrelated words and distractors so players cannot infer the key from categories alone.
- Standard: draw words and assign identities independently at random, matching the current dealing behavior.
- Hard: spread related meanings across friendly agents, opposing agents and bystanders so broad clues risk helping the other team. Include occasional assassin ambiguity, with comparable challenge for both teams.
- Keep the 9 / 8 / 7 / 1 identity distribution and alternating starting teams. Difficulty must not expose unrevealed identities.
- Curated semantic tags and balanced generation are a proposed approach. Evaluate generated boards with human playtests before choosing a final algorithm.

## Vocabulary difficulty and collections

- Offer Familiar, Mixed and Advanced vocabulary independently of strategic difficulty. Hard strategy should remain available with familiar words.
- Word collections remain a separate choice: original English standard pack, built-in Field Notes and future themed packs. The current Extended option is automatic and does not ask players or the host to supply words.
- The implemented Standard / Extended toggle selects the word pool only. It does not imply an easier or harder team arrangement or change timers, clue validation or guess banking.

## Play history

The user clarified that “previous round” means the **previous completed team turn**, not the previous 25-word board.

- Easy / Standard proposal: show the full public log for the current board.
- Hard proposal: show the current turn and the immediately preceding completed team turn. A turn groups its clue, guesses and pass or timeout; a wrong guess or exhausted allowance also ends the group.
- Always keep the live clue, clue number, remaining allowance and timer visible.
- Retain the complete authoritative log for review once the board ends, and archive finished-board logs across the match rather than retaining only result summaries.
- Add explicit board and turn identifiers to log entries. Enforce any live-history restriction in server projections, including reconnects and waiting-player admission.
- Current behavior: the current board's complete log exists in game state, the UI shows the last three entries, and earlier boards retain result summaries only.

## Interaction baseline

Selecting a tile is a reversible nomination until confirmed. Clicking it again removes only that player's nomination, spends no guesses, and leaves teammates' nominations intact. Reselecting appends it to that player's reveal order. Revealed cards remain revealed. These behaviors were checked with a browser operative and four authenticated simulated participants.
