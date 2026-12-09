//! Terminus (included by build.rs): the shipped mods (defaults/mods,
//! defaults/frame) say Terminus. Their .js files are embedded rewritten by the
//! same rule as the app's texts (src/brand_names.rs), from OUT_DIR; any other
//! file, and every build with the `upstream-names` feature (src/brand.rs),
//! embeds the file as it is.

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

/// The generated line that embeds `path` (relative to the package) as `rel`.
pub fn entry(rel: &str, path: &str, file: &Path) -> String {
    let original = format!("    ({rel:?}, include_bytes!(concat!(env!(\"CARGO_MANIFEST_DIR\"), \"/{path}\"))),");
    if std::env::var_os("CARGO_FEATURE_UPSTREAM_NAMES").is_some() || !path.ends_with(".js") {
        return original;
    }
    // A Windows checkout may have CRLF; the edits are written with LF.
    let upstream = std::fs::read_to_string(file).unwrap().replace("\r\n", "\n");
    let mut text = upstream.clone();
    for (edited, from, to) in EDITS {
        if *edited == path {
            assert!(text.contains(from), "terminus_build: {path} no longer has {from:?}; update scripts/terminus_build.rs");
            text = text.replace(from, to);
        }
    }
    let ours = crate::brand_names::rename(&text);
    if ours == upstream {
        return original;
    }
    let out = Path::new(&std::env::var("OUT_DIR").unwrap()).join("terminus").join(path);
    std::fs::create_dir_all(out.parent().unwrap()).unwrap();
    std::fs::write(&out, ours).unwrap();
    format!("    ({rel:?}, include_bytes!(concat!(env!(\"OUT_DIR\"), \"/terminus/{path}\"))),")
}
