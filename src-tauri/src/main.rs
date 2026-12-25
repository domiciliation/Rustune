#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
mod discord;
mod local;
mod session;
mod tray;
mod update;

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand::{distributions::Alphanumeric, Rng};
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{atomic::{AtomicBool, AtomicU64, Ordering}, Mutex as StdMutex},
    time::{Duration, Instant},
};
use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL};
use windows::core::Interface;
use tauri::{AppHandle, Manager, State, Url, WebviewUrl, WebviewWindowBuilder};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    sync::{Mutex, Semaphore},
};

const REDIRECT: &str = "http://127.0.0.1:8888/callback";
const SCOPES: &str = "streaming user-read-email user-read-private user-library-read \
user-library-modify playlist-read-private playlist-read-collaborative user-follow-read \
user-follow-modify user-read-recently-played user-read-playback-state user-modify-playback-state user-read-currently-playing user-top-read \
playlist-modify-private playlist-modify-public";
const KEYRING_SERVICE: &str = "rustify";
const SETUP: &str = "setup";
const WEB_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required --disable-background-timer-throttling";
static RESTING: AtomicBool = AtomicBool::new(false);
const MAX_CACHE_ENTRIES: usize = 400;

struct Tokens {
    access: String,
    refresh: String,
    expires: Instant,
}

struct AppState {
    http: reqwest::Client,
    tokens: Mutex<Option<Tokens>>,
    cache: StdMutex<HashMap<String, (Instant, Value)>>,
    changed: AtomicU64,
    blocked: StdMutex<HashMap<String, u64>>,
    gate: Semaphore,
    dir: PathBuf,
}

#[derive(Deserialize)]
struct TokenResp {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: u64,
}

fn client_id(state: &AppState) -> Result<String, String> {
    std::fs::read_to_string(state.dir.join("client_id.txt"))
        .map(|s| s.trim().to_string())
        .ok()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "no_client_id".to_string())
}

async fn token_request(state: &AppState, form: Vec<(&str, String)>) -> Result<TokenResp, String> {
    let resp = state
        .http
        .post("https://accounts.spotify.com/api/token")
        .form(&form)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        let t = resp.text().await.unwrap_or_default();
        return Err(format!("auth_failed: {t}"));
    }
    resp.json::<TokenResp>().await.map_err(|e| e.to_string())
}

async fn store_tokens(state: &AppState, r: TokenResp, old_refresh: Option<String>) {
    let refresh = r.refresh_token.or(old_refresh).unwrap_or_default();
    if let Ok(e) = keyring::Entry::new(KEYRING_SERVICE, "refresh_token") {
        let _ = e.set_password(&refresh);
    }
    *state.tokens.lock().await = Some(Tokens {
        access: r.access_token,
        refresh,
        expires: Instant::now() + Duration::from_secs(r.expires_in.saturating_sub(60)),
    });
}

async fn fresh_token(state: &AppState) -> Result<String, String> {
    let (access, valid, refresh) = {
        let g = state.tokens.lock().await;
        match &*g {
            Some(t) => (t.access.clone(), t.expires > Instant::now(), t.refresh.clone()),
            None => return Err("not_logged_in".into()),
        }
    };
    if valid {
        return Ok(access);
    }
    let cid = client_id(state)?;
    let r = token_request(
        state,
        vec![
            ("grant_type", "refresh_token".into()),
            ("refresh_token", refresh.clone()),
            ("client_id", cid),
        ],
    )
    .await?;
    let a = r.access_token.clone();
    store_tokens(state, r, Some(refresh)).await;
    Ok(a)
}

fn bucket(method: &reqwest::Method, path: &str) -> String {
    let p = path.split('?').next().unwrap_or("");
    let segs: Vec<&str> = p
        .split('/')
        .map(|s| if s.len() == 22 && s.bytes().all(|b| b.is_ascii_alphanumeric()) { "id" } else { s })
        .collect();
    format!("{method} {}", segs.join("/"))
}

async fn request(
    state: &AppState,
    method: reqwest::Method,
    path: &str,
    body: Option<Value>,
) -> Result<Value, String> {
    let family = bucket(&method, path);
    let _slot = state.gate.acquire().await.map_err(|e| e.to_string())?;
    if let Some(until) = state.blocked.lock().unwrap().get(&family) {
        let left = until.saturating_sub(unix());
        if left > 0 {
            return Err(format!("429: {left}"));
        }
    }
    for attempt in 0..2 {
        let tok = fresh_token(state).await?;
        let mut rb = state
            .http
            .request(method.clone(), format!("https://api.spotify.com/v1{path}"))
            .bearer_auth(tok);
        if let Some(b) = &body {
            rb = rb.json(b);
        }
        let resp = rb.send().await.map_err(|e| e.to_string())?;
        let status = resp.status();
        let after = resp
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u64>().ok());
        let text = resp.text().await.map_err(|e| e.to_string())?;
        if status.as_u16() == 429 {
            let quota = text.contains("QUOTA_EXCEEDED");
            let wait = after.unwrap_or(if quota { 60 } else { 1 }).max(1);
            if !quota && wait <= 5 && attempt == 0 {
                tokio::time::sleep(Duration::from_secs(wait)).await;
                continue;
            }
            let mut b = state.blocked.lock().unwrap();
            b.retain(|_, t| *t > unix());
            b.insert(family, unix() + wait.min(86_400));
            if let Ok(j) = serde_json::to_vec(&*b) {
                let _ = std::fs::write(state.dir.join("blocked.json"), j);
            }
            return Err(format!("429: {wait}"));
        }
        if !status.is_success() {
            return Err(format!("{}: {}", status.as_u16(), text));
        }
        return Ok(if text.is_empty() {
            Value::Null
        } else {
            serde_json::from_str(&text).unwrap_or(Value::Null)
        });
    }
    Err("rate_limited".into())
}

fn unix() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs())
}
fn disk_file(state: &AppState, key: &str) -> PathBuf {
    state.dir.join("cache").join(URL_SAFE_NO_PAD.encode(Sha256::digest(key.as_bytes())))
}
fn disk_read(state: &AppState, key: &str) -> Option<(u64, Value)> {
    serde_json::from_slice(&std::fs::read(disk_file(state, key)).ok()?).ok()
}
fn clear_disk(state: &AppState) {
    if let Ok(dir) = std::fs::read_dir(state.dir.join("cache")) {
        for f in dir.flatten() {
            let _ = std::fs::remove_file(f.path());
        }
    }
}
fn is_mine(key: &str) -> bool {
    key.starts_with("/me") || key.starts_with("/playlists/")
}
fn can_use_old(err: &str) -> bool {
    match err.split(':').next().and_then(|c| c.parse::<u16>().ok()) {
        Some(code) => code == 429 || code >= 500,
        None => err != "not_logged_in" && err != "no_client_id" && !err.starts_with("auth_failed"),
    }
}

#[tauri::command]
fn get_client_id(state: State<'_, AppState>) -> Option<String> {
    client_id(&state).ok()
}

#[tauri::command]
fn set_client_id(state: State<'_, AppState>, id: String) -> Result<(), String> {
    std::fs::write(state.dir.join("client_id.txt"), id.trim()).map_err(|e| e.to_string())
}

#[tauri::command]
async fn restore_session(state: State<'_, AppState>) -> Result<bool, String> {
    let Ok(cid) = client_id(&state) else { return Ok(false) };
    let Some(refresh) = keyring::Entry::new(KEYRING_SERVICE, "refresh_token")
        .ok()
        .and_then(|e| e.get_password().ok())
        .filter(|s| !s.is_empty())
    else {
        return Ok(false);
    };
    let r = token_request(
        &state,
        vec![
            ("grant_type", "refresh_token".into()),
            ("refresh_token", refresh.clone()),
            ("client_id", cid),
        ],
    )
    .await;
    match r {
        Ok(r) => {
            store_tokens(&state, r, Some(refresh)).await;
            Ok(true)
        }
        Err(_) => Ok(false),
    }
}

fn client_id_from_url(url: &Url) -> Option<String> {
    if url.host_str() != Some("developer.spotify.com") {
        return None;
    }
    let mut seg = url.path_segments()?;
    if seg.next() != Some("dashboard") {
        return None;
    }
    seg.next()
        .filter(|s| s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        .map(str::to_string)
}

#[tauri::command]
async fn setup_spotify_app(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let start: Url = "https://developer.spotify.com/dashboard".parse().unwrap();
    if let Some(w) = app.get_webview_window(SETUP) {
        w.navigate(start).map_err(|e| e.to_string())?;
        let _ = w.set_focus();
    } else {
        WebviewWindowBuilder::new(&app, SETUP, WebviewUrl::External(start))
            .title("Rustune : configuration Spotify")
            .inner_size(1000.0, 860.0)
            .center()
            .initialization_script(include_str!("setup.js"))
            .additional_browser_args(WEB_ARGS)
            .build()
            .map_err(|e| e.to_string())?;
    }
    loop {
        tokio::time::sleep(Duration::from_millis(400)).await;
        let Some(w) = app.get_webview_window(SETUP) else {
            return Err("setup_closed".into());
        };
        if let Some(id) = w.url().ok().as_ref().and_then(client_id_from_url) {
            return std::fs::write(state.dir.join("client_id.txt"), id).map_err(|e| e.to_string());
        }
    }
}

async fn setup_closed(app: &AppHandle) {
    while app.get_webview_window(SETUP).is_some() {
        tokio::time::sleep(Duration::from_millis(400)).await;
    }
}

#[tauri::command]
async fn login(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let cid = client_id(&state)?;
    let verifier: String = rand::thread_rng()
        .sample_iter(&Alphanumeric)
        .take(96)
        .map(char::from)
        .collect();
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let csrf: String = rand::thread_rng()
        .sample_iter(&Alphanumeric)
        .take(16)
        .map(char::from)
        .collect();

    let listener = TcpListener::bind("127.0.0.1:8888")
        .await
        .map_err(|e| format!("Port 8888 indisponible: {e}"))?;

    let url = format!(
        "https://accounts.spotify.com/authorize?response_type=code&client_id={}&scope={}&redirect_uri={}&code_challenge_method=S256&code_challenge={}&state={}",
        urlencoding::encode(&cid),
        urlencoding::encode(SCOPES),
        urlencoding::encode(REDIRECT),
        challenge,
        csrf
    );
    let setup = app.get_webview_window(SETUP);
    match &setup {
        Some(w) => w
            .navigate(url.parse().map_err(|_| "URL invalide".to_string())?)
            .map_err(|e| e.to_string())?,
        None => open::that(&url).map_err(|e| e.to_string())?,
    }

    let wait_code = tokio::time::timeout(Duration::from_secs(180), async {
        loop {
            let (mut sock, _) = listener.accept().await.map_err(|e| e.to_string())?;
            let mut buf = vec![0u8; 8192];
            let n = sock.read(&mut buf).await.map_err(|e| e.to_string())?;
            let req = String::from_utf8_lossy(&buf[..n]).to_string();
            let path = req
                .lines()
                .next()
                .and_then(|l| l.split_whitespace().nth(1))
                .unwrap_or("")
                .to_string();
            if !path.starts_with("/callback") {
                let _ = sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n").await;
                continue;
            }
            let query = path.split_once('?').map(|x| x.1).unwrap_or("");
            let mut code = None;
            let mut st = None;
            let mut err = None;
            for kv in query.split('&') {
                if let Some((k, v)) = kv.split_once('=') {
                    let v = urlencoding::decode(v).map(|c| c.into_owned()).unwrap_or_default();
                    match k {
                        "code" => code = Some(v),
                        "state" => st = Some(v),
                        "error" => err = Some(v),
                        _ => {}
                    }
                }
            }
            let page = "<html><body style='background:#1c1c1e;color:#fff;font-family:Segoe UI,sans-serif;text-align:center;padding-top:20vh'><h2>Rustune connecté. Tu peux fermer cet onglet.</h2></body></html>";
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                page.len(),
                page
            );
            let _ = sock.write_all(resp.as_bytes()).await;
            if let Some(e) = err {
                return Err(format!("Autorisation refusée: {e}"));
            }
            if st.as_deref() != Some(csrf.as_str()) {
                return Err("État OAuth invalide".to_string());
            }
            return code.ok_or_else(|| "Code manquant".to_string());
        }
    });
    let code = if let Some(w) = setup {
        let res = tokio::select! {
            r = wait_code => r,
            _ = setup_closed(&app) => return Err("setup_closed".into()),
        };
        let code = res.map_err(|_| "Connexion expirée".to_string())??;
        let _ = w.close();
        code
    } else {
        wait_code.await.map_err(|_| "Connexion expirée".to_string())??
    };

    let r = token_request(
        &state,
        vec![
            ("grant_type", "authorization_code".into()),
            ("code", code),
            ("redirect_uri", REDIRECT.into()),
            ("client_id", cid),
            ("code_verifier", verifier),
        ],
    )
    .await?;
    store_tokens(&state, r, None).await;
    state.cache.lock().unwrap().clear();
    clear_disk(&state);
    Ok(())
}

#[tauri::command]
async fn logout(state: State<'_, AppState>) -> Result<(), String> {
    if let Ok(e) = keyring::Entry::new(KEYRING_SERVICE, "refresh_token") {
        let _ = e.delete_credential();
    }
    *state.tokens.lock().await = None;
    state.cache.lock().unwrap().clear();
    clear_disk(&state);
    Ok(())
}

#[tauri::command]
async fn access_token(state: State<'_, AppState>) -> Result<String, String> {
    fresh_token(&state).await
}

#[tauri::command]
async fn setup_youtube(app: AppHandle) -> Result<String, String> {
    const YT: &str = "youtube";
    let start: Url = "https://console.cloud.google.com/apis/library/youtube.googleapis.com".parse().unwrap();
    if let Some(w) = app.get_webview_window(YT) {
        let _ = w.set_focus();
        return Err("already_open".into());
    }
    WebviewWindowBuilder::new(&app, YT, WebviewUrl::External(start))
        .title("Rustune : lier YouTube")
        .inner_size(1060.0, 860.0)
        .center()
        .initialization_script(include_str!("youtube.js"))
        .additional_browser_args(WEB_ARGS)
        .build()
        .map_err(|e| e.to_string())?;
    loop {
        tokio::time::sleep(Duration::from_millis(400)).await;
        let Some(w) = app.get_webview_window(YT) else {
            return Err("setup_closed".into());
        };
        let Ok(url) = w.url() else { continue };
        if url.host_str() == Some("accounts.google.com") && url.path().contains("/rejected") {
            let _ = w.close();
            return Err("google_refused".into());
        }
        if url.host_str() != Some("console.cloud.google.com") {
            continue;
        }
        if let Some(key) = url.fragment().and_then(|f| f.strip_prefix("rustify-key=")) {
            let key = key.to_string();
            let _ = w.close();
            return Ok(key);
        }
    }
}

async fn catalog_turn() {
    static SENT: StdMutex<std::collections::VecDeque<Instant>> = StdMutex::new(std::collections::VecDeque::new());
    const WINDOW: Duration = Duration::from_millis(5500);
    loop {
        let wait = {
            let mut sent = SENT.lock().unwrap();
            while sent.front().is_some_and(|t| t.elapsed() > WINDOW) {
                sent.pop_front();
            }
            if sent.len() < 45 {
                sent.push_back(Instant::now());
                return;
            }
            WINDOW.saturating_sub(sent[0].elapsed())
        };
        tokio::time::sleep(wait + Duration::from_millis(20)).await;
    }
}

#[tauri::command]
async fn catalog_get(state: State<'_, AppState>, path: String) -> Result<Value, String> {
    let ok = path.starts_with('/') && !path.contains("..") && !path.contains('#');
    if !ok {
        return Err("Adresse non autorisée.".into());
    }
    let key = format!("catalog:{path}");
    if let Some((exp, v)) = state.cache.lock().unwrap().get(&key) {
        if *exp > Instant::now() {
            return Ok(v.clone());
        }
    }
    let old = disk_read(&state, &key);
    if let Some((at, v)) = &old {
        let keep = if path.contains("/radio?") { 24 } else { 6 };
        if unix().saturating_sub(*at) < keep * 3600 {
            return Ok(v.clone());
        }
    }
    let mut fail = String::from("Le catalogue musical ne répond pas.");
    for attempt in 0..5u64 {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_millis(1200 * attempt)).await;
        }
        catalog_turn().await;
        let resp = state.http.get(format!("https://api.deezer.com{path}")).send().await;
        let v: Value = match resp {
            Ok(r) => match r.json().await {
                Ok(v) => v,
                Err(_) => continue,
            },
            Err(_) => continue,
        };
        if let Some(e) = v.get("error") {
            if e["code"].as_i64() == Some(4) {
                continue;
            }
            fail = format!("Catalogue musical : {}", e["message"].as_str().unwrap_or("erreur"));
            break;
        }
        let mut c = state.cache.lock().unwrap();
        if c.len() >= MAX_CACHE_ENTRIES {
            c.clear();
        }
        c.insert(key.clone(), (Instant::now() + Duration::from_secs(3600), v.clone()));
        drop(c);
        if let Ok(b) = serde_json::to_vec(&(unix(), &v)) {
            let _ = std::fs::write(disk_file(&state, &key), b);
        }
        return Ok(v);
    }
    old.map(|(_, v)| v).ok_or(fail)
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    const OK: [&str; 4] = ["https://discord.com/developers/", "https://console.cloud.google.com/", "https://developer.spotify.com/", "https://support.google.com/"];
    if !OK.iter().any(|p| url.starts_with(p)) {
        return Err("Adresse non autorisée.".into());
    }
    open::that(&url).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_clipboard() -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", "Get-Clipboard -Raw"])
        .creation_flags(0x0800_0000)
        .output()
        .map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    Ok(text.chars().take(200).collect())
}

#[tauri::command]
async fn api_get(state: State<'_, AppState>, path: String, ttl: u64, tag: Option<String>) -> Result<Value, String> {
    if ttl == 0 {
        return request(&state, reqwest::Method::GET, &path, None).await;
    }
    let key = tag.map_or_else(|| path.clone(), |t| format!("{path}#{t}"));
    if let Some((exp, v)) = state.cache.lock().unwrap().get(&key) {
        if *exp > Instant::now() {
            return Ok(v.clone());
        }
    }
    let remember = |v: &Value, secs: u64| {
        let mut c = state.cache.lock().unwrap();
        if c.len() >= MAX_CACHE_ENTRIES {
            let now = Instant::now();
            c.retain(|_, (exp, _)| *exp > now);
            if c.len() >= MAX_CACHE_ENTRIES {
                c.clear();
            }
        }
        c.insert(key.clone(), (Instant::now() + Duration::from_secs(secs), v.clone()));
    };
    let old = disk_read(&state, &key);
    if let Some((at, v)) = &old {
        let age = unix().saturating_sub(*at);
        if age < ttl && (!is_mine(&key) || *at > state.changed.load(Ordering::Relaxed)) {
            remember(v, ttl - age);
            return Ok(v.clone());
        }
    }
    match request(&state, reqwest::Method::GET, &path, None).await {
        Ok(v) => {
            remember(&v, ttl);
            if let Ok(b) = serde_json::to_vec(&(unix(), &v)) {
                let _ = std::fs::write(disk_file(&state, &key), b);
            }
            Ok(v)
        }
        Err(e) => match old {
            Some((_, v)) if can_use_old(&e) => Ok(v),
            _ => Err(e),
        },
    }
}

#[tauri::command]
async fn api_send(
    state: State<'_, AppState>,
    method: String,
    path: String,
    body: Option<Value>,
) -> Result<Value, String> {
    let m = reqwest::Method::from_bytes(method.as_bytes()).map_err(|e| e.to_string())?;
    let v = request(&state, m, &path, body).await?;
    if is_mine(&path) && !path.starts_with("/me/player") {
        state.changed.store(unix(), Ordering::Relaxed);
        state.cache.lock().unwrap().retain(|k, _| !is_mine(k));
    }
    Ok(v)
}

pub fn rest(app: &AppHandle, on: bool) {
    if RESTING.swap(on, Ordering::Relaxed) == on {
        return;
    }
    let Some(w) = app.get_webview_window("main") else { return };
    let _ = w.with_webview(move |v| unsafe {
        let c = v.controller();
        let _ = c.SetIsVisible(!on);
        if let Ok(k) = c.CoreWebView2().and_then(|x| x.cast::<ICoreWebView2_19>()) {
            let _ = k.SetMemoryUsageTargetLevel(if on { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL });
        }
    });
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| tray::show(app)))
        .setup(|app| {
            let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
            std::fs::create_dir_all(dir.join("cache")).ok();
            update::cleanup();
            session::start(dir.clone());
            for f in std::fs::read_dir(dir.join("cache")).into_iter().flatten().flatten() {
                let old = f.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok());
                if old.is_some_and(|d| d.as_secs() > 30 * 86_400) {
                    let _ = std::fs::remove_file(f.path());
                }
            }
            let http = reqwest::Client::builder()
                .pool_idle_timeout(Duration::from_secs(90))
                .tcp_keepalive(Duration::from_secs(30))
                .timeout(Duration::from_secs(20))
                .build()
                .map_err(|e| e.to_string())?;
            app.manage(AppState {
                http,
                tokens: Mutex::new(None),
                cache: StdMutex::new(HashMap::new()),
                changed: AtomicU64::new(0),
                blocked: StdMutex::new(std::fs::read(dir.join("blocked.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()),
                gate: Semaphore::new(4),
                dir,
            });
            tray::start(app.handle())?;
            Ok(())
        })
        .on_window_event(|w, e| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                if w.label() == "main" && tray::keep_running() {
                    api.prevent_close();
                    let _ = w.hide();
                    rest(w.app_handle(), true);
                }
            }
            if w.label() == "main" && matches!(e, tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Focused(true)) {
                rest(w.app_handle(), w.is_minimized().unwrap_or(false));
            }
            if w.label() == "main" && matches!(e, tauri::WindowEvent::Destroyed) {
                audio::neutral();
                session::set(1.0);
                w.app_handle().exit(0);
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_client_id,
            set_client_id,
            restore_session,
            setup_spotify_app,
            login,
            logout,
            access_token,
            api_get,
            api_send,
            open_url,
            catalog_get,
            setup_youtube,
            read_clipboard,
            session::set_level,
            discord::set_presence,
            discord::presence_status,
            audio::audio_info,
            audio::audio_apply,
            audio::open_audio_tool,
            local::music_dir,
            local::pick_folder,
            local::scan_music,
            local::lyrics,
            tray::set_background,
            tray::get_autostart,
            tray::set_autostart,
            tray::set_tray_title,
            update::check_update,
            update::install_update
        ])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de Rustune");
}

#[cfg(test)]
mod tests {
    use super::{bucket, can_use_old, client_id_from_url};

    fn id(u: &str) -> Option<String> {
        client_id_from_url(&u.parse().unwrap())
    }

    #[test]
    fn regroupe_les_demandes_par_famille() {
        let g = reqwest::Method::GET;
        assert_eq!(bucket(&g, "/artists/0123456789abcdefABCDEF/albums?limit=10"), "GET /artists/id/albums");
        assert_eq!(bucket(&g, "/me/player/queue"), "GET /me/player/queue");
    }

    #[test]
    fn ancienne_copie_seulement_si_spotify_est_indisponible() {
        assert!(can_use_old("429: 60") && can_use_old("503: x") && can_use_old("error sending request"));
        assert!(!can_use_old("404: x") && !can_use_old("403: x") && !can_use_old("not_logged_in"));
    }

    #[test]
    fn lit_le_client_id_dans_l_url() {
        let hex = "0123456789abcdef0123456789abcdef";
        let base = "https://developer.spotify.com/dashboard";
        assert_eq!(id(&format!("{base}/{hex}")).as_deref(), Some(hex));
        assert_eq!(id(&format!("{base}/{hex}/settings")).as_deref(), Some(hex));
        assert_eq!(id(&format!("{base}/create")), None);
        assert_eq!(id(base), None);
        assert_eq!(id(&format!("https://example.com/dashboard/{hex}")), None);
    }
}
