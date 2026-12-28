//! Holt das Bild eines einzelnen Fensters über Windows.Graphics.Capture.
//!
//! Es werden nur Bilder erzeugt, solange Platz im Vorrat ist. Wer selten abholt,
//! bekommt also auch selten welche, und die Grafikkarte hat so lange Ruhe.

use crate::grafik::{Bild, Grafik};
use windows::core::*;
use windows::Security::Authorization::AppCapabilityAccess::AppCapabilityAccessStatus;
use windows::Graphics::Capture::*;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Graphics::SizeInt32;
use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Direct3D11::ID3D11Texture2D;
use windows::Win32::System::WinRT::Direct3D11::IDirect3DDxgiInterfaceAccess;
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;

/// Fragt einmal, ob ohne den gelben Rahmen aufgenommen werden darf. Windows erlaubt das ohne Rückfrage.
pub fn erlaube_rahmenlos() {
    std::thread::spawn(|| {
        let r = GraphicsCaptureAccess::RequestAccessAsync(GraphicsCaptureAccessKind::Borderless).and_then(|a| a.join());
        crate::log!("rahmenlos erlaubt: {:?}", r.map(|s| s == AppCapabilityAccessStatus::Allowed));
    });
}

pub struct Aufnahme {
    pub hwnd: HWND,
    vorrat: Direct3D11CaptureFramePool,
    sitzung: GraphicsCaptureSession,
    groesse: SizeInt32,
}

impl Aufnahme {
    pub fn neu(g: &Grafik, hwnd: HWND) -> Result<Self> {
        let was: GraphicsCaptureItem =
            unsafe { factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?.CreateForWindow(hwnd)? };
        let groesse = was.Size()?;
        let vorrat = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &g.winrt, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, groesse,
        )?;
        let sitzung = vorrat.CreateCaptureSession(&was)?;
        let _ = sitzung.SetIsCursorCaptureEnabled(false);
        if let Err(e) = sitzung.SetIsBorderRequired(false) { crate::log!("Rahmen bleibt: {e:?}"); }
        sitzung.StartCapture()?;
        Ok(Self { hwnd, vorrat, sitzung, groesse })
    }

    /// Neuestes Bild, falls seit dem letzten Mal eins angekommen ist.
    pub fn hole(&mut self, g: &Grafik, alt: &mut Option<Bild>) -> Result<bool> {
        let mut neuestes = None;
        while let Ok(f) = self.vorrat.TryGetNextFrame() {
            neuestes = Some(f);
        }
        let Some(f) = neuestes else { return Ok(false) };
        let inhalt = f.ContentSize()?;
        if inhalt.Width <= 0 || inhalt.Height <= 0 {
            return Ok(false);
        }
        if inhalt != self.groesse {
            // Das Fenster hat eine neue Größe, dieses Bild ist abgeschnitten.
            drop(f);
            self.groesse = inhalt;
            self.vorrat.Recreate(&g.winrt, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, inhalt)?;
            return Ok(false);
        }
        let zugriff: IDirect3DDxgiInterfaceAccess = f.Surface()?.cast()?;
        let tex: ID3D11Texture2D = unsafe { zugriff.GetInterface()? };
        *alt = Some(g.uebernimm(&tex, inhalt.Width as u32, inhalt.Height as u32, alt.take())?);
        let _ = f.Close();
        Ok(true)
    }
}

impl Drop for Aufnahme {
    fn drop(&mut self) {
        let _ = self.sitzung.Close();
        let _ = self.vorrat.Close();
    }
}
