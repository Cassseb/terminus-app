//! Terminus: the notch on Windows — where it goes (physical pixels of the
//! pointer's monitor), showing and hiding without taking the keyboard, and
//! the hotkey (`RegisterHotKey` on a thread of its own).

use super::{Hotkey, Key, Rel, Screen};
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use std::ffi::c_void;
use windows_sys::Win32::Foundation::{HWND, POINT, RECT};
use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
use windows_sys::Win32::System::Threading::GetCurrentThreadId;
use windows_sys::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HMONITOR, MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTOPRIMARY, MONITORINFO, MonitorFromPoint, MonitorFromWindow};
use windows_sys::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, MOD_WIN, RegisterHotKey, ReleaseCapture};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GWL_EXSTYLE, GWL_STYLE, GetCursorPos, GetForegroundWindow, GetMessageW, GetWindowLongPtrW, GetWindowRect, HWND_TOPMOST, IsWindow, IsWindowVisible,
    LWA_ALPHA, MSG, PostMessageW, SC_MOVE, SW_HIDE, SW_SHOWNOACTIVATE, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SetForegroundWindow,
    SetLayeredWindowAttributes, SetWindowLongPtrW, SetWindowPos, ShowWindow, WM_HOTKEY, WM_SYSCOMMAND, WS_CLIPCHILDREN, WS_CLIPSIBLINGS, WS_EX_LAYERED,
    WS_EX_TRANSPARENT, WS_POPUP, WS_VISIBLE,
};

pub type Handle = isize;

// dwmapi.h: Windows 11's rounded corners and the window border.
const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
const DWMWA_BORDER_COLOR: u32 = 34;
const DWMWCP_DONOTROUND: u32 = 1;
const DWMWA_COLOR_NONE: u32 = 0xFFFF_FFFE;

fn hwnd(h: Handle) -> HWND {
    h as HWND
}

pub fn handle(window: &gpui::Window) -> Option<Handle> {
    match HasWindowHandle::window_handle(window).ok()?.as_raw() {
        RawWindowHandle::Win32(h) => Some(h.hwnd.get()),
        _ => None,
    }
}

/// GPUI's pop-up is an overlapped window with its title bar hidden: Windows
/// still draws a frame, rounds its corners and edges it. The notch is a bare
/// pop-up, its own shape drawn inside.
pub fn prepare(h: Handle) {
    let w = hwnd(h);
    unsafe {
        // Keeps WS_VISIBLE: the style replaced whole without it, Windows neither
        // draws the window nor sends it the pointer (IsWindowVisible is false),
        // though GPUI showed it.
        let shown = GetWindowLongPtrW(w, GWL_STYLE) as u32 & WS_VISIBLE;
        SetWindowLongPtrW(w, GWL_STYLE, (WS_POPUP | WS_CLIPSIBLINGS | WS_CLIPCHILDREN | shown) as isize);
        SetWindowPos(w, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED);
        let round = DWMWCP_DONOTROUND;
        DwmSetWindowAttribute(w, DWMWA_WINDOW_CORNER_PREFERENCE as u32, &round as *const u32 as *const c_void, 4);
        let none = DWMWA_COLOR_NONE;
        DwmSetWindowAttribute(w, DWMWA_BORDER_COLOR as u32, &none as *const u32 as *const c_void, 4);
    }
}

fn screen_of_monitor(m: HMONITOR) -> Option<Screen> {
    if m.is_null() {
        return None;
    }
    unsafe {
        let mut info: MONITORINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(m, &mut info) == 0 {
            return None;
        }
        let (mut dx, mut dy) = (96u32, 96u32);
        if GetDpiForMonitor(m, MDT_EFFECTIVE_DPI, &mut dx, &mut dy) != 0 || dx == 0 {
            dx = 96;
        }
        let r = info.rcWork;
        Some(Screen {
            key: m as isize,
            work: [r.left as f64, r.top as f64, (r.right - r.left) as f64, (r.bottom - r.top) as f64],
            scale: dx as f64 / 96.0,
        })
    }
}

fn cursor() -> Option<POINT> {
    let mut p = POINT { x: 0, y: 0 };
    (unsafe { GetCursorPos(&mut p) } != 0).then_some(p)
}

fn window_rect(h: Handle) -> Option<RECT> {
    let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    (unsafe { GetWindowRect(hwnd(h), &mut r) } != 0).then_some(r)
}

pub fn screen_at_cursor() -> Option<Screen> {
    let p = cursor()?;
    screen_of_monitor(unsafe { MonitorFromPoint(p, MONITOR_DEFAULTTOPRIMARY) })
}

unsafe extern "system" fn monitor_found(m: HMONITOR, _: *mut c_void, _: *mut RECT, list: isize) -> i32 {
    // SAFETY: `list` is the Vec that `screens` lends for the length of the call.
    unsafe { (*(list as *mut Vec<HMONITOR>)).push(m) };
    1
}

/// Every screen, from the left.
pub fn screens() -> Vec<Screen> {
    let mut list: Vec<HMONITOR> = Vec::new();
    unsafe {
        EnumDisplayMonitors(std::ptr::null_mut(), std::ptr::null(), Some(monitor_found), &mut list as *mut Vec<HMONITOR> as isize);
    }
    let mut all: Vec<Screen> = list.into_iter().filter_map(screen_of_monitor).collect();
    all.sort_by(|a, b| a.work[0].total_cmp(&b.work[0]).then(a.work[1].total_cmp(&b.work[1])));
    all
}

pub fn screen_of(h: Handle) -> Option<Screen> {
    screen_of_monitor(unsafe { MonitorFromWindow(hwnd(h), MONITOR_DEFAULTTONEAREST) })
}

pub fn place(h: Handle, s: &Screen, r: Rel) {
    let x = (s.work[0] + r.left as f64 * s.scale).round() as i32;
    let y = (s.work[1] + r.top as f64 * s.scale).round() as i32;
    let w = (r.width as f64 * s.scale).round() as i32;
    let ht = (r.height as f64 * s.scale).round() as i32;
    unsafe {
        SetWindowPos(hwnd(h), HWND_TOPMOST, x, y, w, ht, SWP_NOACTIVATE);
        // Onto a monitor of another scale, Windows rescaled it on the way
        // (WM_DPICHANGED, which GPUI applies): once more, now exact.
        if window_rect(h).is_some_and(|got| (got.right - got.left, got.bottom - got.top) != (w, ht)) {
            SetWindowPos(hwnd(h), HWND_TOPMOST, x, y, w, ht, SWP_NOACTIVATE);
        }
    }
}

pub fn set_shown(h: Handle, shown: bool) {
    unsafe {
        if shown {
            ShowWindow(hwnd(h), SW_SHOWNOACTIVATE);
            SetWindowPos(hwnd(h), HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        } else {
            ShowWindow(hwnd(h), SW_HIDE);
        }
    }
}

/// The pointer, from the window's top left, in its logical pixels; None while it's hidden.
pub fn cursor_in(h: Handle, s: &Screen) -> Option<(f32, f32)> {
    if unsafe { IsWindowVisible(hwnd(h)) } == 0 {
        return None;
    }
    let (p, r) = (cursor()?, window_rect(h)?);
    Some((((p.x - r.left) as f64 / s.scale) as f32, ((p.y - r.top) as f64 / s.scale) as f32))
}

/// The click goes through the window to the program below (layered and
/// transparent to the mouse, fully opaque): only while the pointer is on its
/// transparent part. Without it, the window takes the mouse again.
pub fn set_passthrough(h: Handle, on: bool) {
    let w = hwnd(h);
    unsafe {
        let ex = GetWindowLongPtrW(w, GWL_EXSTYLE) as u32;
        let next = if on { ex | WS_EX_LAYERED | WS_EX_TRANSPARENT } else { ex & !(WS_EX_LAYERED | WS_EX_TRANSPARENT) };
        if next == ex {
            return;
        }
        SetWindowLongPtrW(w, GWL_EXSTYLE, next as isize);
        if on {
            // a layered window without its attributes isn't drawn
            SetLayeredWindowAttributes(w, 0, 255, LWA_ALPHA);
        }
    }
}

/// Above the other "topmost" windows again (one that came in later is above it).
pub fn keep_on_top(h: Handle) {
    unsafe {
        SetWindowPos(hwnd(h), HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }
}

/// The window that has the keyboard now.
pub fn foreground() -> Option<Handle> {
    let w = unsafe { GetForegroundWindow() };
    (!w.is_null()).then_some(w as Handle)
}

/// The keyboard back to `to`, if the notch (`h`) still has it.
pub fn give_back(h: Handle, to: Handle) {
    unsafe {
        if GetForegroundWindow() == hwnd(h) && IsWindow(hwnd(to)) != 0 {
            SetForegroundWindow(hwnd(to));
        }
    }
}

pub fn frame_rel(h: Handle, s: &Screen) -> Option<Rel> {
    let r = window_rect(h)?;
    Some(Rel {
        left: ((r.left as f64 - s.work[0]) / s.scale) as f32,
        top: ((r.top as f64 - s.work[1]) / s.scale) as f32,
        width: ((r.right - r.left) as f64 / s.scale) as f32,
        height: ((r.bottom - r.top) as f64 / s.scale) as f32,
    })
}

/// Hands the press to Windows' own move loop, like the title bar's (window/titlebar.rs).
pub fn start_drag(window: &gpui::Window) {
    let Some(h) = handle(window) else { return };
    unsafe {
        ReleaseCapture();
        // SC_MOVE + HTCAPTION: with the mouse, not the keyboard.
        PostMessageW(hwnd(h), WM_SYSCOMMAND, (SC_MOVE | 2) as usize, 0);
    }
}

fn virtual_key(key: Key) -> u32 {
    match key {
        // VK_A..VK_Z and VK_0..VK_9 are the uppercase ASCII codes.
        Key::Char(c) => c.to_ascii_uppercase() as u32,
        // VK_F1 = 0x70.
        Key::F(n) => 0x6F + n as u32,
    }
}

/// Registers the hotkey on a thread of its own (WM_HOTKEY goes to the thread
/// that registered it, and GPUI's loop has no window for it); each press
/// sends on `tx`. Fails when another program holds the combination.
pub fn register_hotkey(k: Hotkey, tx: async_channel::Sender<()>) -> Result<(), String> {
    let mut mods = MOD_NOREPEAT;
    for (on, m) in [(k.ctrl, MOD_CONTROL), (k.alt, MOD_ALT), (k.shift, MOD_SHIFT), (k.cmd, MOD_WIN)] {
        if on {
            mods |= m;
        }
    }
    let vk = virtual_key(k.key);
    let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<(), String>>();
    std::thread::Builder::new()
        .name("terminus-hotkey".into())
        .spawn(move || unsafe {
            if RegisterHotKey(std::ptr::null_mut(), 1, mods, vk) == 0 {
                let _ = ready_tx.send(Err(format!("RegisterHotKey failed ({}): another program holds it", std::io::Error::last_os_error())));
                return;
            }
            let _ = ready_tx.send(Ok(()));
            // Where WM_HOTKEY arrives (the log tells it, for a test that posts one).
            tracing::info!("terminus notch: the hotkey thread is {}", GetCurrentThreadId());
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                if msg.message == WM_HOTKEY && tx.send_blocking(()).is_err() {
                    break;
                }
            }
        })
        .map_err(|e| e.to_string())?;
    ready_rx.recv_timeout(std::time::Duration::from_secs(2)).map_err(|e| e.to_string())?
}
