//! Anmeldung bei Spotify (Authorization Code mit PKCE, ohne Client Secret).
//!
//! Das Passwort sieht die App nie: Angemeldet wird im normalen Browser. Dauerhaft
//! gespeichert wird nur das Refresh-Token, und zwar in der Windows-Anmeldeinformationsverwaltung.

use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::time::{Duration, Instant};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri_plugin_opener::OpenerExt;
use url::Url;

const REDIRECT: &str = "http://127.0.0.1:8898/callback";
const TOKEN_URL: &str = "https://accounts.spotify.com/api/token";
const SERVICE: &str = "de.plattenregal.app";
const LOGIN_TIMEOUT: Duration = Duration::from_secs(240);
const SCOPES: &str = "user-read-playback-state user-modify-playback-state \
    user-read-currently-playing user-read-recently-played playlist-read-private \
    playlist-read-collaborative user-library-read user-library-modify";

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
    refresh_token: Option<String>,
}

#[derive(Serialize)]
pub struct AccessToken {
    token: String,
    expires_in: u64,
}

fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn random() -> Result<String, String> {
    let mut bytes = [0u8; 48];
    getrandom::fill(&mut bytes).map_err(text)?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

fn entry(client_id: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, client_id).map_err(text)
}

fn valid_client_id(id: &str) -> Result<(), String> {
    if id.len() == 32 && id.chars().all(|c| c.is_ascii_hexdigit()) {
        Ok(())
    } else {
        Err("Die Client-ID besteht aus 32 Zeichen (Ziffern und a bis f).".into())
    }
}

/// Holt ein Token und merkt sich das neue Refresh-Token, falls Spotify eins mitschickt.
fn request_token(client_id: &str, form: &[(&str, &str)]) -> Result<AccessToken, String> {
    let mut response = ureq::post(TOKEN_URL)
        .config()
        .timeout_global(Some(Duration::from_secs(20)))
        .http_status_as_error(false)
        .build()
        .send_form(form.iter().copied())
        .map_err(|_| "Spotify ist gerade nicht erreichbar.".to_string())?;
    match response.status().as_u16() {
        200 => {}
        400 | 401 => {
            // Nur ein abgelehntes Refresh-Token vergessen, nicht bei Netzproblemen.
            if form.contains(&("grant_type", "refresh_token")) {
                let _ = entry(client_id)?.delete_credential();
                return Err("abgemeldet".into());
            }
            return Err("Spotify hat die Anmeldung abgelehnt. Stimmt die Client-ID?".into());
        }
        code => return Err(format!("Spotify antwortet mit Fehler {code}.")),
    }
    let t: TokenResponse = response.body_mut().read_json().map_err(text)?;
    if let Some(refresh) = &t.refresh_token {
        entry(client_id)?.set_password(refresh).map_err(text)?;
    }
    Ok(AccessToken { token: t.access_token, expires_in: t.expires_in })
}

fn answer(mut stream: &TcpStream, status: &str, message: &str) {
    let body = format!(
        "<!DOCTYPE html><html lang=de><meta charset=utf-8><title>Plattenregal</title>\
         <body style='font:20px system-ui;background:#17110e;color:#eadcc6;display:grid;place-items:center;height:100vh;margin:0'>\
         <p>{message}</p>"
    );
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
}

/// Wartet auf die Rückleitung aus dem Browser und liefert den Code.
fn wait_for_code(listener: &TcpListener, state: &str) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(text)?;
    let end = Instant::now() + LOGIN_TIMEOUT;
    while Instant::now() < end {
        let Ok((stream, _)) = listener.accept() else {
            std::thread::sleep(Duration::from_millis(100));
            continue;
        };
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
        let mut line = String::new();
        if BufReader::new(&stream).read_line(&mut line).is_err() {
            continue;
        }
        let path = line.split_whitespace().nth(1).unwrap_or("");
        let Ok(url) = Url::parse(&format!("http://127.0.0.1{path}")) else { continue };
        let get = |k: &str| url.query_pairs().find(|(n, _)| n == k).map(|(_, v)| v.into_owned());
        // Fremde Aufrufe (favicon, andere Programme) beenden die Anmeldung nicht.
        if url.path() != "/callback" || get("state").as_deref() != Some(state) {
            answer(&stream, "404 Not Found", "Hier ist nichts.");
            continue;
        }
        if let Some(code) = get("code") {
            answer(&stream, "200 OK", "Verbunden. Du kannst dieses Fenster schließen und ins Zimmer zurückgehen.");
            return Ok(code);
        }
        answer(&stream, "200 OK", "Nicht verbunden. Du kannst dieses Fenster schließen.");
        return Err("Die Anmeldung wurde im Browser abgebrochen.".into());
    }
    Err("Die Anmeldung hat zu lange gedauert. Versuch es noch einmal.".into())
}

fn login(app: tauri::AppHandle, client_id: String) -> Result<AccessToken, String> {
    valid_client_id(&client_id)?;
    let verifier = random()?;
    let state = random()?;
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let listener = TcpListener::bind("127.0.0.1:8898")
        .map_err(|_| "Anschluss 8898 ist belegt. Läuft die Anmeldung schon in einem anderen Fenster?".to_string())?;
    let url = Url::parse_with_params(
        "https://accounts.spotify.com/authorize",
        [
            ("client_id", client_id.as_str()),
            ("response_type", "code"),
            ("redirect_uri", REDIRECT),
            ("state", &state),
            ("scope", SCOPES),
            ("code_challenge_method", "S256"),
            ("code_challenge", &challenge),
        ],
    )
    .map_err(text)?;
    app.opener().open_url(url.as_str(), None::<&str>).map_err(text)?;
    let code = wait_for_code(&listener, &state)?;
    request_token(
        &client_id,
        &[
            ("grant_type", "authorization_code"),
            ("code", &code),
            ("redirect_uri", REDIRECT),
            ("client_id", &client_id),
            ("code_verifier", &verifier),
        ],
    )
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(text)?
}

#[tauri::command]
pub async fn spotify_login(app: tauri::AppHandle, client_id: String) -> Result<AccessToken, String> {
    blocking(move || login(app, client_id)).await
}

/// Frisches Zugriffstoken. Der Fehler "abgemeldet" heißt: neu anmelden.
#[tauri::command]
pub async fn spotify_token(client_id: String) -> Result<AccessToken, String> {
    blocking(move || {
        let refresh = entry(&client_id)?.get_password().map_err(|_| "abgemeldet".to_string())?;
        request_token(
            &client_id,
            &[("grant_type", "refresh_token"), ("refresh_token", &refresh), ("client_id", &client_id)],
        )
    })
    .await
}

#[tauri::command]
pub async fn spotify_logout(client_id: String) -> Result<(), String> {
    blocking(move || match entry(&client_id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(text(e)),
    })
    .await
}

/// Startet die normale Spotify-App, wenn sie noch nicht läuft.
#[tauri::command]
pub fn spotify_open_app(app: tauri::AppHandle) -> Result<(), String> {
    app.opener().open_url("spotify:", None::<&str>).map_err(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    fn call(port: u16, path: &str) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(s, "GET {path} HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
        let mut out = String::new();
        let _ = s.read_to_string(&mut out);
        out
    }

    #[test]
    fn code_only_with_matching_state() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let t = std::thread::spawn(move || wait_for_code(&listener, "gut"));
        assert!(call(port, "/favicon.ico").contains("404"));
        assert!(call(port, "/callback?code=boese&state=falsch").contains("404"));
        assert!(call(port, "/callback?code=a%2Fb&state=gut").contains("200 OK"));
        assert_eq!(t.join().unwrap().unwrap(), "a/b");
    }

    #[test]
    fn denied_login_is_an_error() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let t = std::thread::spawn(move || wait_for_code(&listener, "s"));
        call(port, "/callback?error=access_denied&state=s");
        assert!(t.join().unwrap().is_err());
    }

    #[test]
    fn client_id_format() {
        assert!(valid_client_id("0123456789abcdef0123456789abcdef").is_ok());
        assert!(valid_client_id("https://example.com").is_err());
    }
}
