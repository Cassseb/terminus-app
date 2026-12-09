//! Terminus (included by build.rs): the shipped mods (defaults/mods,
//! defaults/frame) say Terminus. Their .js files are embedded rewritten by the
//! same rule as the app's texts (src/brand_names.rs), from OUT_DIR, and
//! Herdr's pictures are swapped for ours (assets/terminus/); any other file,
//! and every build with the `upstream-names` feature (src/brand.rs), embeds
//! the file as it is. The Windows program icon is chosen here too.

use std::path::Path;

/// Changes beyond the names, each checked: an upstream merge that moves the
/// text fails the build here instead of dropping the change silently.
const EDITS: &[(&str, &str, &str)] = &[
    // "Coming from herdr?": a note for people moving from Herdr 1.
    ("defaults/frame/welcome/main.js", "\n      .child(this.comingFromHerdr(t));", ";"),
    // Telemetry is off for good (src/telemetry.rs): say so, not "off for now".
    (
        "defaults/frame/settings/main.js",
        "const why = s?.off_because ? `Off for now: ${s.off_because} is set where Herdr started.` : null;",
        "const why = s?.off_because === \"Terminus\" ? \"Terminus never sends usage data.\" : s?.off_because ? `Off for now: ${s.off_because} is set where Herdr started.` : null;",
    ),
];

/// Herdr's pictures that Terminus ships its own of (assets/terminus/), under
/// the same name, so the mods that show them stay as they are.
const PICTURES: &[(&str, &str)] = &[("defaults/frame/welcome/herdr.png", "assets/terminus/terminus-logo.png")];

fn upstream() -> bool {
    std::env::var_os("CARGO_FEATURE_UPSTREAM_NAMES").is_some()
}

/// The program's icon on Windows (window, taskbar, Start menu).
#[allow(dead_code)] // used on Windows only
pub fn windows_icon() -> &'static str {
    if upstream() { "assets/icons/herdr-app.ico" } else { "assets/terminus/terminus.ico" }
}

/// The generated line that embeds `path` (relative to the package) as `rel`.
pub fn entry(rel: &str, path: &str, file: &Path) -> String {
    let original = format!("    ({rel:?}, include_bytes!(concat!(env!(\"CARGO_MANIFEST_DIR\"), \"/{path}\"))),");
    if upstream() {
        return original;
    }
    if let Some((_, ours)) = PICTURES.iter().find(|(theirs, _)| *theirs == path) {
        println!("cargo:rerun-if-changed={ours}");
        return format!("    ({rel:?}, include_bytes!(concat!(env!(\"CARGO_MANIFEST_DIR\"), \"/{ours}\"))),");
    }
    if !path.ends_with(".js") {
        return original;
    }
    // A Windows checkout may have CRLF; the edits are written with LF.
    let theirs = std::fs::read_to_string(file).unwrap().replace("\r\n", "\n");
    let mut text = theirs.clone();
    for (edited, from, to) in EDITS {
        if *edited == path {
            assert!(text.contains(from), "terminus_build: {path} no longer has {from:?}; update scripts/terminus_build.rs");
            text = text.replace(from, to);
        }
    }
    let ours = crate::brand_names::rename(&text);
    if ours == theirs {
        return original;
    }
    let out = Path::new(&std::env::var("OUT_DIR").unwrap()).join("terminus").join(path);
    std::fs::create_dir_all(out.parent().unwrap()).unwrap();
    std::fs::write(&out, ours).unwrap();
    format!("    ({rel:?}, include_bytes!(concat!(env!(\"OUT_DIR\"), \"/terminus/{path}\"))),")
}
