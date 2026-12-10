//! Terminus (included by build.rs): the shipped mods (defaults/mods,
//! defaults/frame) in our names and in two languages. Each .js file is
//! embedded rewritten from OUT_DIR: the checked edits below, then (Portuguese
//! only) the dictionary in i18n/pt-BR/, then the names rule of the app's texts
//! (src/brand_names.rs). Herdr's pictures are swapped for ours
//! (assets/terminus/). `entry` gives the English line; the Portuguese ones are
//! collected and written by `finish` as `<NAME>_PT` (src/mods.rs picks one by
//! the language, src/brand.rs). Builds with the `upstream-names` feature embed
//! every file as it is, in both. The Windows program icon is chosen here too.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Mutex, OnceLock};

/// Replaced by the language a copy is built in ("en" or "pt-BR").
const LANGUAGE_MARK: &str = "__TERMINUS_LANGUAGE__";

/// The language choice the welcome and Settings › Look offer: settings.json's
/// `language`, then a restart (the shipped screens are rebuilt in it).
const LANGUAGE_CODE: &str = r#"
// Terminus: the language these screens were built in, and the choices.
const LANGUAGE_NOW = "__TERMINUS_LANGUAGE__";
const LANGUAGES = [
  ["pt-BR", "Português"],
  ["en", "English"],
];
const PT = LANGUAGE_NOW === "pt-BR";
"#;

const APPEARANCES: &str = "const APPEARANCES = [\n  [null, \"System\"],\n  [\"light\", \"Light\"],\n  [\"dark\", \"Dark\"],\n];\n";
/// APPEARANCES followed by the language choice (LANGUAGE_CODE, put in by `lines`).
const APPEARANCES_AND_LANGUAGE: &str = "const APPEARANCES = [\n  [null, \"System\"],\n  [\"light\", \"Light\"],\n  [\"dark\", \"Dark\"],\n];\n__TERMINUS_LANGUAGE_CODE__";

/// Changes beyond names and words, each checked: an upstream merge that moves
/// the text fails the build here instead of dropping the change silently.
const EDITS: &[(&str, &str, &str)] = &[
    // "Coming from herdr?": a note for people moving from Herdr 1.
    ("defaults/frame/welcome/main.js", "\n      .child(this.comingFromHerdr(t));", ";"),
    // The language, first thing on the welcome's first page (above the fold).
    ("defaults/frame/welcome/main.js", APPEARANCES, APPEARANCES_AND_LANGUAGE),
    (
        "defaults/frame/welcome/main.js",
        "  pageOne(t) {\n    return v_flex()\n      .gap(18)\n",
        "  pageOne(t) {\n    return v_flex()\n      .gap(18)\n      .child(h_flex().gap(10).items_center().child(div().w(84).text_size(13).text_color(t.muted).child(PT ? \"Idioma\" : \"Language\")).child(this.segment(t, LANGUAGES, LANGUAGE_NOW, (v, cx) => this.setLanguage(v, cx))))\n",
    ),
    (
        "defaults/frame/welcome/main.js",
        "  setAppearance(value, cx) {\n",
        "  // Terminus: settings.json's language, then a restart into it.\n  setLanguage(value, cx) {\n    if (value === LANGUAGE_NOW) return;\n    cx.spawn(async () => {\n      const file = `${appHome()}/settings.json`;\n      for (let i = 0; i < 3; i++) {\n        const raw = await readTextFile(file);\n        let p = {};\n        try {\n          p = raw ? JSON.parse(raw) : {};\n        } catch {\n          return;\n        }\n        p.language = value;\n        try {\n          await writeTextFile(file, JSON.stringify(p, null, 2) + \"\\n\", raw);\n          run(\"app.restart\");\n          return;\n        } catch {}\n      }\n    });\n  }\n\n  setAppearance(value, cx) {\n",
    ),
    // The same choice in Settings › Look.
    ("defaults/frame/settings/main.js", APPEARANCES, APPEARANCES_AND_LANGUAGE),
    (
        "defaults/frame/settings/main.js",
        "  appearancePicker(t) {\n",
        "  // Terminus: settings.json's language, then a restart into it.\n  languagePicker(t) {\n    return this.segmented(t, \"st-lang\", LANGUAGES, LANGUAGE_NOW, (value, cx) => {\n      if (value === LANGUAGE_NOW) return;\n      cx.spawn(async (cx) => {\n        const failed = await this.save((p) => {\n          p.language = value;\n        });\n        if (failed) notify({ ...failed, level: \"error\" });\n        else run(\"app.restart\");\n        cx.notify();\n      });\n    });\n  }\n\n  appearancePicker(t) {\n",
    ),
    (
        "defaults/frame/settings/main.js",
        "        this.row(t, \"Appearance\", \"Light or dark, or as your system is now.\", this.appearancePicker(t)),\n",
        "        this.row(t, PT ? \"Idioma\" : \"Language\", PT ? \"O idioma do Terminus. Trocar reinicia o app; os terminais continuam rodando.\" : \"Terminus's language. Changing it restarts the app; your terminals keep running.\", this.languagePicker(t)),\n        this.row(t, \"Appearance\", \"Light or dark, or as your system is now.\", this.appearancePicker(t)),\n",
    ),
    // The Terminus panel (defaults/mods/terminus): a button in the tab bar, beside Files and Changes.
    (
        "defaults/mods/sheet-tabs/main.js",
        "const enabled = shared(\"workspace.panels\") ?? [\"files\", \"changes\"];",
        "const enabled = shared(\"workspace.panels\") ?? [\"terminus\", \"files\", \"changes\"];",
    ),
    (
        "defaults/mods/sheet-tabs/main.js",
        "const panelWidths = (enabled.includes(\"files\") ? 64 : 0) + (enabled.includes(\"changes\") ? 86 : 0);",
        "const panelWidths = (enabled.includes(\"terminus\") ? 92 : 0) + (enabled.includes(\"files\") ? 64 : 0) + (enabled.includes(\"changes\") ? 86 : 0);",
    ),
    (
        "defaults/mods/sheet-tabs/main.js",
        "enabled.filter(panel => panel === \"files\" || panel === \"changes\")",
        "enabled.filter(panel => panel === \"terminus\" || panel === \"files\" || panel === \"changes\")",
    ),
    (
        "defaults/mods/sheet-tabs/main.js",
        "        .when(panelIcons && enabled.includes(\"files\"), el => el.child(panelButton(\"files\", \"Files\", \"mods/files/file.svg\")))\n",
        "        .when(panelIcons && enabled.includes(\"terminus\"), el => el.child(panelButton(\"terminus\", \"Terminus\", \"mods/terminus/icon.svg\")))\n        .when(panelIcons && enabled.includes(\"files\"), el => el.child(panelButton(\"files\", \"Files\", \"mods/files/file.svg\")))\n",
    ),
    // ...and first on the welcome's list of panels.
    (
        "defaults/frame/welcome/main.js",
        "const PANELS = [\n",
        "const PANELS = [\n  { id: \"terminus\", icon: \"terminus\", title: \"Terminus\", about: PT ? \"As suas sessões do Claude Code e os limites de uso, com o ritmo de agora.\" : \"Your Claude Code sessions and usage limits, with the pace right now.\" },\n",
    ),
    // Telemetry is off for good (src/telemetry.rs): say so, not "off for now".
    (
        "defaults/frame/settings/main.js",
        "const why = s?.off_because ? `Off for now: ${s.off_because} is set where Herdr started.` : null;",
        "const why = s?.off_because === \"Terminus\" ? (PT ? \"O Terminus nunca envia dados de uso.\" : \"Terminus never sends usage data.\") : s?.off_because ? `Off for now: ${s.off_because} is set where Herdr started.` : null;",
    ),
];

// ── G2 begin: the groups on the spaces and tabs (design 3.7, package G2) ──────────────────────────────
// The service publishes shared("terminus.decor") (defaults/mods/terminus/decor.js):
//   { spaces:    { [spaceId]: { group, name, color, colorName } },
//     terminals: { [address]: { group, name, color, colorName, leader, handle } },
//     tabs:      { [tabId]:   { group, name, color, colorName, leader } } }
// `color` is a theme key ("ansi6"), ready for theme()[color]. These edits draw it: the group's dot color and name
// on a space (sheet-side/spaces.js), ★ and the @name on an agent (sheet-side/agents.js), ★ or a bar on a tab
// (sheet-tabs/main.js). Same rule as EDITS: if upstream moves one of these lines the build fails, it does not
// drop the edit silently. They run after EDITS (none of EDITS' anchors is inside these) and are tested in
// terminus-tests/decor-build.test.mjs, which reads the block between the G2 markers. Raw strings with r##"…"##
// because the JavaScript has "# in places; `__TERMINUS_LANGUAGE__` is replaced (en / pt-BR) after the edits.
const DECOR_EDITS: &[(&str, &str, &str)] = &[
    // spaces.js: one reader of the decoration, next to the rail helper...
    (
        "defaults/mods/sheet-side/spaces.js",
        r##"const railCell = (el) => h_flex().flex_none().justify_center().child(el);
"##,
        r##"const railCell = (el) => h_flex().flex_none().justify_center().child(el);
// Terminus: the group a space belongs to ({ group, name, color }, color a theme key), from shared("terminus.decor").
const terminusDecor = (id) => (shared("terminus.decor")?.spaces ?? {})[id] ?? null;
"##,
    ),
    // ...the mark (dot, letter or rail square) takes the group's color...
    (
        "defaults/mods/sheet-side/spaces.js",
        r##"      const fill = markFill(t, colors[r.w.id]);
"##,
        r##"      const fill = markFill(t, terminusDecor(r.w.id)?.color ?? colors[r.w.id]);
"##,
    ),
    // ...and the group's name sits after the space's name.
    (
        "defaults/mods/sheet-side/spaces.js",
        r##"          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),
"##,
        r##"          .when(Boolean(terminusDecor(w.id)) && !tree, el => el.child(div().flex_none().max_w(96).truncate().px(5).py(1).rounded(4).text_size(10.5).text_color(fill)
            .tooltip(("__TERMINUS_LANGUAGE__" === "pt-BR" ? "Grupo " : "Group ") + terminusDecor(w.id).name).child(terminusDecor(w.id).name)))
          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),
"##,
    ),
    // agents.js: the reader (by terminal address)...
    (
        "defaults/mods/sheet-side/agents.js",
        r##"export const groupedBySpace = () => shared("agents.sort") === "grouped";
"##,
        r##"export const groupedBySpace = () => shared("agents.sort") === "grouped";
// Terminus: the group an agent's terminal belongs to ({ group, color, leader, handle }), from shared("terminus.decor").
const terminusDecor = (address) => (shared("terminus.decor")?.terminals ?? {})[address] ?? null;
"##,
    ),
    // ...★ (leader) or a bar (member) before the title, and the @name after it.
    (
        "defaults/mods/sheet-side/agents.js",
        r##"      .child(h_flex().flex_1().min_w(0).items_center().gap(5)
        .child(div().min_w(0).max_w(full && detail ? 112 : 200).truncate().text_color(a.status === "idle" && !a.focused ? t.muted : t.foreground).child(title))
"##,
        r##"      .child(h_flex().flex_1().min_w(0).items_center().gap(5)
        .when(Boolean(terminusDecor(a.address)), el => el.child(terminusDecor(a.address).leader
          ? div().flex_none().text_size(11).text_color(t[terminusDecor(a.address).color] ?? t.accent).tooltip(("__TERMINUS_LANGUAGE__" === "pt-BR" ? "Líder do grupo " : "Leader of group ") + terminusDecor(a.address).name).child("★")
          : div().flex_none().w(3).h(14).rounded(2).bg(t[terminusDecor(a.address).color] ?? t.accent).tooltip(("__TERMINUS_LANGUAGE__" === "pt-BR" ? "Grupo " : "Group ") + terminusDecor(a.address).name)))
        .child(div().min_w(0).max_w(full && detail ? 112 : 200).truncate().text_color(a.status === "idle" && !a.focused ? t.muted : t.foreground).child(title))
        .when(Boolean(terminusDecor(a.address)?.handle), el => el.child(div().flex_none().max_w(96).truncate().text_size(10.5).text_color(t[terminusDecor(a.address).color] ?? t.dim).child(terminusDecor(a.address).handle)))
"##,
    ),
    // tabs: the reader (by tab id)...
    (
        "defaults/mods/sheet-tabs/main.js",
        r##"const TAB_HEIGHT = 35;
"##,
        r##"const TAB_HEIGHT = 35;
// Terminus: the group a tab belongs to ({ group, name, color, leader }), from shared("terminus.decor").
const terminusDecor = (id) => (shared("terminus.decor")?.tabs ?? {})[id] ?? null;
"##,
    ),
    // ...★ on the leader's tab, a bar in the group's color on the others, before the name.
    (
        "defaults/mods/sheet-tabs/main.js",
        r##"        .child(div().min_w(0).max_w(170).truncate().child(name))
"##,
        r##"        .when(Boolean(terminusDecor(c.id)), el => el.child(terminusDecor(c.id).leader
          ? div().flex_none().text_size(11).text_color(t[terminusDecor(c.id).color] ?? t.accent).tooltip(("__TERMINUS_LANGUAGE__" === "pt-BR" ? "Líder do grupo " : "Leader of group ") + terminusDecor(c.id).name).child("★")
          : div().flex_none().w(3).h(14).rounded(2).bg(t[terminusDecor(c.id).color] ?? t.accent).tooltip(("__TERMINUS_LANGUAGE__" === "pt-BR" ? "Grupo " : "Group ") + terminusDecor(c.id).name)))
        .child(div().min_w(0).max_w(170).truncate().child(name))
"##,
    ),
];
// ── G2 end ─────────────────────────────────────────────────────────────────────────────────────────

// `terminus_panel_shown(target_os)`: the rule src/brand.rs's test checks too.
include!("terminus_panel.rs");

/// The main layout with the Terminus panel first in its right-hand stack. On
/// Windows and macOS the stack stays closed as upstream ships it: the notch is
/// Terminus's surface, and the tab bar's Terminus button opens the panel. Where
/// there is no notch (Linux) the panel is shown. Written to
/// OUT_DIR/terminus/layouts/main.json, which src/brand.rs includes (upstream's
/// file as it is with `upstream-names`).
pub fn layouts() {
    println!("cargo:rerun-if-changed=defaults/layouts/main.json");
    let text = std::fs::read_to_string("defaults/layouts/main.json").unwrap();
    let out = Path::new(&std::env::var("OUT_DIR").unwrap()).join("terminus/layouts");
    std::fs::create_dir_all(&out).unwrap();
    if upstream() {
        std::fs::write(out.join("main.json"), text).unwrap();
        return;
    }
    let mut layout: serde_json::Value = serde_json::from_str(&text).unwrap();
    fn node<'a>(n: &'a mut serde_json::Value, id: &str) -> Option<&'a mut serde_json::Value> {
        if n["id"] == id {
            return Some(n);
        }
        n.get_mut("children")?.as_array_mut()?.iter_mut().find_map(|c| node(c, id))
    }
    let body = node(&mut layout, "panel-body").expect("terminus_build: main.json has no panel-body stack");
    body["children"].as_array_mut().expect("panel-body has children").insert(0, serde_json::json!({ "id": "terminus", "type": "block", "content": { "mod": "terminus" } }));
    body["active"] = "terminus".into();
    if terminus_panel_shown(&std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default()) {
        let panel = node(&mut layout, "panel").expect("terminus_build: main.json has no panel column");
        panel["hidden"] = false.into();
    }
    std::fs::write(out.join("main.json"), serde_json::to_string_pretty(&layout).unwrap() + "\n").unwrap();
}

/// Herdr's pictures that Terminus ships its own of (assets/terminus/), under
/// the same name, so the mods that show them stay as they are.
const PICTURES: &[(&str, &str)] = &[("defaults/frame/welcome/herdr.png", "assets/terminus/terminus-logo.png")];

/// The Portuguese lines of the folder being embedded, for `finish`.
static PT_LINES: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn upstream() -> bool {
    std::env::var_os("CARGO_FEATURE_UPSTREAM_NAMES").is_some()
}

/// The program's icon on Windows (window, taskbar, Start menu).
#[allow(dead_code)] // used on Windows only
pub fn windows_icon() -> &'static str {
    if upstream() { "assets/icons/herdr-app.ico" } else { "assets/terminus/terminus.ico" }
}

/// i18n/pt-BR/*.json (src.json is the app's own, src/brand.rs): source file →
/// (whole string, translation), longest first so an outer string goes before
/// one nested in it.
fn dictionary() -> &'static HashMap<String, Vec<(String, String)>> {
    static DICTIONARY: OnceLock<HashMap<String, Vec<(String, String)>>> = OnceLock::new();
    DICTIONARY.get_or_init(|| {
        println!("cargo:rerun-if-changed=i18n/pt-BR");
        let mut out: HashMap<String, Vec<(String, String)>> = HashMap::new();
        let Ok(dir) = std::fs::read_dir("i18n/pt-BR") else { return out };
        let mut files: Vec<_> = dir.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "json")).collect();
        files.sort();
        for file in files.into_iter().filter(|p| !p.ends_with("src.json")) {
            println!("cargo:rerun-if-changed={}", file.display());
            let text = std::fs::read_to_string(&file).unwrap();
            let catalog: serde_json::Value = serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", file.display()));
            for (source, entries) in catalog.as_object().into_iter().flatten() {
                let list = out.entry(source.clone()).or_default();
                for (key, value) in entries.as_object().into_iter().flatten() {
                    if let (false, Some(value)) = (key.starts_with('_'), value.as_str()) {
                        list.push((key.clone(), value.to_owned()));
                    }
                }
            }
        }
        for list in out.values_mut() {
            list.sort_by(|a, b| b.0.len().cmp(&a.0.len()));
        }
        out
    })
}

/// Every whole string of `text` that the dictionary has for `path`, translated.
fn translate(path: &str, text: &str) -> String {
    let mut text = text.to_owned();
    for (key, value) in dictionary().get(path).into_iter().flatten() {
        for q in ['"', '\'', '`'] {
            text = text.replace(&format!("{q}{key}{q}"), &format!("{q}{value}{q}"));
        }
    }
    text
}

fn line(rel: &str, dir: &str, path: &str) -> String {
    format!("    ({rel:?}, include_bytes!(concat!(env!(\"{dir}\"), \"/{path}\"))),")
}

fn write_out(language: &str, path: &str, text: &str) -> String {
    let rel = format!("terminus/{language}/{path}");
    let out = Path::new(&std::env::var("OUT_DIR").unwrap()).join(&rel);
    std::fs::create_dir_all(out.parent().unwrap()).unwrap();
    std::fs::write(&out, text).unwrap();
    rel
}

/// Terminus's own shipped files. Builds with upstream's names leave them out:
/// upstream's tests load every shipped mod, and the panel imports the
/// `terminus` host module those builds don't have.
const OURS: &[&str] = &["defaults/mods/terminus/", "defaults/mods/workspace-chrome/terminus.svg"];

/// The generated English line that embeds `path` (relative to the package)
/// as `rel`; the Portuguese one goes to `finish`. Empty: not embedded.
pub fn entry(rel: &str, path: &str, file: &Path) -> String {
    if upstream() && OURS.iter().any(|ours| path.starts_with(ours)) {
        PT_LINES.lock().unwrap().push(String::new());
        return String::new();
    }
    let original = line(rel, "CARGO_MANIFEST_DIR", path);
    let (en, pt) = lines(rel, path, file, original);
    PT_LINES.lock().unwrap().push(pt);
    en
}

fn lines(rel: &str, path: &str, file: &Path, original: String) -> (String, String) {
    if upstream() {
        return (original.clone(), original);
    }
    if let Some((_, ours)) = PICTURES.iter().find(|(theirs, _)| *theirs == path) {
        println!("cargo:rerun-if-changed={ours}");
        let ours = line(rel, "CARGO_MANIFEST_DIR", ours);
        return (ours.clone(), ours);
    }
    if !path.ends_with(".js") {
        return (original.clone(), original);
    }
    // A Windows checkout may have CRLF; the edits are written with LF.
    let theirs = std::fs::read_to_string(file).unwrap().replace("\r\n", "\n");
    let mut edited = theirs.clone();
    // EDITS first, then the G2 block (DECOR_EDITS): each checked the same way.
    for (target, from, to) in EDITS.iter().chain(DECOR_EDITS.iter()) {
        if *target == path {
            assert!(edited.contains(from), "terminus_build: {path} no longer has {from:?}; update scripts/terminus_build.rs");
            edited = edited.replacen(from, &to.replace("__TERMINUS_LANGUAGE_CODE__", LANGUAGE_CODE), 1);
        }
    }
    let en = crate::brand_names::rename(&edited.replace(LANGUAGE_MARK, "en"));
    let pt = crate::brand_names::rename(&translate(path, &edited.replace(LANGUAGE_MARK, "pt-BR")));
    let en_line = if en == theirs { original } else { line(rel, "OUT_DIR", &write_out("en", path, &en)) };
    let pt_line = if pt == en { en_line.clone() } else { line(rel, "OUT_DIR", &write_out("pt-BR", path, &pt)) };
    (en_line, pt_line)
}

/// Writes `<name>_PT` (the Portuguese copy of the folder just embedded) next
/// to `file`, as `<file>_pt.rs`.
pub fn finish(name: &str, file: &str) {
    let lines = std::mem::take(&mut *PT_LINES.lock().unwrap());
    let code = format!("pub const {name}_PT: &[(&str, &[u8])] = &[\n{}\n];\n", lines.join("\n"));
    let out = Path::new(&std::env::var("OUT_DIR").unwrap()).join(file.replace(".rs", "_pt.rs"));
    std::fs::write(out, code).unwrap();
}
