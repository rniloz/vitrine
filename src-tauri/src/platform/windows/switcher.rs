//! Alt+Tab. A keyboard hook notices the keys and hands them to a worker, which
//! owns the window list; the UI only draws it. While Vitrine isn't on screen
//! (full-screen apps, hidden by the user) the keys go to Windows untouched.
use super::running;
use crate::platform::types::RunningWindow;
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering::Relaxed};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

pub enum Msg {
    Step(i32),
    Pick(usize, bool),
    CloseWindow,
    Commit,
    Cancel,
}
#[derive(Clone, Copy, Default)]
pub struct Options {
    /// One entry per program instead of one per window.
    pub group: bool,
    pub minimized: bool,
}
static ON: AtomicBool = AtomicBool::new(false);
static OPEN: AtomicBool = AtomicBool::new(false);
/// Windows got the first Tab of this Alt press, so it gets the rest as well.
static THEIRS: AtomicBool = AtomicBool::new(false);
static OVERLAY: AtomicIsize = AtomicIsize::new(0);
static OPTIONS: Mutex<Options> = Mutex::new(Options { group: false, minimized: true });
static TX: OnceLock<Sender<Msg>> = OnceLock::new();

fn isolated() -> bool {
    crate::debug_args().is_some() && std::env::var_os("VITRINE_ISOLATE").is_some()
}
pub fn send(m: Msg) {
    if let Some(t) = TX.get() {
        let _ = t.send(m);
    }
}
pub fn configure(on: bool, o: Options) {
    ON.store(on, Relaxed);
    if let Ok(mut x) = OPTIONS.lock() {
        *x = o;
    }
}
unsafe fn held(k: VIRTUAL_KEY) -> bool {
    GetAsyncKeyState(k.0 as i32) < 0
}
/// Must return quickly: Windows drops hooks that hold up typing.
unsafe extern "system" fn hook(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 && ON.load(Relaxed) {
        let k = &*(l.0 as *const KBDLLHOOKSTRUCT);
        let down = matches!(w.0 as u32, WM_KEYDOWN | WM_SYSKEYDOWN);
        let (vk, open) = (VIRTUAL_KEY(k.vkCode as u16), OPEN.load(Relaxed));
        let mine = if vk == VK_TAB {
            // Ctrl+Alt+Tab and Win+Tab stay with Windows.
            let start = !open && !THEIRS.load(Relaxed) && k.flags.contains(LLKHF_ALTDOWN) && !held(VK_CONTROL) && !held(VK_LWIN) && !held(VK_RWIN) && IsWindowVisible(HWND(OVERLAY.load(Relaxed) as _)).as_bool();
            if down && (open || start) {
                OPEN.store(true, Relaxed);
                send(Msg::Step(if held(VK_SHIFT) { -1 } else { 1 }));
            }
            if down && !open && !start && k.flags.contains(LLKHF_ALTDOWN) {
                THEIRS.store(true, Relaxed);
            }
            open || (down && start)
        } else if !open && !down && matches!(vk, VK_LMENU | VK_RMENU | VK_MENU) {
            THEIRS.store(false, Relaxed);
            false
        } else if open {
            match (vk, down) {
                (VK_LMENU | VK_RMENU | VK_MENU, false) => {
                    OPEN.store(false, Relaxed);
                    send(Msg::Commit);
                    false // everyone still has to learn that Alt went up
                }
                (VK_ESCAPE, true) => {
                    OPEN.store(false, Relaxed);
                    send(Msg::Cancel);
                    true
                }
                (VK_RIGHT | VK_DOWN, true) => {
                    send(Msg::Step(1));
                    true
                }
                (VK_LEFT | VK_UP, true) => {
                    send(Msg::Step(-1));
                    true
                }
                (VK_DELETE, true) => {
                    send(Msg::CloseWindow);
                    true
                }
                _ => false,
            }
        } else {
            false
        };
        if mine {
            return LRESULT(1);
        }
    }
    CallNextHookEx(None, code, w, l)
}

pub fn step(index: usize, by: i32, len: usize) -> usize {
    if len == 0 { 0 } else { (index as i32 + by).rem_euclid(len as i32) as usize }
}
/// The list starts with the window in front, so the first Tab goes to the one
/// after it. With only the desktop in front, it goes to the first.
pub fn first_index(list: &[RunningWindow], by: i32) -> usize {
    let front = list.first().is_some_and(|w| w.foreground);
    step(0, if front { by } else { by.min(0) }, list.len())
}
/// Windows in most-recently-used order, reduced as the user asked.
pub fn arrange(all: Vec<RunningWindow>, o: Options) -> Vec<RunningWindow> {
    let mut seen: Vec<String> = vec![];
    all.into_iter()
        .filter(|w| o.minimized || !w.minimized)
        .filter(|w| {
            let key = w.aumid.clone().unwrap_or_else(|| w.exe.to_lowercase());
            let fresh = !seen.contains(&key);
            seen.push(key);
            !o.group || fresh
        })
        .collect()
}
fn work(app: AppHandle, rx: Receiver<Msg>) {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
    let show = |s: &Option<(Vec<RunningWindow>, usize)>, fresh: bool| {
        let v = match s {
            Some((list, i)) if fresh => serde_json::json!({ "open": true, "index": i, "windows": list }),
            Some((_, i)) => serde_json::json!({ "open": true, "index": i }),
            None => serde_json::json!({ "open": false }),
        };
        let _ = app.emit_to("overlay", "switcher", v);
    };
    let mut state: Option<(Vec<RunningWindow>, usize)> = None;
    loop {
        let msg = match rx.recv_timeout(Duration::from_millis(if state.is_some() { 60 } else { 60_000 })) {
            Ok(m) => m,
            // The release can be missed, for example when the screen locks.
            Err(RecvTimeoutError::Timeout) if state.is_some() && !isolated() && !unsafe { held(VK_MENU) } => {
                OPEN.store(false, Relaxed);
                Msg::Commit
            }
            Err(RecvTimeoutError::Timeout) => continue,
            Err(RecvTimeoutError::Disconnected) => return,
        };
        match (msg, &mut state) {
            (Msg::Step(by), None) => {
                // Alt followed by nothing else would open the app's menu bar.
                running::tap_unused_key();
                let list = arrange(running::list_by_last_use(), OPTIONS.lock().map(|o| *o).unwrap_or_default());
                if list.is_empty() {
                    continue;
                }
                let i = first_index(&list, by);
                state = Some((list, i));
                show(&state, true);
            }
            (Msg::Step(by), Some((list, i))) => {
                *i = step(*i, by, list.len());
                show(&state, false);
            }
            (Msg::Pick(n, go), Some((list, i))) if n < list.len() => {
                *i = n;
                show(&state, false);
                if go {
                    OPEN.store(false, Relaxed);
                    send(Msg::Commit);
                }
            }
            (Msg::CloseWindow, Some((list, i))) => {
                let _ = running::close(list.remove(*i).hwnd);
                *i = (*i).min(list.len().saturating_sub(1));
                if list.is_empty() {
                    state = None;
                    OPEN.store(false, Relaxed);
                }
                show(&state, true);
            }
            (Msg::Commit, Some((list, i))) => {
                let target = list[*i].hwnd;
                state = None;
                show(&state, false);
                let _ = running::focus(target);
            }
            (Msg::Cancel, Some(_)) => {
                state = None;
                show(&state, false);
            }
            _ => {}
        }
    }
}
pub fn start(app: AppHandle, overlay: isize) {
    OVERLAY.store(overlay, Relaxed);
    let (tx, rx) = channel();
    let _ = TX.set(tx);
    std::thread::spawn(move || work(app, rx));
    // A test copy must not take over the real keyboard.
    if isolated() {
        return;
    }
    std::thread::spawn(|| unsafe {
        let Ok(_hook) = SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), None, 0) else { return };
        let mut m = MSG::default();
        while GetMessageW(&mut m, None, 0, 0).as_bool() {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    fn w(hwnd: i64, exe: &str, minimized: bool) -> RunningWindow {
        RunningWindow { hwnd, title: String::new(), exe: exe.into(), aumid: None, minimized, foreground: hwnd == 1 }
    }
    #[test]
    fn steps_wrap_both_ways() {
        assert_eq!(step(0, 1, 3), 1);
        assert_eq!(step(2, 1, 3), 0);
        assert_eq!(step(0, -1, 3), 2);
        assert_eq!(step(0, 1, 0), 0);
    }
    #[test]
    fn starts_on_the_previous_window_even_with_always_on_top_ones() {
        // 9 is always on top, 1 is in front, 3 was used before it.
        let l = running::by_last_use(vec![w(9, "top.exe", false), w(1, "a.exe", false), w(2, "b.exe", false), w(3, "c.exe", false)], &[1, 3, 9]);
        assert_eq!(l.iter().map(|w| w.hwnd).collect::<Vec<_>>(), [1, 3, 9, 2]);
        assert_eq!((first_index(&l, 1), first_index(&l, -1)), (1, 3));
        let desktop = [w(5, "a.exe", false), w(6, "b.exe", false)];
        assert_eq!((first_index(&desktop, 1), first_index(&desktop, -1)), (0, 1));
        assert_eq!(first_index(&[w(1, "a.exe", false)], 1), 0);
    }
    #[test]
    fn grouping_and_minimized_filters() {
        let all = || vec![w(1, "A.exe", false), w(2, "b.exe", true), w(3, "a.exe", false)];
        let ids = |o| arrange(all(), o).iter().map(|w| w.hwnd).collect::<Vec<_>>();
        assert_eq!(ids(Options { group: false, minimized: true }), [1, 2, 3]);
        assert_eq!(ids(Options { group: true, minimized: true }), [1, 2]);
        assert_eq!(ids(Options { group: false, minimized: false }), [1, 3]);
    }
}
