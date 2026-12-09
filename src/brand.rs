//! Terminus: the names that tell this app apart from Herdr's, in one place, so
//! it runs beside an installed Herdr without touching it (its own home, socket,
//! core and releases) and sends nothing to Herdr's servers.
//!
//! Built with the `upstream-names` feature these are Herdr's names again: only
//! to run Herdr's own tests unchanged (our CI). Every other build is Terminus.
//! Internal names (crates, `HERDR_*` variables, the mods' `"herdr"` module)
//! stay Herdr's, so merging Herdr's new releases stays easy.

use std::borrow::Cow;

#[path = "brand_names.rs"]
mod names;

pub const fn upstream_names() -> bool {
    cfg!(feature = "upstream-names")
}

const fn pick(terminus: &'static str, herdr: &'static str) -> &'static str {
    if upstream_names() { herdr } else { terminus }
}

/// What people see: the window title, messages.
pub const NAME: &str = pick("Terminus", "Herdr");
/// The command (`terminus --version`), its home (`~/.config/terminus`) and the Linux app id.
pub const APP: &str = pick("terminus", "herdr-app");
/// The control socket, inside the home.
pub const SOCKET: &str = pick("terminus.sock", "herdr-app.sock");
/// The macOS bundle and the executable inside it.
pub const MAC_BUNDLE: &str = pick("Terminus.app", "Herdr.app");
pub const MAC_EXE: &str = pick("Terminus", "Herdr");
/// The core (Cassseb/terminus-core): its program, its short command and how
/// its `--version` starts.
pub const CORE: &str = pick("terminus-core", "herdr-core");
pub const CORE_CLI: &str = pick("tm", "hc");
pub const CORE_PREFIX: &str = pick("tm ", "hc ");
/// Where releases live: app/latest.json, core/latest.json and the installers.
pub const RELEASES: &str = pick(names::RELEASES, "https://releases.herdr.dev");

/// The icon on the setup screen (assets/terminus/ has all of Terminus's icons).
pub const SETUP_ICON: &[u8] = if upstream_names() {
    include_bytes!("../assets/icons/herdr-ui-icon-clean.png")
} else {
    include_bytes!("../assets/terminus/terminus.png")
};

/// Herdr's telemetry and feedback servers: empty in Terminus, which sends nothing.
pub const fn herdr_only(url: &'static str) -> &'static str {
    pick("", url)
}

/// A text for people (help, guides, messages, the setup screen) with Herdr's
/// names swapped for ours: the same rule build.rs applies to the shipped mods
/// (src/brand_names.rs).
pub fn text(s: &str) -> Cow<'_, str> {
    if upstream_names() { Cow::Borrowed(s) } else { Cow::Owned(names::rename(s)) }
}

/// A notification (`{"notification": {"title", "body"}}`, a toast or dialog)
/// in our names, whoever made it: the app, a mod or a message from the core.
pub fn notification(mut spec: serde_json::Value) -> serde_json::Value {
    if let Some(n) = spec.get_mut("notification").and_then(serde_json::Value::as_object_mut) {
        for key in ["title", "body"] {
            if let Some(serde_json::Value::String(s)) = n.get_mut(key) {
                let ours = text(s).into_owned();
                *s = ours;
            }
        }
    }
    spec
}

/// The WSL probe (src/wsl/find-core.sh), looking for our core instead of Herdr's.
pub fn core_script(script: &str) -> String {
    if upstream_names() {
        return script.to_owned();
    }
    script
        .replace("herdr-core", CORE)
        .replace("'hc '*", &format!("'{CORE_PREFIX}'*"))
        .replace("command -v hc'", &format!("command -v {CORE_CLI}'"))
        .replace("\"$d/hc\"", &format!("\"$d/{CORE_CLI}\""))
}

#[cfg(all(test, not(feature = "upstream-names")))]
mod tests {
    use super::*;

    #[test]
    fn people_read_terminus_names() {
        assert_eq!(text("Herdr needs herdr-core: hc update"), "Terminus needs terminus-core: tm update");
        assert_eq!(text("Home: ~/.config/herdr-app (HERDR_APP_HOME picks another)."), "Home: ~/.config/terminus (HERDR_APP_HOME picks another).");
        assert_eq!(text("(it should answer `--version` with `hc …`)"), "(it should answer `--version` with `tm …`)");
        assert_eq!(
            text("Install it for me puts it in ~/.local/bin (with hc), like its own installer: curl -fsSL https://releases.herdr.dev/core/install.sh | sh"),
            format!("Install it for me puts it in ~/.local/bin (with tm), like its own installer: curl -fsSL {RELEASES}/core/install.sh | sh")
        );
        // Words that only contain "hc" stay.
        assert_eq!(text("which chcp"), "which chcp");
        // The mods' `hc()` function stays; the command people type becomes `tm`.
        assert_eq!(text("import { hc, exec } from \"herdr\"; await hc([\"ls\"]); exec(\"hc\", a)"), "import { hc, exec } from \"herdr\"; await hc([\"ls\"]); exec(\"hc\", a)");
        assert_eq!(text("`hc(args)` (`hc read <t>` gives a terminal's text)"), "`hc(args)` (`tm read <t>` gives a terminal's text)");
        assert_eq!(text("`exec`, `hc` and `writeTextFile` still run"), "`exec`, `hc` and `writeTextFile` still run");
        assert_eq!(text("You can use `hc` yourself: hc ls, then hc's help."), "You can use `tm` yourself: tm ls, then tm's help.");
        assert_eq!(text("const login = /needs login; run hc machine login \\1$/;"), "const login = /needs login; run tm machine login \\1$/;");
    }

    #[test]
    fn notifications_say_terminus() {
        let spec = serde_json::json!({"kind": "toast", "notification": {"title": "Herdr lost its core", "body": "api needs login; run hc machine login api", "level": "warning"}});
        assert_eq!(
            notification(spec),
            serde_json::json!({"kind": "toast", "notification": {"title": "Terminus lost its core", "body": "api needs login; run tm machine login api", "level": "warning"}})
        );
    }

    /// The shipped mods were embedded in our names (build.rs).
    #[test]
    fn the_shipped_mods_say_terminus() {
        let file = |name: &str| {
            let (_, bytes) = crate::mods::FRAME_MODS.iter().chain(crate::mods::DEFAULT_MODS).find(|(p, _)| *p == name).unwrap_or_else(|| panic!("{name} not shipped"));
            String::from_utf8(bytes.to_vec()).unwrap()
        };
        let welcome = file("welcome/main.js");
        assert!(welcome.contains("Welcome to Terminus"));
        assert!(welcome.contains("~/.config/terminus/AGENTS.md"));
        assert!(!welcome.contains("this.comingFrom"), "the Herdr 1 migration box is gone");
        assert!(file("settings/main.js").contains("Terminus never sends usage data."));
        assert!(file("toast/main.js").contains("run tm machine login"));
        // Herdr's picture, under its own name, is Terminus's logo.
        let logo = crate::mods::FRAME_MODS.iter().find(|(p, _)| *p == "welcome/herdr.png").unwrap().1;
        assert_eq!(logo, include_bytes!("../assets/terminus/terminus-logo.png"));
        assert_eq!(SETUP_ICON, include_bytes!("../assets/terminus/terminus.png"));
        for (name, bytes) in crate::mods::FRAME_MODS.iter().chain(crate::mods::DEFAULT_MODS) {
            if name.ends_with(".js") {
                let js = String::from_utf8_lossy(bytes);
                assert!(!js.contains("Herdr") && !js.contains("herdr-app") && !js.contains("herdr-core"), "{name} still names Herdr");
            }
        }
    }

    #[test]
    fn nothing_goes_to_herdr() {
        assert_eq!(herdr_only("https://telemetry.herdr.dev/v1/report"), "");
        assert!(!RELEASES.contains("herdr"));
    }

    #[test]
    fn the_home_and_the_socket_are_terminus_ones() {
        if std::env::var_os("HERDR_APP_HOME").is_none() && std::env::var_os("XDG_CONFIG_HOME").is_none() {
            assert!(crate::mods::app_dir().ends_with(".config/terminus"), "{}", crate::mods::app_dir().display());
        }
        assert_eq!(SOCKET, "terminus.sock");
    }

    #[test]
    fn wsl_looks_for_terminus_core() {
        let script = core_script(include_str!("wsl/find-core.sh"));
        for herdr in ["herdr-core", "'hc '", "command -v hc", "/hc\""] {
            assert!(!script.contains(herdr), "{herdr} is still in the WSL probe");
        }
        for ours in ["'tm '*", "command -v terminus-core; command -v tm'", "\"$d/terminus-core\" \"$d/tm\""] {
            assert!(script.contains(ours), "{ours} is missing from the WSL probe");
        }
    }

    /// Only a core that answers `tm …` counts: Herdr's `hc` is somebody else's.
    #[cfg(unix)]
    #[test]
    fn only_terminus_core_counts() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/terminus-core-bin");
        let ours = dir.join("terminus-core");
        assert_eq!(crate::core_bin::version(&ours).as_deref(), Some("tm 0.1.23"));
        assert_eq!(crate::core_bin::version(&dir.join("herdr-core")), None);
        assert_eq!(crate::core_bin::find(Some(ours.to_str().unwrap())), Ok(Some(ours)));
    }
}
