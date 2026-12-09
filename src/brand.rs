//! Terminus: the names that tell this app apart from Herdr's, in one place, so
//! it runs beside an installed Herdr without touching it (its own home, socket,
//! core and releases) and sends nothing to Herdr's servers.
//!
//! Built with the `upstream-names` feature these are Herdr's names again: only
//! to run Herdr's own tests unchanged (our CI). Every other build is Terminus.
//! Internal names (crates, `HERDR_*` variables, the mods' `"herdr"` module)
//! stay Herdr's, so merging Herdr's new releases stays easy.

use std::borrow::Cow;
use std::sync::LazyLock;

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
pub const RELEASES: &str = pick("https://raw.githubusercontent.com/Cassseb/terminus-updates/main", "https://releases.herdr.dev");

/// Herdr's telemetry and feedback servers: empty in Terminus, which sends nothing.
pub const fn herdr_only(url: &'static str) -> &'static str {
    pick("", url)
}

/// A text for people (help, messages, the setup screen) with Herdr's names
/// swapped for ours.
pub fn text(s: &str) -> Cow<'_, str> {
    if upstream_names() {
        return Cow::Borrowed(s);
    }
    static HC: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(r"\bhc\b").unwrap());
    let s = s.replace("https://releases.herdr.dev", RELEASES).replace("herdr-app", APP).replace("herdr-core", CORE).replace("Herdr", NAME);
    Cow::Owned(HC.replace_all(&s, CORE_CLI).into_owned())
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
