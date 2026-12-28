use std::time::{Duration, Instant};
use std::cell::RefCell;
use windows::core::*;
use windows::Graphics::Capture::*;
use windows::Graphics::DirectX::Direct3D11::*;
use windows::Graphics::DirectX::*;
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Direct3D::*;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dwm::*;
use windows::Win32::Graphics::Dxgi::*;
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::Storage::Xps::*;
use windows::Win32::System::LibraryLoader::*;
use windows::Win32::System::WinRT::Direct3D11::*;
use windows::Win32::System::WinRT::Graphics::Capture::*;
use windows::Win32::System::WinRT::*;
use windows::Win32::UI::Accessibility::*;
use windows::Win32::UI::HiDpi::*;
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
unsafe extern "system" fn dproc(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT { unsafe { DefWindowProcW(h, m, w, l) } }
fn pump(d: Duration) { unsafe {
    let t = Instant::now();
    while t.elapsed() < d {
        let mut m = MSG::default();
        while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() { let _ = TranslateMessage(&m); DispatchMessageW(&m); }
        std::thread::sleep(Duration::from_millis(1));
    }
}}
fn png(name: &str, w: u32, h: u32, bgra: &[u8]) {
    let mut avg = 0u64; let mut a = 0u64;
    let mut v = Vec::with_capacity((w*h*3) as usize);
    for p in bgra.chunks_exact(4) { v.extend([p[2], p[1], p[0]]); avg += (p[0] as u64 + p[1] as u64 + p[2] as u64)/3; a += p[3] as u64; }
    let n = (w*h) as u64;
    println!("  bild {name} {w}x{h} mittel={} alpha={}", avg/n.max(1), a/n.max(1));
    let f = std::fs::File::create(format!("aus/{name}.png")).unwrap();
    let mut e = png::Encoder::new(f, w, h); e.set_color(png::ColorType::Rgb);
    e.write_header().unwrap().write_image_data(&v).unwrap();
}
unsafe fn dcbits(w: i32, h: i32, f: impl FnOnce(HDC)) -> Vec<u8> { unsafe {
    let s = GetDC(None); let dc = CreateCompatibleDC(Some(s));
    let mut bi = BITMAPINFO::default();
    bi.bmiHeader = BITMAPINFOHEADER { biSize: 40, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, ..Default::default() };
    let mut p = std::ptr::null_mut();
    let b = CreateDIBSection(Some(s), &bi, DIB_RGB_COLORS, &mut p, None, 0).unwrap();
    let o = SelectObject(dc, b.into());
    f(dc); let _ = GdiFlush();
    let v = std::slice::from_raw_parts(p as *const u8, (w*h*4) as usize).to_vec();
    SelectObject(dc, o); let _ = DeleteObject(b.into()); let _ = DeleteDC(dc); ReleaseDC(None, s); v
}}
unsafe fn screen(name: &str, r: (i32,i32,i32,i32)) { unsafe {
    let v = dcbits(r.2, r.3, |dc| { let s = GetDC(None); let e = BitBlt(dc, 0, 0, r.2, r.3, Some(s), r.0, r.1, SRCCOPY); if e.is_err() { println!("  bitblt {e:?}"); } ReleaseDC(None, s); });
    png(name, r.2 as u32, r.3 as u32, &v);
}}
unsafe fn printw(name: &str, h: HWND) { unsafe {
    let mut r = RECT::default(); let _ = GetWindowRect(h, &mut r);
    let (w, hh) = ((r.right-r.left).max(1), (r.bottom-r.top).max(1));
    let t = Instant::now(); let mut ok = false;
    let v = dcbits(w, hh, |dc| ok = PrintWindow(h, dc, PRINT_WINDOW_FLAGS(2)).as_bool());
    println!("  PrintWindow {name} ok={ok} {:?}", t.elapsed()); png(name, w as u32, hh as u32, &v);
}}
struct G { d: ID3D11Device, c: ID3D11DeviceContext, w: IDirect3DDevice }
unsafe fn wgc(g: &G, name: &str, h: HWND) { unsafe {
    let t = Instant::now();
    let r: Result<()> = (|| {
        let it: GraphicsCaptureItem = factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?.CreateForWindow(h)?;
        let sz = it.Size()?;
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(&g.w, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, sz)?;
        let s = pool.CreateCaptureSession(&it)?;
        let _ = s.SetIsCursorCaptureEnabled(false);
        println!("  borderless {:?}", s.SetIsBorderRequired(false).is_ok());
        s.StartCapture()?;
        let mut f = None;
        while f.is_none() && t.elapsed() < Duration::from_millis(1500) { f = pool.TryGetNextFrame().ok(); pump(Duration::from_millis(1)); }
        let Some(f) = f else { println!("  WGC {name}: kein Bild"); return Ok(()) };
        println!("  WGC {name}: {:?} nach {:?}", sz, t.elapsed());
        let a: IDirect3DDxgiInterfaceAccess = f.Surface()?.cast()?;
        let tx: ID3D11Texture2D = a.GetInterface()?;
        let mut de = D3D11_TEXTURE2D_DESC::default(); tx.GetDesc(&mut de);
        de.Usage = D3D11_USAGE_STAGING; de.BindFlags = 0; de.CPUAccessFlags = D3D11_CPU_ACCESS_READ.0 as u32; de.MiscFlags = 0;
        let mut st = None; g.d.CreateTexture2D(&de, None, Some(&mut st))?; let st = st.unwrap();
        g.c.CopyResource(&st, &tx);
        let mut m = D3D11_MAPPED_SUBRESOURCE::default(); g.c.Map(&st, 0, D3D11_MAP_READ, 0, Some(&mut m))?;
        let mut v = vec![];
        for y in 0..de.Height { v.extend_from_slice(std::slice::from_raw_parts((m.pData as *const u8).add((y*m.RowPitch) as usize), (de.Width*4) as usize)); }
        g.c.Unmap(&st, 0);
        png(name, de.Width, de.Height, &v);
        s.Close()?; pool.Close()?; Ok(())
    })();
    if let Err(e) = r { println!("  WGC {name} fehler {e:?}"); }
}}
thread_local!(static EV: RefCell<Vec<(u32, isize, i32, bool, bool, Instant)>> = RefCell::new(vec![]));
unsafe extern "system" fn ev(_: HWINEVENTHOOK, e: u32, h: HWND, o: i32, _c: i32, _t: u32, _ms: u32) { unsafe {
    EV.with(|v| v.borrow_mut().push((e, h.0 as isize, o, IsIconic(h).as_bool(), IsWindowVisible(h).as_bool(), Instant::now())));
}}
fn events(h: HWND, t: Instant, was: &str) { EV.with(|v| { println!("  ereignisse {was}:"); for x in v.borrow_mut().drain(..) { if x.1 == h.0 as isize && x.2 == 0 { println!("    {:#06x} iconic={} sichtbar={} +{:?}", x.0, x.3, x.4, x.5 - t); } } }) }

fn main() { unsafe {
    let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    if std::env::args().nth(1).as_deref() == Some("opfer") {
        let _h = window(w!("Opfer"), w!("Opferfenster"), Default::default(), WS_OVERLAPPEDWINDOW | WS_VISIBLE, (100, 80, 600, 420), Some(proc));
        let mut m = MSG::default();
        while GetMessageW(&mut m, None, 0, 0).as_bool() { DispatchMessageW(&m); }
        return;
    }
    let _ = RoInitialize(RO_INIT_SINGLETHREADED);
    std::fs::create_dir_all("aus").unwrap();
    println!("schirm {}x{} dwm={:?}", GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN), DwmIsCompositionEnabled());
    let mut ai = ANIMATIONINFO { cbSize: 8, iMinAnimate: 0 };
    let _ = SystemParametersInfoW(SPI_GETANIMATION, 8, Some(&mut ai as *mut _ as _), Default::default());
    println!("minanimate={}", ai.iMinAnimate);
    let mut g = None;
    for t in [D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP] {
        let (mut d, mut c) = (None, None);
        let r = D3D11CreateDevice(None, t, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut d), None, Some(&mut c));
        println!("d3d {t:?} {r:?}");
        if r.is_ok() { let d: ID3D11Device = d.unwrap(); let x: IDXGIDevice = d.cast().unwrap(); g = Some(G { c: c.unwrap(), w: CreateDirect3D11DeviceFromDXGIDevice(&x).unwrap().cast().unwrap(), d }); break; }
    }
    let g = g.unwrap();
    println!("wgc {:?}", GraphicsCaptureSession::IsSupported());
    let _hk = SetWinEventHook(3, 0x17, None, Some(ev), 0, 0, WINEVENT_OUTOFCONTEXT);
    let _hk2 = SetWinEventHook(0x8000, 0x8018, None, Some(ev), 0, 0, WINEVENT_OUTOFCONTEXT);
    let full = (0, 0, GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN));
    screen("00_schirm", full);
    let t = Instant::now();
    let mut k = std::process::Command::new(std::env::current_exe().unwrap()).arg("opfer").spawn().unwrap();
    let mut o = HWND::default();
    while o.is_invalid() { pump(Duration::from_millis(1)); o = FindWindowW(w!("Opfer"), None).unwrap_or_default(); }
    pump(Duration::from_millis(1200));
    events(o, t, "oeffnen");
    screen("01_offen", full);
    for i in 0..3 { printw(&format!("02_print{i}"), o); }
    wgc(&g, "03_wgc_fenster", o); wgc(&g, "03_wgc_fenster2", o);
    let on = BOOL(1);
    println!("transitions aus: {:?}", DwmSetWindowAttribute(o, DWMWA_TRANSITIONS_FORCEDISABLED, &on as *const _ as _, 4));
    let host = window(w!("Host"), w!(""), WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, WS_POPUP, (720, 80, 300, 300), Some(dproc));
    let mut wr = RECT::default(); let _ = GetWindowRect(o, &mut wr);
    // Minimieren
    let t = Instant::now(); let _ = ShowWindowAsync(o, SW_MINIMIZE);
    pump(Duration::from_millis(30)); screen("04_30ms_nach_min", full);
    pump(Duration::from_millis(500)); events(o, t, "minimieren");
    printw("05_print_minimiert", o); wgc(&g, "05_wgc_minimiert", o);
    let _ = SetWindowPos(host, None, 0, 0, 640, 460, SWP_SHOWWINDOW | SWP_NOACTIVATE);
    let th = DwmRegisterThumbnail(host, o); println!("thumb {th:?}");
    if let Ok(th) = th {
        println!("  quelle {:?}", DwmQueryThumbnailSourceSize(th));
        let p = DWM_THUMBNAIL_PROPERTIES { dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE | DWM_TNP_OPACITY, rcDestination: RECT { left: 0, top: 0, right: 600, bottom: 420 }, opacity: 255, fVisible: true.into(), ..Default::default() };
        println!("  {:?}", DwmUpdateThumbnailProperties(th, &p));
        pump(Duration::from_millis(200));
        screen("06_thumb_minimiert", full); wgc(&g, "06_wgc_host_thumb", host);
        println!("ex vorher {:#x}", GetWindowLongPtrW(o, GWL_EXSTYLE));
        SetWindowLongPtrW(o, GWL_EXSTYLE, GetWindowLongPtrW(o, GWL_EXSTYLE) | WS_EX_LAYERED.0 as isize);
        println!("alpha0 {:?}", SetLayeredWindowAttributes(o, COLORREF(0), 0, LWA_ALPHA));
        pump(Duration::from_millis(200)); screen("07_thumb_min_alpha0", full);
        let t = Instant::now(); let _ = ShowWindowAsync(o, SW_RESTORE);
        pump(Duration::from_millis(400)); events(o, t, "wiederherstellen");
        screen("08_restore_alpha0", full); wgc(&g, "08_wgc_alpha0", o); wgc(&g, "08_wgc_host_alpha0", host); printw("08_print_alpha0", o);
        println!("alpha1 {:?}", SetLayeredWindowAttributes(o, COLORREF(0), 1, LWA_ALPHA));
        pump(Duration::from_millis(100)); wgc(&g, "09_wgc_alpha1", o);
        let _ = SetLayeredWindowAttributes(o, COLORREF(0), 255, LWA_ALPHA);
        SetWindowLongPtrW(o, GWL_EXSTYLE, GetWindowLongPtrW(o, GWL_EXSTYLE) & !(WS_EX_LAYERED.0 as isize));
        pump(Duration::from_millis(100)); screen("10_wieder_normal", full);
        // Fremd-Cloak
        println!("cloak fremd {:?}", DwmSetWindowAttribute(o, DWMWA_CLOAK, &on as *const _ as _, 4));
        // Schliessen
        let t = Instant::now(); let _ = PostMessageW(Some(o), WM_CLOSE, WPARAM(0), LPARAM(0));
        pump(Duration::from_millis(20)); screen("11_thumb_20ms_nach_close", full);
        pump(Duration::from_millis(500)); events(o, t, "schliessen"); screen("12_thumb_nach_close", full);
    }
    let _ = k.kill();
}}
