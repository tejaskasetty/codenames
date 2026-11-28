# The Field Office · Design archive

The saved design direction combines premium tabletop materials with vintage espionage: warm paper, ink, dossier markings, subtle grain and restrained original spy illustrations. This folder belongs to the source repository and should stay with the project.

## Color palettes

- `palettes/color-palettes.svg` — editable visual swatch sheet for both themes and the shared card reveals.
- `palettes/color-tokens.json` — portable machine-readable colors, typography, breakpoints and motion values.
- `palettes/colors.css` — reusable web custom properties.
- The implementation source of truth is `apps/client/src/theme/tokens.ts`; reveal colors are in `AgentCard.tsx`.

**Classified dossier / light** pairs ivory `#EEEBE3` and paper `#FAF7EF` with ink `#2B302C`, muted red `#A33D32` and navy `#365C70`.

**Night operations / dark** uses charcoal green `#1C2422`, field surfaces `#26302B`, warm cream `#EEE9DC`, muted coral `#E38D7A` and blue `#89B2C2`. Operative cards remain warm paper to preserve the tabletop feeling.

Revealed cards use consistent red `#A5483A`, blue `#3A6175`, bystander `#B3A382` and assassin `#29312A` fills, with warm white text `#FFF8E9` in both themes. Agent identities also have labels and icons; color is not the only cue.

## Saved mockups

`mockups/revision-7/` adds actual Android emulator captures (1080 × 2400): the shared entry, corrected on-screen keyboard layout, public-room cards and a joined guest lobby.

`mockups/revision-5/` adds host approval and the mobile waiting room. `mockups/revision-4/` adds the room invitation and copy/share controls. `mockups/revision-3/` contains the connected host/join, room code, locked teams, round roles, ordered contact selections and shared match tally. `mockups/revision-2/` preserves the earlier local lobby and multi-selection flow, including aligned clue tickets and cumulative guess counts. The original six captures at `mockups/` are preserved as the first design study (the seeded ORBIT · 2 table). Names identify viewport/theme/role or interaction. The final shared-selection desktop captures use 1440 × 1050; phone captures use 390 × 844. Some lobby and round-flow references use the available browser window or a full scrolling capture. Captures reflect those viewports; the live screen can scroll.

These are visual references. The interactive source remains authoritative for game rules, animation and responsive behavior. Refresh captures when the design changes.

## Original artwork

Native launcher artwork is saved in `assets/native/`: the editable `icon.svg` and `adaptive-icon.svg`, plus their 1024px PNG exports. `npm run native:assets` regenerates them from the original mark. Phone-sized light-theme and dark-theme selection checks from November 27 are saved in `mockups/revision-6/`.

- `artwork/field-office-mark.svg` — geometric keyhole/diamond brand mark.
- `artwork/red-agent.svg`, `blue-agent.svg`, `neutral-agent.svg` — editable, transparent field insignia.
- `artwork/assassin.svg` — original assassin emblem.
- `artwork/icons.svg` — reusable SVG symbol sprite for the interface icons.
- `artwork/paper-grain.svg` — procedural texture used by the web treatment.
- `apps/client/src/components/Marks.tsx` contains the shared vector drawing source. `SvgPrimitives` selects a native or browser renderer.

All artwork was drawn for this prototype. No official Codenames logos, cards or artwork are bundled. The word pack is independently assembled at `packages/games/codenames/wordpacks/field-notes.ts`.

## Typography and layout

- Editorial headings: Georgia/system serif, 51px desktop and 36px phone.
- Interface: DM Sans on the web with system sans fallbacks; system sans on native.
- Dossier labels: Courier/system monospace with tracked capitals.
- Five columns preserve the 5 × 5 table on every screen. Card text scales to fit compact widths.
- Content maximum: 1512px. Desktop sidebar: 310px. Below 1080px it stacks; below 760px a compact clue strip and selected-contact confirmation dock support touch play.
- Themes share structure, spacing, art and interaction. Dark mode is a material/color shift.

The web font stylesheet is a progressive enhancement from Google Fonts; system fallbacks keep the game usable offline. Font binaries are not included. Avoid treating the small archival labels as a template for body text.

## Physical motion

- Deal: 560ms per card, 25ms stagger, eased overshoot, a 45px rise and slight rotation.
- Select/hover: 5px/3px lift and layered shadow.
- Reveal: 640ms vertical-axis 3D flip with hidden back faces.
- Clue: a horizontal, stationary paper ticket with a fixed-width count area and divider. The original tilt was removed after visual feedback about alignment.
- Rematch: new board/identities with a fresh staggered deal and alternating starting team.
- System reduced motion is respected; the field manual also exposes an override. Reduced motion removes dealing/flipping movement.

## Team setup and selection

The connected entry separates hosting from joining by code. A room invitation includes `?room=CODE`; it highlights the invited room and puts its pre-filled join form first. The lobby exposes Copy invite link and a native share sheet where supported. Full selectable links provide a fallback when clipboard access is unavailable. The lobby uses the same paper, team washes, serif headings and original marks as the board. Each person controls their own team choice and lock. The host controls the best-of format and starts the match. A Waiting players control surfaces new arrivals during play. The waiting room keeps the board private, shows the current tally, and offers a team request; the host approves admission for the end of the round. Match details includes a host-only restart confirmation that preserves roles and tally. Teams then remain fixed, while every round reopens role selection and team shuffling. A shared tally tracks round wins and the majority needed for the match. Assigned roles replace the former authority-changing view switch; only spymasters receive the key.

Cards also show a team nomination count and selector names. On narrow cards names can truncate; the team-selection panel keeps the full names and per-player choices readable. Each operative controls their own selection. Numbered selection badges and the ordered contact list show that player’s reveal sequence. Selection is capped at the actual guess balance. The primary action confirms all selected contacts; a wrong reveal ends the queue. Touch layouts have a confirmation dock. Numeric available/total counts and a new-clue-plus-carried-over breakdown replace the fixed decorative pips.

## Regenerate exports

From the project root:

```sh
node design/export-assets.mjs
```

This regenerates palettes and artwork. It preserves the browser mockups and design notes.
