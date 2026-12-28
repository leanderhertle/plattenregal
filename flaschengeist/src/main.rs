//! Flaschengeist: Fenster fliegen in die Taskleiste und wieder heraus, wie auf dem Mac.
//!
//! Kein Eingriff in fremde Programme und kein Haken im System. Das Programm hört nur zu,
//! welche Fenster auf- und zugehen, und zeichnet den Flug auf eine eigene durchsichtige Fläche.
#![windows_subsystem = "windows"]

mod aufnahme;
mod einstellungen;
mod fenster;
mod geist;
mod grafik;
mod ziel;

use einstellungen::Einstellungen;
use geist::{Ereignis, Geist};
use std::cell::RefCell;
use std::collections::VecDeque;
use windows::core::*;
use windows::Win32::Foundation::*;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::*;
use windows::Win32::System::WinRT::*;
use windows::Win32::UI::Accessibility::*;
use windows::Win32::UI::HiDpi::*;
use windows::Win32::UI::Shell::*;
use windows::Win32::UI::WindowsAndMessaging::*;

#[macro_export]
macro_rules! log { ($($a:tt)*) => { $crate::protokoll(format_args!($($a)*)) } }

/// Schreibt nur mit, wenn FLASCHENGEIST_PROTOKOLL auf eine Datei zeigt.
pub fn protokoll(a: std::fmt::Arguments) {
    use std::io::Write;
    use std::sync::{Mutex, OnceLock};
    static DATEI: OnceLock<Option<(Mutex<std::fs::File>, std::time::Instant)>> = OnceLock::new();
    let d = DATEI.get_or_init(|| {
        let p = std::env::var_os("FLASCHENGEIST_PROTOKOLL")?;
        Some((Mutex::new(std::fs::File::create(p).ok()?), std::time::Instant::now()))
    });
    if let Some((f, t)) = d {
        let _ = writeln!(f.lock().unwrap(), "{:9.1} {a}", t.elapsed().as_secs_f64() * 1000.0);
    }
}

const WM_SYMBOL: u32 = WM_APP + 1;
const WM_MENUE: u32 = WM_APP + 2;
const KLASSE: PCWSTR = w!("FlaschengeistZentrale");
const M_AKTIV: usize = 1;
const M_AUFZU: usize = 2;
const M_AUTOSTART: usize = 3;
const M_AUSNAHME: usize = 4;
const M_ENDE: usize = 5;
const M_TEMPO: usize = 10;

thread_local! {
    static POST: RefCell<VecDeque<Ereignis>> = const { RefCell::new(VecDeque::new()) };
    static WUNSCH: RefCell<VecDeque<usize>> = const { RefCell::new(VecDeque::new()) };
    static LEISTE_NEU: RefCell<u32> = const { RefCell::new(0) };
}

unsafe extern "system" fn hoere(_: HWINEVENTHOOK, e: u32, h: HWND, obj: i32, kind: i32, _: u32, _: u32) {
    if obj != OBJID_WINDOW.0 || kind != 0 || h.is_invalid() { return; }
    let ereignis = match e {
        EVENT_SYSTEM_FOREGROUND => Ereignis::Vorne(fenster::wurzel(h)),
        EVENT_SYSTEM_MINIMIZESTART => Ereignis::Minimiert(h),
        EVENT_SYSTEM_MINIMIZEEND => Ereignis::Zurueck(h),
        EVENT_OBJECT_SHOW => Ereignis::Erschienen(h),
        EVENT_OBJECT_HIDE => Ereignis::Verschwunden(h),
        EVENT_OBJECT_DESTROY => Ereignis::Zerstoert(h),
        _ => return,
    };
    POST.with(|p| p.borrow_mut().push_back(ereignis));
}

unsafe extern "system" fn zentrale(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    unsafe {
        match m {
            WM_SYMBOL if matches!(l.0 as u32 & 0xffff, WM_RBUTTONUP | WM_LBUTTONUP) => wuensche(WM_MENUE as usize),
            WM_MENUE => wuensche(WM_MENUE as usize),
            WM_CLOSE | WM_ENDSESSION => wuensche(M_ENDE),
            _ if m != 0 && m == LEISTE_NEU.with(|x| *x.borrow()) => symbol(h, NIM_ADD),
            _ => return DefWindowProcW(h, m, w, l),
        }
        LRESULT(0)
    }
}

fn wuensche(w: usize) { WUNSCH.with(|q| q.borrow_mut().push_back(w)); }

unsafe fn symbol(h: HWND, was: NOTIFY_ICON_MESSAGE) {
    unsafe {
        let hi = GetModuleHandleW(None).unwrap_or_default();
        let mut d = NOTIFYICONDATAW {
            cbSize: size_of::<NOTIFYICONDATAW>() as u32,
            hWnd: h, uID: 1,
            uFlags: NIF_ICON | NIF_MESSAGE | NIF_TIP,
            uCallbackMessage: WM_SYMBOL,
            hIcon: LoadIconW(Some(hi.into()), PCWSTR(1 as _)).or_else(|_| LoadIconW(None, IDI_APPLICATION)).unwrap_or_default(),
            ..Default::default()
        };
        for (z, q) in d.szTip.iter_mut().zip("Flaschengeist".encode_utf16()) { *z = q; }
        let _ = Shell_NotifyIconW(was, &d);
    }
}

unsafe fn menue(h: HWND, geist: &Geist) -> usize {
    unsafe {
        let Ok(m) = CreatePopupMenu() else { return 0 };
        let e = &geist.e;
        let punkt = |id: usize, text: &str, haken: bool| {
            let _ = AppendMenuW(m, MF_STRING | if haken { MF_CHECKED } else { MF_UNCHECKED }, id, &HSTRING::from(text));
        };
        let strich = || { let _ = AppendMenuW(m, MF_SEPARATOR, 0, None); };
        punkt(M_AKTIV, "Animation an", e.aktiv);
        punkt(M_AUFZU, "Auch beim Öffnen und Schließen", e.oeffnen_schliessen);
        strich();
        for (i, t) in ["Schnell", "Wie beim Mac", "Gemütlich"].iter().enumerate() { punkt(M_TEMPO + i, t, e.tempo == i as u32); }
        strich();
        if let Some(p) = geist.programm_vorne() {
            let name = p.rsplit('\\').next().unwrap_or(&p).trim_end_matches(".exe").to_string();
            punkt(M_AUSNAHME, &format!("Nicht bei „{name}“"), e.ausnahmen.contains(&p));
        }
        punkt(M_AUTOSTART, "Mit Windows starten", einstellungen::autostart());
        strich();
        punkt(M_ENDE, "Beenden", false);
        let mut p = POINT::default();
        let _ = GetCursorPos(&mut p);
        let _ = SetForegroundWindow(h);
        let w = TrackPopupMenu(m, TPM_RETURNCMD | TPM_NONOTIFY | TPM_BOTTOMALIGN, p.x, p.y, None, h, None);
        let _ = DestroyMenu(m);
        w.0 as usize
    }
}

/// Zweiter, winziger Prozess: Stürzt das Programm ab oder wird es abgeschossen,
/// macht er alle minimierten Fenster wieder normal.
fn waechter(pid: u32) {
    unsafe {
        if let Ok(p) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
            WaitForSingleObject(p, INFINITE);
        }
    }
    fenster::alles_zurueck();
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).is_some_and(|a| a == "--waechter") {
        return waechter(args.get(2).and_then(|p| p.parse().ok()).unwrap_or(0));
    }
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let _einer = CreateMutexW(None, true, w!("Local\\Flaschengeist"));
        if GetLastError() == ERROR_ALREADY_EXISTS {
            // Nochmal gestartet: Das laufende Programm öffnet sein Menü.
            if let Ok(h) = FindWindowW(KLASSE, None) {
                let _ = AllowSetForegroundWindow(fenster::prozess(h));
                let _ = PostMessageW(Some(h), WM_MENUE, WPARAM(0), LPARAM(0));
            }
            return;
        }
        if args.iter().any(|a| a == "--autostart") { einstellungen::setze_autostart(true); }
        let _ = RoInitialize(RO_INIT_SINGLETHREADED);
        fenster::alles_zurueck();
        aufnahme::erlaube_rahmenlos();
        if let Ok(ich) = std::env::current_exe() {
            let _ = std::process::Command::new(ich).args(["--waechter", &std::process::id().to_string()]).spawn();
        }

        let hi = GetModuleHandleW(None).unwrap_or_default();
        RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(zentrale), hInstance: hi.into(), lpszClassName: KLASSE, ..Default::default() });
        let Ok(h) = CreateWindowExW(WS_EX_TOOLWINDOW, KLASSE, w!("Flaschengeist"), WS_POPUP, 0, 0, 0, 0, None, None, Some(hi.into()), None) else { return };
        LEISTE_NEU.with(|x| *x.borrow_mut() = RegisterWindowMessageW(w!("TaskbarCreated")));
        symbol(h, NIM_ADD);

        let mut geist = Geist::neu(Einstellungen::lade());
        for (a, b) in [
            (EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND),
            (EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND),
            (EVENT_OBJECT_DESTROY, EVENT_OBJECT_HIDE),
        ] {
            SetWinEventHook(a, b, None, Some(hoere), 0, 0, WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
        }
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
        let (mut takt, mut faellig) = (60, false);
        SetTimer(Some(h), 1, takt, None);
        let mut m = MSG::default();
        'lauf: loop {
            if !geist.fliegt() {
                // Schläft, bis Windows etwas meldet.
                if !GetMessageW(&mut m, None, 0, 0).as_bool() { break; }
                faellig |= verteile(&m, h);
            }
            while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() {
                if m.message == WM_QUIT { break 'lauf; }
                faellig |= verteile(&m, h);
            }
            while let Some(e) = POST.with(|p| p.borrow_mut().pop_front()) { geist.ereignis(e); }
            // Erst die Ereignisse, dann der Blick: Sonst räumt er weg, was der Flug gleich braucht.
            if std::mem::take(&mut faellig) {
                let neu = geist.blick();
                if neu != takt {
                    takt = neu;
                    SetTimer(Some(h), 1, takt, None);
                }
            }
            while let Some(w) = WUNSCH.with(|q| q.borrow_mut().pop_front()) {
                let w = if w == WM_MENUE as usize { menue(h, &geist) } else { w };
                match w {
                    M_AKTIV => {
                        geist.e.aktiv = !geist.e.aktiv;
                        if geist.e.aktiv { geist.starte() } else { geist.halte_an() }
                    }
                    M_AUFZU => geist.e.oeffnen_schliessen = !geist.e.oeffnen_schliessen,
                    M_AUTOSTART => einstellungen::setze_autostart(!einstellungen::autostart()),
                    M_AUSNAHME => if let Some(p) = geist.programm_vorne() {
                        match geist.e.ausnahmen.iter().position(|x| *x == p) {
                            Some(i) => { geist.e.ausnahmen.remove(i); }
                            None => geist.e.ausnahmen.push(p),
                        }
                    },
                    M_ENDE => break 'lauf,
                    t if (M_TEMPO..M_TEMPO + 3).contains(&t) => geist.e.tempo = (t - M_TEMPO) as u32,
                    _ => continue,
                }
                geist.setze_animationen();
                geist.e.speichere();
            }
            if geist.fliegt() { geist.schritt(); }
        }
        geist.halte_an();
        symbol(h, NIM_DELETE);
    }
}

/// Gibt weiter, was Windows meldet. Wahr, wenn der Wecker für den nächsten Blick geklingelt hat.
unsafe fn verteile(m: &MSG, h: HWND) -> bool {
    unsafe {
        if m.message == WM_TIMER && m.hwnd == h { return true; }
        let _ = TranslateMessage(m);
        DispatchMessageW(m);
        false
    }
}
