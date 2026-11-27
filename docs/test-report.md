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


## Latest local regression: rooms and countdown modes

November 27, 2026. Source: `70ac7f0` plus the current local changes. These results cover the current web/server source and shared Android/iOS JavaScript, rather than the older installable APK described above.

### Whole-game multiplayer checks

- All 61 automated game, room, API, SQLite, invitation and client tests passed.
- All 25 live HTTP scenarios passed on an isolated LAN server. Coverage includes five independent identities, role/key permissions, invalid actions, concurrent nominations and reveals, idempotent retries, host restart, approved/declined late joins, admission at a round boundary, natural agent victory, match majority/reset, and real strict clue/guess expiry.
- Three real outage/recovery checks passed: four clients entered reconnecting and rejected actions while the server was stopped; a server restart preserved their identities, board, scores, selections and deadline; a fresh client resumed the saved identity without duplicating its seat.
- Independent browser sessions in rooms `TSUGWT`, `7XTSGN` and `LWYGVW` verified invitations, clickable team areas, role locks, duplicate-spymaster prevention, a role swap before round two, private key access, teammate-only nominations, confirmation of only the actor's selection, refresh restore, host restart, queue approval/reapproval/decline, deferred admission, subsequent play, a full match, majority result and reset. Concurrent state changes produced the intended review-and-retry conflict instead of overwriting newer state.
- Light/dark theme switching passed. The 390 × 844 lobby, public directory and operative game had a 390-pixel document width, with no horizontal overflow. Mobile sticky confirmation revealed a selected contact after a soft timer reached zero, and manual passing banked the remaining guess. Browser console error logs were empty in the checked sessions. Reduced-motion checkbox state is now exposed correctly to accessibility tools.

### Guest Best-of-N summary

Guests see the host's selected Best of N directly before Time for each turn. Browser checks confirmed the two sections are adjacent, updates from Best of 3 to 5 and custom 9 synchronize, and guests have no format controls. The summary remains visible before later rounds and at the phone breakpoint.

### Public and private LAN rooms

New rooms default to Private; existing stored rooms without visibility remain private. Public rooms appear on the same server's join screen, and guests join by entering a name and choosing the room without typing a code. The directory updates automatically and on refresh. Making a public room private removes it from discovery, while code/invite joins remain available. The host can change visibility in the lobby or during play; guests cannot. An active public room still sends new arrivals to the same host-approved queue and admits them at the round boundary.

Automated tests verified private/legacy/expired/full rooms are omitted, directory responses contain only the exact summary fields, board access still requires a player session, visibility persists in SQLite after restart, and different servers have separate directories. Browser checks verified public hosting, discovery, direct joining, visibility switching during play, and late admission.

Discovery uses the LAN room server address; it does not scan for other servers. Phones must open the printed LAN URL, or configure that address in the native app.

### Soft and strict countdowns

The host saves the mode with the clue/guess limits before starting a match. Strict remains the default, with 90-second clues and 120-second guessing stages. Guests see a read-only summary, and mode/limits stay fixed during the match.

Soft mode reaches zero with a reminder and keeps the turn active. Live browser checks accepted an overdue clue, started a fresh guessing timer, preserved the guessing turn at zero, accepted a contact selection/reveal, and allowed manual passing with the remaining balance banked. These checks also passed through the phone-size confirmation control. Automated checks verified overdue soft state survives SQLite/server restart, retains pending selections and accepts late actions.

Strict mode automatically passed a zero-time clue stage and a zero-time guessing stage in the browser; the latter banked two unused guesses. Existing strict deadline/concurrency tests and live timeout scenarios still passed. Legacy rooms without a timer-mode field retain strict behavior.

### Build validation and limits

TypeScript, the production web/server build and `git diff --check` passed. Final Android and iOS Metro/Hermes JavaScript exports passed. These exports are not installable APK/IPA builds; the existing APK has not been rebuilt with these changes, and current physical-phone/native OS interactions remain unverified.

The isolated QA server and test tabs were closed. The main local server was restarted on port 8787 with persisted rooms intact. Its public-directory endpoint returned HTTP 200. No hosted site or cloud/mobile build service was changed.
