// Terminus: whether the main layout opens with the Terminus panel shown. Shared
// by the build script (scripts/terminus_build.rs, `layouts()`) and the test in
// src/brand.rs, both through `include!`, so the rule is written once. No inner
// doc comments here: an included file can't carry them.

/// Shown only where there is no notch: on Windows and macOS the notch is
/// Terminus's surface (src/terminus_notch.rs, `SUPPORTED`) and the panel opens
/// from the tab bar's Terminus button; elsewhere (Linux) the panel is it.
#[allow(dead_code)]
pub fn terminus_panel_shown(target_os: &str) -> bool {
    !matches!(target_os, "windows" | "macos")
}
