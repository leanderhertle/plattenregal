//! Direct3D: Texturen der Fenster und die durchsichtigen Flächen, auf denen sie fliegen.

use crate::fenster;
use windows::core::*;
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Direct3D::Fxc::*;
use windows::Win32::Graphics::Direct3D::*;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::DirectComposition::*;
use windows::Win32::Graphics::Dxgi::Common::*;
use windows::Win32::Graphics::Dxgi::*;
use windows::Win32::System::WinRT::Direct3D11::*;
use windows::Win32::UI::WindowsAndMessaging::*;

pub struct Grafik {
    pub geraet: ID3D11Device,
    pub ctx: ID3D11DeviceContext,
    pub winrt: IDirect3DDevice,
    dxgi: IDXGIDevice3,
    fabrik: IDXGIFactory2,
    dcomp: IDCompositionDevice,
    vs: ID3D11VertexShader,
    ps: ID3D11PixelShader,
    konstanten: ID3D11Buffer,
}

/// Bild eines Fensters auf der Grafikkarte, mit verkleinerten Stufen für saubere Verkleinerung.
#[derive(Clone)]
pub struct Bild {
    tex: ID3D11Texture2D,
    srv: ID3D11ShaderResourceView,
    pub breite: u32,
    pub hoehe: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Default, Debug)]
pub struct Konstanten {
    pub flaeche: [f32; 2],
    pub a: [f32; 2],
    pub c: [f32; 2],
    pub ziel_a: f32,
    pub ziel_c: f32,
    pub ziel_halb: f32,
    pub kurve: f32,
    pub vorn: f32,
    pub hinten: f32,
    pub deckung: f32,
    pub schatten: f32,
    pub richtung: i32,
    pub rand: f32,
}

fn uebersetze(einstieg: PCSTR, ziel: PCSTR) -> Result<ID3DBlob> {
    let quelle = include_bytes!("shader.hlsl");
    let (mut code, mut fehler) = (None, None);
    unsafe {
        let r = D3DCompile(
            quelle.as_ptr() as _, quelle.len(), None, None, None, einstieg, ziel,
            D3DCOMPILE_OPTIMIZATION_LEVEL3, 0, &mut code, Some(&mut fehler),
        );
        if let (Err(_), Some(f)) = (&r, &fehler) {
            let f: &ID3DBlob = f;
            let t = std::slice::from_raw_parts(f.GetBufferPointer() as *const u8, f.GetBufferSize());
            crate::log!("Shader: {}", String::from_utf8_lossy(t));
        }
        r?;
    }
    Ok(code.unwrap())
}

impl Grafik {
    pub fn neu() -> Result<Self> {
        unsafe {
            let mut ergebnis = Err(Error::from(E_FAIL));
            for art in [D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP] {
                let (mut g, mut c) = (None, None);
                let r = D3D11CreateDevice(
                    None, art, HMODULE::default(),
                    D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                    None, D3D11_SDK_VERSION, Some(&mut g), None, Some(&mut c),
                );
                if r.is_ok() {
                    ergebnis = Ok((g.unwrap(), c.unwrap()));
                    break;
                }
            }
            let (geraet, ctx): (ID3D11Device, ID3D11DeviceContext) = ergebnis?;
            // Die Aufnahme schreibt aus eigenen Threads auf dasselbe Gerät.
            let mt: ID3D11Multithread = ctx.cast()?;
            let _ = mt.SetMultithreadProtected(true);
            let dxgi: IDXGIDevice3 = geraet.cast()?;
            dxgi.SetMaximumFrameLatency(1)?;
            let fabrik: IDXGIFactory2 = dxgi.GetAdapter()?.GetParent()?;
            let dcomp: IDCompositionDevice = DCompositionCreateDevice(&dxgi)?;
            let winrt = CreateDirect3D11DeviceFromDXGIDevice(&dxgi)?.cast()?;

            let bytes = |b: &ID3DBlob| std::slice::from_raw_parts(b.GetBufferPointer() as *const u8, b.GetBufferSize());
            let (v, p) = (uebersetze(s!("vs"), s!("vs_4_0"))?, uebersetze(s!("ps"), s!("ps_4_0"))?);
            let (mut vs, mut ps) = (None, None);
            geraet.CreateVertexShader(bytes(&v), None, Some(&mut vs))?;
            geraet.CreatePixelShader(bytes(&p), None, Some(&mut ps))?;

            let mut konstanten = None;
            geraet.CreateBuffer(
                &D3D11_BUFFER_DESC {
                    ByteWidth: size_of::<Konstanten>() as u32,
                    Usage: D3D11_USAGE_DEFAULT,
                    BindFlags: D3D11_BIND_CONSTANT_BUFFER.0 as u32,
                    ..Default::default()
                },
                None,
                Some(&mut konstanten),
            )?;
            let mut s = None;
            geraet.CreateSamplerState(
                &D3D11_SAMPLER_DESC {
                    Filter: D3D11_FILTER_ANISOTROPIC,
                    AddressU: D3D11_TEXTURE_ADDRESS_CLAMP,
                    AddressV: D3D11_TEXTURE_ADDRESS_CLAMP,
                    AddressW: D3D11_TEXTURE_ADDRESS_CLAMP,
                    MaxAnisotropy: 4,
                    MaxLOD: f32::MAX,
                    ..Default::default()
                },
                Some(&mut s),
            )?;
            ctx.PSSetSamplers(0, Some(&[s]));
            // Das Rechteck darf in jede Richtung aufgespannt sein.
            let mut r = None;
            geraet.CreateRasterizerState(
                &D3D11_RASTERIZER_DESC { FillMode: D3D11_FILL_SOLID, CullMode: D3D11_CULL_NONE, ..Default::default() },
                Some(&mut r),
            )?;
            ctx.RSSetState(r.as_ref());
            Ok(Self {
                geraet, ctx, winrt, dxgi, fabrik, dcomp,
                vs: vs.unwrap(), ps: ps.unwrap(), konstanten: konstanten.unwrap(),
            })
        }
    }

    pub fn verloren(&self) -> bool {
        unsafe { self.geraet.GetDeviceRemovedReason().is_err() }
    }

    /// Gibt Zwischenspeicher des Treibers frei, sobald nichts mehr fliegt.
    pub fn aufraeumen(&self) {
        unsafe {
            self.ctx.OMSetRenderTargets(None, None);
            self.ctx.PSSetShaderResources(0, Some(&[None]));
            self.ctx.Flush();
            self.dxgi.Trim();
        }
    }

    fn leeres_bild(&self, breite: u32, hoehe: u32) -> Result<Bild> {
        unsafe {
            let (mut tex, mut srv) = (None, None);
            self.geraet.CreateTexture2D(
                &D3D11_TEXTURE2D_DESC {
                    Width: breite, Height: hoehe, MipLevels: 0, ArraySize: 1,
                    Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                    SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                    Usage: D3D11_USAGE_DEFAULT,
                    BindFlags: (D3D11_BIND_SHADER_RESOURCE.0 | D3D11_BIND_RENDER_TARGET.0) as u32,
                    CPUAccessFlags: 0,
                    MiscFlags: D3D11_RESOURCE_MISC_GENERATE_MIPS.0 as u32,
                },
                None,
                Some(&mut tex),
            )?;
            let tex = tex.unwrap();
            self.geraet.CreateShaderResourceView(&tex, None, Some(&mut srv))?;
            Ok(Bild { tex, srv: srv.unwrap(), breite, hoehe })
        }
    }

    /// Übernimmt ein aufgenommenes Fenster. `alt` wird wiederverwendet, wenn die Größe passt.
    pub fn uebernimm(&self, von: &ID3D11Texture2D, breite: u32, hoehe: u32, alt: Option<Bild>) -> Result<Bild> {
        let ziel = match alt {
            Some(b) if b.breite == breite && b.hoehe == hoehe => b,
            _ => self.leeres_bild(breite, hoehe)?,
        };
        unsafe {
            let kasten = D3D11_BOX { left: 0, top: 0, front: 0, right: breite, bottom: hoehe, back: 1 };
            self.ctx.CopySubresourceRegion(&ziel.tex, 0, 0, 0, 0, von, 0, Some(&kasten));
            self.ctx.GenerateMips(&ziel.srv);
        }
        Ok(ziel)
    }

    /// Halb so groß, also ein Viertel Speicher: reicht für den Anfang des Heraufliegens.
    pub fn verkleinert(&self, b: &Bild) -> Result<Bild> {
        let (w, h) = ((b.breite / 2).max(1), (b.hoehe / 2).max(1));
        let klein = self.leeres_bild(w, h)?;
        unsafe {
            self.ctx.CopySubresourceRegion(&klein.tex, 0, 0, 0, 0, &b.tex, 1, None);
            self.ctx.GenerateMips(&klein.srv);
        }
        Ok(klein)
    }
}

/// Durchsichtiges, durchklickbares Fenster über allem, auf dem ein Flug gezeichnet wird.
pub struct Buehne {
    pub hwnd: HWND,
    pub rechteck: RECT,
    kette: IDXGISwapChain1,
    _ziel: IDCompositionTarget,
    _bild: IDCompositionVisual,
}

impl Buehne {
    pub fn neu(g: &Grafik, rechteck: RECT) -> Result<Self> {
        unsafe {
            let (w, h) = (rechteck.right - rechteck.left, rechteck.bottom - rechteck.top);
            let hwnd = fenster::buehnenfenster(rechteck)?;
            let bauen = || -> Result<_> {
                let kette = g.fabrik.CreateSwapChainForComposition(
                    &g.geraet,
                    &DXGI_SWAP_CHAIN_DESC1 {
                        Width: w as u32, Height: h as u32,
                        Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                        SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                        BufferUsage: DXGI_USAGE_RENDER_TARGET_OUTPUT,
                        BufferCount: 2,
                        Scaling: DXGI_SCALING_STRETCH,
                        SwapEffect: DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL,
                        AlphaMode: DXGI_ALPHA_MODE_PREMULTIPLIED,
                        ..Default::default()
                    },
                    None,
                )?;
                let ziel = g.dcomp.CreateTargetForHwnd(hwnd, true)?;
                let bild = g.dcomp.CreateVisual()?;
                bild.SetContent(&kette)?;
                ziel.SetRoot(&bild)?;
                g.dcomp.Commit()?;
                Ok((kette, ziel, bild))
            };
            match bauen() {
                Ok((kette, ziel, bild)) => Ok(Self { hwnd, rechteck, kette, _ziel: ziel, _bild: bild }),
                Err(e) => {
                    let _ = DestroyWindow(hwnd);
                    Err(e)
                }
            }
        }
    }

    /// Zeichnet ein Bild des Flugs. `takt` wartet auf den Bildschirm.
    pub fn zeichne(&self, g: &Grafik, bild: Option<(&Bild, Konstanten)>, takt: bool) -> Result<()> {
        unsafe {
            let puffer: ID3D11Texture2D = self.kette.GetBuffer(0)?;
            let mut rtv = None;
            g.geraet.CreateRenderTargetView(&puffer, None, Some(&mut rtv))?;
            let rtv = rtv.unwrap();
            g.ctx.ClearRenderTargetView(&rtv, &[0.0; 4]);
            if let Some((b, mut k)) = bild {
                let (w, h) = (self.rechteck.right - self.rechteck.left, self.rechteck.bottom - self.rechteck.top);
                k.flaeche = [w as f32, h as f32];
                g.ctx.UpdateSubresource(&g.konstanten, 0, None, &k as *const _ as _, 0, 0);
                g.ctx.OMSetRenderTargets(Some(&[Some(rtv.clone())]), None);
                g.ctx.RSSetViewports(Some(&[D3D11_VIEWPORT {
                    Width: w as f32, Height: h as f32, MaxDepth: 1.0, ..Default::default()
                }]));
                g.ctx.IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP);
                g.ctx.VSSetShader(&g.vs, None);
                g.ctx.PSSetShader(&g.ps, None);
                g.ctx.VSSetConstantBuffers(0, Some(&[Some(g.konstanten.clone())]));
                g.ctx.PSSetConstantBuffers(0, Some(&[Some(g.konstanten.clone())]));
                g.ctx.PSSetShaderResources(0, Some(&[Some(b.srv.clone())]));
                g.ctx.Draw(4, 0);
            }
            self.kette.Present(takt as u32, DXGI_PRESENT(0)).ok()
        }
    }

    pub fn zeige(&self) {
        unsafe {
            let _ = SetWindowPos(
                self.hwnd, Some(HWND_TOPMOST), 0, 0, 0, 0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
        }
    }

    /// Legt die Bühne unsichtbar direkt hinter ein Fenster: Verschwindet es, steht sein Bild schon da.
    pub fn zeige_hinter(&self, vorne: HWND) {
        unsafe {
            let _ = SetWindowPos(
                self.hwnd, Some(vorne), 0, 0, 0, 0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
        }
    }

    pub fn verstecke(&self) {
        unsafe {
            let _ = ShowWindow(self.hwnd, SW_HIDE);
        }
    }
}

impl Drop for Buehne {
    fn drop(&mut self) {
        unsafe {
            let _ = DestroyWindow(self.hwnd);
        }
    }
}
