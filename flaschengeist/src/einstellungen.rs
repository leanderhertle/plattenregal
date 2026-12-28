//! Einstellungen in der Registrierung des Benutzers, dazu der Autostart.

use windows::core::*;
use windows::Win32::System::Registry::*;

const ORT: PCWSTR = w!("Software\\Flaschengeist");
const AUTOSTART: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const NAME: PCWSTR = w!("Flaschengeist");

#[derive(Clone, Debug)]
pub struct Einstellungen {
    pub aktiv: bool,
    pub oeffnen_schliessen: bool,
    /// 0 = schnell, 1 = wie beim Mac, 2 = gemütlich
    pub tempo: u32,
    pub ausnahmen: Vec<String>,
}

fn zahl(name: PCWSTR, sonst: u32) -> u32 {
    let (mut v, mut n) = (0u32, 4u32);
    unsafe {
        if RegGetValueW(HKEY_CURRENT_USER, ORT, name, RRF_RT_REG_DWORD, None, Some(&mut v as *mut _ as _), Some(&mut n)).is_ok() { v } else { sonst }
    }
}

fn text(ort: PCWSTR, name: PCWSTR) -> Option<String> {
    let mut b = vec![0u16; 8192];
    let mut n = (b.len() * 2) as u32;
    unsafe {
        RegGetValueW(HKEY_CURRENT_USER, ort, name, RRF_RT_REG_SZ, None, Some(b.as_mut_ptr() as _), Some(&mut n)).ok().ok()?;
    }
    Some(String::from_utf16_lossy(&b[..(n as usize / 2).saturating_sub(1)]))
}

fn schreibe_zahl(name: PCWSTR, v: u32) {
    unsafe { let _ = RegSetKeyValueW(HKEY_CURRENT_USER, ORT, name, REG_DWORD.0, Some(&v as *const _ as _), 4); }
}

fn schreibe_text(ort: PCWSTR, name: PCWSTR, v: &str) {
    let b: Vec<u16> = v.encode_utf16().chain([0]).collect();
    unsafe { let _ = RegSetKeyValueW(HKEY_CURRENT_USER, ort, name, REG_SZ.0, Some(b.as_ptr() as _), (b.len() * 2) as u32); }
}

impl Einstellungen {
    pub fn lade() -> Self {
        Self {
            aktiv: zahl(w!("Aktiv"), 1) != 0,
            oeffnen_schliessen: zahl(w!("OeffnenSchliessen"), 1) != 0,
            tempo: zahl(w!("Tempo"), 1).min(2),
            ausnahmen: text(ORT, w!("Ausnahmen")).unwrap_or_default().split('|').filter(|s| !s.is_empty()).map(str::to_string).collect(),
        }
    }
    pub fn speichere(&self) {
        schreibe_zahl(w!("Aktiv"), self.aktiv as u32);
        schreibe_zahl(w!("OeffnenSchliessen"), self.oeffnen_schliessen as u32);
        schreibe_zahl(w!("Tempo"), self.tempo);
        schreibe_text(ORT, w!("Ausnahmen"), &self.ausnahmen.join("|"));
    }
    pub fn dauer(&self) -> f32 { [0.3, 0.45, 0.7][self.tempo as usize] }
}

pub fn autostart() -> bool { text(AUTOSTART, NAME).is_some() }

pub fn setze_autostart(an: bool) {
    if an {
        if let Ok(p) = std::env::current_exe() { schreibe_text(AUTOSTART, NAME, &format!("\"{}\"", p.display())); }
    } else {
        unsafe { let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, AUTOSTART, NAME); }
    }
}
