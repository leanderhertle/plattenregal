//! Prüfstand: startet Flaschengeist auf einem echten Windows, klickt Fenster auf und zu
//! und filmt dabei den Bildschirm.
use std::time::{Duration, Instant};
use windows::core::*;
use windows::Graphics::Capture::*;
use windows::Graphics::DirectX::Direct3D11::*;
use windows::Graphics::DirectX::*;
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Direct3D::*;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::*;
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::LibraryLoader::*;
use windows::Win32::System::ProcessStatus::*;
use windows::Win32::System::Threading::*;
use windows::Win32::System::WinRT::Direct3D11::*;
use windows::Win32::System::WinRT::Graphics::Capture::*;
use windows::Win32::System::WinRT::*;
use windows::Win32::UI::HiDpi::*;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

unsafe extern "system" fn proc(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    unsafe {
        match m {
            WM_PAINT => {
                let mut ps = PAINTSTRUCT::default();
                let dc = BeginPaint(h, &mut ps);
                let mut r = RECT::default();
                let _ = GetClientRect(h, &mut r);
                for y in (0..r.bottom).step_by(40) { for x in (0..r.right).step_by(40) {
                    let b = CreateSolidBrush(COLORREF(((x * 255 / r.right.max(1)) as u32) | (((y * 255 / r.bottom.max(1)) as u32) << 8) | (((x/40+y/40)%2*200) as u32) << 16));
                    FillRect(dc, &RECT { left: x, top: y, right: x + 40, bottom: y + 40 }, b);
                    let _ = DeleteObject(b.into());
                }}
                let _ = EndPaint(h, &ps);
                LRESULT(0)
            }
            // Träges Programm: beim Minimieren beschäftigt, beim Schließen erst weiß und dann weg.
            WM_SIZE if w.0 == 1 && std::env::var_os("TRAEGE").is_some() => { std::thread::sleep(Duration::from_millis(250)); LRESULT(0) }
            WM_CLOSE if std::env::var_os("TRAEGE").is_some() => {
                let dc = GetDC(Some(h)); let mut r = RECT::default(); let _ = GetClientRect(h, &mut r);
                FillRect(dc, &r, HBRUSH(GetStockObject(WHITE_BRUSH).0)); ReleaseDC(Some(h), dc); let _ = GdiFlush();
                std::thread::sleep(Duration::from_millis(120)); let _ = DestroyWindow(h); LRESULT(0)
            }
            WM_DESTROY => { PostQuitMessage(0); LRESULT(0) }
            _ => DefWindowProcW(h, m, w, l),
        }
    }
}
unsafe fn window(cls: PCWSTR, title: PCWSTR, ex: WINDOW_EX_STYLE, st: WINDOW_STYLE, r: (i32, i32, i32, i32), p: WNDPROC) -> HWND {
    unsafe {
        let hi = GetModuleHandleW(None).unwrap();
        let wc = WNDCLASSW { lpfnWndProc: p, hInstance: hi.into(), lpszClassName: cls, hCursor: LoadCursorW(None, IDC_ARROW).unwrap(), ..Default::default() };
        RegisterClassW(&wc);
        CreateWindowExW(ex, cls, title, st, r.0, r.1, r.2, r.3, None, None, Some(hi.into()), None).unwrap()
    }
}
fn pump(d: Duration) { unsafe {
    let t = Instant::now();
    while t.elapsed() < d {
        let mut m = MSG::default();
        while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() { let _ = TranslateMessage(&m); DispatchMessageW(&m); }
        std::thread::sleep(Duration::from_millis(1));
    }
}}

struct G { d: ID3D11Device, c: ID3D11DeviceContext, w: IDirect3DDevice }
struct Film { bilder: Vec<(Duration, Vec<u8>)>, w: u32, h: u32 }
/// Filmt den Bildschirm, während `tat` nach 150 ms ausgelöst wird.
unsafe fn film(g: &G, dauer: u64, tat: impl FnOnce()) -> Film { unsafe {
    let mon = MonitorFromPoint(POINT { x: 5, y: 5 }, MONITOR_DEFAULTTOPRIMARY);
    let it: GraphicsCaptureItem = factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>().unwrap().CreateForMonitor(mon).unwrap();
    let sz = it.Size().unwrap();
    let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(&g.w, DirectXPixelFormat::B8G8R8A8UIntNormalized, 3, sz).unwrap();
    let s = pool.CreateCaptureSession(&it).unwrap();
    let _ = s.SetIsBorderRequired(false);
    s.StartCapture().unwrap();
    let de = D3D11_TEXTURE2D_DESC { Width: sz.Width as u32, Height: sz.Height as u32, MipLevels: 1, ArraySize: 1,
        Format: windows::Win32::Graphics::Dxgi::Common::DXGI_FORMAT_B8G8R8A8_UNORM,
        SampleDesc: windows::Win32::Graphics::Dxgi::Common::DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
        Usage: D3D11_USAGE_STAGING, CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32, ..Default::default() };
    let mut st = None; g.d.CreateTexture2D(&de, None, Some(&mut st)).unwrap(); let st = st.unwrap();
    let mut f = Film { bilder: vec![], w: de.Width, h: de.Height };
    let t0 = Instant::now(); let mut tat = Some(tat); let mut t = t0;
    while tat.is_some() || t.elapsed() < Duration::from_millis(dauer) {
        if t0.elapsed() > Duration::from_millis(400) { if let Some(x) = tat.take() { f.bilder.truncate(200); let n = f.bilder.len(); if n > 1 { f.bilder.drain(..n-1); } t = Instant::now(); x(); } }
        if let Ok(fr) = pool.TryGetNextFrame() {
            let a: IDirect3DDxgiInterfaceAccess = fr.Surface().unwrap().cast().unwrap();
            let tx: ID3D11Texture2D = a.GetInterface().unwrap();
            g.c.CopyResource(&st, &tx);
            let mut m = D3D11_MAPPED_SUBRESOURCE::default(); g.c.Map(&st, 0, D3D11_MAP_READ, 0, Some(&mut m)).unwrap();
            let mut v = Vec::with_capacity((de.Width*de.Height*4) as usize);
            for y in 0..de.Height { v.extend_from_slice(std::slice::from_raw_parts((m.pData as *const u8).add((y*m.RowPitch) as usize), (de.Width*4) as usize)); }
            g.c.Unmap(&st, 0);
            f.bilder.push((if tat.is_some() { Duration::ZERO } else { t.elapsed() }, v));
            let _ = fr.Close();
        } else { pump(Duration::from_millis(1)); }
    }
    let _ = s.Close(); let _ = pool.Close(); f
}}
/// Speichert alle Bilder halb so gross untereinander gereiht in Spalten.
fn sichere(name: &str, f: &Film) {
    print!("film {name}: {} bilder, ms:", f.bilder.len());
    for b in &f.bilder { print!(" {}", b.0.as_millis()); }
    println!();
    let n = f.bilder.len().min(48); if n == 0 { return; }
    let (w, h) = (f.w / 2, f.h / 2); let sp = 6.min(n as u32); let ze = (n as u32).div_ceil(sp);
    let mut o = vec![0u8; (w*sp*h*ze*3) as usize];
    for i in 0..n { let b = &f.bilder[i].1; let (ox, oy) = (i as u32 % sp * w, i as u32 / sp * h);
        for y in 0..h { for x in 0..w { let q = ((y*2*f.w + x*2)*4) as usize; let z = (((oy+y)*w*sp + ox + x)*3) as usize;
            o[z] = b[q+2]; o[z+1] = b[q+1]; o[z+2] = b[q]; } } }
    let d = std::fs::File::create(format!("aus/{name}.png")).unwrap();
    let mut e = png::Encoder::new(std::io::BufWriter::new(d), w*sp, h*ze); e.set_color(png::ColorType::Rgb); e.set_filter(png::FilterType::Sub);
    e.write_header().unwrap().write_image_data(&o).unwrap();
}
fn voll(name: &str, f: &Film) {
    let v: Vec<u8> = f.bilder[0].1.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0]]).collect();
    let mut e = png::Encoder::new(std::fs::File::create(format!("aus/{name}.png")).unwrap(), f.w, f.h); e.set_color(png::ColorType::Rgb);
    e.write_header().unwrap().write_image_data(&v).unwrap();
}
/// Ein Zeichen je Bild: = unverändert, W weiß, L Lücke (Hintergrund ohne Fenster), x Flug.
fn folge(was: &str, f: &Film) {
    let px = |b: &Vec<u8>, x: u32, y: u32| { let i = ((y * f.w + x) * 4) as usize; [b[i], b[i + 1], b[i + 2]] };
    let orte = [(150, 150), (400, 300), (650, 460)];
    let letzt = &f.bilder.last().unwrap().1; let erst = &f.bilder[0].1;
    let gleich = |a: &Vec<u8>, b: &Vec<u8>| orte.iter().all(|&(x, y)| px(a, x, y).iter().zip(px(b, x, y)).all(|(p, q)| p.abs_diff(q) < 12));
    let mut s = String::new(); let mut vorher = ' ';
    for (t, b) in &f.bilder {
        let c = if gleich(b, erst) { '=' } else if orte.iter().filter(|&&(x, y)| px(b, x, y).iter().all(|&v| v > 235)).count() >= 2 { 'W' } else if gleich(b, letzt) { 'L' } else { 'x' };
        if c != vorher { s += &format!(" {}@{c}", t.as_millis()); vorher = c; }
    }
    println!("  FOLGE {was}:{s}");
}
unsafe fn zustand(was: &str, h: HWND) -> bool { unsafe {
    let ex = GetWindowLongPtrW(h, GWL_EXSTYLE); let mut a = 255u8;
    let _ = GetLayeredWindowAttributes(h, None, Some(&mut a), None);
    let l = ex & WS_EX_LAYERED.0 as isize != 0;
    println!("  zustand {was}: lebt={} iconic={} sichtbar={} ebene={l} deckung={a}", IsWindow(Some(h)).as_bool(), IsIconic(h).as_bool(), IsWindowVisible(h).as_bool());
    !l
}}
unsafe fn verbrauch(p: HANDLE) -> (f64, f64) { unsafe {
    let (mut a, mut b, mut k, mut u) = Default::default(); let _ = GetProcessTimes(p, &mut a, &mut b, &mut k, &mut u);
    let z = |f: FILETIME| ((f.dwHighDateTime as u64) << 32 | f.dwLowDateTime as u64) as f64 / 1e4;
    let mut m = PROCESS_MEMORY_COUNTERS::default(); let _ = GetProcessMemoryInfo(p, &mut m, size_of::<PROCESS_MEMORY_COUNTERS>() as u32);
    (z(k) + z(u), m.PagefileUsage as f64 / 1048576.0)
}}
unsafe fn rahmen(h: HWND) -> RECT { unsafe { let mut r = RECT::default(); let _ = windows::Win32::Graphics::Dwm::DwmGetWindowAttribute(h, windows::Win32::Graphics::Dwm::DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut _ as _, 16); r }}
unsafe fn maus(x: i32, y: i32) { unsafe { let _ = SetCursorPos(x, y); mouse_event(MOUSEEVENTF_MOVE, 1, 0, 0, 0); pump(Duration::from_millis(30)); let _ = SetCursorPos(x, y); }}
unsafe fn klick() { unsafe { mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0); std::thread::sleep(Duration::from_millis(70)); mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0); }}
unsafe fn finde(k: PCWSTR, sek: u64) -> HWND { unsafe { let t = Instant::now(); loop { pump(Duration::from_millis(5)); let mut h = HWND::default();
    while let Ok(n) = FindWindowExW(None, Some(h), k, None) { h = n; let r = rahmen(h); let mut a = 255u8; let _ = GetLayeredWindowAttributes(h, None, Some(&mut a), None);
        if IsWindowVisible(h).as_bool() && r.right - r.left > 300 && GetWindowTextLengthW(h) > 0 && !(a == 0 && GetPropW(h, w!("Flaschengeist.Versteckt")).is_invalid()) { return h } } if t.elapsed().as_secs() > sek { println!("  Fenster nicht gefunden"); return HWND::default() } } }}
fn opfer() -> std::process::Child { std::process::Command::new(std::env::current_exe().unwrap()).arg("opfer").spawn().unwrap() }
fn geist(dehnung: &str, log: &str) -> std::process::Child { std::process::Command::new("./flaschengeist.exe").env("FLASCHENGEIST_PROTOKOLL", log).env("FLASCHENGEIST_DEHNUNG", dehnung).spawn().unwrap() }

fn main() { unsafe {
    let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    if std::env::args().nth(1).as_deref() == Some("opfer") {
        let _h = window(w!("Opfer"), w!("Opferfenster"), Default::default(), WS_OVERLAPPEDWINDOW | WS_VISIBLE, (100, 80, 600, 420), Some(proc));
        let mut m = MSG::default();
        while GetMessageW(&mut m, None, 0, 0).as_bool() { let _ = TranslateMessage(&m); DispatchMessageW(&m); }
        return;
    }
    let _ = RoInitialize(RO_INIT_SINGLETHREADED);
    std::fs::create_dir_all("aus").unwrap();
    let mut g = None;
    for t in [D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP] {
        let (mut d, mut c) = (None, None);
        if D3D11CreateDevice(None, t, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut d), None, Some(&mut c)).is_ok() {
            let d: ID3D11Device = d.unwrap(); let x: IDXGIDevice = d.cast().unwrap(); g = Some(G { c: c.unwrap(), w: CreateDirect3D11DeviceFromDXGIDevice(&x).unwrap().cast().unwrap(), d }); break; }
    }
    let g = g.unwrap();
    let b = GetSystemMetrics(SM_CXSCREEN); let hh = GetSystemMetrics(SM_CYSCREEN);
    maus(b/2, hh/2);
    // Startmenü zu, falls es nach dem Anmelden offen steht.
    let esc = || { keybd_event(VK_ESCAPE.0 as u8, 0, KEYBD_EVENT_FLAGS(0), 0); keybd_event(VK_ESCAPE.0 as u8, 0, KEYEVENTF_KEYUP, 0); };
    esc(); pump(Duration::from_millis(600)); 
    println!("vorne: {:?}", { let mut p = [0u16; 128]; let n = GetClassNameW(GetForegroundWindow(), &mut p); String::from_utf16_lossy(&p[..n as usize]) });
    let mut alles = true;

    for (exe, art) in [("./alt.exe", "alt"), ("./flaschengeist.exe", "neu")] {
        println!("== Zumachen, {art}");
        let mut fg = std::process::Command::new(exe).env("FLASCHENGEIST_PROTOKOLL", format!("aus/zu_{art}.txt")).spawn().unwrap(); pump(Duration::from_millis(1800));
        for runde in 0..3 {
            let mut k = std::process::Command::new(std::env::current_exe().unwrap()).arg("opfer").env("TRAEGE", "1").spawn().unwrap();
            let o = finde(w!("Opfer"), 5); pump(Duration::from_millis(1500));
            let r = rahmen(o); maus(r.right - 115, r.top + 15); pump(Duration::from_millis(500));
            let f = film(&g, 900, || klick()); sichere(&format!("z_{art}_min{runde}"), &f); folge("min", &f);
            maus(b/2, hh/2); let _ = ShowWindowAsync(o, SW_RESTORE); pump(Duration::from_millis(1300)); let ok = zustand("zurueck", o); if art == "neu" { alles &= ok; }
            maus(r.right - 20, r.top + 15); pump(Duration::from_millis(500));
            let f = film(&g, 900, || klick()); sichere(&format!("z_{art}_zu{runde}"), &f); folge("zu", &f);
            maus(b/2, hh/2); let _ = k.kill(); pump(Duration::from_millis(300));
        }
        let h = FindWindowW(w!("FlaschengeistZentrale"), None).unwrap_or_default(); let _ = PostMessageW(Some(h), WM_CLOSE, WPARAM(0), LPARAM(0)); pump(Duration::from_millis(700)); let _ = fg.kill();
    }
    println!("== Ablauf mit normalem Tempo");
    let mut fg = geist("1", "aus/geist1.txt"); let ph = HANDLE(std::os::windows::io::AsRawHandle::as_raw_handle(&fg));
    pump(Duration::from_millis(2500));
    println!("laeuft noch: {}", fg.try_wait().unwrap().is_none());
    let mut k = None;
    let f = film(&g, 1800, || k = Some(opfer())); sichere("1_oeffnen", &f);
    let mut o = finde(w!("Opfer"), 5); alles &= zustand("nach oeffnen", o);
    let r = rahmen(o); maus(r.right - 115, r.top + 15); pump(Duration::from_millis(500));
    let f = film(&g, 1000, || klick()); sichere("2_minimieren_klick", &f); zustand("minimiert", o);
    maus(b/2, hh/2);
    let f = film(&g, 1200, || { let _ = ShowWindowAsync(o, SW_RESTORE); }); sichere("3_zurueck", &f); alles &= zustand("zurueck", o);
    let f = film(&g, 1500, || { let _ = ShowWindowAsync(o, SW_MINIMIZE); pump(Duration::from_millis(220)); let _ = ShowWindowAsync(o, SW_RESTORE); }); sichere("4_umgedreht", &f); pump(Duration::from_millis(500)); alles &= zustand("umgedreht", o);
    let f = film(&g, 1000, || { let _ = ShowWindowAsync(o, SW_MAXIMIZE); }); sichere("5_maximieren", &f); alles &= zustand("maximiert", o);
    pump(Duration::from_millis(700));
    let f = film(&g, 1000, || { let _ = ShowWindowAsync(o, SW_MINIMIZE); }); sichere("6_max_minimieren", &f);
    let f = film(&g, 1200, || { let _ = ShowWindowAsync(o, SW_RESTORE); }); sichere("7_max_zurueck", &f); alles &= zustand("max zurueck", o);
    let _ = ShowWindowAsync(o, SW_RESTORE); pump(Duration::from_millis(700));
    // Fünfmal hin und her: Was kostet die Animation selbst?
    let (a, _) = verbrauch(ph); let t = Instant::now();
    for _ in 0..5 { let _ = ShowWindowAsync(o, SW_MINIMIZE); pump(Duration::from_millis(700)); let _ = ShowWindowAsync(o, SW_RESTORE); pump(Duration::from_millis(700)); }
    let (c, m) = verbrauch(ph); println!("ANIMATION: {:.1} % eines Kerns, speicher {m:.1} MB", (c - a) / t.elapsed().as_millis() as f64 * 100.0);
    // Klick auf das Symbol in der Taskleiste
    let l = std::fs::read_to_string("aus/geist1.txt").unwrap_or_default();
    let x: i32 = l.lines().rev().find_map(|z| z.split("Ziel POINT { x: ").nth(1)?.split(',').next()?.parse().ok()).unwrap_or(b/2);
    let _ = SetForegroundWindow(o); maus(x, hh - 24); pump(Duration::from_millis(900));
    let f = film(&g, 1000, || klick()); sichere("l_leiste_min", &f); let i1 = IsIconic(o).as_bool();
    pump(Duration::from_millis(900));
    let f = film(&g, 1200, || klick()); sichere("m_leiste_zurueck", &f); println!("Leistenklick: minimiert={i1} zurueck={}", !IsIconic(o).as_bool()); alles &= zustand("leistenklick", o);
    if IsIconic(o).as_bool() { let _ = ShowWindowAsync(o, SW_RESTORE); pump(Duration::from_millis(900)); }
    maus(b/2, hh/2);
    let wind = || { keybd_event(VK_LWIN.0 as u8, 0, KEYBD_EVENT_FLAGS(0), 0); keybd_event(0x44, 0, KEYBD_EVENT_FLAGS(0), 0); keybd_event(0x44, 0, KEYEVENTF_KEYUP, 0); keybd_event(VK_LWIN.0 as u8, 0, KEYEVENTF_KEYUP, 0); };
    let f = film(&g, 1000, wind); sichere("n_win_d", &f); zustand("win+d", o);
    pump(Duration::from_millis(600));
    let f = film(&g, 1300, wind); sichere("o_win_d_zurueck", &f); alles &= zustand("win+d zurueck", o);
    pump(Duration::from_millis(600));
    let r = rahmen(o); maus(r.right - 20, r.top + 15); pump(Duration::from_millis(500));
    let f = film(&g, 1000, || klick()); sichere("8_schliessen_klick", &f); zustand("geschlossen", o);
    maus(b/2, hh/2);
    let (a, m) = verbrauch(ph); println!("bisher cpu {a:.0} ms, speicher {m:.1} MB");
    let t = Instant::now(); pump(Duration::from_secs(12)); let (c, m) = verbrauch(ph);
    println!("RUHE: {:.2} ms cpu in {:.1} s = {:.4} % eines Kerns, speicher {m:.1} MB", c - a, t.elapsed().as_secs_f64(), (c - a) / t.elapsed().as_millis() as f64 * 100.0);
    // Maus bewegt sich die ganze Zeit: der schlechteste Fall ohne Animation
    let (a, _) = verbrauch(ph); let t = Instant::now(); let mut i = 0;
    while t.elapsed().as_secs() < 8 { i += 1; let _ = SetCursorPos(300 + i % 200, 300); mouse_event(MOUSEEVENTF_MOVE, 1, 0, 0, 0); pump(Duration::from_millis(8)); }
    let (c, _) = verbrauch(ph); println!("MAUS: {:.4} % eines Kerns", (c - a) / t.elapsed().as_millis() as f64 * 100.0);
    if let Some(mut k) = k { let _ = k.kill(); }

    println!("== Absturz mit minimiertem Fenster");
    let mut k2 = opfer(); o = finde(w!("Opfer"), 5); pump(Duration::from_millis(1800));
    let _ = ShowWindowAsync(o, SW_MINIMIZE); pump(Duration::from_millis(1200)); zustand("vor absturz", o);
    let _ = fg.kill(); pump(Duration::from_millis(800)); let w = zustand("nach absturz", o); println!("Waechter hat aufgeraeumt: {w}"); alles &= w;
    let _ = k2.kill(); pump(Duration::from_millis(500));

    println!("== Alt+F4");
    let mut fg = geist("1", "aus/geist4.txt"); pump(Duration::from_millis(2000)); let mut k4 = opfer(); let o4 = finde(w!("Opfer"), 5); pump(Duration::from_millis(1800));
    let _ = SetForegroundWindow(o4); pump(Duration::from_millis(300));
    let f = film(&g, 1200, || { keybd_event(VK_MENU.0 as u8, 0, KEYBD_EVENT_FLAGS(0), 0); pump(Duration::from_millis(180)); keybd_event(VK_F4.0 as u8, 0, KEYBD_EVENT_FLAGS(0), 0); keybd_event(VK_F4.0 as u8, 0, KEYEVENTF_KEYUP, 0); keybd_event(VK_MENU.0 as u8, 0, KEYEVENTF_KEYUP, 0); });
    sichere("p_alt_f4", &f); zustand("alt+f4", o4); let _ = k4.kill();
    let _ = fg.kill(); pump(Duration::from_millis(500));
    println!("== Zeitlupe, damit jede Phase zu sehen ist");
    let mut fg = geist("5", "aus/geist2.txt"); pump(Duration::from_millis(2000));
    let mut k3 = opfer(); o = finde(w!("Opfer"), 5); pump(Duration::from_millis(4500));
    let f = film(&g, 3000, || { let _ = ShowWindowAsync(o, SW_MINIMIZE); }); 
    let n = f.bilder.len(); 
    let einzel = Film { w: f.w, h: f.h, bilder: vec![f.bilder[n * 2 / 5].clone()] }; voll("9_einzelbild", &einzel);
    let teil = Film { w: f.w, h: f.h, bilder: f.bilder.into_iter().step_by((n / 24).max(1)).collect() }; sichere("9_zeitlupe", &teil);
    let _ = fg.kill(); let _ = k3.kill(); pump(Duration::from_millis(800));

    println!("== Echte Programme");
    let mut fg = geist("1", "aus/geist3.txt"); pump(Duration::from_millis(2000));
    for (p, kl) in [("notepad.exe", w!("Notepad")), ("explorer.exe", w!("CabinetWClass")), ("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", w!("Chrome_WidgetWin_1"))] {
        println!("- {p}"); let kurz = p.rsplit('\\').next().unwrap();
        let f = film(&g, 4000, || { let mut c = std::process::Command::new(p); if kurz == "chrome.exe" { c.args(["--no-first-run", "--no-default-browser-check", "--user-data-dir=C:\\cp", "https://example.com"]); } let _ = c.spawn(); }); sichere(&format!("a_{kurz}_auf"), &f);
        let o = finde(kl, 15); if o.is_invalid() { continue; } pump(Duration::from_millis(1500)); alles &= zustand("offen", o);
        let f = film(&g, 1000, || { let _ = ShowWindowAsync(o, SW_MINIMIZE); }); sichere(&format!("b_{kurz}_min"), &f);
        let f = film(&g, 1200, || { let _ = ShowWindowAsync(o, SW_RESTORE); }); sichere(&format!("c_{kurz}_zurueck"), &f); alles &= zustand("zurueck", o);
        pump(Duration::from_millis(600));
        let f = film(&g, 1200, || { let _ = PostMessageW(Some(o), WM_CLOSE, WPARAM(0), LPARAM(0)); }); sichere(&format!("d_{kurz}_zu"), &f); zustand("zu", o);
    }
    let h = FindWindowW(w!("FlaschengeistZentrale"), None).unwrap_or_default(); let _ = PostMessageW(Some(h), WM_CLOSE, WPARAM(0), LPARAM(0));
    pump(Duration::from_millis(1000)); println!("sauber beendet: {}", fg.try_wait().unwrap().is_some()); let _ = fg.kill();
    println!("ERGEBNIS: {}", if alles { "alle Fenster wieder normal" } else { "FEHLER, siehe oben" });
}}
