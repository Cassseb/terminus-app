//! Terminus: how a text for people trades Herdr's names for ours. One rule,
//! shared by src/brand.rs (what the app prints and shows) and build.rs (the
//! shipped mods in defaults/), so both say the same. Plain std: build.rs has
//! no dependencies.

/// Where Terminus releases live (Cassseb/terminus-updates).
pub const RELEASES: &str = "https://raw.githubusercontent.com/Cassseb/terminus-updates/main";

/// Herdr, herdr-app, herdr-core and the `hc` command, in our names.
pub fn rename(s: &str) -> String {
    let s = s
        .replace("https://releases.herdr.dev", RELEASES)
        .replace("herdr-app", "terminus")
        .replace("herdr-core", "terminus-core")
        .replace("Herdr", "Terminus");
    rename_cli(&s)
}

/// `hc`, the core's command, becomes `tm` where it is a word for people:
/// "hc ls", "`hc …`", "(with hc)", "with hc, so", "# hc: agents", "hc's help".
/// Not the mods' function (`hc(`, `{ hc, exec }`), not a program name in code
/// (`"hc"`), not the `hc` the docs list next to `exec` (the function again),
/// and not the `<hc>` tags the core puts on messages between agents.
fn rename_cli(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = String::with_capacity(s.len());
    let (mut last, mut i) = (0, 0);
    while let Some(off) = s[i..].find("hc") {
        let at = i + off;
        let end = at + 2;
        let before = at.checked_sub(1).map(|j| b[j]);
        let after = b.get(end).copied();
        let in_word = before.is_some_and(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'$' | b'.' | b'-' | b'<'));
        // A comma after it is prose ("with hc, so") unless it is in a list of names (`{ hc, exec }`).
        let listed = at >= 2 && matches!(&b[at - 2..at], b"{ " | b", ");
        let for_people = matches!(after, None | Some(b' ' | b'\'' | b'`' | b')' | b'\n' | b'\r' | b'.' | b';' | b':'))
            || (after == Some(b',') && !listed);
        let api = before == Some(b'`') && after == Some(b'`') && b[at.saturating_sub(25)..at].windows(6).any(|w| w == b"`exec`");
        if !in_word && for_people && !api {
            out.push_str(&s[last..at]);
            out.push_str("tm");
            last = end;
        }
        i = end;
    }
    out.push_str(&s[last..]);
    out
}
