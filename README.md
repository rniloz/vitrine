# Vitrine

A Liquid Glass launcher for Windows 10 and 11: a floating dock, an app library, universal search, a Control Center and an Appearance Studio, drawn over your real desktop.

Built with Tauri 2, Rust, React and TypeScript. Settings live in SQLite.

## Install and start

Download the latest `Vitrine_..._x64-setup.exe` from [Releases](https://github.com/rniloz/vitrine/releases/latest) and run it. It installs for your user only and needs no admin rights. The installer isn't code-signed, so Windows SmartScreen may ask you to confirm it.

The dock takes the place of the Windows taskbar on its screen, and maximized apps stop above it. The Windows taskbar comes back when you quit Vitrine, hide the dock, or if Vitrine crashes. No Windows setting is changed. To keep both, turn off Settings > General > Use the dock as the taskbar.

Right-click the dock to show the Windows taskbar for 10 seconds, which is how you reach tray icons, or to quit. Right-click the clock for notifications and quick settings.

| Shortcut | Action |
| --- | --- |
| Alt+Space | Search |
| Alt+Shift+L | App Library |
| Alt+Shift+C | Control Center |
| Alt+Shift+S | Appearance Studio |
| Alt+Shift+D | Show or hide the dock |

Change them in Settings > Shortcuts. If another app already owns a combination, the page says so.

If an app has several windows open, clicking its icon shows a preview of each so you can pick one. Minimized windows show the last picture Vitrine saw, or just their name.

Resting the pointer on a running app shows its windows too. Scroll on the icon to go through them, then click to open the chosen one.

### Make it yours

Everything is in the Appearance Studio (Alt+Shift+S), with a live preview:

- **Icons:** one-click colors, Default, Dark, Transparent or Tinted looks, and five shapes, for all apps or a single one.
- **Menu bar:** an optional bar along the top with the current app, now playing, volume, network, battery and a clock with a calendar. It's off until you turn it on.
- **Dynamic Island:** a pill, or a notch, at the top center that grows for music, volume changes, timers, voice chats, Bluetooth devices with their battery, and Vitrine's messages. Rest the pointer on it for music controls. Choose its look, size and what it shows, keep it visible over full-screen apps, or turn it off.
- **iPhone:** pair it over Bluetooth in Settings > iPhone to see its picture, name and battery when you hover over the island, and get a message when it connects or runs low. The photo is loaded from Apple's server by model. Windows doesn't let apps read its notifications, messages or calls.
- **Alt+Tab:** previews, icons or a list, with size, position, dimming, one entry per app, and minimized windows on or off. Full-screen apps, and apps running as administrator, keep the Windows switcher.
- **Dock:** position, size, magnification, running marks, launch animation, hover previews and its own glass. Apps that don't fit wait behind a "..." button, and you can choose how many stay in the dock. Every app with an open window shows up, also portable programs that aren't in the Start menu.
- **Interface:** window buttons on the right or as colored buttons on the left, corner radius, font and text size.
- **Colors:** the accent can follow your wallpaper by itself.
- **Wallpaper:** your own pictures, videos or a gradient, and a second one for dark mode if you like.

### Widgets on your wallpaper

Add them in Settings > Widgets, or right-click the dock and choose Desktop widgets: a clock in four styles, the song that's playing with its controls, a calendar, the weather, PC stats and notes. They sit behind your windows and stay when you show the desktop, also over Wallpaper Engine. Drag one on the desktop to move it, and right-click it to change its style, size, color, font, background or language.

The weather comes from [Open-Meteo](https://open-meteo.com) (CC BY 4.0). Only a widget with a city asks for it, and it sends that city's position rounded to about a kilometre. The rounded font is [Outfit](https://github.com/Outfitio/Outfit-Fonts), under the SIL Open Font License 1.1.

### Photos from your iPhone

Turn on Settings > iPhone > Receive photos and allow Vitrine through the Windows firewall, which asks for an administrator once. Then scan the code with your iPhone's camera, choose photos on the page that opens, and accept them on the island. They're saved unchanged to Pictures > Vitrine, and existing files are never overwritten. The page also explains how to send from the Share button with a shortcut.

- It's off until you turn it on, and the firewall rule covers only Vitrine, one port and devices on your own network. Turning the feature off closes the port. The rule itself stays, as "Vitrine photos" in Windows Defender Firewall, until you delete it there.
- Only someone with the code can send, and only images are taken: up to 50 at a time, 80 MB each. **New code** locks out every phone that scanned the old one.
- Photos you decline, or don't answer within five minutes, are deleted.
- Both devices must be on the same network. The connection isn't encrypted, so use it only on a network you trust.

### Timers and voice chats

Open the island and press the clock, or type `timer 5`, `timer 90s` or `timer 1:30` in Search. A timer survives a restart of Vitrine.

While Discord, Roblox, Teams, Zoom, TeamSpeak, Steam or a browser uses your microphone, the island shows how long, a button back to the app and one that turns your default microphone off for every app. Vitrine turns it back on when the call ends or you quit. Channel names and people aren't available to other apps.

AirPods and Beats only broadcast their battery in steps of ten percent, so theirs is approximate.

### Presentation

The first start opens a short tour, and each version with something new opens What's new once. See them again in Settings > About. To add slides for a version, edit `src/features/welcome/Welcome.tsx` with their version in `since`, and raise `NEWS` in `src/core/news.ts`.

### Updates

Vitrine asks GitHub for the latest release every few hours and shows a notification when there is one. Press **Update now** and it downloads just the new program, checks it against the checksum GitHub lists, swaps it in and restarts. There's no installer to run, and nothing is installed until you press the button. Turn the checks off in Settings > About.

Versions before 1.3.0 can't do this yet: run the installer once to get from them to 1.3.0.

Useful things to try: right-click an app and choose Customize icon, drop a program from Explorer onto the dock, drop one app onto another in the library to make a folder, drag a window to a screen edge to snap it.

## Develop

You need Node 20 or newer, Rust (stable, MSVC) and the Visual Studio Build Tools with the C++ workload. WebView2 ships with Windows 11.

```powershell
npm install
npm run app:dev      # run with hot reload
npm run app:build    # build the app and its installer
```

The installer lands in `src-tauri/target/release/bundle/nsis/`. If the project sits in a very deep folder, set `CARGO_TARGET_DIR` to a short path first, because the Microsoft linker has a path length limit.

### Release

```powershell
npm run app:build
npm run pack:update   # makes Vitrine_<version>_x64-update.zip
```

Attach both the installer and the update zip to a GitHub release tagged `v<version>`. In-app updates need the zip, under exactly that name.

### Checks

```powershell
npm run typecheck
npm run lint
npm test
cd src-tauri; cargo test; cargo clippy
```

End-to-end tests drive a real debug build with mouse and keyboard input:

```powershell
npx tauri build --debug --no-bundle
node scripts/e2e.mjs src-tauri\target\debug\vitrine.exe
node scripts/e2e-update.mjs old\vitrine.exe new\vitrine.exe   # a debug build and a newer one
node scripts/e2e-photos.mjs src-tauri\target\debug\vitrine.exe   # sends photos through a headless Edge
node scripts/e2e-reserve.mjs src-tauri\target\debug\vitrine.exe
node scripts/e2e-capture.mjs src-tauri\target\debug\vitrine.exe   # shows a pink box behind the dock for a few seconds
node scripts/e2e-dock.mjs src-tauri\target\debug\vitrine.exe
node scripts/e2e-desktop.mjs src-tauri\target\debug\vitrine.exe   # shows the desktop for a few seconds
node scripts/e2e-fullscreen.mjs src-tauri\target\debug\vitrine.exe   # covers the screen for a few seconds
```

They use their own data folder, open only Character Map, and put volume and brightness back. Close Vitrine before you run them.

## Structure

```
src/                      Interface (React, TypeScript)
  core/                   No UI in here
    config.ts, schema.ts  Every setting: types, defaults, limits, validation
    store.ts              Saved settings, and the Studio's unsaved draft
    runtime.ts, apps.ts   Session state and the app catalogue
    theme.ts              Theme engine: theme to CSS variables
    surfaces.ts           Glass compositor: aligns every surface with its backdrop
    lens.ts, backdrop.ts  Refraction maps and the pre-blurred backdrop
    wm.ts                 Window manager: stacking, snapping, bounds
    dnd.ts, spring.ts     Drag and drop, spring physics
    native.ts             The only file that calls Rust
  components/             Glass, icon tiles, controls, menus
  features/               dock, bar, island, switcher, library, icons, studio, control, search, settings, widgets, windows
  styles/                 Design tokens and one sheet per area
src-tauri/src/            Native side (Rust)
  commands.rs             Everything the interface may ask for
  db.rs, media.rs, profiles.rs
  photos.rs, photos.html  Receives photos from a phone, and the page it opens
  platform/guard.rs       Validates every path, link and argument before use
  platform/windows/       One module per OS integration
scripts/                  End-to-end tests and the app icon
tests/                    Unit tests
```

## Windows integrations

| Feature | How |
| --- | --- |
| Installed apps, names, icons, launching | Shell Apps folder (the Start menu's own list), including Store and web apps |
| Running apps, focus, minimize, close | Top-level windows matched by app identity, then by program |
| File search | Windows Search index, with a time-limited scan of your personal folders if the index is off |
| Alt+Tab | Low-level keyboard hook, active only while Vitrine is on screen |
| Volume and mute | Core Audio |
| Brightness | WMI for laptop panels, DDC/CI for monitors, verified by reading it back |
| Wi-Fi and Bluetooth switches, connected devices | Windows.Devices.Radios, WLAN, device enumeration |
| Now playing and transport buttons | System media controls |
| Displays, battery, Recycle Bin, lock, sleep | Win32 |
| Light and dark mode, animation preference | Followed live; can also be switched from Settings |
| Wallpaper | Reads and sets the Windows wallpaper; samples Wallpaper Engine and similar programs |
| Taskbar replacement, reserved dock space | Hides the taskbar window on the dock's screen; app bar API for the space |
| Start, notifications, quick settings | Sends the matching Windows key shortcut |
| Global shortcuts, start with Windows, tray icon | Tauri plugins |

## Limitations

- **Do Not Disturb** can't be switched. Windows has no public API for it, so the panel is marked unavailable and opens the Windows settings page.
- **Brightness** depends on the monitor. Some accept the command and ignore it, often because of HDR or a locked picture mode. Vitrine notices and says so.
- **Wi-Fi names** need Location access for desktop apps on recent Windows 11 versions. Without it the panel only shows that you're connected. Joining networks opens Windows Settings.
- **Glass shows the wallpaper**, like Windows' own Mica. Turn on Blur what's behind in Studio > Themes to blur the apps behind it too. It uses more power while things move behind the glass.
- **The live wallpaper layer**, needed for videos, covers desktop icons, and pressing Win+D covers it.
- **If a wallpaper program such as Wallpaper Engine is running**, a wallpaper set through Windows stays hidden behind it. Use the live layer.
- **A slideshow or Spotlight wallpaper** comes back as its last picture when you restore the original.
- **Vitrine windows live in the launcher's own layer.** They snap, stack and minimize among themselves and don't appear in Alt+Tab.
- **The island can't show notifications from other apps.** Windows only gives those to Store-packaged apps.
- **While a full-screen app is in front**, Vitrine stays hidden and Alt+Tab is the Windows one. From any other window, full-screen apps such as Xbox cloud gaming are in Vitrine's list.
- **Tray icons** can't be shown in the dock, because Windows has no public API for them. Use the 10-second taskbar instead.
- **With the dock on the left, right or top**, the strip of the hidden Windows taskbar stays empty.
- **One display at a time.** Taskbars on other displays stay as they are. Choose which in Settings.
- **Categories** for detected apps are guesses from names and folders, because Windows doesn't provide any. You can change them.
- **Windows only.** The native layer is isolated in `src-tauri/src/platform`, but macOS and Linux versions aren't written.

## Security

The Alt+Tab hook only reacts to Tab, Alt, Esc, Delete and the arrow keys while you switch windows. It never stores or sends keys. Turn the switcher off in the Studio and Vitrine ignores all of them.

Launching never goes through a command line interpreter. Paths must exist and have a known program type, links must use an allowed scheme, and arguments are passed separately. Running as administrator always goes through the Windows prompt. Imported profiles are checked for version, structure, size and image integrity before anything is saved; review custom commands and added apps in profiles you got from someone else. The only network request Vitrine makes is the update check, which reads the public release page and sends nothing about you or your PC.
