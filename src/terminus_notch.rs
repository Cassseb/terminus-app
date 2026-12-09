//! Terminus: the notch — a window of its own above every program, like the
//! Terminus Electron app's (`~/znotch`, `src/main/main.mjs`). It hosts the
//! `terminus` mod with `props {"notch": true}` (`defaults/mods/terminus/view/notch.js`)
//! in the main window's mod VM, so the copy joins the mod's one service
//! (`service.js`), with the `herdr` module and the requests the main window serves.
//!
//! The split is the Electron app's: the mod is the page (what shows, when the
//! card comes down, when the panel opens and closes, the motion), this is the
//! window around it.
//! - The mod asks for the box its body needs (`notchFit(width, height)`). The
//!   window grows to it at once and shrinks only `SHRINK_AFTER` later, once
//!   the body's closing motion is over: resizing a transparent window in the
//!   middle of an animation drops frames (the Electron app measured it).
//! - While the window is bigger than the body, the transparent part lets the
//!   click through to the program below (Windows: `terminus.notch.passthrough`).
//! - It tells the mod where the pointer is (`pointer`: GPUI can miss the
//!   pointer leaving), whether it has the keyboard (`active`), the screen's
//!   size, and gives the keyboard back to the program that had it (`release`).
//! - Ctrl+Alt+Z (⌃⌥Z on macOS) shows and hides it from anywhere
//!   (`terminus.notch.hotkey` in shared.json changes it); `terminus.notch` (the
//!   mod's command) too.
//! - Settings in the app's shared.json: `terminus.notch` ("off" turns it
//!   off), `terminus.notch.layout` (top, symbol, side, float),
//!   `terminus.notch.hotkey`, `terminus.notch.screen` ("cursor", the default,
//!   or 1, 2… from the left), `terminus.notch.float` (where the floating one was left).
//!
//! Windows and macOS (`win.rs`, `mac.rs`: placing, showing, the hotkey);
//! elsewhere it doesn't open.

use crate::mods::{self, Instance};
use crate::window::AppWindow;
use gpui::prelude::FluentBuilder as _;
use gpui::*;
use herdr_shell::{ShellRoot, ShellRuntime};
use serde_json::{Value, json};
use std::cell::RefCell;
use std::rc::Rc;
use std::sync::OnceLock;
use std::time::{Duration, Instant};

#[cfg(windows)]
#[path = "terminus_notch/win.rs"]
mod native;
#[cfg(target_os = "macos")]
#[path = "terminus_notch/mac.rs"]
mod native;
#[cfg(not(any(windows, target_os = "macos")))]
mod native {
    //! No notch here yet: nothing opens it (`SUPPORTED`).
    #![allow(dead_code)]
    use super::{Hotkey, Rel, Screen};
    pub type Handle = isize;
    pub fn handle(_: &gpui::Window) -> Option<Handle> { None }
    pub fn prepare(_: Handle) {}
    pub fn screen_at_cursor() -> Option<Screen> { None }
    pub fn screens() -> Vec<Screen> { Vec::new() }
    pub fn screen_of(_: Handle) -> Option<Screen> { None }
    pub fn place(_: Handle, _: &Screen, _: Rel) {}
    pub fn set_shown(_: Handle, _: bool) {}
    pub fn cursor_in(_: Handle, _: &Screen) -> Option<(f32, f32)> { None }
    pub fn frame_rel(_: Handle, _: &Screen) -> Option<Rel> { None }
    pub fn start_drag(window: &gpui::Window) { window.start_window_move() }
    pub fn register_hotkey(_: Hotkey, _: async_channel::Sender<()>) -> Result<(), String> { Err("no global hotkey on this system".into()) }
    pub fn set_passthrough(_: Handle, _: bool) {}
    pub fn keep_on_top(_: Handle) {}
    pub fn foreground() -> Option<Handle> { None }
    pub fn give_back(_: Handle, _: Handle) {}
}

/// Where the notch opens. Linux: not yet (no layer to keep it above every program).
const SUPPORTED: bool = cfg!(any(windows, target_os = "macos"));

const KEY_ON: &str = "terminus.notch";
const KEY_LAYOUT: &str = "terminus.notch.layout";
const KEY_HOTKEY: &str = "terminus.notch.hotkey";
const KEY_FLOAT: &str = "terminus.notch.float";
const KEY_SCREEN: &str = "terminus.notch.screen";
const KEY_PASSTHROUGH: &str = "terminus.notch.passthrough";
const DEFAULT_HOTKEY: &str = "ctrl-alt-z";

/// The concave corners that join the body to the screen's edge (the Electron app's `--fillet`).
pub const FILLET: f32 = 14.0;
/// The collapsed bar's height (the Electron app's `--bar-h`).
pub const BAR_H: f32 = 40.0;
/// The body's first box, before the mod asks for its own (the mod measures its bar).
const TOP_BAR_W: f32 = 660.0;
const SYMBOL_W: f32 = 52.0;
const SIDE_TAB: (f32, f32) = (58.0, 150.0);
/// The side tab's height on the screen, as a share of the work area (the Electron app's `along`).
const SIDE_ALONG: f32 = 0.4;
/// The floating window's first place: this far below the top of the work area, centered.
const FLOAT_TOP: f32 = 56.0;
/// The window shrinks this long after the body asked for less (the Electron app's 650 ms):
/// the closing motion (0.28–0.3 s) is over by then.
const SHRINK_AFTER: Duration = Duration::from_millis(650);
/// Keeping it above the others again, every so often (another "topmost" window may have come in).
const TOP_AGAIN: Duration = Duration::from_secs(15);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layout {
    /// The bar hanging from the top of the screen.
    Top,
    /// Only the ring at the top; the bar and the panel open from it.
    Symbol,
    /// A tab on the right edge.
    Side,
    /// A window of its own, wherever it's dropped.
    Float,
}

impl Layout {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "top" | "notch" => Some(Self::Top),
            "symbol" => Some(Self::Symbol),
            "side" => Some(Self::Side),
            "float" | "popup" => Some(Self::Float),
            _ => None,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Top => "top",
            Self::Symbol => "symbol",
            Self::Side => "side",
            Self::Float => "float",
        }
    }

    /// The body's box until the mod asks for its own.
    fn first_box(self) -> (f32, f32) {
        match self {
            Self::Top | Self::Float => (TOP_BAR_W, BAR_H),
            Self::Symbol => (SYMBOL_W, BAR_H),
            Self::Side => SIDE_TAB,
        }
    }
}

/// A rectangle in logical pixels, top-down, from the top left of a screen's work area.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rel {
    pub left: f32,
    pub top: f32,
    pub width: f32,
    pub height: f32,
}

impl Rel {
    fn contains(&self, (x, y): (f32, f32)) -> bool {
        x >= self.left && y >= self.top && x < self.left + self.width && y < self.top + self.height
    }
}

/// A screen's work area (without the taskbar or the menu bar and Dock), in the
/// system's own units (`win.rs`: physical pixels; `mac.rs`: points, bottom-up),
/// and how many of them make one logical pixel.
#[derive(Clone, Debug, PartialEq)]
pub struct Screen {
    pub key: isize,
    pub work: [f64; 4],
    pub scale: f64,
}

impl Screen {
    /// The work area's size in logical pixels.
    fn size(&self) -> (f32, f32) {
        ((self.work[2] / self.scale) as f32, (self.work[3] / self.scale) as f32)
    }
}

/// Where the window goes on a work area of `work` logical pixels, holding a
/// body of `body` (the mod's box, without the fillets). `float_at`: the
/// floating one's center and top.
pub fn frame(layout: Layout, body: (f32, f32), work: (f32, f32), float_at: Option<(f32, f32)>) -> Rel {
    let (ww, wh) = work;
    let (bw, bh) = (body.0.max(1.0), body.1.max(1.0));
    match layout {
        Layout::Top | Layout::Symbol => {
            // the fillets on both sides of the body
            let width = (bw + 2.0 * FILLET).min(ww);
            Rel { left: ((ww - width) / 2.0).round(), top: 0.0, width, height: bh.min(wh) }
        }
        Layout::Side => {
            // the fillets above and below the body
            let width = bw.min(ww);
            let height = (bh + 2.0 * FILLET).min(wh);
            let top = (wh * SIDE_ALONG - height / 2.0).clamp(0.0, (wh - height).max(0.0)).round();
            Rel { left: ww - width, top, width, height }
        }
        Layout::Float => {
            let (width, height) = (bw.min(ww), bh.min(wh));
            let (center, top) = float_at.unwrap_or((ww / 2.0, FLOAT_TOP));
            let left = (center - width / 2.0).clamp(0.0, (ww - width).max(0.0)).round();
            let top = top.clamp(0.0, (wh - height).max(0.0)).round();
            Rel { left, top, width, height }
        }
    }
}

/// Where the body sits inside a window of `win` (window-relative logical
/// pixels), as the mod lays it out: hanging from the top and centered (top,
/// symbol), against the right edge and centered (side), at the top and
/// centered (float).
pub fn body_in(layout: Layout, body: (f32, f32), win: (f32, f32)) -> Rel {
    let (ww, wh) = win;
    match layout {
        Layout::Top | Layout::Symbol => {
            let w = (body.0 + 2.0 * FILLET).min(ww);
            Rel { left: (ww - w) / 2.0, top: 0.0, width: w, height: body.1.min(wh) }
        }
        Layout::Side => {
            let (w, h) = (body.0.min(ww), (body.1 + 2.0 * FILLET).min(wh));
            Rel { left: ww - w, top: (wh - h) / 2.0, width: w, height: h }
        }
        Layout::Float => {
            let w = body.0.min(ww);
            Rel { left: (ww - w) / 2.0, top: 0.0, width: w, height: body.1.min(wh) }
        }
    }
}

/// A key combination for the hotkey, as `ctrl-alt-z` (also `+`; letters,
/// digits, F1–F24; ctrl, alt/option, shift, cmd/win).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Hotkey {
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub cmd: bool,
    pub key: Key,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Key {
    /// a–z or 0–9, lowercase.
    Char(char),
    /// F1–F24.
    F(u8),
}

impl Hotkey {
    pub fn parse(s: &str) -> Option<Self> {
        let (mut ctrl, mut alt, mut shift, mut cmd, mut key) = (false, false, false, false, None);
        for part in s.trim().to_ascii_lowercase().split(['-', '+']) {
            match part {
                "ctrl" | "control" => ctrl = true,
                "alt" | "option" | "opt" => alt = true,
                "shift" => shift = true,
                "cmd" | "super" | "win" | "meta" => cmd = true,
                p if p.len() == 1 && p.chars().all(|c| c.is_ascii_alphanumeric()) => key = p.chars().next().map(Key::Char),
                p if p.len() > 1 && p.starts_with('f') => match p[1..].parse::<u8>() {
                    Ok(n) if (1..=24).contains(&n) => key = Some(Key::F(n)),
                    _ => return None,
                },
                _ => return None,
            }
        }
        let key = key?;
        // A bare letter would be taken from every program.
        (ctrl || alt || cmd || matches!(key, Key::F(_))).then_some(Self { ctrl, alt, shift, cmd, key })
    }

    /// As people read it on this system: "Ctrl+Alt+Z", "⌃⌥Z".
    pub fn label(&self) -> String {
        let key = match self.key {
            Key::Char(c) => c.to_ascii_uppercase().to_string(),
            Key::F(n) => format!("F{n}"),
        };
        if cfg!(target_os = "macos") {
            let mut s = String::new();
            for (on, sign) in [(self.ctrl, "⌃"), (self.alt, "⌥"), (self.shift, "⇧"), (self.cmd, "⌘")] {
                if on {
                    s.push_str(sign);
                }
            }
            s + &key
        } else {
            let mut parts: Vec<&str> = Vec::new();
            for (on, name) in [(self.ctrl, "Ctrl"), (self.alt, "Alt"), (self.shift, "Shift"), (self.cmd, "Win")] {
                if on {
                    parts.push(name);
                }
            }
            parts.push(&key);
            parts.join("+")
        }
    }
}

/// What the mod (`notchAction`, `notchFit`), the command and the hotkey ask.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Toggle,
    Show,
    Hide,
    On,
    Off,
    Layout(Layout),
    /// 1, 2… from the left; 0: the pointer's.
    Screen(usize),
    NextScreen,
    /// The main window to the front (going to a session's terminal).
    FocusApp,
    /// The keyboard back to the program that had it before the notch took it.
    Release,
    /// The box the mod's body needs, in logical pixels (`notchFit`).
    Fit(u32, u32),
}

impl Action {
    pub fn parse(s: &str) -> Option<Self> {
        let s = s.trim();
        let s = s.strip_prefix("notch-").or_else(|| s.strip_prefix("notch:")).unwrap_or(s);
        Some(match s {
            "" | "notch" | "toggle" => Self::Toggle,
            "show" => Self::Show,
            "hide" => Self::Hide,
            "on" => Self::On,
            "off" => Self::Off,
            "focus-app" => Self::FocusApp,
            "release" => Self::Release,
            "screen" | "screen-next" => Self::NextScreen,
            "screen-cursor" => Self::Screen(0),
            other if other.starts_with("screen-") => Self::Screen(other["screen-".len()..].parse().ok().filter(|n| (1..=9).contains(n))?),
            other => Self::Layout(Layout::parse(other.strip_prefix("layout-").or_else(|| other.strip_prefix("layout:"))?)?),
        })
    }
}

static ACTIONS: OnceLock<async_channel::Sender<Action>> = OnceLock::new();

/// What `notch()` tells the mod.
#[derive(Clone)]
struct Info {
    shown: bool,
    layout: Layout,
    hotkey: String,
    hotkey_ok: Option<bool>,
    screens: usize,
    /// The pointer is over the window (GPUI's hover, or the system's cursor).
    pointer: bool,
    /// The window has the keyboard (a reply being typed).
    active: bool,
    /// The work area, in logical pixels.
    work: (f32, f32),
}

thread_local! {
    static INFO: RefCell<Info> = RefCell::new(Info { shown: false, layout: Layout::Top, hotkey: String::new(), hotkey_ok: None, screens: 1, pointer: false, active: false, work: (0.0, 0.0) });
    static NOTCH: RefCell<Option<WindowHandle<NotchView>>> = const { RefCell::new(None) };
    static MAIN_WINDOWS: RefCell<Vec<WindowId>> = const { RefCell::new(Vec::new()) };
}

fn enabled() -> bool {
    SUPPORTED && !crate::brand::upstream_names()
}

fn shared_str(key: &str) -> Option<String> {
    mods::shared(key).and_then(|v| v.as_str().map(str::to_owned))
}

fn is_on() -> bool {
    shared_str(KEY_ON).as_deref() != Some("off")
}

/// The transparent part lets the click through (Windows), unless `terminus.notch.passthrough` is "off".
fn passthrough_on() -> bool {
    shared_str(KEY_PASSTHROUGH).as_deref() != Some("off")
}

fn saved_layout() -> Layout {
    shared_str(KEY_LAYOUT).and_then(|s| Layout::parse(&s)).unwrap_or(Layout::Top)
}

fn saved_float() -> Option<(f32, f32)> {
    let v = mods::shared(KEY_FLOAT)?;
    let a = v.as_array()?;
    Some((a.first()?.as_f64()? as f32, a.get(1)?.as_f64()? as f32))
}

/// The screen the notch goes to: the chosen one (`terminus.notch.screen`, 1 = the leftmost), else the pointer's.
fn pick_screen() -> Option<Screen> {
    let chosen = shared_str(KEY_SCREEN).and_then(|s| s.parse::<usize>().ok()).filter(|n| *n >= 1);
    chosen.and_then(|n| native::screens().into_iter().nth(n - 1)).or_else(native::screen_at_cursor)
}

fn hotkey() -> Hotkey {
    shared_str(KEY_HOTKEY).and_then(|s| Hotkey::parse(&s)).or_else(|| Hotkey::parse(DEFAULT_HOTKEY)).expect("the default hotkey parses")
}

/// The `terminus` module's `notch()`: null where there's no notch.
pub fn state() -> Value {
    if !enabled() {
        return Value::Null;
    }
    let on = is_on();
    INFO.with_borrow(|i| {
        let key = if i.hotkey.is_empty() { hotkey().label() } else { i.hotkey.clone() };
        json!({
            "supported": true,
            "on": on,
            "shown": i.shown,
            "layout": i.layout.name(),
            "edge": "right",
            "fillet": FILLET,
            "bar": BAR_H,
            "hotkey": key,
            "hotkeyOk": i.hotkey_ok,
            "screens": i.screens,
            "pointer": i.pointer,
            "active": i.active,
            "work": { "width": i.work.0, "height": i.work.1 },
        })
    })
}

/// The `terminus` module's `notchAction(a)`: false when it isn't one, or there's no notch.
pub fn action(s: &str) -> bool {
    match (Action::parse(s), ACTIONS.get()) {
        (Some(a), Some(tx)) => tx.try_send(a).is_ok(),
        _ => false,
    }
}

/// The `terminus` module's `notchFit(width, height)`: the box the mod's body needs.
pub fn fit(width: f64, height: f64) -> bool {
    if !(width.is_finite() && height.is_finite()) {
        return false;
    }
    let (w, h) = (width.clamp(1.0, 8000.0).round() as u32, height.clamp(1.0, 8000.0).round() as u32);
    ACTIONS.get().is_some_and(|tx| tx.try_send(Action::Fit(w, h)).is_ok())
}

/// The main window's mod VM: the notch's copy runs in it.
fn main_runtime(cx: &App) -> Option<Rc<ShellRuntime>> {
    cx.windows().into_iter().filter_map(|w| w.downcast::<AppWindow>()).find_map(|w| w.read(cx).ok().and_then(|w| w.mod_runtime()))
}

/// Called when the main window opens (`main.rs`): opens the notch, unless it's off.
pub fn start(main: WindowHandle<AppWindow>, cx: &mut App) {
    if !enabled() {
        return;
    }
    MAIN_WINDOWS.with_borrow_mut(|w| w.push(main.window_id()));
    if let Some(tx) = ACTIONS.get() {
        // macOS: the main window opened again (the Dock), the notch with it.
        if is_on() {
            let _ = tx.try_send(Action::Show);
        }
        return;
    }
    let (tx, rx) = async_channel::unbounded::<Action>();
    let _ = ACTIONS.set(tx.clone());
    // The hotkey from anywhere: its own channel, so a press is never lost to a full one.
    let key = hotkey();
    INFO.with_borrow_mut(|i| i.hotkey = key.label());
    let (htx, hrx) = async_channel::unbounded::<()>();
    match native::register_hotkey(key, htx) {
        Ok(()) => {
            tracing::info!("terminus notch: hotkey {} registered", key.label());
            INFO.with_borrow_mut(|i| i.hotkey_ok = Some(true));
        }
        Err(e) => {
            tracing::warn!("terminus notch: hotkey {} not registered: {e}", key.label());
            INFO.with_borrow_mut(|i| i.hotkey_ok = Some(false));
        }
    }
    let hotkey_tx = tx.clone();
    cx.background_executor()
        .spawn(async move {
            while hrx.recv().await.is_ok() {
                if hotkey_tx.send(Action::Toggle).await.is_err() {
                    break;
                }
            }
        })
        .detach();
    // The notch goes with the main window (on Windows the app would stay open for it alone).
    cx.on_window_closed(|cx, id| {
        let was_main = MAIN_WINDOWS.with_borrow_mut(|w| {
            let before = w.len();
            w.retain(|x| *x != id);
            before != w.len()
        });
        if NOTCH.with_borrow(|n| n.is_some_and(|n| n.window_id() == id)) {
            NOTCH.with_borrow_mut(|n| *n = None);
            publish_shown(false);
        }
        if was_main && MAIN_WINDOWS.with_borrow(Vec::is_empty) {
            cx.defer(close_window);
        }
    })
    .detach();
    cx.spawn(async move |cx| {
        // The main window first: its panel's first reading, its mods.
        cx.background_executor().timer(Duration::from_millis(700)).await;
        cx.update(|cx| {
            if is_on() {
                open_window(cx);
            }
        });
        while let Ok(action) = rx.recv().await {
            cx.update(|cx| run(action, cx));
        }
    })
    .detach();
}

fn publish_shown(shown: bool) {
    INFO.with_borrow_mut(|i| i.shown = shown);
}

fn run(action: Action, cx: &mut App) {
    // the mod asks for its box at every change: not worth a log line each
    if !matches!(action, Action::Fit(..)) {
        tracing::info!("terminus notch: {action:?}");
    }
    let exists = NOTCH.with_borrow(|n| n.is_some());
    match action {
        Action::Off => {
            mods::set_shared(KEY_ON.into(), json!("off"));
            close_window(cx);
        }
        Action::On | Action::Show if !exists => {
            mods::set_shared(KEY_ON.into(), json!("on"));
            open_window(cx);
        }
        Action::Toggle if !exists => {
            mods::set_shared(KEY_ON.into(), json!("on"));
            open_window(cx);
        }
        Action::Layout(layout) => {
            mods::set_shared(KEY_LAYOUT.into(), json!(layout.name()));
            update_view(cx, |v, window, cx| v.set_layout(layout, window, cx));
        }
        Action::On | Action::Show => update_view(cx, |v, window, cx| v.set_hidden(false, window, cx)),
        Action::Toggle => update_view(cx, |v, window, cx| v.set_hidden(!v.hidden, window, cx)),
        Action::Hide => update_view(cx, |v, window, cx| v.set_hidden(true, window, cx)),
        Action::Screen(n) => {
            mods::set_shared(KEY_SCREEN.into(), if n == 0 { json!("cursor") } else { json!(n.to_string()) });
            update_view(cx, |v, window, cx| v.set_screen(n, window, cx));
        }
        Action::NextScreen => update_view(cx, |v, window, cx| v.next_screen(window, cx)),
        Action::FocusApp => focus_app(cx),
        Action::Release => update_view(cx, |v, window, cx| v.release(window, cx)),
        Action::Fit(w, h) => update_view(cx, |v, window, cx| v.fit((w as f32, h as f32), window, cx)),
    }
}

fn update_view(cx: &mut App, f: impl FnOnce(&mut NotchView, &mut Window, &mut Context<NotchView>)) {
    let Some(handle) = NOTCH.with_borrow(|n| *n) else { return };
    if handle.update(cx, f).is_err() {
        NOTCH.with_borrow_mut(|n| *n = None);
        publish_shown(false);
    }
}

/// The main window to the front: the mod then focuses the session's pane in it.
fn focus_app(cx: &mut App) {
    let ids = MAIN_WINDOWS.with_borrow(Clone::clone);
    if let Some(main) = cx.windows().into_iter().find(|w| ids.contains(&w.window_id())) {
        let _ = main.update(cx, |_, window, _| window.activate_window());
    }
    cx.activate(true);
}

fn close_window(cx: &mut App) {
    if let Some(handle) = NOTCH.with_borrow_mut(Option::take) {
        let _ = handle.update(cx, |_, window, _| window.remove_window());
    }
    publish_shown(false);
}

fn open_window(cx: &mut App) {
    if NOTCH.with_borrow(|n| n.is_some()) {
        return;
    }
    let Some(runtime) = main_runtime(cx) else {
        tracing::warn!("terminus notch: no mod runtime in the main window");
        return;
    };
    let layout = saved_layout();
    // A first place on the main screen; the notch then moves to the pointer's (native::place).
    let first = frame(layout, layout.first_box(), (1280.0, 800.0), None);
    let origin = cx.primary_display().map(|d| d.visible_bounds()).map_or(point(px(0.0), px(0.0)), |b| {
        point(b.origin.x + (b.size.width - px(first.width)) / 2.0, b.origin.y)
    });
    let options = WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(Bounds::new(origin, size(px(first.width), px(first.height))))),
        titlebar: None,
        focus: false,
        show: true,
        kind: WindowKind::PopUp,
        is_movable: false,
        is_resizable: false,
        is_minimizable: false,
        window_background: WindowBackgroundAppearance::Transparent,
        window_decorations: Some(WindowDecorations::Client),
        ..Default::default()
    };
    match cx.open_window(options, |window, cx| cx.new(|cx| NotchView::new(runtime, layout, window, cx))) {
        Ok(handle) => {
            NOTCH.with_borrow_mut(|n| *n = Some(handle));
            publish_shown(true);
        }
        Err(e) => tracing::warn!("terminus notch: the window didn't open: {e:#}"),
    }
}

/// Native work, run after GPUI's update: `SetWindowPos` sends `WM_SIZE` and
/// `WM_DPICHANGED` right away, as GPUI's own `resize` knows.
enum Op {
    Prepare,
    Place(Screen, Rel),
    Show(bool),
    Passthrough(bool),
    OnTop,
    GiveBack(native::Handle),
}

pub struct NotchView {
    runtime: Rc<ShellRuntime>,
    root: Option<Entity<ShellRoot>>,
    copy: u64,
    error: Option<String>,
    handle: Option<native::Handle>,
    screen: Option<Screen>,
    layout: Layout,
    hidden: bool,
    /// What the mod's body needs now (`notchFit`), without the fillets.
    want: (f32, f32),
    /// What the window holds: never less than `want`; down to it `SHRINK_AFTER` later.
    held: (f32, f32),
    shrink_epoch: u64,
    pointer: bool,
    active: bool,
    passthrough: bool,
    /// The program that had the keyboard before the notch took it (`release` gives it back).
    before: Option<native::Handle>,
    float_at: Option<(f32, f32)>,
    float_moved: Option<Instant>,
    placed: Option<(Screen, Rel)>,
    on_top_at: Instant,
    ops: Vec<Op>,
    flushing: bool,
    ticks: u64,
    _tasks: Vec<Task<()>>,
    _subscriptions: Vec<Subscription>,
}

impl NotchView {
    fn new(runtime: Rc<ShellRuntime>, layout: Layout, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let first = layout.first_box();
        let mut this = Self {
            runtime,
            root: None,
            copy: 0,
            error: None,
            handle: native::handle(window),
            screen: None,
            layout,
            hidden: false,
            want: first,
            held: first,
            shrink_epoch: 0,
            pointer: false,
            active: false,
            passthrough: false,
            before: None,
            float_at: saved_float(),
            float_moved: None,
            placed: None,
            on_top_at: Instant::now(),
            ops: vec![Op::Prepare],
            flushing: false,
            ticks: 0,
            _tasks: Vec::new(),
            _subscriptions: Vec::new(),
        };
        this.load(window, cx);
        this.screen = pick_screen().or_else(|| this.handle.and_then(native::screen_of));
        this._subscriptions.push(cx.observe_window_activation(window, |this, window, cx| {
            let active = window.is_window_active();
            if active != this.active {
                this.active = active;
                this.publish(cx);
            }
        }));
        this._subscriptions.push(cx.observe_window_bounds(window, |this, _, _| this.moved()));
        this._tasks.push(cx.spawn_in(window, async move |this, cx| {
            loop {
                let Ok(wait) = this.update_in(cx, |this, window, cx| this.tick(window, cx)) else { break };
                cx.background_executor().timer(wait).await;
            }
        }));
        this.relayout(window, cx);
        this
    }

    fn load(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let folders = mods::scan(&Default::default());
        let Some(folder) = folders.get("terminus").filter(|f| f.has_view) else {
            self.error = Some("no terminus mod folder".into());
            return;
        };
        let inst = Instance { name: "terminus".into(), props: json!({ "notch": true }) };
        self.copy = mods::prepare_load(&inst);
        match self.runtime.try_load(&folder.dir, window, cx) {
            Ok(root) => {
                self.root = Some(root);
                self.error = None;
            }
            Err(e) => {
                tracing::warn!("terminus notch: the mod failed to load: {e:#}");
                self.error = Some(format!("{e:#}"));
            }
        }
    }

    /// Tells the mod (`notch()`) and redraws it.
    fn publish(&mut self, cx: &mut Context<Self>) {
        let screens = native::screens().len().max(1);
        let work = self.screen.as_ref().map(Screen::size).unwrap_or((0.0, 0.0));
        INFO.with_borrow_mut(|i| {
            i.screens = screens;
            i.shown = !self.hidden;
            i.layout = self.layout;
            i.pointer = self.pointer;
            i.active = self.active;
            i.work = work;
        });
        if let Some(root) = &self.root {
            let _ = self.runtime.refresh(root, cx);
        }
        cx.notify();
    }

    /// Puts the window where the layout and what it holds say, and tells the mod.
    fn relayout(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.screen.is_none() {
            self.screen = self.handle.and_then(native::screen_of).or_else(native::screen_at_cursor);
        }
        if let Some(screen) = self.screen.clone() {
            let rel = frame(self.layout, self.held, screen.size(), self.float_at);
            if self.placed.as_ref() != Some(&(screen.clone(), rel)) {
                self.placed = Some((screen.clone(), rel));
                self.ops.push(Op::Place(screen, rel));
            }
        }
        self.publish(cx);
        self.flush(window, cx);
    }

    fn flush(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.flushing || self.ops.is_empty() {
            return;
        }
        self.flushing = true;
        cx.spawn_in(window, async move |this, cx| {
            let Ok((handle, ops)) = this.update(cx, |this, _| {
                this.flushing = false;
                (this.handle, std::mem::take(&mut this.ops))
            }) else {
                return;
            };
            let Some(h) = handle else { return };
            for op in ops {
                match op {
                    Op::Prepare => native::prepare(h),
                    Op::Place(screen, rel) => {
                        tracing::debug!("terminus notch: placed at {rel:?} on {:?} (scale {})", screen.work, screen.scale);
                        native::place(h, &screen, rel);
                    }
                    Op::Show(shown) => native::set_shown(h, shown),
                    Op::Passthrough(on) => native::set_passthrough(h, on),
                    Op::OnTop => native::keep_on_top(h),
                    Op::GiveBack(to) => native::give_back(h, to),
                }
            }
        })
        .detach();
    }

    /// The mod's body needs `want`: the window grows to it now, and shrinks to it
    /// only `SHRINK_AFTER` later (the body's closing motion runs in the bigger window).
    fn fit(&mut self, want: (f32, f32), window: &mut Window, cx: &mut Context<Self>) {
        if want == self.want {
            return;
        }
        self.want = want;
        let grown = (self.held.0.max(want.0), self.held.1.max(want.1));
        self.shrink_epoch += 1;
        if grown != self.held {
            self.held = grown;
            self.relayout(window, cx);
        }
        if self.held == self.want {
            return;
        }
        let epoch = self.shrink_epoch;
        cx.spawn_in(window, async move |this, cx| {
            cx.background_executor().timer(SHRINK_AFTER).await;
            let _ = this.update_in(cx, |this, window, cx| {
                if this.shrink_epoch == epoch && this.held != this.want {
                    this.held = this.want;
                    this.relayout(window, cx);
                }
            });
        })
        .detach();
    }

    /// Changes that shouldn't animate (another layout, screen, shown again): the window fits the body now.
    fn settle(&mut self) {
        self.shrink_epoch += 1;
        self.held = self.want;
    }

    fn set_layout(&mut self, layout: Layout, window: &mut Window, cx: &mut Context<Self>) {
        self.layout = layout;
        self.want = layout.first_box();
        self.settle();
        self.relayout(window, cx);
    }

    fn set_hidden(&mut self, hidden: bool, window: &mut Window, cx: &mut Context<Self>) {
        if hidden == self.hidden {
            return;
        }
        self.hidden = hidden;
        self.pointer = false;
        self.settle();
        if !hidden {
            // Back on the chosen screen, or the one the pointer is on.
            if let Some(screen) = pick_screen() {
                self.screen = Some(screen);
            }
            self.relayout(window, cx);
            self.ops.push(Op::Show(true));
        } else {
            if self.passthrough {
                self.passthrough = false;
                self.ops.push(Op::Passthrough(false));
            }
            self.ops.push(Op::Show(false));
            self.publish(cx);
        }
        self.flush(window, cx);
    }

    /// To screen `n` (1 = the leftmost); 0: the pointer's.
    fn set_screen(&mut self, n: usize, window: &mut Window, cx: &mut Context<Self>) {
        let screen = if n == 0 { native::screen_at_cursor() } else { native::screens().into_iter().nth(n - 1) };
        if let Some(screen) = screen {
            self.screen = Some(screen);
            self.settle();
            self.relayout(window, cx);
        }
    }

    /// To the next screen to the right (the first after the last), and keeps it.
    fn next_screen(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let all = native::screens();
        if all.len() < 2 {
            return;
        }
        let now = self.screen.as_ref().and_then(|s| all.iter().position(|x| x.key == s.key)).unwrap_or(0);
        let next = (now + 1) % all.len();
        mods::set_shared(KEY_SCREEN.into(), json!((next + 1).to_string()));
        self.screen = Some(all[next].clone());
        self.settle();
        self.relayout(window, cx);
    }

    /// The keyboard back to whoever had it before the notch (a reply sent, a card closed).
    fn release(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(to) = self.before {
            self.ops.push(Op::GiveBack(to));
            self.flush(window, cx);
        }
    }

    /// GPUI saw the pointer come in: tell the mod now (the tick confirms it, and sees it leave).
    fn hover(&mut self, hovered: bool, cx: &mut Context<Self>) {
        if hovered && !self.pointer {
            self.pointer = true;
            self.publish(cx);
        }
    }

    /// The floating one moved (dragged): remember where, written once it settles.
    fn moved(&mut self) {
        if self.layout != Layout::Float {
            return;
        }
        let (Some(h), Some(screen)) = (self.handle, self.screen.clone()) else { return };
        let Some(rel) = native::frame_rel(h, &screen) else { return };
        let at = ((rel.left + rel.width / 2.0).round(), rel.top.round());
        if self.float_at != Some(at) {
            self.float_at = Some(at);
            self.float_moved = Some(Instant::now());
            if let Some((s, r)) = &mut self.placed {
                *s = screen;
                *r = rel;
            }
        }
    }

    /// Every so often: where the pointer is (and the click through the
    /// transparent part), who has the keyboard, a changed screen, a new VM in
    /// the main window, the floating place. Answers when to come back.
    fn tick(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Duration {
        self.ticks += 1;
        let mut changed = false;
        let active = window.is_window_active();
        if active != self.active {
            self.active = active;
            changed = true;
        }
        // The pointer, from the system: GPUI can miss it leaving.
        let at = match (self.hidden, self.handle, self.placed.as_ref()) {
            (false, Some(h), Some((screen, _))) => native::cursor_in(h, screen),
            _ => None,
        };
        let win = self.placed.as_ref().map(|(_, r)| (r.width, r.height)).unwrap_or((0.0, 0.0));
        let inside = at.is_some_and(|p| Rel { left: 0.0, top: 0.0, width: win.0, height: win.1 }.contains(p));
        if inside != self.pointer {
            self.pointer = inside;
            changed = true;
        }
        // Bigger than the body (it's about to shrink): the transparent part lets the click through.
        let pass = !self.hidden
            && passthrough_on()
            && self.held != self.want
            && inside
            && at.is_some_and(|p| !body_in(self.layout, self.want, win).contains(p));
        if pass != self.passthrough {
            self.passthrough = pass;
            self.ops.push(Op::Passthrough(pass));
        }
        // Who had the keyboard before the notch: `release` gives it back.
        if let Some(fg) = native::foreground()
            && Some(fg) != self.handle
        {
            self.before = Some(fg);
        }
        if !self.hidden && self.on_top_at.elapsed() >= TOP_AGAIN {
            self.on_top_at = Instant::now();
            self.ops.push(Op::OnTop);
        }
        if self.ticks % 20 == 0 && !self.hidden {
            // The taskbar moved, the resolution changed, a screen went away.
            if let Some(now) = self.handle.and_then(native::screen_of)
                && self.screen.as_ref().is_some_and(|s| s.key == now.key && s.work != now.work)
            {
                self.screen = Some(now);
                self.relayout(window, cx);
            }
            // The main window replaced its VM (memory): load again in the new one.
            if let Some(runtime) = main_runtime(cx)
                && !Rc::ptr_eq(&runtime, &self.runtime)
            {
                self.runtime = runtime;
                self.root = None;
                self.load(window, cx);
                changed = true;
            }
        }
        if self.float_moved.is_some_and(|t| t.elapsed() > Duration::from_secs(1))
            && let Some((x, y)) = self.float_at
        {
            self.float_moved = None;
            mods::set_shared(KEY_FLOAT.into(), json!([x, y]));
        }
        if self.copy != 0 && mods::snapshot_changed(self.copy)
            && let Some(root) = &self.root
        {
            let _ = self.runtime.refresh(root, cx);
        }
        if changed {
            self.publish(cx);
        }
        self.flush(window, cx);
        if self.held != self.want {
            Duration::from_millis(50)
        } else if self.pointer {
            Duration::from_millis(150)
        } else {
            Duration::from_millis(400)
        }
    }
}

impl Render for NotchView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let float = self.layout == Layout::Float;
        let grip_left = self.placed.as_ref().map_or(0.0, |(_, r)| body_in(self.layout, self.want, (r.width, r.height)).left);
        div()
            .id("terminus-notch")
            .size_full()
            .relative()
            .on_hover(cx.listener(|this, hovered: &bool, _, cx| this.hover(*hovered, cx)))
            .when_some(self.root.as_ref(), |el, root| el.child(crate::window::cached(root)))
            .when_some(self.error.clone().filter(|_| self.root.is_none()), |el, error| {
                el.child(div().size_full().p(px(8.0)).bg(rgb(0x000000)).text_color(rgb(0xff8a80)).text_size(px(11.0)).child(error))
            })
            // The floating one moves by its grip (the dots notch.js draws there).
            .when(float, |el| {
                el.child(
                    div()
                        .id("terminus-notch-grip")
                        .absolute()
                        .left(px(grip_left))
                        .top(px(0.0))
                        .w(px(22.0))
                        .h(px(BAR_H))
                        .cursor_grab()
                        .on_mouse_down(MouseButton::Left, |_: &MouseDownEvent, window: &mut Window, _: &mut App| native::start_drag(window)),
                )
            })
    }
}

#[cfg(test)]
mod tests {
    // Not `super::*`: gpui's `test` attribute would shadow the standard one.
    use super::{Action, BAR_H, FILLET, FLOAT_TOP, Hotkey, Key, Layout, Rel, SIDE_TAB, SYMBOL_W, TOP_BAR_W, body_in, frame};

    #[test]
    fn the_bar_hangs_centered_from_the_top_and_the_window_holds_the_body() {
        let bar = frame(Layout::Top, (TOP_BAR_W, BAR_H), (1920.0, 1040.0), None);
        assert_eq!(bar, Rel { left: ((1920.0 - (TOP_BAR_W + 2.0 * FILLET)) / 2.0).round(), top: 0.0, width: TOP_BAR_W + 2.0 * FILLET, height: BAR_H });
        let open = frame(Layout::Top, (1100.0, 620.0), (1920.0, 1040.0), None);
        assert_eq!((open.top, open.width, open.height), (0.0, 1100.0 + 2.0 * FILLET, 620.0));
        assert_eq!(open.left + open.width / 2.0, bar.left + bar.width / 2.0, "same center");
        // A short screen: the window fits it.
        assert_eq!(frame(Layout::Top, (1100.0, 900.0), (1280.0, 500.0), None).height, 500.0);
        // Only the symbol: the ring and its fillets.
        assert_eq!(frame(Layout::Symbol, (SYMBOL_W, BAR_H), (1920.0, 1040.0), None).width, SYMBOL_W + 2.0 * FILLET);
    }

    #[test]
    fn the_side_tab_sits_on_the_right_edge_and_the_float_stays_on_screen() {
        let tab = frame(Layout::Side, SIDE_TAB, (1920.0, 1000.0), None);
        assert_eq!((tab.left + tab.width, tab.width, tab.height), (1920.0, SIDE_TAB.0, SIDE_TAB.1 + 2.0 * FILLET));
        assert_eq!(tab.top, (400.0 - tab.height / 2.0).round());
        let open = frame(Layout::Side, (404.0, 860.0), (1920.0, 1000.0), None);
        assert_eq!(open.left + open.width, 1920.0);
        assert!(open.top >= 0.0 && open.top + open.height <= 1000.0);
        let float = frame(Layout::Float, (TOP_BAR_W, BAR_H), (1920.0, 1000.0), None);
        assert_eq!((float.left + float.width / 2.0, float.top), (960.0, FLOAT_TOP));
        // Dropped half off the screen: brought back.
        let off = frame(Layout::Float, (1100.0, 600.0), (1920.0, 1000.0), Some((1900.0, 900.0)));
        assert_eq!(off.left + off.width, 1920.0);
        assert_eq!(off.top + off.height, 1000.0);
    }

    #[test]
    fn the_body_sits_in_a_bigger_window_as_the_mod_lays_it_out() {
        // the window still holds the open panel; the body is back to the bar
        let b = body_in(Layout::Top, (660.0, BAR_H), (1128.0, 620.0));
        assert_eq!(b, Rel { left: (1128.0 - 688.0) / 2.0, top: 0.0, width: 688.0, height: BAR_H });
        assert!(b.contains((564.0, 20.0)) && !b.contains((564.0, 300.0)) && !b.contains((10.0, 10.0)));
        let s = body_in(Layout::Side, SIDE_TAB, (404.0, 888.0));
        assert_eq!((s.left, s.width, s.top + s.height / 2.0), (404.0 - SIDE_TAB.0, SIDE_TAB.0, 444.0));
        let f = body_in(Layout::Float, (660.0, BAR_H), (1100.0, 600.0));
        assert_eq!((f.left, f.top, f.width), (220.0, 0.0, 660.0));
    }

    #[test]
    fn hotkeys_parse_as_keys_json_writes_them() {
        let z = Hotkey::parse("ctrl-alt-z").unwrap();
        assert_eq!(z, Hotkey { ctrl: true, alt: true, shift: false, cmd: false, key: Key::Char('z') });
        assert_eq!(Hotkey::parse("Ctrl+Shift+F12").unwrap().key, Key::F(12));
        assert_eq!(Hotkey::parse("cmd-alt-1").unwrap(), Hotkey { ctrl: false, alt: true, shift: false, cmd: true, key: Key::Char('1') });
        assert_eq!(Hotkey::parse("f9").unwrap().key, Key::F(9));
        for bad in ["z", "shift-z", "ctrl-alt", "ctrl-alt-zz", "ctrl-f25", "hyper-z", ""] {
            assert_eq!(Hotkey::parse(bad), None, "{bad}");
        }
        let label = z.label();
        assert!(label == "Ctrl+Alt+Z" || label == "⌃⌥Z", "{label}");
    }

    #[test]
    fn actions_parse_from_the_command_and_the_mod() {
        assert_eq!(Action::parse("notch"), Some(Action::Toggle));
        assert_eq!(Action::parse("notch-hide"), Some(Action::Hide));
        assert_eq!(Action::parse("off"), Some(Action::Off));
        assert_eq!(Action::parse("notch-layout-side"), Some(Action::Layout(Layout::Side)));
        assert_eq!(Action::parse("layout:symbol"), Some(Action::Layout(Layout::Symbol)));
        assert_eq!(Action::parse("layout-nowhere"), None);
        assert_eq!(Action::parse("sideways"), None);
        assert_eq!(Action::parse("notch-screen-next"), Some(Action::NextScreen));
        assert_eq!(Action::parse("screen-2"), Some(Action::Screen(2)));
        assert_eq!(Action::parse("screen-cursor"), Some(Action::Screen(0)));
        assert_eq!(Action::parse("screen-0"), None);
        assert_eq!(Action::parse("focus-app"), Some(Action::FocusApp));
        assert_eq!(Action::parse("release"), Some(Action::Release));
        // open and close are the mod's (it decides when the panel opens)
        assert_eq!(Action::parse("open"), None);
    }
}
