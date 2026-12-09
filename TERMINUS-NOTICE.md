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
| `build.rs`, `scripts/terminus_build.rs` (new) | the shipped mods (`defaults/mods`, `defaults/frame`) are embedded in our names and with our logo; two checked edits: no "Coming from herdr?" note in the welcome, and Settings says Terminus never sends usage data; the Windows program icon is ours |
| `assets/terminus/` | new: Terminus's own icons (`terminus.svg` is the source; `.ico` for Windows with a light edge, `.icns` for macOS, the setup and welcome pictures) |
| `src/main.rs` | declares `brand`; help, `--skill`, version, window title and app id from `brand` |
| `src/mods.rs` | the home folder from `brand`; the `AGENTS.md` it writes there in our names |
| `src/control.rs` | the control socket and its messages from `brand` |
| `src/core_bin.rs`, `src/core_bin/cli_link.rs` | finds, installs and links `terminus-core`/`tm` with the names from `brand` |
| `src/wsl.rs` | the WSL probe looks for `terminus-core`/`tm` |
| `src/update.rs`, `src/hc.rs`, `src/window.rs` | release server, package and program names, and the core's version prefix from `brand`; update notices, notifications, machine messages and the default title in our names |
| `src/commands.rs`, `src/macos.rs` | command descriptions and the macOS app menu in our names |
| `src/telemetry.rs`, `src/feedback.rs` | off: Terminus sends no usage data or feedback to Herdr's servers |
| `src/setup.rs` | the setup window's title, app id, icon and texts in our names |
| `Cargo.toml` | the `upstream-names` feature |
| `THIRD-PARTY-NOTICES` | only the `Cargo.toml` fingerprint, which the feature changed (no new dependency) |
| `scripts/terminus-package` | new: packs the release with Terminus names |
| `tests/fixtures/terminus-core-bin/` | new: stand-in cores for our tests |
| `.github/workflows/terminus.yml` | new: our CI |
| `.github/dependabot.yml` | removed: dependency updates come from upstream merges |
| `TERMINUS-NOTICE.md` | new: this file |

Still upstream's for now, to be replaced: the release notes shown in What's New
(`CHANGELOG.md`). Herdr's icons stay in `assets/icons/` for builds with
`upstream-names` only.

Third-party notices for what the app includes stay in `THIRD-PARTY-NOTICES` and
`licenses/`, as upstream ships them.
