//! Wohin fliegt ein Fenster? Zum Symbol des Programms in der Leiste, egal welche Leiste das ist.
//!
//! Reihenfolge: gerade angeklickte Stelle, dann das über die Bedienungshilfen gefundene Symbol,
//! dann die zuletzt für dieses Programm benutzte Stelle, sonst die Mitte der Leiste.

use crate::fenster::{self, breite, hoehe};
use std::sync::mpsc::{channel, Receiver, Sender};
use windows::core::*;
use windows::Win32::Foundation::*;
use windows::Win32::Storage::EnhancedStorage::PKEY_AppUserModel_ID;
use windows::Win32::Storage::FileSystem::*;
use windows::Win32::System::Com::*;
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::*;
use windows::Win32::UI::Shell::PropertiesSystem::*;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kante { Unten, Oben, Rechts, Links }

#[derive(Clone, Copy, Debug)]
pub struct Ziel {
    pub punkt: POINT,
    pub kante: Kante,
}

/// An welcher Bildschirmkante die Leiste sitzt und wie dick der Streifen ist, der dazugehört.
pub fn leiste(schirm: &fenster::Bildschirm, massstab: f32) -> (Kante, i32) {
    let (g, a) = (schirm.ganz, schirm.arbeit);
    let mut wahl = (Kante::Unten, 0);
    for k in [
        (Kante::Unten, g.bottom - a.bottom),
        (Kante::Oben, a.top - g.top),
        (Kante::Rechts, g.right - a.right),
        (Kante::Links, a.left - g.left),
    ] {
        if k.1 > wahl.1 { wahl = k; }
    }
    // Schwebende oder ausgeblendete Leisten reservieren keinen Platz.
    let mindest = (64.0 * massstab) as i32;
    if wahl.1 < 8 { (wahl.0, mindest) } else { (wahl.0, wahl.1) }
}

pub fn streifen(schirm: &fenster::Bildschirm, massstab: f32) -> (Kante, RECT) {
    let (k, d) = leiste(schirm, massstab);
    let g = schirm.ganz;
    (k, match k {
        Kante::Unten => RECT { top: g.bottom - d, ..g },
        Kante::Oben => RECT { bottom: g.top + d, ..g },
        Kante::Rechts => RECT { left: g.right - d, ..g },
        Kante::Links => RECT { right: g.left + d, ..g },
    })
}

pub fn drin(r: &RECT, p: POINT) -> bool {
    p.x >= r.left && p.x < r.right && p.y >= r.top && p.y < r.bottom
}

pub fn mitte(r: &RECT) -> POINT {
    POINT { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }
}

pub struct Frage {
    pub hwnd: isize,
    pub programm: String,
    pub titel: String,
    pub streifen: RECT,
}

/// Sucht Symbole in einem eigenen Thread, weil fremde Programme beliebig langsam antworten können.
pub struct Sucher {
    fragen: Sender<Frage>,
    antworten: Receiver<(isize, POINT)>,
}

impl Sucher {
    pub fn neu() -> Self {
        let (fragen, rein) = channel::<Frage>();
        let (raus, antworten) = channel();
        std::thread::spawn(move || unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let Ok(uia) = CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_INPROC_SERVER) else { return };
            while let Ok(mut f) = rein.recv() {
                // Nur die neueste Frage zählt, falls sich mehrere angestaut haben.
                while let Ok(neuer) = rein.try_recv() { f = neuer; }
                if let Ok(Some(p)) = suche(&uia, &f) {
                    let _ = raus.send((f.hwnd, p));
                }
            }
        });
        Self { fragen, antworten }
    }
    pub fn frage(&self, f: Frage) { let _ = self.fragen.send(f); }
    pub fn antworten(&self) -> impl Iterator<Item = (isize, POINT)> + '_ { self.antworten.try_iter() }
}

fn suche(uia: &IUIAutomation, f: &Frage) -> Result<Option<POINT>> {
    let datei = f.programm.rsplit('\\').next().unwrap_or("").to_string();
    let stamm = datei.trim_end_matches(".exe").to_string();
    let namen: Vec<String> = [beschreibung(&f.programm), stamm.clone()]
        .into_iter().map(|s| s.to_lowercase()).filter(|s| s.len() > 1).collect();
    let kennung = kennung(HWND(f.hwnd as _)).to_lowercase();
    let titel = f.titel.to_lowercase();
    let mut bester: Option<(i32, RECT)> = None;
    unsafe {
        let merk = uia.CreateCacheRequest()?;
        for p in [UIA_NamePropertyId, UIA_AutomationIdPropertyId, UIA_BoundingRectanglePropertyId] {
            merk.AddProperty(p)?;
        }
        let art = |a: UIA_CONTROLTYPE_ID| uia.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(a.0));
        let was = uia.CreateOrCondition(
            &uia.CreateOrCondition(&art(UIA_ButtonControlTypeId)?, &art(UIA_ListItemControlTypeId)?)?,
            &uia.CreateOrCondition(&art(UIA_MenuItemControlTypeId)?, &art(UIA_ImageControlTypeId)?)?,
        )?;
        for h in leistenfenster(&f.streifen) {
            let Ok(e) = uia.ElementFromHandle(h) else { continue };
            crate::log!("  Leiste {}", fenster::klasse(h));
            let Ok(alle) = e.FindAllBuildCache(TreeScope_Descendants, &was, &merk) else { continue };
            for i in 0..alle.Length()?.min(400) {
                let k = alle.GetElement(i)?;
                let r = k.CachedBoundingRectangle()?;
                if breite(&r) < 8 || hoehe(&r) < 8 || !drin(&f.streifen, mitte(&r)) || breite(&r) > breite(&f.streifen) / 2 {
                    continue;
                }
                let name = k.CachedName().map(|s| String::from_utf16_lossy(&s).to_lowercase()).unwrap_or_default();
                let id = k.CachedAutomationId().map(|s| String::from_utf16_lossy(&s).to_lowercase()).unwrap_or_default();
                crate::log!("    {name} | {id} | {r:?}");
                let mut punkte = 0;
                if !kennung.is_empty() && id.ends_with(&kennung) { punkte += 100; }
                if !datei.is_empty() && id.ends_with(&datei) { punkte += 90; }
                if !titel.is_empty() && name.starts_with(&titel) { punkte += 60; }
                if namen.iter().any(|n| name.starts_with(n.as_str())) { punkte += 50; }
                else if namen.iter().any(|n| name.contains(n.as_str()) || id.contains(n.as_str())) { punkte += 30; }
                if punkte > 0 && bester.as_ref().is_none_or(|b| punkte > b.0) {
                    bester = Some((punkte, r));
                }
            }
        }
    }
    crate::log!("  gesucht {datei} {namen:?} {kennung:?} -> {bester:?}");
    Ok(bester.map(|b| mitte(&b.1)))
}

/// Die echte Taskleiste und alles andere, was sichtbar im Streifen sitzt, zum Beispiel ein Ersatz.
fn leistenfenster(streifen: &RECT) -> Vec<HWND> {
    let mut v: Vec<HWND> = fenster::alle().into_iter().filter(|&h| {
        if !fenster::sichtbar(h) || fenster::verhuellt(h) || fenster::prozess(h) == std::process::id() { return false; }
        let k = fenster::klasse(h);
        if k == "Shell_TrayWnd" || k == "Shell_SecondaryTrayWnd" { return true; }
        if k == "Progman" || k == "WorkerW" || fenster::ist_programm(h) { return false; }
        fenster::rahmen(h).is_some_and(|r| drin(&r, mitte(streifen)))
    }).collect();
    v.truncate(6);
    v
}

fn kennung(h: HWND) -> String {
    unsafe {
        let Ok(s) = SHGetPropertyStoreForWindow::<IPropertyStore>(h) else { return String::new() };
        s.GetValue(&PKEY_AppUserModel_ID).map(|v| v.to_string()).unwrap_or_default()
    }
}

/// Anzeigename des Programms aus seiner Datei, so heißt meist auch der Knopf in der Leiste.
fn beschreibung(pfad: &str) -> String {
    unsafe {
        let p = HSTRING::from(pfad);
        let n = GetFileVersionInfoSizeW(&p, None);
        if n == 0 { return String::new(); }
        let mut d = vec![0u8; n as usize];
        if GetFileVersionInfoW(&p, None, n, d.as_mut_ptr() as _).is_err() { return String::new(); }
        let (mut z, mut l) = (std::ptr::null_mut(), 0u32);
        if !VerQueryValueW(d.as_ptr() as _, w!("\\VarFileInfo\\Translation"), &mut z, &mut l).as_bool() || l < 4 {
            return String::new();
        }
        let sprache = *(z as *const [u16; 2]);
        let wo = HSTRING::from(format!("\\StringFileInfo\\{:04x}{:04x}\\FileDescription", sprache[0], sprache[1]));
        if !VerQueryValueW(d.as_ptr() as _, &wo, &mut z, &mut l).as_bool() || l < 2 { return String::new(); }
        String::from_utf16_lossy(std::slice::from_raw_parts(z as *const u16, l as usize - 1)).trim().to_string()
    }
}
