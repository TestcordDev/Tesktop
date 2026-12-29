# Tesktop [<img src="/static/icon.png" width="225" align="right" alt="Tesktop">](https://git.testcord.dev/testcord-devs/tesktop)

[![Testcord](https://img.shields.io/badge/Testcord-grey?style=flat)](https://git.testcord.dev/testcord-devs/testcord)
[![Tests](https://git.testcord.dev/testcord-devs/tesktop/badges/main/pipeline.svg)](https://git.testcord.dev/testcord-devs/tesktop/-/pipelines)
[![Discord](https://img.shields.io/discord/1173279886065029291.svg?color=768AD4&label=Discord&logo=discord&logoColor=white)](https://testcord.org/discord)

Tesktop is a fork of [Equibop](https://github.com/Equicord/Equibop) (a fork of Vesktop), with [GoofCord](https://github.com/Milkshiift/GoofCord)-inspired privacy and smoothness features.

> **Tesktop v3.3.10** — restores push-to-talk status so newer TestCord builds can finish READY without resetting the connection. Keeps the GIF picker fix, TestCord branch selection and account tabs.

You can join our [Discord server](https://testcord.org/discord) for commits, changes, chat or support.

**Tesktop features**

- Testcord integration, with support for a custom client build
- Account tabs with swap and parallel modes, remembered routes and unread badges
- Testcord orange branding
- Linux screenshare with sound, Wayland and PipeWire support
- Tray customization with voice detection and notification badges
- Global keybinds, including push to talk (see [Global Keybinds](#global-keybinds))
- Built-in Discord RPC and game detection
- CLI toggles for mic/deafen/VAD and call queries
- Preconnect to Discord, dynamic icons and window state memory

**GoofCord-inspired Privacy**

- **Firewall** — blocks `sentry`, `science`, `tracking`, `analytics`, `doubleclick`; toggleable with custom blocklists and allowlists
- **Spoof Chrome & Windows** — Chrome user agent and Client Hints
- **Proxy** — custom `proxyRules` / `proxyBypassRules` for Discord traffic
- **Invidious embeds** — YouTube → privacy Invidious instance
- **CSP relax & unstrict** for custom assets
- **Message Encryption** — the Secure Chat helper is a stub, not full stegcloak encryption

**GoofCord-inspired Smoothness**

- **DOM Optimizer** — defers removal of activity and avatar elements, but removes GIF previews immediately so the picker can reuse them
- **Rendering Optimizations** — containment and content visibility for scrollers and message wrappers
- **Performance Flags** — `CanvasOopRasterization`, zero-copy and hardware overlays
- **Force Dedicated GPU / disable compositing / VA-API** toggles on Linux
- **YouTube adblocker** for embeds

## Tesktop Arguments

Run `testktop --help` for the full list.

| Flag                                     | Description                                    |
| ---------------------------------------- | ---------------------------------------------- |
| `--wayland` / `--ozone-platform=wayland` | Force native Wayland                           |
| `--ozone-platform=x11`                   | Force XWayland                                 |
| `--no-sandbox`                           | Disable Chromium sandbox (use with caution)    |
| `--force_high_performance_gpu`           | Prefer the discrete GPU                        |
| `--start-minimized`                      | Launch minimized to tray                       |
| `--toggle-mic`                           | Toggle microphone                              |
| `--toggle-deafen`                        | Toggle deafen                                  |
| `--toggle-vad`                           | Toggle Voice Activity Detection / Push To Talk |

### Persistent flags

Add flags to `${XDG_CONFIG_HOME}/tesktop-flags.conf` — one per line. Empty lines and lines starting with `#` are ignored.

### Development and Build Arguments

- `--dev` enables development mode, disables minification and sets `IS_DEV` to `true`.
- `--watch` rebuilds when source files change.

## Installing

Download installers from [GitLab Releases](https://git.testcord.dev/testcord-devs/tesktop/-/releases).

## Global Keybinds

Configure them in Tesktop settings, or from Discord's Keybinds and Voice & Video settings.

- **Windows, Linux (X11)**: Bind keys or mouse buttons in the Tesktop keybind settings.
- **macOS**: The same, but Tesktop needs the Accessibility permission.
- **Linux (Wayland)**: Enable global shortcuts in the Tesktop keybind settings and assign them in your system settings. This requires a desktop supporting the GlobalShortcuts portal, such as GNOME or KDE.

You can also trigger actions from other programs, for example your compositor's keybinds:

```sh
testktop --run-shortcut toggleMute
# Append :down or :up to only press or release, e.g. for push to talk
testktop --run-shortcut pushToTalk:down
testktop --run-shortcut pushToTalk:up
```

For lower latency, send the same commands as lines to the socket at `$XDG_RUNTIME_DIR/testktop.sock`:

```sh
echo "run-shortcut pushToTalk:down" | socat - UNIX-CONNECT:$XDG_RUNTIME_DIR/testktop.sock
```

## Building from Source

Install [Git](https://git-scm.com/downloads) and [Bun](https://bun.sh).

```sh
git clone https://git.testcord.dev/testcord-devs/tesktop.git
cd tesktop
bun install --frozen-lockfile

# Run every check and unit test
bun run test

# Development build without launching a client
bun run build --dev

# Run without packaging
bun start

# Package for the current OS (production build)
bun package --publish never

# Package to a directory only
bun package:dir --publish never
```

Packaging creates builds in `dist/`.

## Building LibVesktop from Source

This C++ helper supports native Linux desktop integration. By default, prebuilt binaries for x64 and arm64 are used.

1. Install build dependencies:
    - Debian/Ubuntu: `apt install build-essential python3 curl pkg-config libglib2.0-dev`
    - Fedora: `dnf install @c-development @development-tools python3 curl pkgconf-pkg-config glib2-devel`
2. Run `bun buildLibVesktop`.
3. Subsequent builds use your local library.
