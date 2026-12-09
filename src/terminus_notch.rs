//! Terminus: the notch — a window of its own above every program, like the
//! Terminus Electron app's (`~/znotch`, `src/main/main.mjs`). It hosts the
//! `terminus` mod with `props {"notch": true}` (`defaults/mods/terminus/view/notch.js`)
//! in the main window's mod VM, so both copies share one engine (`store.js`),
//! the `herdr` module and the requests the main window serves.
//!
//! - Collapsed, a thin bar (or only the ring, or a tab on the side); the
//!   pointer resting on it opens the whole panel (limits, sessions, the answer
//!   card), leaving it closes it. The window is always the size of what it
//!   shows: nothing transparent takes clicks from the programs below.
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
    pub fn cursor_inside(_: Handle) -> Option<bool> { None }
    pub fn frame_rel(_: Handle, _: &Screen) -> Option<Rel> { None }
    pub fn start_drag(window: &gpui::Window) { window.start_window_move() }
    pub fn register_hotkey(_: Hotkey, _: async_channel::Sender<()>) -> Result<(), String> { Err("no global hotkey on this system".into()) }
}

/// Where the notch opens. Linux: not yet (no layer to keep it above every program).
const SUPPORTED: bool = cfg!(any(windows, target_os = "macos"));

const KEY_ON: &str = "terminus.notch";
const KEY_LAYOUT: &str = "terminus.notch.layout";
const KEY_HOTKEY: &str = "terminus.notch.hotkey";
const KEY_FLOAT: &str = "terminus.notch.float";
const KEY_SCREEN: &str = "terminus.notch.screen";
const DEFAULT_HOTKEY: &str = "ctrl-alt-z";

/// The concave corners that join the body to the screen's edge (the Electron app's `--fillet`).
pub const FILLET: f32 = 14.0;
/// The collapsed bar's height (the Electron app's `--bar-h` is 40).
pub const BAR_H: f32 = 38.0;
const TOP_BAR_W: f32 = 660.0;
const SYMBOL_W: f32 = 54.0;
const OPEN_W: f32 = 760.0;
const OPEN_H: f32 = 600.0;
const SIDE_TAB: (f32, f32) = (58.0, 150.0);
const SIDE_OPEN_W: f32 = 420.0;
/// The side tab's height on the screen, as a share of the work area (the Electron app's `along`).
const SIDE_ALONG: f32 = 0.4;
/// The floating window's first place: this far below the top of the work area, centered.
const FLOAT_TOP: f32 = 56.0;
/// The pointer rests this long on the bar before the panel opens.
const OPEN_DELAY: Duration = Duration::from_millis(160);
/// And is away this long before it closes.
const CLOSE_GRACE: Duration = Duration::from_millis(400);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layout {
    /// The bar hanging from the top of the screen.
    Top,
    /// Only the ring at the top; the panel opens under the pointer.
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
}

/// A rectangle in logical pixels, top-down, from the top left of a screen's work area.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rel {
    pub left: f32,
    pub top: f32,
    pub width: f32,
    pub height: f32,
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

/// Where the notch goes on a work area of `work` logical pixels. `float_at`:
/// the floating one's center and top.
pub fn frame(layout: Layout, open: bool, work: (f32, f32), float_at: Option<(f32, f32)>) -> Rel {
    let (ww, wh) = work;
    let open_h = OPEN_H.min(wh - 40.0).max(BAR_H * 4.0);
    match layout {
        Layout::Top | Layout::Symbol => {
            let body = if open {
                OPEN_W
            } else if layout == Layout::Symbol {
                SYMBOL_W
            } else {
                TOP_BAR_W
            };
            let width = (body + 2.0 * FILLET).min(ww);
            let height = if open { open_h } else { BAR_H };
            Rel { left: ((ww - width) / 2.0).round(), top: 0.0, width, height }
        }
        Layout::Side => {
            let (width, body) = if open { (SIDE_OPEN_W, (wh * 0.86).min(760.0)) } else { SIDE_TAB };
            // the fillets above and below the body
            let height = (body + 2.0 * FILLET).min(wh);
            let top = (wh * SIDE_ALONG - height / 2.0).clamp(0.0, (wh - height).max(0.0)).round();
            Rel { left: ww - width, top, width, height }
        }
        Layout::Float => {
            let (width, height) = if open { (OPEN_W.min(ww), open_h) } else { (TOP_BAR_W.min(ww), BAR_H) };
            let (center, top) = float_at.unwrap_or((ww / 2.0, FLOAT_TOP));
            let left = (center - width / 2.0).clamp(0.0, (ww - width).max(0.0)).round();
            let top = top.clamp(0.0, (wh - height).max(0.0)).round();
            Rel { left, top, width, height }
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

/// What the mod (`notchAction`), the command and the hotkey ask.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Toggle,
    Show,
    Hide,
    On,
    Off,
    Open,
    Close,
    Layout(Layout),
    /// 1, 2… from the left; 0: the pointer's.
    Screen(usize),
    NextScreen,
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
            "open" => Self::Open,
            "close" => Self::Close,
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
    open: bool,
    layout: Layout,
    hotkey: String,
    hotkey_ok: Option<bool>,
    screens: usize,
}

thread_local! {
    static INFO: RefCell<Info> = RefCell::new(Info { shown: false, open: false, layout: Layout::Top, hotkey: String::new(), hotkey_ok: None, screens: 1 });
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
            "open": i.open,
            "layout": i.layout.name(),
            "edge": "right",
            "fillet": FILLET,
            "bar": BAR_H,
            "hotkey": key,
            "hotkeyOk": i.hotkey_ok,
            "screens": i.screens,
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
    tracing::info!("terminus notch: {action:?}");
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
        Action::Open => update_view(cx, |v, window, cx| v.set_open(true, window, cx)),
        Action::Close => update_view(cx, |v, window, cx| v.set_open(false, window, cx)),
    }
}

fn update_view(cx: &mut App, f: impl FnOnce(&mut NotchView, &mut Window, &mut Context<NotchView>)) {
    let Some(handle) = NOTCH.with_borrow(|n| *n) else { return };
    if handle.update(cx, f).is_err() {
        NOTCH.with_borrow_mut(|n| *n = None);
        publish_shown(false);
    }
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
    let first = frame(layout, false, (1280.0, 800.0), None);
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
}

pub struct NotchView {
    runtime: Rc<ShellRuntime>,
    root: Option<Entity<ShellRoot>>,
    copy: u64,
    error: Option<String>,
    handle: Option<native::Handle>,
    screen: Option<Screen>,
    layout: Layout,
    open: bool,
    hidden: bool,
    hovered: bool,
    hover_epoch: u64,
    /// When the pointer was last seen outside with the panel open (the safety check).
    outside_since: Option<Instant>,
    float_at: Option<(f32, f32)>,
    float_moved: Option<Instant>,
    placed: Option<(Screen, Rel)>,
    ops: Vec<Op>,
    flushing: bool,
    ticks: u64,
    _tasks: Vec<Task<()>>,
    _subscriptions: Vec<Subscription>,
}

impl NotchView {
    fn new(runtime: Rc<ShellRuntime>, layout: Layout, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let mut this = Self {
            runtime,
            root: None,
            copy: 0,
            error: None,
            handle: native::handle(window),
            screen: None,
            layout,
            open: false,
            hidden: false,
            hovered: false,
            hover_epoch: 0,
            outside_since: None,
            float_at: saved_float(),
            float_moved: None,
            placed: None,
            ops: vec![Op::Prepare],
            flushing: false,
            ticks: 0,
            _tasks: Vec::new(),
            _subscriptions: Vec::new(),
        };
        this.load(window, cx);
        this.screen = pick_screen().or_else(|| this.handle.and_then(native::screen_of));
        this._subscriptions.push(cx.observe_window_activation(window, |this, window, cx| {
            // The keyboard went elsewhere with the pointer away: close.
            if !window.is_window_active() && !this.hovered && this.open {
                this.set_open(false, window, cx);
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
        INFO.with_borrow_mut(|i| {
            i.screens = screens;
            i.shown = !self.hidden;
            i.open = self.open;
            i.layout = self.layout;
        });
        if let Some(root) = &self.root {
            let _ = self.runtime.refresh(root, cx);
        }
        cx.notify();
    }

    /// Puts the window where the layout and the state say, and tells the mod.
    fn relayout(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.screen.is_none() {
            self.screen = self.handle.and_then(native::screen_of).or_else(native::screen_at_cursor);
        }
        if let Some(screen) = self.screen.clone() {
            let rel = frame(self.layout, self.open, screen.size(), self.float_at);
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
                        tracing::info!("terminus notch: placed at {rel:?} on {:?} (scale {})", screen.work, screen.scale);
                        native::place(h, &screen, rel);
                    }
                    Op::Show(shown) => native::set_shown(h, shown),
                }
            }
        })
        .detach();
    }

    fn set_open(&mut self, open: bool, window: &mut Window, cx: &mut Context<Self>) {
        if self.open == open || (open && self.hidden) {
            return;
        }
        self.open = open;
        self.outside_since = None;
        self.relayout(window, cx);
    }

    fn set_layout(&mut self, layout: Layout, window: &mut Window, cx: &mut Context<Self>) {
        self.layout = layout;
        self.open = false;
        self.relayout(window, cx);
    }

    fn set_hidden(&mut self, hidden: bool, window: &mut Window, cx: &mut Context<Self>) {
        if hidden == self.hidden {
            return;
        }
        self.hidden = hidden;
        self.open = false;
        self.hovered = false;
        if !hidden {
            // Back on the chosen screen, or the one the pointer is on.
            if let Some(screen) = pick_screen() {
                self.screen = Some(screen);
            }
            self.relayout(window, cx);
            self.ops.push(Op::Show(true));
        } else {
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
            self.open = false;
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
        self.open = false;
        self.relayout(window, cx);
    }

    fn hover(&mut self, hovered: bool, window: &mut Window, cx: &mut Context<Self>) {
        self.hovered = hovered;
        self.hover_epoch += 1;
        if hovered == self.open || self.hidden {
            return;
        }
        // Keep it open while its keyboard is in use (a reply being typed).
        if !hovered && window.is_window_active() {
            return;
        }
        let epoch = self.hover_epoch;
        let wait = if hovered { OPEN_DELAY } else { CLOSE_GRACE };
        cx.spawn_in(window, async move |this, cx| {
            cx.background_executor().timer(wait).await;
            let _ = this.update_in(cx, |this, window, cx| {
                if this.hover_epoch == epoch && this.hovered == hovered {
                    this.set_open(hovered, window, cx);
                }
            });
        })
        .detach();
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

    /// Every so often: the safety check on the pointer, a changed screen, a
    /// new VM in the main window, the floating place. Answers when to come back.
    fn tick(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Duration {
        self.ticks += 1;
        if let (true, false, Some(h)) = (self.open, self.hidden, self.handle) {
            match native::cursor_inside(h) {
                Some(false) if !window.is_window_active() => {
                    let since = *self.outside_since.get_or_insert_with(Instant::now);
                    if since.elapsed() >= CLOSE_GRACE {
                        self.hovered = false;
                        self.set_open(false, window, cx);
                    }
                }
                _ => self.outside_since = None,
            }
        }
        if self.ticks % 8 == 0 && !self.hidden {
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
                self.publish(cx);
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
        if self.open { Duration::from_millis(300) } else { Duration::from_millis(1000) }
    }
}

impl Render for NotchView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let float = self.layout == Layout::Float;
        div()
            .id("terminus-notch")
            .size_full()
            .relative()
            .on_hover(cx.listener(|this, hovered: &bool, window, cx| this.hover(*hovered, window, cx)))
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
                        .left(px(0.0))
                        .top(px(0.0))
                        .w(px(20.0))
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
    use super::{Action, BAR_H, FILLET, FLOAT_TOP, Hotkey, Key, Layout, OPEN_H, OPEN_W, Rel, SIDE_TAB, SYMBOL_W, TOP_BAR_W, frame};

    #[test]
    fn the_bar_hangs_centered_from_the_top_and_opens_wider_and_taller() {
        let bar = frame(Layout::Top, false, (1920.0, 1040.0), None);
        assert_eq!(bar, Rel { left: ((1920.0 - (TOP_BAR_W + 2.0 * FILLET)) / 2.0).round(), top: 0.0, width: TOP_BAR_W + 2.0 * FILLET, height: BAR_H });
        let open = frame(Layout::Top, true, (1920.0, 1040.0), None);
        assert_eq!((open.top, open.width, open.height), (0.0, OPEN_W + 2.0 * FILLET, OPEN_H));
        assert_eq!(open.left + open.width / 2.0, bar.left + bar.width / 2.0, "same center");
        // A short screen: the panel fits under its top.
        assert_eq!(frame(Layout::Top, true, (1280.0, 500.0), None).height, 460.0);
        // Only the symbol: the ring and its fillets.
        assert_eq!(frame(Layout::Symbol, false, (1920.0, 1040.0), None).width, SYMBOL_W + 2.0 * FILLET);
    }

    #[test]
    fn the_side_tab_sits_on_the_right_edge_and_the_float_stays_on_screen() {
        let tab = frame(Layout::Side, false, (1920.0, 1000.0), None);
        assert_eq!((tab.left + tab.width, tab.width, tab.height), (1920.0, SIDE_TAB.0, SIDE_TAB.1 + 2.0 * FILLET));
        assert_eq!(tab.top, (400.0 - tab.height / 2.0).round());
        let open = frame(Layout::Side, true, (1920.0, 1000.0), None);
        assert_eq!(open.left + open.width, 1920.0);
        assert!(open.top >= 0.0 && open.top + open.height <= 1000.0);
        let float = frame(Layout::Float, false, (1920.0, 1000.0), None);
        assert_eq!((float.left + float.width / 2.0, float.top), (960.0, FLOAT_TOP));
        // Dropped half off the screen: brought back.
        let off = frame(Layout::Float, true, (1920.0, 1000.0), Some((1900.0, 900.0)));
        assert_eq!(off.left + off.width, 1920.0);
        assert_eq!(off.top + off.height, 1000.0);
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
    }
}
