//! Der Ablauf: merkt, welches Fenster auf- oder zugeht, und lässt sein Bild fliegen.

use crate::aufnahme::Aufnahme;
use crate::einstellungen::Einstellungen;
use crate::fenster;
use crate::grafik::{Bild, Buehne, Grafik, Konstanten};
use crate::log;
use crate::ziel::{self, Frage, Kante, Sucher, Ziel};
use std::collections::HashMap;
use std::time::{Duration, Instant};
use windows::core::Result;
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Dwm::DwmFlush;
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

fn ms(n: u64) -> Duration { Duration::from_millis(n) }

#[derive(Clone, Copy, Debug)]
pub enum Ereignis {
    Vorne(HWND),
    Minimiert(HWND),
    Zurueck(HWND),
    Erschienen(HWND),
    Verschwunden(HWND),
    Zerstoert(HWND),
}

struct Merker {
    programm: String,
    bild: Option<Bild>,
    bild_zeit: Instant,
    rahmen: RECT,
    massstab: f32,
    symbol: Option<POINT>,
    offen: bool,
    /// Fürs Minimieren schon geflogen. Träge Programme melden es erst, wenn der Flug längst läuft.
    geflogen: bool,
    zweifel: u8,
    /// So lange wird nachgesehen, ob das Programm unseren Ebenen-Stil versehentlich wieder gesetzt hat.
    ebene_bis: Option<Instant>,
}

struct Flug {
    hwnd: HWND,
    bild: Option<Bild>,
    rahmen: RECT,
    ziel: Ziel,
    /// 0 = Fenster an seinem Platz, 1 = ganz in der Leiste verschwunden.
    lage: f32,
    /// Fliegt gerade in die Leiste hinein, sonst heraus.
    hinein: bool,
    /// Das echte Fenster wartet unsichtbar darunter und muss am Ende wieder erscheinen.
    echt: bool,
    neu: bool,
    live: Option<Aufnahme>,
    buehne: Buehne,
    gezeigt: bool,
    zuletzt: Instant,
    beginn: Instant,
    bilder: u32,
    laengstes: Duration,
}

/// Liegt schon fertig hinter dem Fenster, während der Mauszeiger auf seinem Knopf steht.
struct Bereit {
    hwnd: HWND,
    rahmen: RECT,
    buehne: Buehne,
}

pub struct Geist {
    g: Option<Grafik>,
    pub e: Einstellungen,
    fenster: HashMap<isize, Merker>,
    fluege: Vec<Flug>,
    live: Option<Aufnahme>,
    live_seit: Instant,
    live_hat_bild: bool,
    bereit: Option<Bereit>,
    /// Leere Bühne auf Vorrat, damit ein Flug ohne Anlauf beginnt. Wird nach einer Minute Ruhe weggeräumt.
    vorrat: Option<Buehne>,
    /// Knopf gedrückt: Ab jetzt gilt das Bild von davor. Viele Programme leeren ihr Fenster,
    /// bevor sie es schließen, und das ergäbe ein weißes Aufblitzen.
    eingefroren: Option<Instant>,
    /// Die bereite Bühne liegt schon vorn, seit der Knopf gedrückt ist. Zeitpunkt des Loslassens, falls schon geschehen.
    gehoben: Option<Option<Instant>>,
    schrumpfen: Vec<(Instant, isize)>,
    vorne: HWND,
    foto_faellig: Option<Instant>,
    klick: Option<(Instant, POINT)>,
    /// Fenster, bei dem gerade die andere Einstellung gilt als bei allen übrigen, siehe `setze_animationen`.
    sonderfall: Option<HWND>,
    gemerkt: HashMap<String, POINT>,
    sucher: Sucher,
    dehnung: f32,
}

fn sanft(x: f32) -> f32 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

fn taste(k: VIRTUAL_KEY) -> bool { unsafe { GetAsyncKeyState(k.0 as i32) < 0 } }

fn maus() -> POINT {
    let mut p = POINT::default();
    unsafe { let _ = GetCursorPos(&mut p); }
    p
}

fn umfasse(a: RECT, b: RECT) -> RECT {
    RECT { left: a.left.min(b.left), top: a.top.min(b.top), right: a.right.max(b.right), bottom: a.bottom.max(b.bottom) }
}

/// Form des Fensters zu einem Zeitpunkt des Flugs: Erst biegt es sich zum Symbol,
/// dann läuft es durch den entstandenen Trichter hinein.
fn form(lage: f32, r: RECT, ziel: Ziel, flaeche: RECT, massstab: f32) -> Konstanten {
    let x = [(r.left - flaeche.left) as f32, (r.right - flaeche.left) as f32];
    let y = [(r.top - flaeche.top) as f32, (r.bottom - flaeche.top) as f32];
    let (zx, zy) = ((ziel.punkt.x - flaeche.left) as f32, (ziel.punkt.y - flaeche.top) as f32);
    let (richtung, a, c, za, zc) = match ziel.kante {
        Kante::Unten => (0, y, x, zy, zx),
        Kante::Oben => (1, [-y[1], -y[0]], x, -zy, zx),
        Kante::Rechts => (2, x, y, zx, zy),
        Kante::Links => (3, [-x[1], -x[0]], y, -zx, zy),
    };
    Konstanten {
        flaeche: [0.0; 2],
        a, c,
        ziel_a: za,
        ziel_c: zc,
        ziel_halb: 14.0 * massstab,
        kurve: sanft(lage / 0.45),
        vorn: sanft(lage / 0.55),
        hinten: sanft((lage - 0.18) / 0.82),
        deckung: 1.0 - sanft((lage - 0.93) / 0.07),
        schatten: 0.3 * (1.0 - sanft(lage / 0.5)),
        richtung,
        rand: 40.0,
    }
}

impl Geist {
    pub fn neu(e: Einstellungen) -> Self {
        let jetzt = Instant::now();
        let mut s = Self {
            g: None, e,
            fenster: HashMap::new(), fluege: vec![],
            live: None, live_seit: jetzt, live_hat_bild: false, bereit: None, vorrat: None, eingefroren: None, gehoben: None, schrumpfen: vec![],
            vorne: HWND::default(), foto_faellig: None, klick: None, sonderfall: None,
            gemerkt: HashMap::new(), sucher: Sucher::neu(),
            dehnung: std::env::var("FLASCHENGEIST_DEHNUNG").ok().and_then(|s| s.parse().ok()).unwrap_or(1.0),
        };
        if s.e.aktiv { s.starte(); }
        s
    }

    pub fn starte(&mut self) {
        match Grafik::neu() {
            Ok(g) => self.g = Some(g),
            Err(e) => { log!("Grafik geht nicht: {e:?}"); return }
        }
        for h in fenster::alle() {
            if fenster::sichtbar(h) && fenster::ist_programm(h) && !fenster::verhuellt(h) {
                self.merke(h);
                if fenster::minimiert(h) && !self.ausgenommen(h) && fenster::verstecke(h) {
                    fenster::windows_animation(h, false);
                }
            }
        }
        let v = fenster::wurzel(unsafe { GetForegroundWindow() });
        self.ereignis(Ereignis::Vorne(v));
        self.setze_animationen();
    }

    pub fn halte_an(&mut self) {
        self.fluege.clear();
        self.bereit = None;
        self.vorrat = None;
        self.gehoben = None;
        self.eingefroren = None;
        self.live = None;
        fenster::alles_zurueck();
        self.sonderfall = None;
        self.fenster.clear();
        self.g = None;
    }

    pub fn fliegt(&self) -> bool { !self.fluege.is_empty() }

    pub fn programm_vorne(&self) -> Option<String> {
        self.fenster.get(&(self.vorne.0 as isize)).map(|m| m.programm.clone()).filter(|p| !p.is_empty())
    }

    fn merke(&mut self, h: HWND) -> &mut Merker {
        let offen = fenster::sichtbar(h);
        self.fenster.entry(h.0 as isize).or_insert_with(|| Merker {
            programm: fenster::programm(h),
            bild: None, bild_zeit: Instant::now(),
            rahmen: fenster::rahmen(h).unwrap_or_default(),
            massstab: fenster::massstab(h),
            symbol: None, offen, geflogen: false, zweifel: 0, ebene_bis: None,
        })
    }

    /// Wo unsere Animation kommt, muss die von Windows schweigen, und zwar schon vorher.
    /// Fliegt alles, ist sie überall aus und nur auf der Titelleiste an, damit Maximieren weich bleibt.
    /// Fliegt nur das Minimieren, ist sie überall an und nur auf dem Minimieren-Knopf und an der Leiste aus.
    pub fn setze_animationen(&self) {
        for (&k, m) in &self.fenster {
            let h = HWND(k as _);
            if fenster::minimiert(h) || self.fluege.iter().any(|f| f.hwnd == h) { continue; }
            let sonder = self.sonderfall == Some(h);
            let an = self.e.ausnahmen.contains(&m.programm) || sonder == self.e.oeffnen_schliessen;
            fenster::windows_animation(h, an);
        }
    }

    fn ausgenommen(&self, h: HWND) -> bool {
        self.fenster.get(&(h.0 as isize)).is_some_and(|m| self.e.ausnahmen.contains(&m.programm))
    }

    pub fn ereignis(&mut self, e: Ereignis) {
        if !self.e.aktiv || self.g.is_none() { return; }
        match e {
            Ereignis::Vorne(h) => self.nach_vorne(h),
            Ereignis::Minimiert(h) => self.hinein(h, true),
            Ereignis::Zurueck(h) => {
                if let Some(m) = self.fenster.get_mut(&(h.0 as isize)) { m.geflogen = false; }
                self.heraus(h, false)
            }
            Ereignis::Erschienen(h) => {
                let k = h.0 as isize;
                if self.fenster.get(&k).is_some_and(|m| m.offen) { return; }
                if fenster::minimiert(h) || fenster::verhuellt(h) || !fenster::ist_programm(h) { return; }
                self.merke(h).offen = true;
                // Ein minimiertes und dann verstecktes Fenster ist noch durchsichtig und muss in jedem Fall zurück.
                if self.e.oeffnen_schliessen || fenster::versteckt(h) { self.heraus(h, true); }
            }
            Ereignis::Verschwunden(h) | Ereignis::Zerstoert(h) => {
                let k = h.0 as isize;
                let weg = matches!(e, Ereignis::Zerstoert(_));
                let war_offen = self.fenster.get_mut(&k).is_some_and(|m| std::mem::take(&mut m.offen));
                if war_offen {
                    // Beim Minimieren in den Infobereich ist der Flug schon unterwegs.
                    let schon = self.fluege.iter().any(|f| f.hwnd == h && f.hinein);
                    let war_minimiert = !weg && fenster::minimiert(h);
                    if !schon && !war_minimiert && self.e.oeffnen_schliessen { self.hinein(h, false); }
                    if !self.e.oeffnen_schliessen { self.fluege.retain(|f| f.hwnd != h || f.hinein); }
                }
                if self.live.as_ref().is_some_and(|l| l.hwnd == h) { self.live = None; }
                if self.bereit.as_ref().is_some_and(|b| b.hwnd == h) { self.bereit = None; }
                if weg {
                    self.fenster.remove(&k);
                    if self.sonderfall == Some(h) { self.sonderfall = None; }
                }
            }
        }
    }

    fn nach_vorne(&mut self, h: HWND) {
        if !fenster::ist_programm(h) || fenster::verhuellt(h) { return; }
        if self.vorne != h {
            // Das Bild des bisherigen Fensters bleibt klein im Speicher. Aber erst gleich: Beim Schließen
            // kommt das nächste Fenster oft nach vorn, bevor das alte ganz weg ist.
            self.schrumpfen.push((Instant::now() + ms(1500), self.vorne.0 as isize));
            // Zum Beispiel die Frage, ob gespeichert werden soll. Die darf nicht verdeckt sein.
            if self.gehoben.is_some() && fenster::lebt(self.vorne) && fenster::prozess(self.vorne) == fenster::prozess(h) {
                self.bereit = None;
                self.gehoben = None;
            }
        }
        self.vorne = h;
        self.merke(h);
        self.setze_animationen();
        self.foto_faellig = Some(Instant::now() + ms(350));
        self.suche_symbol(h);
        self.begrenze();
    }

    fn schrumpfe(&mut self, k: isize) {
        let Some(g) = &self.g else { return };
        if let Some(m) = self.fenster.get_mut(&k) {
            if let Some(b) = &m.bild {
                if b.breite as i32 > fenster::breite(&m.rahmen) / 2 + 2 {
                    m.bild = g.verkleinert(b).ok();
                }
            }
        }
    }

    /// Höchstens zwölf Fensterbilder behalten, die ältesten gehen zuerst.
    fn begrenze(&mut self) {
        loop {
            let mit: Vec<_> = self.fenster.iter().filter(|m| m.1.bild.is_some()).map(|m| (m.1.bild_zeit, *m.0)).collect();
            if mit.len() <= 12 { break; }
            let k = mit.iter().min().unwrap().1;
            self.fenster.get_mut(&k).unwrap().bild = None;
        }
    }

    fn suche_symbol(&self, h: HWND) {
        if let Some(m) = self.fenster.get(&(h.0 as isize)) {
            let (_, streifen) = ziel::streifen(&fenster::bildschirm(&m.rahmen), m.massstab);
            self.sucher.frage(Frage { hwnd: h.0 as isize, programm: m.programm.clone(), titel: fenster::titel(h), streifen });
        }
    }

    fn ziel_fuer(&mut self, h: HWND, klick_gilt: Duration, lernen: bool) -> Ziel {
        let m = &self.fenster[&(h.0 as isize)];
        let (kante, streifen) = ziel::streifen(&fenster::bildschirm(&m.rahmen), m.massstab);
        let klick = self.klick.filter(|k| k.0.elapsed() < klick_gilt && ziel::drin(&streifen, k.1)).map(|k| k.1);
        if let (Some(p), true) = (klick, lernen) {
            self.gemerkt.insert(m.programm.clone(), p);
        }
        let gemerkt = self.gemerkt.get(&m.programm).copied().filter(|p| ziel::drin(&streifen, *p));
        let symbol = m.symbol.filter(|p| ziel::drin(&streifen, *p));
        let mitte = ziel::mitte(&streifen);
        let p = klick.or(symbol).or(gemerkt).unwrap_or(mitte);
        log!("  Ziel {p:?} klick={klick:?} symbol={symbol:?} gemerkt={gemerkt:?}");
        // Quer zur Leiste immer in ihre Mitte.
        let punkt = match kante {
            Kante::Unten | Kante::Oben => POINT { x: p.x, y: mitte.y },
            _ => POINT { x: mitte.x, y: p.y },
        };
        Ziel { punkt, kante }
    }

    fn hinein(&mut self, h: HWND, minimieren: bool) {
        let start = Instant::now();
        let k = h.0 as isize;
        if !self.fenster.contains_key(&k) || self.ausgenommen(h) { return; }
        if minimieren && std::mem::replace(&mut self.fenster.get_mut(&k).unwrap().geflogen, true) { return; }
        // Mitten im Herauskommen umgedreht: einfach zurückfliegen.
        if let Some(i) = self.fluege.iter().position(|f| f.hwnd == h) {
            let f = &mut self.fluege[i];
            f.hinein = true;
            f.live = None;
            f.echt = minimieren;
            if f.gezeigt { return; }
            self.fluege.remove(i);
        }
        if minimieren {
            // Durchsichtig wird das Fenster erst nach der Landung, denn dabei muss das Programm mitmachen,
            // und das ist beim Minimieren oft noch beschäftigt. Der Flug würde so lange stehen bleiben.
            if !fenster::windows_animation(h, false) { return; }
        }
        // Allerneuestes Bild, falls gerade aufgenommen wird.
        let g = self.g.as_ref().unwrap();
        let m = self.fenster.get_mut(&k).unwrap();
        if let Some(mut l) = self.live.take_if(|l| l.hwnd == h) {
            if minimieren && self.eingefroren.is_none() { let _ = l.hole(g, &mut m.bild); }
        }
        self.eingefroren = None;
        self.gehoben = None;
        let rahmen = m.rahmen;
        let klein = fenster::breite(&rahmen) < 120 || fenster::hoehe(&rahmen) < 60;
        let Some(bild) = m.bild.clone().filter(|_| !klein && self.fluege.len() < 4) else {
            log!("kein Flug von {}", m.programm);
            if minimieren { fenster::verstecke(h); }
            return;
        };
        let ziel = self.ziel_fuer(h, ms(1200), minimieren);
        let bereit = self.bereit.take().filter(|b| b.hwnd == h && b.rahmen == rahmen).map(|b| b.buehne);
        let vorbereitet = bereit.is_some();
        self.fliege(h, Some(bild), rahmen, ziel, 0.0, true, minimieren, false, None, bereit);
        log!("hinein {} nach {:?} vorbereitet={vorbereitet}", self.fenster[&k].programm, start.elapsed());
    }

    fn heraus(&mut self, h: HWND, neu: bool) {
        let k = h.0 as isize;
        if let Some(f) = self.fluege.iter_mut().find(|f| f.hwnd == h) {
            f.hinein = false;
            f.echt = true;
            fenster::verstecke(h);
            if f.live.is_none() { f.live = Aufnahme::neu(self.g.as_ref().unwrap(), h).ok(); }
            return;
        }
        if !self.fenster.contains_key(&k) {
            if !fenster::ist_programm(h) { fenster::zeige(h); fenster::ebene_weg(h); return; }
            self.merke(h);
        }
        let Some(rahmen) = fenster::rahmen(h) else { fenster::zeige(h); fenster::ebene_weg(h); return };
        if self.ausgenommen(h) || fenster::vollbild(h, &rahmen) || self.fluege.len() >= 4
            || fenster::breite(&rahmen) < 160 || fenster::hoehe(&rahmen) < 100
            || !fenster::verstecke(h)
        {
            fenster::zeige(h);
            fenster::ebene_weg(h);
            fenster::windows_animation(h, true);
            return;
        }
        fenster::windows_animation(h, false);
        let massstab = fenster::massstab(h);
        let m = self.fenster.get_mut(&k).unwrap();
        m.rahmen = rahmen;
        m.massstab = massstab;
        m.offen = true;
        m.geflogen = false;
        let bild = if neu { None } else { m.bild.clone() };
        let ziel = self.ziel_fuer(h, if neu { ms(6000) } else { ms(1200) }, !neu);
        let live = Aufnahme::neu(self.g.as_ref().unwrap(), h);
        if let Err(e) = &live { log!("Aufnahme geht nicht: {e:?}"); }
        // Das allerletzte Stück ist kaum zu sehen und würde sich nur wie Warten anfühlen.
        self.fliege(h, bild, rahmen, ziel, 0.88, false, true, neu, live.ok(), None);
        log!("heraus {} neu={neu}", self.fenster[&k].programm);
    }

    #[allow(clippy::too_many_arguments)]
    fn fliege(&mut self, hwnd: HWND, bild: Option<Bild>, rahmen: RECT, ziel: Ziel, lage: f32, hinein: bool,
              echt: bool, neu: bool, live: Option<Aufnahme>, bereit: Option<Buehne>) {
        let g = self.g.as_ref().unwrap();
        let flaeche = umfasse(fenster::bildschirm(&rahmen).ganz, rahmen);
        let bereit = bereit.or_else(|| self.vorrat.take_if(|b| b.rechteck == flaeche));
        let buehne = match bereit.map(Ok).unwrap_or_else(|| Buehne::neu(g, flaeche)) {
            Ok(b) => b,
            Err(e) => {
                log!("Buehne geht nicht: {e:?}");
                if !hinein { fenster::zeige(hwnd); fenster::ebene_weg(hwnd); }
                return;
            }
        };
        let jetzt = Instant::now();
        let mut f = Flug {
            hwnd, bild, rahmen, ziel, lage, hinein, echt, neu, live, buehne,
            gezeigt: false, zuletzt: jetzt, beginn: jetzt, bilder: 0, laengstes: Duration::ZERO,
        };
        if hinein {
            // Sofort das unveränderte Bild hinstellen, damit keine Lücke entsteht.
            let m = self.fenster.get(&(hwnd.0 as isize)).map_or(1.0, |m| m.massstab);
            if let Some(b) = &f.bild {
                let _ = f.buehne.zeichne(g, Some((b, form(0.0, f.rahmen, f.ziel, f.buehne.rechteck, m))), false);
            }
            f.buehne.zeige();
            f.gezeigt = true;
        }
        self.fluege.push(f);
    }

    /// Ein Bild für jeden laufenden Flug. Wartet dabei auf den Takt des Bildschirms.
    pub fn schritt(&mut self) {
        let Some(g) = &self.g else { self.fluege.clear(); return };
        let dauer = self.e.dauer() * self.dehnung;
        let mut fertig = vec![];
        let mut getaktet = false;
        let mut kaputt = false;
        for (i, f) in self.fluege.iter_mut().enumerate() {
            let m = self.fenster.get(&(f.hwnd.0 as isize)).map_or(1.0, |m| m.massstab);
            if let Some(l) = &mut f.live {
                // Das kleine gemerkte Bild wird durch das echte ersetzt, sobald es da ist.
                let mut b = None;
                match l.hole(g, &mut b) {
                    Ok(true) => f.bild = b,
                    Ok(false) => {}
                    Err(e) => { log!("Aufnahme: {e:?}"); f.live = None }
                }
            }
            if !f.hinein {
                if let Some(r) = fenster::rahmen(f.hwnd) {
                    f.rahmen = r;
                }
                let warten = f.bild.is_none() || (f.neu && f.beginn.elapsed() < ms(60));
                if !f.gezeigt && warten {
                    f.zuletzt = Instant::now();
                    if f.beginn.elapsed() > ms(700) || (f.live.is_none() && f.bild.is_none()) {
                        log!("kein Bild gekommen, zeige das Fenster ohne Flug");
                        fertig.push(i);
                    }
                    continue;
                }
            }
            let dt = f.zuletzt.elapsed().min(ms(100));
            f.zuletzt = Instant::now();
            if f.bilder > 0 { f.laengstes = f.laengstes.max(dt); }
            let weg = if f.bilder == 0 && !f.hinein { 0.0 } else { dt.as_secs_f32() / dauer };
            // Beim Zumachen zügig loslegen, sonst wirkt der sanfte Anfang wie ein Haken.
            let weg = if f.hinein { weg * (1.0 + 1.5 * (1.0 - f.lage / 0.3).max(0.0)) } else { weg };
            f.bilder += 1;
            f.lage = (f.lage + if f.hinein { weg } else { -weg }).clamp(0.0, 1.0);
            let k = form(f.lage, f.rahmen, f.ziel, f.buehne.rechteck, m);
            let r = f.buehne.zeichne(g, f.bild.as_ref().map(|b| (b, k)), !getaktet);
            getaktet = true;
            if let Err(e) = r { log!("Zeichnen: {e:?}"); kaputt = true; fertig.push(i); continue; }
            if !f.gezeigt { f.buehne.zeige(); f.gezeigt = true; }
            if f.lage == if f.hinein { 1.0 } else { 0.0 } { fertig.push(i); }
        }
        if !getaktet && !self.fluege.is_empty() {
            unsafe { let _ = DwmFlush(); }
        }
        for i in fertig.into_iter().rev() {
            let f = self.fluege.remove(i);
            self.lande(f);
        }
        if kaputt && self.g.as_ref().is_some_and(|g| g.verloren()) {
            // Treiber neu gestartet: alles frisch aufbauen.
            log!("Grafikkarte neu gestartet");
            self.halte_an();
            self.starte();
        } else if self.fluege.is_empty() {
            if let Some(g) = &self.g { g.aufraeumen(); }
        }
    }

    /// Leert eine benutzte Bühne und legt sie für den nächsten Flug zurück.
    fn lege_zurueck(&mut self, b: Buehne) {
        let Some(g) = &self.g else { return };
        b.verstecke();
        if self.vorrat.is_none() && b.zeichne(g, None, false).is_ok() { self.vorrat = Some(b); }
    }

    fn lande(&mut self, f: Flug) {
        let k = f.hwnd.0 as isize;
        log!("fertig hinein={} bilder={} in {:?} laengstes={:?}", f.hinein, f.bilder, f.beginn.elapsed(), f.laengstes);
        if let (Some(m), Some(b)) = (self.fenster.get_mut(&k), &f.bild) {
            m.bild = Some(b.clone());
            m.bild_zeit = Instant::now();
        }
        if f.hinein {
            self.lege_zurueck(f.buehne);
            self.schrumpfe(k);
            // Jetzt in Ruhe durchsichtig machen, damit es beim Zurückholen nicht vorblitzt.
            if f.echt && fenster::minimiert(f.hwnd) { fenster::verstecke(f.hwnd); }
            return;
        }
        if f.echt && fenster::lebt(f.hwnd) {
            // Erst das echte Fenster darunter zeigen, dann das Bild wegnehmen.
            fenster::zeige(f.hwnd);
            unsafe { let _ = DwmFlush(); let _ = DwmFlush(); }
            self.lege_zurueck(f.buehne);
            fenster::ebene_weg(f.hwnd);
            if let Some(m) = self.fenster.get_mut(&k) { m.ebene_bis = Some(Instant::now() + ms(5000)); }
            self.setze_animationen();
        }
        self.suche_symbol(f.hwnd);
    }

    /// Kurzer Blick auf Maus und Vordergrund. Gibt zurück, wann der nächste nötig ist.
    pub fn blick(&mut self) -> u32 {
        if !self.e.aktiv { return 1000; }
        if self.g.is_none() { self.starte(); return 1000; }
        for (h, p) in self.sucher.antworten() {
            if let Some(m) = self.fenster.get_mut(&h) { m.symbol = Some(p); }
        }
        self.pruefe_versteckte();
        // Nicht auf die Meldung warten: Die kommt erst, wenn das Programm mit dem Minimieren fertig ist.
        for h in [Some(self.vorne), self.bereit.as_ref().map(|b| b.hwnd)].into_iter().flatten() {
            if self.fenster.get(&(h.0 as isize)).is_some_and(|m| m.offen && !m.geflogen) && fenster::minimiert(h) {
                self.hinein(h, true);
            }
        }
        let faellig: Vec<_> = self.schrumpfen.extract_if(.., |s| s.0 <= Instant::now()).collect();
        for (_, k) in faellig {
            if k != self.vorne.0 as isize && !self.fluege.iter().any(|f| f.hwnd.0 as isize == k) { self.schrumpfe(k); }
        }

        let ruhe = unsafe {
            let mut l = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
            let _ = GetLastInputInfo(&mut l);
            GetTickCount().wrapping_sub(l.dwTime)
        };
        let p = maus();
        let unter = fenster::wurzel(unsafe { WindowFromPoint(p) });
        let vorne = self.vorne;
        let mut knopf = None; // Fenster, dessen Knopf gleich gedrückt werden könnte
        let mut wach = None; // Fenster, von dem ein frisches Bild gebraucht wird
        let mut titel = None; // Fenster, dessen Titelleiste unter der Maus liegt

        if self.fenster.get(&(unter.0 as isize)).is_some_and(|m| m.offen) {
            if let Some(r) = fenster::rahmen(unter) {
                let s = fenster::massstab(unter);
                let (x, y) = ((r.right - p.x) as f32 / s, (p.y - r.top) as f32 / s);
                if (0.0..48.0).contains(&y) { titel = Some(unter); }
                if (0.0..48.0).contains(&y) && (0.0..190.0).contains(&x) {
                    wach = Some(unter);
                    if y < 40.0 && ((0.0..46.0).contains(&x) && self.e.oeffnen_schliessen || (92.0..140.0).contains(&x)) { knopf = Some(unter); }
                }
            }
        } else if let Some(m) = self.fenster.get(&(vorne.0 as isize)) {
            let (_, streifen) = ziel::streifen(&fenster::bildschirm(&RECT { left: p.x, top: p.y, right: p.x + 1, bottom: p.y + 1 }), m.massstab);
            if ziel::drin(&streifen, p) {
                if taste(VK_LBUTTON) { self.klick = Some((Instant::now(), p)); }
                wach = Some(vorne);
            }
        }
        let alt = taste(VK_MENU);
        let win = taste(VK_LWIN) || taste(VK_RWIN);
        if alt || win { wach = Some(vorne); }
        let wach = wach.filter(|&h| ruhe < 5000 && self.brauchbar(h));
        let knopf = knopf.filter(|_| wach.is_some());

        let sonderfall = if self.e.oeffnen_schliessen { titel.filter(|_| knopf.is_none()) } else { knopf.or(wach.filter(|_| titel.is_none())) };
        if self.sonderfall != sonderfall {
            self.sonderfall = sonderfall;
            self.setze_animationen();
        }

        if let Some(m) = self.fenster.get_mut(&(vorne.0 as isize)) {
            if !fenster::minimiert(vorne) && fenster::sichtbar(vorne) {
                if let Some(r) = fenster::rahmen(vorne) { m.rahmen = r; }
            }
            if self.foto_faellig.is_none() && ruhe < 2000 && m.bild_zeit.elapsed() > ms(15000) {
                self.foto_faellig = Some(Instant::now());
            }
        }
        let gedrueckt = taste(VK_LBUTTON);
        if wach.is_some() && (gedrueckt && titel.is_none_or(|_| knopf.is_some()) || alt && taste(VK_F4)) {
            self.eingefroren = Some(Instant::now());
        }
        if self.eingefroren.is_some_and(|t| t.elapsed() > ms(1500)) { self.eingefroren = None; }
        // Mit dem Drücken kommt die Bühne mit dem gleichen Bild nach vorn. Wenn das Fenster dann verschwindet,
        // ist sie schon da, auch wenn sich sofort ein anderes Fenster davor drängt.
        match (self.gehoben, knopf) {
            (None, Some(h)) if gedrueckt && self.bereit.as_ref().is_some_and(|b| b.hwnd == h) => {
                self.bereit.as_ref().unwrap().buehne.zeige();
                self.gehoben = Some(None);
            }
            (Some(None), Some(_)) if !gedrueckt => self.gehoben = Some(Some(Instant::now())),
            (Some(Some(t)), _) if t.elapsed() < ms(250) => {}
            (Some(None), Some(_)) | (None, _) => {}
            // Daneben losgelassen, oder das Programm lässt sich Zeit.
            _ => { self.gehoben = None; self.bereit = None; }
        }

        let foto = self.foto_faellig.is_some_and(|t| t <= Instant::now()) && wach.is_none() && self.brauchbar(vorne);
        if self.foto_faellig.is_some() && !self.brauchbar(vorne) { self.foto_faellig = None; }
        let will = wach.or(foto.then_some(vorne)).filter(|_| self.fluege.is_empty());
        if self.eingefroren.is_some() {}
        else if let Err(e) = self.fotografiere(will, wach.is_none()) { log!("Foto: {e:?}"); self.live = None; self.foto_faellig = None; }
        if ruhe > 60_000 { self.vorrat = None; }
        else if ruhe < 5000 && self.vorrat.is_none() && self.bereit.is_none() && self.fluege.is_empty() {
            if let Some(m) = self.fenster.get(&(vorne.0 as isize)) {
                let flaeche = umfasse(fenster::bildschirm(&m.rahmen).ganz, m.rahmen);
                self.vorrat = Buehne::neu(self.g.as_ref().unwrap(), flaeche).ok();
            }
        }
        // Auch Alt+F4 und der Klick in die Leiste treffen das vordere Fenster gleich.
        let hinter = knopf.or(wach.filter(|_| titel.is_none() && !win));
        if self.gehoben.is_some() {}
        else if let Err(e) = self.halte_bereit(hinter) { log!("Bereit: {e:?}"); self.bereit = None; }

        if knopf.is_some() { 15 } else if self.live.is_some() { 30 } else if ruhe < 1500 { 60 } else if ruhe < 10000 { 200 } else { 500 }
    }

    fn brauchbar(&self, h: HWND) -> bool {
        self.fenster.get(&(h.0 as isize)).is_some_and(|m| {
            m.offen && fenster::sichtbar(h) && !fenster::minimiert(h) && !fenster::versteckt(h)
                && !fenster::vollbild(h, &m.rahmen) && !self.e.ausnahmen.contains(&m.programm)
        })
    }

    fn fotografiere(&mut self, will: Option<HWND>, einmal: bool) -> Result<()> {
        let Some(h) = will else { self.live = None; return Ok(()) };
        let g = self.g.as_ref().unwrap();
        if self.live.as_ref().is_none_or(|l| l.hwnd != h) {
            self.live = None;
            self.live = Some(Aufnahme::neu(g, h)?);
            self.live_seit = Instant::now();
            self.live_hat_bild = false;
        }
        let Some(m) = self.fenster.get_mut(&(h.0 as isize)) else { self.live = None; return Ok(()) };
        if let Some(r) = fenster::rahmen(h) { m.rahmen = r; }
        if self.live.as_mut().unwrap().hole(g, &mut m.bild)? {
            m.bild_zeit = Instant::now();
            self.live_hat_bild = true;
        }
        if einmal && (self.live_hat_bild || self.live_seit.elapsed() > ms(1000)) {
            m.bild_zeit = Instant::now();
            self.live = None;
            self.foto_faellig = None;
        }
        Ok(())
    }

    fn halte_bereit(&mut self, knopf: Option<HWND>) -> Result<()> {
        let Some(h) = knopf.filter(|_| self.fluege.is_empty()) else { self.bereit = None; return Ok(()) };
        // Beim Ziehen an der Titelleiste darf dahinter nichts stehen bleiben.
        let g = self.g.as_ref().unwrap();
        let Some(m) = self.fenster.get(&(h.0 as isize)) else { return Ok(()) };
        let Some(bild) = m.bild.as_ref().filter(|b| b.breite as i32 == fenster::breite(&m.rahmen)) else { return Ok(()) };
        if self.bereit.as_ref().is_some_and(|b| b.hwnd != h || b.rahmen != m.rahmen) { self.bereit = None; }
        let frisch = self.bereit.is_none();
        if frisch {
            let flaeche = umfasse(fenster::bildschirm(&m.rahmen).ganz, m.rahmen);
            let buehne = match self.vorrat.take_if(|b| b.rechteck == flaeche) {
                Some(b) => b,
                None => Buehne::neu(g, flaeche)?,
            };
            self.bereit = Some(Bereit { hwnd: h, rahmen: m.rahmen, buehne });
        } else if self.eingefroren.is_some() || m.bild_zeit.elapsed() > ms(50) {
            return Ok(());
        }
        let b = self.bereit.as_ref().unwrap();
        let ziel = Ziel { punkt: ziel::mitte(&m.rahmen), kante: Kante::Unten };
        let mut k = form(0.0, m.rahmen, ziel, b.buehne.rechteck, m.massstab);
        k.schatten = 0.0;
        b.buehne.zeichne(g, Some((bild, k)), false)?;
        if frisch { b.buehne.zeige_hinter(h); }
        Ok(())
    }

    /// Sicherheitsnetz: Kein Fenster darf durchsichtig bleiben, wenn es nicht minimiert ist und nicht fliegt.
    fn pruefe_versteckte(&mut self) {
        for (&k, m) in self.fenster.iter_mut() {
            let h = HWND(k as _);
            let falsch = fenster::versteckt(h) && !fenster::minimiert(h) && fenster::sichtbar(h)
                && !self.fluege.iter().any(|f| f.hwnd == h);
            if m.ebene_bis.is_some() && !fenster::versteckt(h) {
                if fenster::loese_fremde_ebene(h) { log!("Ebene kam zurück bei {}", m.programm); }
                if m.ebene_bis.is_some_and(|t| t < Instant::now()) { m.ebene_bis = None; }
            }
            m.zweifel = if falsch { m.zweifel + 1 } else { 0 };
            if m.zweifel >= 3 {
                log!("Netz: zeige {}", m.programm);
                fenster::zeige(h);
                fenster::ebene_weg(h);
                fenster::windows_animation(h, true);
                m.zweifel = 0;
            }
        }
    }
}
