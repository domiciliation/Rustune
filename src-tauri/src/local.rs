
use lofty::prelude::*;
use serde::Serialize;
use std::{path::{Path, PathBuf}, sync::OnceLock, time::Duration};
use tauri::Manager;

const EXTS: [&str; 7] = ["mp3", "flac", "wav", "ogg", "m4a", "opus", "aac"];
const MAX_FILES: usize = 30_000;

#[derive(Serialize)]
pub struct LocalTrack {
    path: String,
    title: String,
    artist: String,
    album: String,
    duration_ms: u64,
}

#[derive(Serialize, Default)]
pub struct Lyrics {
    synced: Option<String>,
    plain: Option<String>,
}

fn collect(root: &Path, out: &mut Vec<PathBuf>) {
    let mut stack = vec![(root.to_path_buf(), 0u8)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            let Ok(ft) = e.file_type() else { continue };
            let p = e.path();
            if ft.is_dir() {
                if depth < 12 {
                    stack.push((p, depth + 1));
                }
            } else if ft.is_file()
                && p.extension().and_then(|x| x.to_str()).is_some_and(|x| EXTS.contains(&x.to_ascii_lowercase().as_str()))
            {
                out.push(p);
                if out.len() >= MAX_FILES {
                    return;
                }
            }
        }
    }
}

fn describe(p: &Path) -> LocalTrack {
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("Sans titre").to_string();
    let (mut title, mut artist, mut album, mut ms) = (String::new(), String::new(), String::new(), 0u64);
    if let Ok(f) = lofty::read_from_path(p) {
        ms = f.properties().duration().as_millis() as u64;
        if let Some(t) = f.primary_tag().or_else(|| f.first_tag()) {
            title = t.title().map(|s| s.to_string()).unwrap_or_default();
            artist = t.artist().map(|s| s.to_string()).unwrap_or_default();
            album = t.album().map(|s| s.to_string()).unwrap_or_default();
        }
    }
    if title.trim().is_empty() {
        match stem.split_once(" - ") {
            Some((a, t)) if artist.trim().is_empty() => {
                artist = a.trim().into();
                title = t.trim().into();
            }
            _ => title = stem,
        }
    }
    LocalTrack { path: p.to_string_lossy().into_owned(), title, artist, album, duration_ms: ms }
}

#[tauri::command]
pub fn music_dir(app: tauri::AppHandle) -> Option<String> {
    app.path().audio_dir().ok().map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn pick_folder() -> Option<String> {
    rfd::AsyncFileDialog::new().set_title("Choisir un dossier de musique").pick_folder().await.map(|h| h.path().to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn scan_music(app: tauri::AppHandle, dirs: Vec<String>) -> Result<Vec<LocalTrack>, String> {
    let roots: Vec<PathBuf> = dirs.into_iter().map(PathBuf::from).filter(|p| p.is_dir()).collect();
    for r in &roots {
        app.asset_protocol_scope().allow_directory(r, true).map_err(|e| e.to_string())?;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut files = Vec::new();
        for r in &roots {
            collect(r, &mut files);
        }
        files.sort();
        files.dedup();
        files.iter().map(|p| describe(p)).collect()
    })
    .await
    .map_err(|e| e.to_string())
}

fn http() -> &'static reqwest::Client {
    static C: OnceLock<reqwest::Client> = OnceLock::new();
    C.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent("Rustune/0.1 (lecteur de bureau)")
            .timeout(Duration::from_secs(8))
            .build()
            .expect("client http")
    })
}

fn pick(v: &serde_json::Value) -> Option<Lyrics> {
    if v["instrumental"].as_bool() == Some(true) {
        return Some(Lyrics::default());
    }
    let s = |k: &str| v[k].as_str().filter(|x| !x.trim().is_empty()).map(String::from);
    let l = Lyrics { synced: s("syncedLyrics"), plain: s("plainLyrics") };
    (l.synced.is_some() || l.plain.is_some()).then_some(l)
}

#[tauri::command]
pub async fn lyrics(title: String, artist: String, album: String, duration: u32) -> Result<Lyrics, String> {
    let exact = http()
        .get("https://lrclib.net/api/get")
        .query(&[("track_name", &title), ("artist_name", &artist), ("album_name", &album), ("duration", &duration.to_string())])
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if exact.status().is_success() {
        if let Some(l) = pick(&exact.json().await.map_err(|e| e.to_string())?) {
            return Ok(l);
        }
    }
    let found: serde_json::Value = http()
        .get("https://lrclib.net/api/search")
        .query(&[("track_name", &title), ("artist_name", &artist)])
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    let best = found.as_array().and_then(|a| {
        a.iter()
            .filter(|x| (x["duration"].as_f64().unwrap_or(0.0) - duration as f64).abs() < 6.0)
            .find_map(pick)
    });
    Ok(best.unwrap_or_default())
}
