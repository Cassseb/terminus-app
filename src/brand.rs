//! Terminus: the names that tell this app apart from Herdr's, in one place, so
//! it runs beside an installed Herdr without touching it (its own home, socket,
//! core and releases) and sends nothing to Herdr's servers.
//!
//! Built with the `upstream-names` feature these are Herdr's names again: only
//! to run Herdr's own tests unchanged (our CI). Every other build is Terminus.
//! Internal names (crates, `HERDR_*` variables, the mods' `"herdr"` module)
//! stay Herdr's, so merging Herdr's new releases stays easy.

use std::borrow::Cow;
use std::sync::OnceLock;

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

/// The main layout, with the Terminus panel (scripts/terminus_build.rs: layouts).
pub const MAIN_LAYOUT: &str = include_str!(concat!(env!("OUT_DIR"), "/terminus/layouts/main.json"));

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

/// A text for people (help, guides, messages, the setup screen, the macOS
/// menu) in the language they see and with Herdr's names swapped for ours: the
/// same rule build.rs applies to the shipped mods (src/brand_names.rs).
pub fn text(s: &str) -> Cow<'_, str> {
    text_in(language(), s)
}

fn text_in<'a>(language: &str, s: &'a str) -> Cow<'a, str> {
    if upstream_names() {
        return Cow::Borrowed(s);
    }
    let s = if language == "pt-BR" { translate(s).map_or(Cow::Borrowed(s), Cow::Owned) } else { Cow::Borrowed(s) };
    Cow::Owned(names::rename(&s))
}

/// The language people see: settings.json's `language` ("pt-BR" or "en"),
/// picked on the welcome or in Settings › Look; without it, the system's.
/// Read once: picking another restarts the app (i18n/README.md).
pub fn language() -> &'static str {
    static LANGUAGE: OnceLock<&'static str> = OnceLock::new();
    *LANGUAGE.get_or_init(|| {
        if upstream_names() {
            return "en";
        }
        let chosen = std::fs::read_to_string(crate::settings::path())
            .ok()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
            .and_then(|v| v.get("language").and_then(|l| l.as_str()).map(str::to_owned));
        match chosen.as_deref() {
            Some("pt-BR") => "pt-BR",
            Some("en") => "en",
            _ if system_speaks_portuguese() => "pt-BR",
            _ => "en",
        }
    })
}

fn system_speaks_portuguese() -> bool {
    #[cfg(windows)]
    {
        // The display language; its primary id is LANG_PORTUGUESE (0x16) for Brazil and Portugal.
        let id = unsafe { windows_sys::Win32::Globalization::GetUserDefaultUILanguage() };
        id & 0x3ff == 0x16
    }
    #[cfg(not(windows))]
    {
        let env = ["LC_ALL", "LC_MESSAGES", "LANG"].iter().find_map(|k| std::env::var(k).ok().filter(|v| !v.is_empty() && v != "C" && v != "POSIX"));
        // An app opened from Finder or the Dock has no LANG: ask the system.
        let mac = || {
            cfg!(target_os = "macos")
                .then(|| std::process::Command::new("/usr/bin/defaults").args(["read", "-g", "AppleLocale"]).output().ok())
                .flatten()
                .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
        };
        env.or_else(mac).is_some_and(|v| v.trim().starts_with("pt"))
    }
}

/// The shipped mods to install (src/mods.rs), in the language people see.
pub fn in_language(en: &'static [(&'static str, &'static [u8])], pt: &'static [(&'static str, &'static [u8])]) -> &'static [(&'static str, &'static [u8])] {
    if language() == "pt-BR" { pt } else { en }
}

/// i18n/pt-BR/src.json: the app's own texts, `{}` where something changes; the
/// most specific first (more `{}`, then longer).
fn patterns() -> &'static [(Vec<String>, Vec<String>)] {
    static PATTERNS: OnceLock<Vec<(Vec<String>, Vec<String>)>> = OnceLock::new();
    PATTERNS.get_or_init(|| {
        let catalog: serde_json::Value = serde_json::from_str(include_str!("../i18n/pt-BR/src.json")).unwrap_or_default();
        let split = |s: &str| s.split("{}").map(str::to_owned).collect::<Vec<_>>();
        let mut out: Vec<_> = catalog
            .get("src")
            .and_then(serde_json::Value::as_object)
            .into_iter()
            .flatten()
            .filter(|(key, _)| !key.starts_with('_'))
            .filter_map(|(key, value)| Some((split(key), split(value.as_str()?))))
            .filter(|(from, to)| from.len() == to.len())
            .collect();
        out.sort_by(|a, b| b.0.len().cmp(&a.0.len()).then(b.0.concat().len().cmp(&a.0.concat().len())));
        out
    })
}

/// `s` in Portuguese, if src.json has its shape.
fn translate(s: &str) -> Option<String> {
    patterns().iter().find_map(|(from, to)| {
        let gaps = fill(s, from)?;
        let mut out = to[0].clone();
        for (gap, part) in gaps.iter().zip(&to[1..]) {
            out.push_str(gap);
            out.push_str(part);
        }
        Some(out)
    })
}

/// What `s` has in each `{}` of a pattern split at them, if it has that shape.
fn fill<'a>(s: &'a str, parts: &[String]) -> Option<Vec<&'a str>> {
    let (first, last) = (parts.first()?, parts.last()?);
    if parts.len() == 1 {
        return (s == first).then(Vec::new);
    }
    if s.len() < first.len() + last.len() {
        return None;
    }
    let mut rest = s.strip_prefix(first.as_str())?.strip_suffix(last.as_str())?;
    let mut gaps = Vec::new();
    for middle in &parts[1..parts.len() - 1] {
        let at = rest.find(middle.as_str())?;
        gaps.push(&rest[..at]);
        rest = &rest[at + middle.len()..];
    }
    gaps.push(rest);
    Some(gaps)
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
        assert_eq!(text_in("en", "Herdr needs herdr-core: hc update"), "Terminus needs terminus-core: tm update");
        assert_eq!(text_in("en", "Home: ~/.config/herdr-app (HERDR_APP_HOME picks another)."), "Home: ~/.config/terminus (HERDR_APP_HOME picks another).");
        assert_eq!(text_in("en", "(it should answer `--version` with `hc …`)"), "(it should answer `--version` with `tm …`)");
        assert_eq!(
            text_in("en", "Install it for me puts it in ~/.local/bin (with hc), like its own installer: curl -fsSL https://releases.herdr.dev/core/install.sh | sh"),
            format!("Install it for me puts it in ~/.local/bin (with tm), like its own installer: curl -fsSL {RELEASES}/core/install.sh | sh")
        );
        // Words that only contain "hc" stay.
        assert_eq!(text_in("en", "which chcp"), "which chcp");
        // The mods' `hc()` function stays; the command people type becomes `tm`.
        assert_eq!(text_in("en", "import { hc, exec } from \"herdr\"; await hc([\"ls\"]); exec(\"hc\", a)"), "import { hc, exec } from \"herdr\"; await hc([\"ls\"]); exec(\"hc\", a)");
        assert_eq!(text_in("en", "`hc(args)` (`hc read <t>` gives a terminal's text)"), "`hc(args)` (`tm read <t>` gives a terminal's text)");
        assert_eq!(text_in("en", "`exec`, `hc` and `writeTextFile` still run"), "`exec`, `hc` and `writeTextFile` still run");
        assert_eq!(text_in("en", "You can use `hc` yourself: hc ls, then hc's help."), "You can use `tm` yourself: tm ls, then tm's help.");
        assert_eq!(text_in("en", "const login = /needs login; run hc machine login \\1$/;"), "const login = /needs login; run tm machine login \\1$/;");
        assert_eq!(text_in("en", "# hc: agents. Start them with hc, so you stay reachable."), "# tm: agents. Start them with tm, so you stay reachable.");
        // The tags the core puts on messages between agents stay as they are.
        assert_eq!(text_in("en", "`<hc from=\"t7\">...</hc>`, and <hc> tags"), "`<hc from=\"t7\">...</hc>`, and <hc> tags");
        assert_eq!(text_in("en", "import { spaces, run, hc, exec } from \"herdr\";"), "import { spaces, run, hc, exec } from \"herdr\";");
    }

    #[test]
    fn the_app_speaks_portuguese() {
        assert_eq!(text_in("pt-BR", "Herdr needs herdr-core"), "O Terminus precisa do terminus-core");
        assert_eq!(text_in("pt-BR", "Herdr 0.2.0 is ready · herdr-core 0.1.24 is available"), "O Terminus 0.2.0 está pronto · o terminus-core 0.1.24 está disponível");
        assert_eq!(text_in("pt-BR", "Herdr 0.2.0 is available"), "O Terminus 0.2.0 está disponível");
        assert_eq!(text_in("pt-BR", "Or update it yourself: hc update"), "Ou atualize você mesmo: tm update");
        assert_eq!(text_in("pt-BR", "Quit Herdr"), "Sair do Terminus");
        assert_eq!(text_in("pt-BR", "No space open"), "Nenhum espaço aberto");
        assert_eq!(text_in("pt-BR", "Press Ctrl ⇧ N to create a space."), "Aperte Ctrl ⇧ N para criar um espaço.");
        assert_eq!(text_in("pt-BR", "Updated to 0.1.21"), "Atualizado para a 0.1.21");
        // What the dictionary doesn't have stays in English, in our names.
        assert_eq!(text_in("pt-BR", "Herdr did something new"), "Terminus did something new");
        assert_eq!(text_in("en", "Herdr needs herdr-core"), "Terminus needs terminus-core");
        // Every pattern has the same number of {} on both sides.
        let catalog: serde_json::Value = serde_json::from_str(include_str!("../i18n/pt-BR/src.json")).unwrap();
        for (key, value) in catalog["src"].as_object().unwrap().iter().filter(|(k, _)| !k.starts_with('_')) {
            assert_eq!(key.matches("{}").count(), value.as_str().unwrap().matches("{}").count(), "{key}");
        }
    }

    /// Every word of i18n/pt-BR still has its whole string in the source:
    /// when Herdr changes a text, the dictionary has to follow.
    #[test]
    fn every_translation_still_has_its_source() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let mut stale = Vec::new();
        for entry in std::fs::read_dir(root.join("i18n/pt-BR")).unwrap().flatten() {
            let path = entry.path();
            if path.extension().is_none_or(|x| x != "json") || path.ends_with("src.json") {
                continue;
            }
            let catalog: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
            for (source, entries) in catalog.as_object().unwrap() {
                let text = std::fs::read_to_string(root.join(source)).unwrap_or_default().replace("\r\n", "\n");
                for key in entries.as_object().unwrap().keys().filter(|k| !k.starts_with('_')) {
                    if !['"', '\'', '`'].iter().any(|q| text.contains(&format!("{q}{key}{q}"))) {
                        stale.push(format!("{source}: {key:?}"));
                    }
                }
            }
        }
        assert!(stale.is_empty(), "no longer in the source (update i18n/pt-BR):\n{}", stale.join("\n"));
    }

    /// The shipped mods come in both languages, each knowing which it is.
    #[test]
    fn the_shipped_mods_come_in_both_languages() {
        let find = |mods: &[(&str, &[u8])], name: &str| String::from_utf8(mods.iter().find(|(p, _)| *p == name).unwrap().1.to_vec()).unwrap();
        let en = find(crate::mods::FRAME_MODS, "welcome/main.js");
        let pt = find(crate::mods::FRAME_MODS_PT, "welcome/main.js");
        assert!(en.contains("const LANGUAGE_NOW = \"en\";") && en.contains("this.setLanguage(v, cx)"));
        assert!(pt.contains("const LANGUAGE_NOW = \"pt-BR\";"));
        assert!(find(crate::mods::FRAME_MODS_PT, "settings/main.js").contains("this.languagePicker(t)"));
        assert_eq!(crate::mods::FRAME_MODS.len(), crate::mods::FRAME_MODS_PT.len());
        assert_eq!(crate::mods::DEFAULT_MODS.len(), crate::mods::DEFAULT_MODS_PT.len());
    }

    // `terminus_panel_shown(target_os)`: the same rule the build script applies to main.json.
    include!("../scripts/terminus_panel.rs");

    /// The main layout has the Terminus panel first in its right-hand stack: closed
    /// on Windows and macOS (the notch is the surface; the tab bar's Terminus button
    /// opens it), shown where there is no notch (Linux).
    #[test]
    fn the_main_layout_has_the_terminus_panel_closed_where_the_notch_is() {
        let layout: serde_json::Value = serde_json::from_str(MAIN_LAYOUT).unwrap();
        fn find<'a>(n: &'a serde_json::Value, id: &str) -> Option<&'a serde_json::Value> {
            if n["id"] == id {
                return Some(n);
            }
            n["children"].as_array()?.iter().find_map(|c| find(c, id))
        }
        let body = find(&layout, "panel-body").unwrap();
        assert_eq!(body["children"][0]["content"]["mod"], "terminus");
        assert_eq!(body["active"], "terminus");
        // this build's form (std::env::consts::OS is the target the test was built for)...
        assert_eq!(find(&layout, "panel").unwrap()["hidden"], !terminus_panel_shown(std::env::consts::OS));
        // ...and the rule for every form: closed with the notch, shown without it
        assert!(!terminus_panel_shown("windows"));
        assert!(!terminus_panel_shown("macos"));
        assert!(terminus_panel_shown("linux"));
        assert_eq!(terminus_panel_shown(std::env::consts::OS), !cfg!(any(windows, target_os = "macos")), "the rule agrees with the notch's SUPPORTED");
        let tabs = String::from_utf8(crate::mods::DEFAULT_MODS.iter().find(|(p, _)| *p == "sheet-tabs/main.js").unwrap().1.to_vec()).unwrap();
        assert!(tabs.contains("panelButton(\"terminus\""));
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
