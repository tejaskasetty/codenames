# Phone builds and testing

The Android and iOS apps use the same React Native game screens, pure rules and connected room client as web. New builds default to `https://codenames-field-office-tk.nettedkelp129.chatgpt.site` for hosting and joining over the internet. Hosted play does not require Wi-Fi discovery or local-network permission. Existing installs need a rebuilt app to receive this connection flow. Connection settings can select a local server for Wi-Fi discovery and phone hosting.

Android 0.1.1 (version code 2) keeps the server selected for new games and public rooms separate from a saved room's reconnect address. Upgrading from a LAN build preserves the previous room without changing the hosted default. Phone hosting is started only for an explicitly selected local connection or a local-room reconnect; hosted connections do not restore the phone's LAN server.

## Android test APK

The local builder produces `builds/android/field-office-android-arm64-v8a-preview.apk`. It is a standalone client with the JavaScript bundled, signed with the generated Android debug key for internal testing. It runs on Android 7/API 24 or newer on ARM64 phones. A Play Store release requires production signing instead.

```sh
npm ci
npm run build:android
```

The builder uses JDK 21 and an Android SDK. On this Mac those are `/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home` and `~/Library/Android/sdk`. Override `JAVA_HOME` and `ANDROID_HOME` on other machines. Required SDK packages are platform-tools, `platforms;android-37.0`, `build-tools;37.0.0`, `ndk;27.1.12297006` and `cmake;3.22.1`. Google SDK licenses must be accepted before building.

`FIELD_OFFICE_ANDROID_ABIS` defaults to `arm64-v8a`. Set it to a comma-separated list such as `arm64-v8a,x86_64` to include another supported architecture. The resulting filename includes the architecture list. Build scripts reuse generated projects and Gradle caches; `npm run native:generate` regenerates both platforms.

Transfer the APK to your Android phone and install it through the phone’s normal package installer. Open Codenames with an internet connection, then host or join a room on the shared hosted server. For LAN play, select the local host in Connection settings and keep devices on the same Wi-Fi. Local services are found through Bonjour/mDNS. On Android 17+, a local server triggers the Nearby devices/Local network permission request before connecting. Denying it produces an actionable message.

The local `FieldOffice_API37` Pixel 7 emulator has the test APK installed. Start it with `npm run android:emulator`. This uses software graphics because the default host graphics renderer caused whole-display blinking on this Mac. It does not change the game’s polling or card animations. `FIELD_OFFICE_ANDROID_AVD` can select another existing AVD. Emulator startup success does not replace hands-on device testing.

## iPhone project

Fresh native generation uses `ios/Codenames.xcodeproj`; an existing generated project can retain its earlier name. The build scripts detect the generated project. The source archive in `builds/ios/field-office-ios-source.zip` includes this project and the shared source/dependency lockfile, excluding credentials, room data and dependencies. It is source code, not an installable IPA.

This Mac currently has Command Line Tools but no full Xcode installation. It cannot compile or sign an iPhone application until Xcode is installed and an Apple signing team is selected. Local device testing can use Xcode’s Personal Team where Apple permits; distribution through TestFlight or to other devices needs the corresponding Apple Developer credentials.

For the requested standalone physical-iPhone app, install full Xcode, open it once to finish its setup, connect the iPhone, and select your Apple signing team. Then run:

```sh
npm ci
npm run build:ios:device
```

Choose the connected iPhone when prompted. This uses the Release configuration, embeds the game JavaScript, and installs a signed app that runs without Metro or Expo Go. It keeps the build output in `builds/ios/device`. Apple signing must be configured locally; no Apple credentials are stored in this repository.

For a simulator build after installing Xcode and CocoaPods:

```sh
npm ci
npm run build:ios
```

This builds an unsigned **iOS Simulator** `.app` at `builds/ios/field-office-simulator.app`. It does not install on a physical iPhone. For a real iPhone, open the generated `.xcworkspace` in `ios/` after `pod install`, select your Apple team under Signing & Capabilities, select the connected iPhone, and run/build through Xcode. Device installation may require Developer Mode on the iPhone.

`npm run package:ios` packages the committed source and generated iOS project into the source ZIP. Uncommitted edits, dependencies, local signing settings, room data and credentials are excluded. Its `BUILD-SOURCE.json` identifies the source revision. It remains source code, not an IPA.

The checked-in `eas.json` contains internal APK, iOS Simulator and production build profiles if you later choose Expo Build. Nothing invokes a cloud build automatically. Expo/Apple authentication and any costs must be resolved before using a hosted build service. No app-store submission is performed by these scripts.

## Local room server

```sh
npm run build
npm run start:lan
```

Keep computers and phones on the same reachable Wi-Fi/LAN. The service announces itself as `_fieldoffice._tcp`; native apps discover it and fetch its public rooms automatically. If the network blocks multicast, Connection settings accepts the printed LAN address. The Android emulator can reach the host through `http://10.0.2.2:8787`. Phone localhost refers to the phone itself.

`EXPO_PUBLIC_ROOM_SERVER` may override the hosted default at build time. Each discovered room retains its server address; code joins check the configured server and discovered servers. The user confirmed physical Android hosting through the computer service after connecting to Wi-Fi. When a local connection is selected, the updated native app can also run the room server itself: choose Host game while connected to Wi-Fi. No computer, Metro or cloud backend is needed for phone hosting. Keep the hosting app open; background execution and host-device migration are not implemented.

## Native behavior

- Player credentials are saved in encrypted OS storage through Expo SecureStore. Relaunching the app reconnects the same player instead of adding a duplicate seat.
- Foregrounding refreshes the room immediately. Server revisions continue to guard concurrent actions.
- iOS declares its local-network purpose and allows local HTTP resources. Android explicitly supports cleartext LAN connections and requests API 37’s LAN permission for local addresses.
- Native safe areas, keyboard avoidance and status-bar colors follow the screen/theme.
- Phone icons are generated from the saved original mark with `npm run native:assets`.

## Verification

Run `npm test`, `npm run typecheck`, `npm run build`, `npm run native:export` and `npm run build:android`. Record actual results in `docs/test-report.md`. JavaScript exports are compilation checks; they are not device-installable apps or evidence of a physical-phone test.

## Phone-hosted LAN games

The Android APK includes a native TCP listener, the canonical HTTP game API, persistent Expo SQLite rooms, Expo Crypto session security, and a bundled web client for browser guests. Its Bonjour advertisement uses the same service type and protocol as computer hosts. Public rooms appear in the native Wi-Fi directory; private rooms remain code/invite only. Browser guests use their current host's `/api/lan/rooms` directory and navigate to the room's actual host before joining. `/api/rooms` remains a local-only directory to avoid recursive discovery. The LAN directory never forwards player credentials.

Host a **Public** room on a Wi-Fi-connected phone and keep Codenames open. Other phones running the updated app can find it under Public rooms. Browser players open the host's Share invite link. Browser pages cannot scan mDNS directly; the native or computer host provides their LAN directory. The server does not continue reliably when the hosting app is backgrounded, force-stopped or the phone is locked.

Expo launch/build scripts generate the embedded browser assets automatically. Native dependencies require a rebuilt standalone app; Expo Go cannot run the phone server. Generated browser assets, native projects, APKs, SQLite rooms and signing keys stay untracked.
