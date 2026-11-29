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


## Public-room emphasis, clue checks and rejoining

November 27, 2026. Source: `fc4b16f` plus current local changes.

### Public-room visibility

The directory now has a tinted blue panel, a 29-pixel heading, room-count badge, accented cards and filled Join buttons. Refresh is a secondary text action. Dark/light desktop layouts and the 390 × 844 phone layout were visually checked, with no horizontal overflow. The join behavior is unchanged.

### Clue spelling checks

The server rejects exact unrevealed card words, either direction of literal containment, and common plural/verb forms. Regression cases include MOON/MOONLIGHT, MOON/HONEYMOON, STONE/TONE, CHERRY/CHERRIES, WAVE/WAVING, BURY/BURIED/BURYING, doubled consonants and the repeated-letter example BURRYING. Checks cover cards of either team, bystanders and the assassin. Revealed card words stop restricting clues. These are deterministic spelling checks; they do not adjudicate whether a clue is semantically too obvious.

A live browser in isolated room `2324TQ` rejected MAPLEING for MAPLE with a specific error and kept the clue stage active. A valid CONNECTION clue was then accepted. API tests confirmed rejected clues preserve the full projected room, including revision, deadline, banks and history.

### Leaving and rejoining

All 74 automated tests passed, including authenticated departure, protection of other players' names, unlocked-name release, locked-seat preservation, waiting-player behavior, host transfer, SQLite restart of an empty lobby, saved rejoining after reload, same-name reserved-session resume, safe retry after a lost leave response, and returning to the saved server address.

Four independent browser sessions in `2324TQ` verified removal from the roster after an unlocked departure; rejoining both through the new card and the normal name/code form; reserved role/team locks after reload; and host transfer after an unlocked host left. During play, leaving and rejoining preserved an operative's selected MAPLE card and the original running guessing clock. A full best-of-three match was completed and reset; leaving without relocking then released the name, and rejoining returned to team selection without an error. Names belonging to another current player remain protected by the server tests.

At 390 × 844, solo public host `Phone return` left room `27EDYP`, saw the previous-room card, reloaded the main menu and successfully rejoined the same code as host. The empty public lobby was hidden while vacant. No horizontal overflow or browser console errors were observed in the checked sessions.

### Build and runtime

TypeScript, the production web/server build, Android/iOS Metro/Hermes JavaScript exports and diff whitespace checks passed. The exports are compilation artifacts, not new APK/IPA builds. Physical-phone and native OS interactions were not tested in this pass. Test tabs and the isolated server were closed. The main local server was restarted on port 8787 with these changes and its existing SQLite database. No hosted service was changed.


## Host recovery and room inactivity

November 27, 2026. This commit was assembled separately from the concurrent LAN-discovery work and validated in an isolated copy of its exact source.

### Host disconnection and replacement

The server records authenticated player heartbeats separately from game revisions. After a 60-second host grace period, connected admitted players are prompted to choose a new host. A candidate needs a majority of the players still connected. There is one replaceable vote per voter; ties wait for agreement, and waiting players cannot acquire host privileges. If the host returns before a majority is reached, the vote is cancelled. After replacement, the old host rejoins as a regular player with the original team and role.

Atomic activity guards prevent replacing a host whose reconnect races the deciding vote. Hosting preserves the board, selections, score, teams, roles and stage deadline, and grants no spymaster key. Before a round, the host can remove a player who has stayed disconnected for at least 60 seconds so an absent reserved seat can be managed.

Live browser room `3FW83D` verified the initial reconnect grace, prompt cancellation on a quick host return, a fresh grace period on departure, and majority voting. One vote did not transfer hosting; two votes from three connected players elected Recovery Cy. The original host rejoined without host controls and retained the Red team.

### Everyone disconnected

Five minutes without a player heartbeat ends the room, clears its stage deadline and removes it from discovery. A background server sweep applies this even when no player is polling. Saved sessions and new joins receive HTTP 410 with an explicit room-ended message; they cannot revive the room. Anonymous directory requests and invalid sessions do not keep it alive. Existing stored rooms get a fresh migration grace period instead of being closed immediately on upgrade.

In the live browser flow, all four reserved players left `3FW83D`. After 554 seconds offline, both a saved Rejoin attempt and a new-name join were rejected with the room-ended message. The saved rejoin card was cleared. Deterministic boundary tests verify the exact five-minute cutoff, a reconnect just before it, and a heartbeat racing closure.

### Validation

All 92 tests in the isolated commit source passed. They include the earlier clue, lobby, timer, join-queue and rejoining checks, plus vote eligibility, ties, changing votes, host return, player-authenticated presence, disconnected candidates, guard races, pre-round cleanup, and SQLite restart persistence for votes and inactivity deadlines. Presence-only changes are delivered without bumping game revisions, and backgrounding during a command does not leave the resumed client busy.

TypeScript and the production web/server build passed for that isolated source. Android and iOS Metro/Hermes exports also passed; these are JavaScript compilation artifacts, not installable APK/IPA builds. Physical native-device interactions were not tested. No hosted service was changed.


## Native Android and LAN discovery checkpoint

November 27, 2026. The Android app is named **Codenames**. Its current installable test APK is `builds/android/codenames.apk`; build products and signing credentials remain outside Git.

### Native UI evidence

The user explicitly authorized ADB/UIAutomator for the Android emulator. Native checks covered the Nearby devices permission, entry rendering, host/join text inputs, public/private controls, the public-room directory, and joining the listed public QA room as a distinct player. The on-screen keyboard initially covered the host-name field; Android keyboard avoidance was corrected and the focused field was visibly checked above the keyboard. The default graphics renderer blinked across the full display; software rendering was confirmed stable by the user. Native captures are saved in `design/mockups/revision-7/`.

### Automatic discovery and physical phone

Computer room services announce `_fieldoffice._tcp` with the application/protocol marker. Native clients collect public rooms across discovered hosts, retain the correct server with each room, and locate code-only rooms without transmitting credentials to other hosts. The native entry shares the normal host/join layout; a manual address is only available in collapsed Connection settings. macOS uses its system Bonjour publisher, with the JavaScript Bonjour implementation for other platforms.

The native Bonjour advertisement was resolved in a separate macOS process. Android emulator UI checks used the virtual-network fallback under Connection settings. The user then installed the APK on a physical Android phone and confirmed hosting works after connecting the phone to Wi-Fi. This is user-confirmed physical hosting through a reachable computer service, rather than a completed automated physical-device match.

### Current boundary and next requested feature

This checkpoint still needs a running room service on a computer. A phone can create and control a room on that service, but cannot yet run the authoritative LAN server itself. Independent phone hosting, without a laptop, is the next requested feature. iPhone compilation/signing also remains dependent on full Xcode and an Apple signing setup.

### Validation

All 95 automated checks passed. TypeScript and the production web/server build passed. The renamed ARM64 Android APK built successfully, its signature verified, its application label was checked as Codenames, and it was installed over the previous emulator build. No hosted site, cloud build or app-store submission was started.


## Phone hosting and cross-host LAN discovery — November 27, 2026

- All 114 automated tests passed at the final verified build snapshot, including real TCP requests with fragmented UTF-8/chunked JSON, request limits, authenticated joins, persistent phone SQLite sessions, stale-update/presence guards, public-only cross-host directories and explicit lobby departure.
- TypeScript, production web/server builds, local ARM64 Android release build and APK signature verification passed. No cloud build or deployment was used.
- Installed the APK in the Android API 37 emulator. Hosted public room BVUD5Q directly on Android (`10.0.2.16:8787`). Its `/api/health` returned `x-codenames-host: device`; Android NSD registered `_fieldoffice._tcp` with the expected app/protocol TXT records and phone IP/port.
- Restarted/reinstalled the app without clearing data: the phone listener and original room/player session returned. The invitation points to the hosting device, rather than a laptop backend.
- A browser loaded the embedded web client directly from Android through an ADB port forward, found the public room, joined, selected Red team and locked its operative role. The native host displayed the shared roster and lock. Two additional API clients joined and selected/locked Blue roles against the same Android server. No computer game API was involved in these joins.
- The macOS OS Bonjour browser resolved the existing computer service. Raw Node multicast browsing on this Mac did not find it, so macOS browsing/advertising use `dns-sd` through the OS daemon.
- Physical phone-to-phone multicast discovery remains a manual acceptance check. The emulator's virtual network and ADB forwarding demonstrate transport and UI, not router multicast reachability. Test on two physical devices on the same non-isolated Wi-Fi with local-network permission enabled.
- This version hosts while the app stays open. No background-service guarantee or server migration between devices is implemented. The shared iOS implementation is prepared but no signed iPhone binary was built.

The updated test APK is `builds/android/codenames.apk` (27,559,316 bytes), SHA-256 `9f5d6507428a0186ffb764392d3a177c34ad64d6a6c96f773b0e24fd8e939b27`. Build/source metadata are beside it. Android screenshots are saved in `design/mockups/revision-8/`.


## Lobby presence, explicit exit and host countdown

November 27, 2026. Lobby visitors without a team release their name and seat immediately through Back to menu or Exit lobby. A closed tab or broken connection gets a 15-second reconnect grace period, followed by cleanup on the five-second server sweep. Players on a team keep their seat and role while disconnected, whether or not the role was confirmed; an exclamation badge identifies the reserved seat. Exit lobby explicitly releases it before play or before a round. Rejoining remains available from the main menu. Individual name bubbles show players choosing a side, with removal controls for the host. Clicking the selected team clears the team, role and readiness.

### Host exit and replacement

An explicit host exit announces “has left the lobby” and starts a visible 60-second countdown. A disconnected host gets the corresponding connection notice and countdown. With multiple connected admitted players, the voting prompt opens only after the countdown; a majority must agree. A sole remaining connected participant becomes host automatically after the countdown. Waiting players cannot vote or host. A returning disconnected host cancels unfinished recovery, while a host who explicitly released their seat must rejoin as a fresh player. A stale in-flight heartbeat from a released host cannot cancel the vacancy.

Browser room `UMKDPE` verified selected-team deselection, role/readiness reset, visible name bubbles, immediate unassigned departure, a closed unassigned tab freeing its name, disconnected reserved seats, explicit seat release, and saved rejoining. A real 60-second disconnection countdown promoted Ada automatically; the old host returned without host controls and retained the original team.

In browser room `LGKX3L`, Exit Host explicitly exited. Both remaining sessions saw the departure announcement and countdown with no voting control available. After the full countdown, the voting prompt opened automatically. One vote did not transfer hosting; two votes elected Bo and preserved the remaining players’ teams and roles.

### Validation

All 109 automated tests pass in the isolated local-server source, which includes the committed branding and discovery baseline plus these lobby changes. Tests cover cleanup and reconnect races, SQLite heartbeat guards, role-independent seat reservation, authenticated and deduplicated team deselection, the exact host countdown boundary, explicit departure voting, sole-player fallback, host reconnect and stale heartbeats after exit. TypeScript and the production web/server build pass. Pending native-hosting and LAN edits from the other chat remain in the shared workspace and are excluded from this local-server snapshot. No physical native-device or hosted-service deployment was performed for this change.

The local web services on ports 8787 and 8789 were restarted with their existing databases. The directory on 8787 discovered a public fixture on 8789 via OS Bonjour, kept its private fixture hidden, and resolved both public/private room codes to the correct host. A browser selected the remote room from the directory and reached its actual host address with the room code and entered name preserved. Final APK installation and `/api/health` from Android passed after the latest integrated lobby/recovery changes.


## Final explicit lobby exit

November 27, 2026. The last explicit Exit lobby closes the room immediately when no players or waiting requests remain. The server persists the closure with an empty-room reason; public discovery removes it and old codes, invites and sessions cannot reopen it. The departing client clears its saved credentials and Rejoin room card. Earlier leavers check room status from the main menu every five seconds and discard stale cards without sending a player heartbeat. Back to menu retains its existing reservation/rejoin behavior.

All 121 shared-source tests pass. New checks cover public/private final exits, remaining-player protection, a join racing closure, SQLite restart persistence, cleared saved sessions after reload, earlier leavers’ cards and a lost final-exit response. TypeScript and the production web/server build pass.

Live browser room `3WRJUB` verified the two-player sequence: the first explicit exit kept a rejoin card while a player remained; the final exit removed that player’s card immediately and the earlier player’s card disappeared on its next status check. Reloading kept the card absent. A fresh attempt through the old code/invite showed “This room closed after the last player exited.”


## Host rejoin cancels recovery

November 27, 2026. Explicit host exit previously removed the original player identity. Rejoining created a fresh identity, leaving the countdown tied to the departed identity. The server now retains a private host-return session until a replacement is chosen. A rejoin authenticated by that saved session restores the original host identity and clears the countdown, pending votes and departure notice for all participants. Display name alone does not grant hosting. Returning after a replacement has been elected stays a regular join. A fixed pre-round team and role are restored with the host; pre-match explicit exit still frees the team choice. The saved session stays usable if a rejoin response is lost. The private recovery session is omitted from all room views and cleared on recovery, replacement or final room closure.

All 127 automated tests and the production build pass. Tests cover saved-session rejoin after reload, voting cancellation, pre-round team/role restoration, name impersonation protection, return after replacement, and retry after a lost rejoin response. Browser room `LWRSFA` reproduced Jim exiting, Tom seeing the 60-second countdown, Jim reloading the main menu and using Rejoin, Jim regaining host controls, and the countdown disappearing from both sessions.


## Public rooms reflect connection and closure

November 28, 2026. The public directory previously advertised an older room containing a disconnected reserved seat, which looked like the newly closed room because both used the same host name. Public summaries now require at least one connected admitted player. Explicit disconnect hides an unattended room at once; a missing heartbeat hides it after the existing 15-second online window. Saved seats still rejoin during the inactivity grace period and the room reappears when a player returns. Final explicit exit remains permanent room closure. The list refreshes every two seconds and on foreground/focus. LAN aggregation reads local room summaries after peer discovery so a slow peer cannot return a local snapshot captured before closure.

All 131 automated tests and the production web/server build pass. Added checks cover Memory/SQLite public visibility across disconnect, silent heartbeat expiry and reconnect, discovery while another player remains connected, closed local/remote LAN rooms, and closure during a slow peer response. Browser room `665U3Z` appeared in a separate observer’s list, disappeared when its sole enrolled player returned to the menu, reappeared on saved rejoin, and disappeared after final Exit lobby. All list changes happened automatically without clicking Refresh. Reserved rejoin remained available while disconnected and was removed after final closure.

The automatic public-room refresh interval was subsequently changed to 10 seconds at the user’s request. Immediate foreground/focus and manual refresh remain available.

Commit validation: all 124 tests and the production build passed in an isolated source snapshot containing these room fixes. The shared-source counts above also include pending LAN/native work, which remains outside this commit.


## Latest APK and full regression — November 28, 2026

The room closure, saved-host rejoin and 10-second refresh changes were committed as `e0a0339`. The local Android build includes the integrated, still-uncommitted native phone-hosting/LAN source. `npm test` passed all 131 integrated checks. Android/iOS JavaScript exports, the Android ARM64 release build, APK signature verification, and emulator installation passed. These JavaScript exports are not iOS installable artifacts.

### Multiplayer browser check

Five independent sessions used room `NBZAK3`. Checked host-only Best-of settings, team and role locks, soft five-second timers accepting late actions, SPARROWING rejection against SPARROW, accepted CONNECTION clues, hidden operative keys, a correct reveal, and passing with one guess banked. A fifth player joined during play, selected a team, and was approved by the host while the board remained unavailable. Admission occurred after the round ended. Before round two, Blue roles were swapped and all players locked in. The host explicitly exited/rejoined at the round boundary, regained host controls, and the recovery notice disappeared. Round two started with a fresh timer and the new arrival participating. Red won the best-of-three match 2–0; a new match returned to the lobby and the final explicit exit removed the last rejoin card.

### Phone-to-browser reachability

Only the Android emulator was connected through ADB. The computer LAN directory reported no phone host. The physical phone’s invitation URL was requested but was not supplied, so its Wi-Fi route and physical phone-hosted browser join remain unverified. The fresh APK contains the native TCP/SQLite/Crypto host and bundled browser client. Emulator APK installation succeeded; native phone-host UI interactions were not automated in this check.

### Download artifact

The verified current file is `builds/android/codenames.apk`, also available as `downloads/codenames-2026-11-28-arm64.apk` in the chat workspace and through the local server’s `/downloads/codenames-2026-11-28-arm64.apk` path. Package `com.fieldoffice.prototype`, app label Codenames, version 0.1.0, ARM64, minimum Android API 24, target API 37. File size 27,568,504 bytes. SHA-256: `02cbf67345bc29bb7a337b96b000f7a8a597f5e574871ce69cf7c332100bae81`. The HTTP download was retrieved and its checksum matched the APK. Source/build metadata are stored alongside the ignored build artifact. No hosted site, cloud build or store release was performed.


## Hosted Android APK — November 28, 2026

Rebuilt the standalone ARM64 Android APK from the integrated source, including the hosted server default and the browser directory fallback fix from Sites version 10 (`301e3ace86527224f84b12287e613d2942635819`). The local Android Release build, APK signature verification, TypeScript check, and installation over the existing emulator app passed.

The Android public directory showed the same online rooms as the hosted directory: Tim’s room `GMACNX` and the temporary shared-client fixture `8RACXG`. Android joined the fixture as AndroidOnlineQA from its public-room card and displayed an invitation on `https://codenames-field-office-tk.nettedkelp129.chatgpt.site`. The Android guest explicitly exited after the check. The fixture host also exited; its status returned HTTP 410 and it was absent from the hosted directory. This verifies the installed app in the Android API 37 emulator; no physical-phone test was performed during this rebuild.

The updated APK is `builds/android/codenames.apk`, also copied to the chat workspace as `downloads/codenames-hosted-android.apk` and `downloads/codenames-2026-11-28-arm64.apk`. All three copies match: 27,571,304 bytes; SHA-256 `8de83e4d48ab59b4a9ba34709bfe436979d413233d667d4b30e69ba0e82a1ae0`. Package `com.fieldoffice.prototype`, version 0.1.0, ARM64, minimum Android API 24. Build and source metadata were refreshed beside the APK. The hosted Site was not changed during this APK rebuild.


## Standard / Extended word lists — November 28, 2026

The final word-list UI offers Standard (the original 400-entry English base pack) or Extended (Field Notes), which automatically combines Standard with the built-in 132-entry Field Notes pack to yield 499 unique words. The intermediate manual word-entry draft was removed at the user's request. No player or host supplies words, and there are no word-entry prompts or word-save prerequisites.

The selected pool remains host-controlled in the lobby, visible to guests, fixed for the match and persisted through reconnects, SQLite restarts and later rounds. Difficulty, vocabulary and history changes remain deferred in gameplay-roadmap.md. Before this feature, rounds automatically drew 25 words from Field Notes alone.


Validation of the final automatic-list version: all 142 regression tests passed, and TypeScript plus the production client/server build passed. The checks cover the exact source-list snapshot, the 499-word automatic union, distinct 25-word boards, identity distribution, host-only selection, match locking, legacy settings, ignored manual-entry fields, compound clue checks and SQLite persistence.

Browser fixture CYJWXF verified the host's toggle, guest synchronization, settings after reload and switching back to Standard. Both host and guest word-list panels had no text-entry field; there were no word-save buttons. Test players exited explicitly, the disposable tabs were closed, and the isolated local server was stopped. No vocabulary filtering was added: the user withdrew that recommendation and retained literary terms. Hosted deployment and APK packaging were not performed for this change.


## Soft / Strict toggle — November 28, 2026

Countdown behavior now uses a two-option Soft / Strict toggle matching the word-list selector. Selecting a mode saves it immediately, independently of unsaved timer-duration edits. The host-only lobby permissions, fixed match settings and server-owned zero-time behavior are unchanged. Use default limits immediately restores 90-second clues, 120-second guesses and Strict mode.

All 142 regression tests passed. TypeScript and the production client/server build passed. In disposable browser room W7JRDX, Soft saved without pressing Save time limits, synchronized to a read-only guest view and survived reload. Switching to Strict preserved a 45-second draft while the guest continued seeing the saved 90-second duration; saving the duration then synchronized 45 seconds without changing Strict. Switching to Soft with a 66-second draft and discarding the draft restored 45 seconds while retaining Soft. Restoring defaults immediately selected Strict and 90/120 seconds without a second save. The participants explicitly exited, temporary tabs were closed and the isolated local server was stopped. No hosted deployment or APK rebuild was performed.


## Android mobile-data routing fix

Android 0.1.1 (version code 2) separates the selected new-game/public-directory server from saved player-session endpoints. A restored LAN session, including a delayed SecureStore read, can no longer send Host game to the phone's Wi-Fi-only server. Explicit saved-room rejoining retains its original endpoint and identity. Discovery no longer silently selects a LAN host, and native server restoration runs only while preparing a local connection or reconnect.

All 144 integrated tests and TypeScript passed. New regression checks cover hosting with delayed legacy LAN storage while local requests fail, hosted public discovery without sending an old bearer token, and saved LAN-seat rejoining without changing the online default. The standalone ARM64 Android Release build and APK signature verification passed. The emulator created and saved a real LAN room in the old APK; version 0.1.1 was installed over it with Wi-Fi disabled and mobile data enabled, preserving data. The emulator later disconnected before the final post-upgrade hosting interaction completed. Device-level cellular hosting is therefore not claimed as verified, and no physical-carrier test was performed.
