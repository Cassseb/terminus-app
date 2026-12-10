# Terminus

This is the **Terminus** app. It is a modified version of
[herdr-app](https://github.com/herdrdev/herdr-app) by Herdr, Inc., used under the
Apache License, Version 2.0 (see `LICENSE`). Terminus is not affiliated with or
endorsed by Herdr, Inc., and does not use the Herdr name or marks for its
product.

## What we changed

The changes are kept small and in few places so that upstream releases can be
merged in. Each changed file is listed here; `git log` has the details.

| File | Change |
|---|---|
| `src/brand.rs` | new: the app's names (command, home folder, control socket, macOS bundle), the core it runs (`terminus-core`, `tm`), the release server, and texts for people with our names; upstream's names in builds with the `upstream-names` feature, used only to run upstream's tests unchanged |
| `src/brand_names.rs` | new: the one rule that puts a text for people in our names (Herdr, herdr-app, herdr-core and the `hc` command), shared by `src/brand.rs` and `build.rs` |
| `build.rs`, `scripts/terminus_build.rs` (new) | the shipped mods (`defaults/mods`, `defaults/frame`) are embedded in our names, with our logo, in English and in Portuguese (`<NAME>_PT`); checked edits: no "Coming from herdr?" note in the welcome, a language choice on the welcome and in Settings › Look, Settings says Terminus never sends usage data, and the Terminus panel's button in the tab bar and on the welcome's list; the main layout with the Terminus panel; the Windows program icon is ours |
| `i18n/` (new), `scripts/terminus-i18n-check.py`, `scripts/terminus-i18n-js-check.py` (new) | Portuguese (Brazil): the dictionary for the shipped mods and the app's own texts, and the tools that check it against the source and as JavaScript |
| `assets/terminus/` | new: Terminus's own icons (`terminus.svg` is the source; `.ico` for Windows with a light edge, `.icns` for macOS, the setup and welcome pictures) |
| `src/main.rs` | declares `brand`; help, `--skill`, version, window title and app id from `brand`; opens the notch with the main window (`terminus_notch::start`) |
| `src/mods.rs` | the home folder from `brand`; the `AGENTS.md` it writes there in our names; the shipped mods installed in the language people see; our mods get the `terminus` host module |
| `defaults/mods/terminus/` | new: the Terminus panel (sessions and usage limits); its `lib/` brings the Terminus Electron app's own pure code (same owner) |
| `defaults/mods/workspace-chrome/terminus.svg` | new: the panel's icon on the welcome |
| `src/window.rs` | the shipped main layout comes from `brand::MAIN_LAYOUT` (the Terminus panel first in the right-hand stack: shown on Linux, closed where the notch is); `mod_runtime()`, the window's mod VM, for the notch's window to load its copy in |
| `terminus-tests/` | new: the panel engine's tests (Node) and a comparison with the Electron app on a real machine |
| `src/terminus_host.rs` | new: the `terminus` host module for Terminus's mods (the end of a big file, file sizes and times, whether a process runs, the notch's state and actions) |
| `src/terminus_notch.rs`, `src/terminus_notch/` (new) | the notch: a window of its own above every program (Windows and macOS) hosting the Terminus panel collapsed to a bar, opening under the pointer; Ctrl+Alt+Z shows and hides it |
| `src/control.rs` | the control socket and its messages from `brand` |
| `src/core_bin.rs`, `src/core_bin/cli_link.rs` | finds, installs and links `terminus-core`/`tm` with the names from `brand` |
| `src/wsl.rs` | the WSL probe looks for `terminus-core`/`tm` |
| `src/terminus_relay.rs`, `src/terminus_proc.rs`, `src/terminus_files.rs`, `src/terminus_clip.rs`, `src/terminus_machine.rs`, `src/terminus_ledger.rs` (new) | more of the `terminus` host module, in files of our own that `src/terminus_host.rs` includes: the mail channel (a named pipe on Windows, a Unix socket in a private folder elsewhere), processes and their parents, running a program with input and environment, the core's JSON-RPC, part of a big file, a conditional write of up to 32 MiB, the pasted image as a file, who runs the app; the machine and ledger parts, empty for now |
| `src/update.rs`, `src/hc.rs`, `src/window.rs` | release server, package and program names, and the core's version prefix from `brand`; update notices, notifications, machine messages and the default title in our names; the empty-space text and the update pill's words go through `brand::text` (Portuguese) |
| `src/commands.rs`, `src/macos.rs` | command descriptions and the macOS menus in our names and language |
| `src/telemetry.rs`, `src/feedback.rs` | off: Terminus sends no usage data or feedback to Herdr's servers |
| `src/setup.rs` | the setup window's title, app id, icon and texts in our names |
| `Cargo.toml` | the `upstream-names` feature; `serde_json` for build.rs (the dictionary); `Win32_Globalization` (the system's language on Windows); `Win32_System_Threading` (whether a process runs); `raw-window-handle` on macOS (the notch's window) |
| `THIRD-PARTY-NOTICES` | only the `Cargo.toml` fingerprint, which our changes to it moved (no new third-party package) |
| `Cargo.toml` (Windows features) | a second `windows-sys` entry, for the `terminus` host module, apart from upstream's list: named pipes, file system, security, I/O, ToolHelp, the user's name, the machine's (process status, system information), and the notch's window (GDI monitors, DWM corners, per-monitor DPI) |
| `scripts/terminus-package` | new: packs the release with Terminus names |
| `crates/terminus-agent/` | new: the agents' side of Terminus (the `terminus` MCP server and the Claude Code hooks), the Electron scripts' protocol as one binary |
| `scripts/terminus-install-windows.ps1` | new: installs the CI's app and core packages for the current Windows user (Programs\\terminus, Programs\\terminus-core, Start menu, PATH) |
| `tests/fixtures/terminus-core-bin/` | new: stand-in cores for our tests |
| `.github/workflows/terminus.yml` | new: our CI (a branch run keeps its packages in drafts of its own, `ci-windows-<branch>`) |
| `.github/dependabot.yml` | removed: dependency updates come from upstream merges |
| `TERMINUS-NOTICE.md` | new: this file |

Still upstream's for now, to be replaced: the release notes shown in What's New
(`CHANGELOG.md`). Herdr's icons stay in `assets/icons/` for builds with
`upstream-names` only.

Third-party notices for what the app includes stay in `THIRD-PARTY-NOTICES` and
`licenses/`, as upstream ships them.
