# Mobile build and feature checks

Date: November 27, 2026 (America/Toronto).

## Results

| Check | Result |
| --- | --- |
| Game, room, HTTP API, SQLite and client tests | 37 passed, 0 failed on the native source revision `94f3f61` |
| TypeScript and production web/server build | Passed |
| Android and iOS Metro/Hermes exports | Passed; these are JavaScript compilation artifacts |
| Local Android ARM64 release build | Passed; internal debug-key signature verified |
| APK metadata | `com.fieldoffice.prototype`, version 0.1.0 (1), minimum API 24, target API 37, ARM64 |
| APK installation and launch | Installed and launched on Pixel 7 / API 37 ARM64 emulator; process remained running, no recorded app exit or Android crash |
| Emulator display | Default host renderer blinked across the whole display. Restarted with software graphics; user confirmed it is stable. `npm run android:emulator` preserves that launch option |
| Physical Android phone | Not connected; installation, LAN permission prompt and physical-phone connectivity remain unverified |
| Standalone iPhone app | Blocked: full Xcode and an Apple signing team are not available on this Mac. Native source project generated; no installable IPA produced |

## Feature evidence

The automated checks cover board distribution, clue validation, role permissions, operative key privacy, ordered guesses stopping at a wrong contact, banked guesses plus new clue count without a bonus guess, per-player nominations, locked teams, per-round roles, host-only starts/restarts, match majority and rematches, revision conflicts, SQLite persistence, invitation links and secure-store restore/write ordering.

An actual local HTTP flow in a separate room (`ZMSUKE`) passed: host, three guests, team/role locks, round start, late join request and approval, host restart preserving the queue, assassin round end, admission of the fifth player and next-round setup. The user's room `2BUS9V` was not changed.

Browser checks used separate room `4FR3U3`: created a room, locked/unlocked a team, copied and verified the invitation URL, started the match, selected and locked a spymaster role, opened the privacy curtain and key, sent a clue, observed a recorded round score, and changed to operative for round two. The operative selected two cards, saw both nomination counts and their name, was prevented from adding a third, and confirmed the ordered contacts. The first was an opposing agent: the second stayed unrevealed, the turn ended and one unused guess was banked. A new invitation tab displayed the code pre-filled and the join form first. Light and dark themes and the 390 × 844 layout were checked; captures are saved in `design/mockups/revision-6/`.

The Android emulator window could not be attached to the automated UI controls. Installation, process lifetime and crash logs were checked, and the user verified that the graphics workaround stopped blinking. Browser interaction checks exercise the shared screens; they do not establish full native touch, keyboard, sharing or OS permission behavior.

## Artifacts and remaining work

- `builds/android/field-office-android-arm64-v8a-preview.apk`: installable internal Android test app built from `94f3f61`; JavaScript is embedded and Metro is not required.
- `builds/ios/field-office-ios-source.zip`: generated Xcode project plus committed shared source, identified by `BUILD-SOURCE.json`; source code, not an IPA.
- `builds/native-js/`: successful Android and iOS JavaScript exports, not installable applications.
- `builds/build-manifest.json`: artifact checksums and source revisions.

Additional timer and role work arrived in the shared workspace during these checks. Those edits were preserved and excluded from this mobile build's recorded source revision. Rebuild and recheck after that work is committed before claiming the APK contains it.

To finish the requested standalone iPhone app, install full Xcode, complete its first launch, connect an iPhone and configure an Apple signing team, then run `npm run build:ios:device`. This builds and installs a Release app with embedded JavaScript. Confirm native room creation/join, LAN access, safe areas, keyboard handling, secure session restoration, invitations, touch selections and a complete match on both physical platforms. The earlier Android Chrome LAN issue is not confirmed resolved by these emulator checks.

All builds and tests in this update were local. No hosted site, cloud build or app-store submission was started.
