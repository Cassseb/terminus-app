//! Terminus: the notch on macOS — where it goes (the pointer's screen, under
//! the menu bar), showing and hiding without taking the keyboard, and the
//! hotkey (Carbon's `RegisterEventHotKey`: global, and no Accessibility
//! permission to ask for).

use super::{Hotkey, Key, Rel, Screen};
use objc2::encode::{Encode, Encoding};
use objc2::runtime::{AnyObject, Bool};
use objc2::{class, msg_send};
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use std::ffi::c_void;
use std::sync::OnceLock;

pub type Handle = isize;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
struct CgPoint {
    x: f64,
    y: f64,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
struct CgSize {
    width: f64,
    height: f64,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
struct CgRect {
    origin: CgPoint,
    size: CgSize,
}

// SAFETY: the same layout and encoding as CoreGraphics' CGPoint, CGSize and CGRect (NSPoint, NSSize, NSRect).
unsafe impl Encode for CgPoint {
    const ENCODING: Encoding = Encoding::Struct("CGPoint", &[f64::ENCODING, f64::ENCODING]);
}
unsafe impl Encode for CgSize {
    const ENCODING: Encoding = Encoding::Struct("CGSize", &[f64::ENCODING, f64::ENCODING]);
}
unsafe impl Encode for CgRect {
    const ENCODING: Encoding = Encoding::Struct("CGRect", &[CgPoint::ENCODING, CgSize::ENCODING]);
}

impl CgRect {
    fn contains(&self, p: CgPoint) -> bool {
        p.x >= self.origin.x && p.x < self.origin.x + self.size.width && p.y >= self.origin.y && p.y < self.origin.y + self.size.height
    }

    fn center(&self) -> CgPoint {
        CgPoint { x: self.origin.x + self.size.width / 2.0, y: self.origin.y + self.size.height / 2.0 }
    }
}

fn ns_window(h: Handle) -> *mut AnyObject {
    h as *mut AnyObject
}

pub fn handle(window: &gpui::Window) -> Option<Handle> {
    let RawWindowHandle::AppKit(h) = HasWindowHandle::window_handle(window).ok()?.as_raw() else { return None };
    let view = h.ns_view.as_ptr() as *mut AnyObject;
    // SAFETY: GPUI's live NSView; `window` answers its NSWindow (the NSPanel).
    let window: *mut AnyObject = unsafe { msg_send![view, window] };
    (!window.is_null()).then_some(window as Handle)
}

/// GPUI's pop-up is an NSPanel: by default it hides while another app is
/// active, has a shadow (drawn around the whole transparent window) and
/// keeps the title bar's three buttons.
pub fn prepare(h: Handle) {
    let w = ns_window(h);
    // SAFETY: the notch's NSPanel, on the main thread.
    unsafe {
        let _: () = msg_send![w, setHidesOnDeactivate: Bool::NO];
        let _: () = msg_send![w, setHasShadow: Bool::NO];
        let _: () = msg_send![w, setMovable: Bool::YES];
        for button in 0usize..3 {
            let b: *mut AnyObject = msg_send![w, standardWindowButton: button];
            if !b.is_null() {
                let _: () = msg_send![b, setHidden: Bool::YES];
            }
        }
    }
}

/// Every screen: itself, its frame and its visible frame (without the menu bar and the Dock).
fn screens_raw() -> Vec<(*mut AnyObject, CgRect, CgRect)> {
    // SAFETY: NSScreen's class methods and NSArray, on the main thread.
    unsafe {
        let list: *mut AnyObject = msg_send![class!(NSScreen), screens];
        if list.is_null() {
            return Vec::new();
        }
        let n: usize = msg_send![list, count];
        (0..n)
            .filter_map(|i| {
                let s: *mut AnyObject = msg_send![list, objectAtIndex: i];
                if s.is_null() {
                    return None;
                }
                let frame: CgRect = msg_send![s, frame];
                let visible: CgRect = msg_send![s, visibleFrame];
                Some((s, frame, visible))
            })
            .collect()
    }
}

fn screen_from(s: &(*mut AnyObject, CgRect, CgRect)) -> Screen {
    let v = s.2;
    Screen { key: s.0 as isize, work: [v.origin.x, v.origin.y, v.size.width, v.size.height], scale: 1.0 }
}

fn screen_at(p: CgPoint) -> Option<Screen> {
    let all = screens_raw();
    all.iter().find(|s| s.1.contains(p)).or(all.first()).map(screen_from)
}

fn mouse() -> CgPoint {
    // SAFETY: a class method, global coordinates (bottom-up).
    unsafe { msg_send![class!(NSEvent), mouseLocation] }
}

fn frame(h: Handle) -> CgRect {
    // SAFETY: the notch's NSPanel.
    unsafe { msg_send![ns_window(h), frame] }
}

/// Every screen, from the left.
pub fn screens() -> Vec<Screen> {
    let mut all: Vec<Screen> = screens_raw().iter().map(screen_from).collect();
    all.sort_by(|a, b| a.work[0].total_cmp(&b.work[0]).then(b.work[1].total_cmp(&a.work[1])));
    all
}

pub fn screen_at_cursor() -> Option<Screen> {
    screen_at(mouse())
}

pub fn screen_of(h: Handle) -> Option<Screen> {
    screen_at(frame(h).center())
}

pub fn place(h: Handle, s: &Screen, r: Rel) {
    let [x0, y0, _, height] = s.work;
    // Top-down from the visible frame's top left, into Cocoa's bottom-up.
    let rect = CgRect {
        origin: CgPoint { x: x0 + r.left as f64, y: y0 + height - r.top as f64 - r.height as f64 },
        size: CgSize { width: r.width as f64, height: r.height as f64 },
    };
    // SAFETY: the notch's NSPanel, outside GPUI's update (it hears about it from AppKit).
    unsafe {
        let _: () = msg_send![ns_window(h), setFrame: rect, display: Bool::YES];
    }
}

pub fn set_shown(h: Handle, shown: bool) {
    // SAFETY: the notch's NSPanel.
    unsafe {
        if shown {
            let _: () = msg_send![ns_window(h), orderFrontRegardless];
        } else {
            let _: () = msg_send![ns_window(h), orderOut: std::ptr::null_mut::<AnyObject>()];
        }
    }
}

/// The pointer, from the window's top left, in points; None while it's hidden.
pub fn cursor_in(h: Handle, _: &Screen) -> Option<(f32, f32)> {
    // SAFETY: the notch's NSPanel.
    let visible: Bool = unsafe { msg_send![ns_window(h), isVisible] };
    if !visible.as_bool() {
        return None;
    }
    let (f, m) = (frame(h), mouse());
    Some(((m.x - f.origin.x) as f32, (f.origin.y + f.size.height - m.y) as f32))
}

/// macOS: a non-opaque panel already lets the click through where nothing is drawn.
pub fn set_passthrough(_: Handle, _: bool) {}

/// The panel's level already keeps it above the others.
pub fn keep_on_top(_: Handle) {}

/// The panel never takes the keyboard from another app: nothing to give back.
pub fn foreground() -> Option<Handle> {
    None
}

pub fn give_back(_: Handle, _: Handle) {}

pub fn frame_rel(h: Handle, s: &Screen) -> Option<Rel> {
    let f = frame(h);
    let [x0, y0, _, height] = s.work;
    Some(Rel {
        left: (f.origin.x - x0) as f32,
        top: (y0 + height - (f.origin.y + f.size.height)) as f32,
        width: f.size.width as f32,
        height: f.size.height as f32,
    })
}

pub fn start_drag(window: &gpui::Window) {
    window.start_window_move();
}

// Carbon's hotkeys (HIToolbox): still how a global shortcut is made without
// the Accessibility permission.
type OsStatus = i32;
type EventTargetRef = *mut c_void;
type EventHandlerRef = *mut c_void;
type EventHandlerCallRef = *mut c_void;
type EventRef = *mut c_void;
type EventHotKeyRef = *mut c_void;
type EventHandlerUpp = extern "C" fn(EventHandlerCallRef, EventRef, *mut c_void) -> OsStatus;

#[repr(C)]
struct EventTypeSpec {
    event_class: u32,
    event_kind: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct EventHotKeyId {
    signature: u32,
    id: u32,
}

#[link(name = "Carbon", kind = "framework")]
unsafe extern "C" {
    fn GetApplicationEventTarget() -> EventTargetRef;
    fn InstallEventHandler(
        target: EventTargetRef,
        handler: EventHandlerUpp,
        num_types: usize,
        list: *const EventTypeSpec,
        user_data: *mut c_void,
        out_ref: *mut EventHandlerRef,
    ) -> OsStatus;
    fn RegisterEventHotKey(key_code: u32, modifiers: u32, id: EventHotKeyId, target: EventTargetRef, options: u32, out_ref: *mut EventHotKeyRef) -> OsStatus;
}

const EVENT_CLASS_KEYBOARD: u32 = u32::from_be_bytes(*b"keyb");
const EVENT_HOT_KEY_PRESSED: u32 = 5;
const CMD_KEY: u32 = 1 << 8;
const SHIFT_KEY: u32 = 1 << 9;
const OPTION_KEY: u32 = 1 << 11;
const CONTROL_KEY: u32 = 1 << 12;

static PRESSED: OnceLock<async_channel::Sender<()>> = OnceLock::new();

extern "C" fn on_hotkey(_: EventHandlerCallRef, _: EventRef, _: *mut c_void) -> OsStatus {
    if let Some(tx) = PRESSED.get() {
        let _ = tx.try_send(());
    }
    0
}

/// The key's virtual code on the ANSI layout (Events.h, kVK_*).
fn key_code(key: Key) -> Option<u32> {
    Some(match key {
        Key::Char(c) => match c {
            'a' => 0x00, 's' => 0x01, 'd' => 0x02, 'f' => 0x03, 'h' => 0x04, 'g' => 0x05, 'z' => 0x06, 'x' => 0x07,
            'c' => 0x08, 'v' => 0x09, 'b' => 0x0B, 'q' => 0x0C, 'w' => 0x0D, 'e' => 0x0E, 'r' => 0x0F, 'y' => 0x10,
            't' => 0x11, '1' => 0x12, '2' => 0x13, '3' => 0x14, '4' => 0x15, '6' => 0x16, '5' => 0x17, '9' => 0x19,
            '7' => 0x1A, '8' => 0x1C, '0' => 0x1D, 'o' => 0x1F, 'u' => 0x20, 'i' => 0x22, 'p' => 0x23, 'l' => 0x25,
            'j' => 0x26, 'k' => 0x28, 'n' => 0x2D, 'm' => 0x2E,
            _ => return None,
        },
        Key::F(n) => match n {
            1 => 0x7A, 2 => 0x78, 3 => 0x63, 4 => 0x76, 5 => 0x60, 6 => 0x61, 7 => 0x62, 8 => 0x64,
            9 => 0x65, 10 => 0x6D, 11 => 0x67, 12 => 0x6F, 13 => 0x69, 14 => 0x6B, 15 => 0x71, 16 => 0x6A,
            17 => 0x40, 18 => 0x4F, 19 => 0x50, 20 => 0x5A,
            _ => return None,
        },
    })
}

/// Registers the hotkey with Carbon; its handler runs on the main thread
/// (AppKit's event loop) and sends on `tx`.
pub fn register_hotkey(k: Hotkey, tx: async_channel::Sender<()>) -> Result<(), String> {
    let code = key_code(k.key).ok_or("no key code for this key")?;
    let mut modifiers = 0;
    for (on, m) in [(k.ctrl, CONTROL_KEY), (k.alt, OPTION_KEY), (k.shift, SHIFT_KEY), (k.cmd, CMD_KEY)] {
        if on {
            modifiers |= m;
        }
    }
    if PRESSED.set(tx).is_err() {
        return Err("already registered".into());
    }
    let spec = EventTypeSpec { event_class: EVENT_CLASS_KEYBOARD, event_kind: EVENT_HOT_KEY_PRESSED };
    // SAFETY: Carbon's documented calls on the main thread; the handler is a plain function.
    unsafe {
        let target = GetApplicationEventTarget();
        let mut handler: EventHandlerRef = std::ptr::null_mut();
        let status = InstallEventHandler(target, on_hotkey, 1, &spec, std::ptr::null_mut(), &mut handler);
        if status != 0 {
            return Err(format!("InstallEventHandler: {status}"));
        }
        let mut hotkey: EventHotKeyRef = std::ptr::null_mut();
        let id = EventHotKeyId { signature: u32::from_be_bytes(*b"TRMN"), id: 1 };
        let status = RegisterEventHotKey(code, modifiers, id, target, 0, &mut hotkey);
        if status != 0 {
            return Err(format!("RegisterEventHotKey: {status} (another app may hold it)"));
        }
    }
    Ok(())
}
