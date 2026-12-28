//! Alles, was fremde Fenster betrifft: erkennen, vermessen, kurz unsichtbar machen.

use windows::core::*;
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Dwm::*;
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::*;
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::WindowsAndMessaging::*;

/// Merkzettel am fremden Fenster. Damit kann auch der Wächter alles zurückstellen.
/// Bit 0: von uns verändert, Bit 1: Ebenen-Stil von uns gesetzt, Bit 8 bis 15: ursprüngliche Deckung.
const ZETTEL: PCWSTR = w!("Flaschengeist.Versteckt");
const ANIMATION_AUS: PCWSTR = w!("Flaschengeist.AnimationAus");

pub fn breite(r: &RECT) -> i32 { r.right - r.left }
pub fn hoehe(r: &RECT) -> i32 { r.bottom - r.top }

pub fn klasse(h: HWND) -> String {
    let mut p = [0u16; 128];
    let n = unsafe { GetClassNameW(h, &mut p) } as usize;
    String::from_utf16_lossy(&p[..n])
}

pub fn titel(h: HWND) -> String {
    let mut p = [0u16; 256];
    let n = unsafe { GetWindowTextW(h, &mut p) } as usize;
    String::from_utf16_lossy(&p[..n])
}

pub fn wurzel(h: HWND) -> HWND { unsafe { GetAncestor(h, GA_ROOT) } }
pub fn minimiert(h: HWND) -> bool { unsafe { IsIconic(h).as_bool() } }
pub fn sichtbar(h: HWND) -> bool { unsafe { IsWindowVisible(h).as_bool() } }
pub fn lebt(h: HWND) -> bool { unsafe { IsWindow(Some(h)).as_bool() } }

pub fn verhuellt(h: HWND) -> bool {
    let mut v = 0u32;
    unsafe {
        DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut v as *mut _ as _, 4).is_ok() && v != 0
    }
}

pub fn massstab(h: HWND) -> f32 { (unsafe { GetDpiForWindow(h) }).max(96) as f32 / 96.0 }

/// Sichtbarer Rahmen ohne den unsichtbaren Greifrand. Genau diese Fläche liefert auch die Aufnahme.
pub fn rahmen(h: HWND) -> Option<RECT> {
    let mut r = RECT::default();
    unsafe {
        DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut _ as _, size_of::<RECT>() as u32).ok()?;
    }
    (breite(&r) > 0 && hoehe(&r) > 0).then_some(r)
}

pub struct Bildschirm {
    pub ganz: RECT,
    pub arbeit: RECT,
}

pub fn bildschirm(r: &RECT) -> Bildschirm {
    let mut i = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    unsafe {
        let _ = GetMonitorInfoW(MonitorFromRect(r, MONITOR_DEFAULTTONEAREST), &mut i);
    }
    Bildschirm { ganz: i.rcMonitor, arbeit: i.rcWork }
}

pub fn prozess(h: HWND) -> u32 {
    let mut p = 0;
    unsafe { GetWindowThreadProcessId(h, Some(&mut p)) };
    p
}

pub fn programm(h: HWND) -> String {
    unsafe {
        let Ok(p) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, prozess(h)) else { return String::new() };
        let mut b = [0u16; 1024];
        let mut n = b.len() as u32;
        let ok = QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(b.as_mut_ptr()), &mut n).is_ok();
        let _ = CloseHandle(p);
        if ok { String::from_utf16_lossy(&b[..n as usize]).to_lowercase() } else { String::new() }
    }
}

/// Ist das ein richtiges Programmfenster, also eines mit Knopf in der Taskleiste?
pub fn ist_programm(h: HWND) -> bool {
    unsafe {
        if h.is_invalid() || wurzel(h) != h || prozess(h) == GetCurrentProcessId() {
            return false;
        }
        let stil = WINDOW_STYLE(GetWindowLongPtrW(h, GWL_STYLE) as u32);
        let ex = WINDOW_EX_STYLE(GetWindowLongPtrW(h, GWL_EXSTYLE) as u32);
        if ex.contains(WS_EX_TOOLWINDOW) || ex.contains(WS_EX_NOACTIVATE) || ex.contains(WS_EX_TRANSPARENT) {
            return false;
        }
        if GetWindow(h, GW_OWNER).is_ok_and(|o| !o.is_invalid()) && !ex.contains(WS_EX_APPWINDOW) {
            return false;
        }
        // Programme mit eigener Titelleiste haben oft kein WS_CAPTION, wohl aber einen Minimieren-Knopf.
        if !stil.contains(WS_CAPTION) && !stil.contains(WS_MINIMIZEBOX) && !stil.contains(WS_THICKFRAME) {
            return false;
        }
        !matches!(
            klasse(h).as_str(),
            "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "Windows.UI.Core.CoreWindow"
                | "XamlExplorerHostIslandWindow" | "ForegroundStaging" | "MultitaskingViewFrame"
                | "TaskManagerWindow" | "Shell_InputSwitchTopLevelWindow" | "TopLevelWindowForOverflowXamlIsland"
        )
    }
}

/// Spiel oder Video über den ganzen Bildschirm. Da mischen wir uns nicht ein.
pub fn vollbild(h: HWND, r: &RECT) -> bool {
    let b = bildschirm(r).ganz;
    let stil = WINDOW_STYLE(unsafe { GetWindowLongPtrW(h, GWL_STYLE) } as u32);
    r.left <= b.left && r.top <= b.top && r.right >= b.right && r.bottom >= b.bottom
        && !stil.contains(WS_CAPTION) && !stil.contains(WS_MAXIMIZE)
}

/// Macht ein Fenster durchsichtig, ohne es zu verschieben oder zu schließen. Seine Vorschau in der
/// Taskleiste bleibt sichtbar. Scheitert bei Programmen mit Administratorrechten, dann bleibt alles normal.
pub fn verstecke(h: HWND) -> bool {
    unsafe {
        if versteckt(h) {
            return true;
        }
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
        let mut deckung = 255u8;
        let mut neu = 0usize;
        if ex & WS_EX_LAYERED.0 as isize == 0 {
            neu = 2;
        } else {
            let mut art = LAYERED_WINDOW_ATTRIBUTES_FLAGS(0);
            if GetLayeredWindowAttributes(h, None, Some(&mut deckung), Some(&mut art)).is_err() || art != LWA_ALPHA {
                return false;
            }
        }
        // Erst der Zettel, dann die Änderung: So bleibt nie ein Fenster unsichtbar zurück.
        let zettel = 1 | neu | (deckung as usize) << 8;
        if SetPropW(h, ZETTEL, Some(HANDLE(zettel as _))).is_err() {
            return false;
        }
        if neu != 0 {
            SetWindowLongPtrW(h, GWL_EXSTYLE, ex | WS_EX_LAYERED.0 as isize);
        }
        if SetLayeredWindowAttributes(h, COLORREF(0), 0, LWA_ALPHA).is_err() {
            zeige(h);
            ebene_weg(h);
            return false;
        }
        true
    }
}

fn zettel(h: HWND) -> usize { unsafe { GetPropW(h, ZETTEL) }.0 as usize }
pub fn versteckt(h: HWND) -> bool { zettel(h) & 1 != 0 }

/// Macht das Fenster wieder sichtbar. Den Ebenen-Stil nimmt erst `ebene_weg` zurück,
/// damit der Wechsel nicht flackert.
pub fn zeige(h: HWND) {
    unsafe {
        let z = zettel(h);
        if z & 1 != 0 {
            let _ = SetLayeredWindowAttributes(h, COLORREF(0), (z >> 8 & 255) as u8, LWA_ALPHA);
            let _ = SetPropW(h, ZETTEL, Some(HANDLE((z & !1) as _)));
        }
    }
}

pub fn ebene_weg(h: HWND) {
    unsafe {
        let z = zettel(h);
        if z & 2 != 0 {
            let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
            SetWindowLongPtrW(h, GWL_EXSTYLE, ex & !(WS_EX_LAYERED.0 as isize));
        }
        if z != 0 {
            let _ = RemovePropW(h, ZETTEL);
        }
    }
}

/// Manche Programme lesen beim Start ihren Stil und schreiben ihn später samt unserem Zusatz zurück.
pub fn loese_fremde_ebene(h: HWND) -> bool {
    unsafe {
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
        if ex & WS_EX_LAYERED.0 as isize == 0 { return false; }
        SetWindowLongPtrW(h, GWL_EXSTYLE, ex & !(WS_EX_LAYERED.0 as isize));
        true
    }
}

/// Schaltet die Windows-eigene Animation für ein Fenster ab, solange unsere sie ersetzt.
/// Falsch, wenn wir an das Fenster nicht herankommen, etwa bei Administratorrechten.
pub fn windows_animation(h: HWND, an: bool) -> bool {
    unsafe {
        let ist_aus = !GetPropW(h, ANIMATION_AUS).is_invalid();
        if ist_aus != an {
            return true;
        }
        let aus = BOOL::from(!an);
        if an {
            let _ = RemovePropW(h, ANIMATION_AUS);
        } else if SetPropW(h, ANIMATION_AUS, Some(HANDLE(1 as _))).is_err() {
            return false;
        }
        let _ = DwmSetWindowAttribute(h, DWMWA_TRANSITIONS_FORCEDISABLED, &aus as *const _ as _, 4);
        true
    }
}

pub fn alle() -> Vec<HWND> {
    unsafe extern "system" fn sammle(h: HWND, l: LPARAM) -> BOOL {
        unsafe { (*(l.0 as *mut Vec<HWND>)).push(h) };
        true.into()
    }
    let mut v: Vec<HWND> = Vec::new();
    unsafe {
        let _ = EnumWindows(Some(sammle), LPARAM(&mut v as *mut _ as isize));
    }
    v
}

/// Stellt jedes Fenster zurück, an dem noch etwas von uns hängt.
pub fn alles_zurueck() {
    for h in alle() {
        zeige(h);
        ebene_weg(h);
        windows_animation(h, true);
    }
}

unsafe extern "system" fn standard(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    unsafe { DefWindowProcW(h, m, w, l) }
}

pub fn buehnenfenster(r: RECT) -> Result<HWND> {
    unsafe {
        let hi = GetModuleHandleW(None)?;
        let name = w!("FlaschengeistBuehne");
        RegisterClassW(&WNDCLASSW {
            lpfnWndProc: Some(standard), hInstance: hi.into(), lpszClassName: name, ..Default::default()
        });
        let h = CreateWindowExW(
            WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_NOREDIRECTIONBITMAP,
            name, w!(""), WS_POPUP, r.left, r.top, breite(&r), hoehe(&r), None, None, Some(hi.into()), None,
        )?;
        let _ = SetLayeredWindowAttributes(h, COLORREF(0), 255, LWA_ALPHA);
        // Sonst hält Windows die Bühne für ein Vollbildprogramm und räumt die Taskleiste weg.
        let _ = SetPropW(h, w!("NonRudeHWND"), Some(HANDLE(1 as _)));
        let an = BOOL(1);
        let _ = DwmSetWindowAttribute(h, DWMWA_TRANSITIONS_FORCEDISABLED, &an as *const _ as _, 4);
        let _ = DwmSetWindowAttribute(h, DWMWA_EXCLUDED_FROM_PEEK, &an as *const _ as _, 4);
        Ok(h)
    }
}
