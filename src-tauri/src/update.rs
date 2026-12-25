//! Mise à jour : cherche la dernière Release GitHub, télécharge le bon `.exe`,
//! vérifie son empreinte, remplace l'exécutable en cours puis relance Rustune.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{os::windows::process::CommandExt, path::PathBuf, time::Duration};

const API: &str = "https://api.github.com/repos/domiciliation/Rustune/releases/latest";
const DOWNLOADS: &str = "https://github.com/domiciliation/Rustune/releases/download/";

#[derive(Serialize)]
pub struct Update {
    version: String,
    notes: String,
    url: String,
    sha256: String,
}

fn client(secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(concat!("Rustune/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(secs))
        .build()
        .map_err(|e| e.to_string())
}

fn parse(v: &str) -> Option<(u32, u32, u32)> {
    let mut p = v.trim().trim_start_matches('v').split(['.', '-', '+']).map(|x| x.parse::<u32>().ok());
    Some((p.next()??, p.next()??, p.next()??))
}

fn newer(latest: &str, current: &str) -> bool {
    matches!((parse(latest), parse(current)), (Some(a), Some(b)) if a > b)
}

fn exe_path() -> Result<PathBuf, String> {
    std::env::current_exe().map_err(|e| e.to_string())
}

fn old_path(exe: &PathBuf) -> PathBuf {
    exe.with_extension("exe.old")
}

/// À appeler au lancement : supprime l'ancienne version laissée par la mise à jour précédente.
pub fn cleanup() {
    if let Ok(exe) = exe_path() {
        let _ = std::fs::remove_file(old_path(&exe));
    }
}

#[tauri::command]
pub async fn check_update() -> Result<Option<Update>, String> {
    let r: serde_json::Value = client(10)?
        .get(API)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    let tag = r["tag_name"].as_str().unwrap_or_default();
    if !newer(tag, env!("CARGO_PKG_VERSION")) {
        return Ok(None);
    }
    let name = if cfg!(target_pointer_width = "64") { "Rustune-x64.exe" } else { "Rustune-x86.exe" };
    let Some(asset) = r["assets"].as_array().and_then(|a| a.iter().find(|x| x["name"] == name)) else {
        return Ok(None);
    };
    let url = asset["browser_download_url"].as_str().unwrap_or_default().to_string();
    if !url.starts_with(DOWNLOADS) {
        return Ok(None);
    }
    Ok(Some(Update {
        version: tag.trim_start_matches('v').to_string(),
        notes: r["body"].as_str().unwrap_or_default().to_string(),
        url,
        sha256: asset["digest"].as_str().unwrap_or_default().trim_start_matches("sha256:").to_string(),
    }))
}

#[tauri::command]
pub async fn install_update(app: tauri::AppHandle, url: String, sha256: String) -> Result<(), String> {
    if !url.starts_with(DOWNLOADS) || !url.ends_with(".exe") {
        return Err("Adresse de mise à jour non autorisée.".into());
    }
    let bytes = client(300)?
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Téléchargement impossible : {e}"))?
        .error_for_status()
        .map_err(|e| format!("Téléchargement impossible : {e}"))?
        .bytes()
        .await
        .map_err(|e| format!("Téléchargement interrompu : {e}"))?;
    if bytes.len() < 1_000_000 || &bytes[..2] != b"MZ" {
        return Err("Le fichier téléchargé n'est pas un exécutable valide.".into());
    }
    if !sha256.is_empty() {
        let got: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
        if !got.eq_ignore_ascii_case(&sha256) {
            return Err("L'empreinte du fichier ne correspond pas : mise à jour annulée.".into());
        }
    }

    let exe = exe_path()?;
    let new = exe.with_extension("exe.new");
    let old = old_path(&exe);
    std::fs::write(&new, &bytes).map_err(|e| format!("Écriture impossible dans le dossier de Rustune : {e}"))?;
    let _ = std::fs::remove_file(&old);
    // Windows autorise à renommer un exécutable en cours d'utilisation, pas à l'écraser.
    if let Err(e) = std::fs::rename(&exe, &old) {
        let _ = std::fs::remove_file(&new);
        return Err(format!("Remplacement impossible : {e}"));
    }
    if let Err(e) = std::fs::rename(&new, &exe) {
        let _ = std::fs::rename(&old, &exe);
        let _ = std::fs::remove_file(&new);
        return Err(format!("Remplacement impossible : {e}"));
    }

    // La nouvelle version démarre après la fermeture de celle-ci (instance unique).
    let _ = std::process::Command::new("cmd")
        .creation_flags(0x0800_0000)
        .raw_arg(format!("/C ping -n 3 127.0.0.1 >nul & start \"\" \"{}\"", exe.display()))
        .spawn();
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{newer, parse};

    #[test]
    fn versions() {
        assert_eq!(parse("v0.4.2"), Some((0, 4, 2)));
        assert!(newer("v0.4.3", "0.4.2"));
        assert!(newer("v0.10.0", "0.9.9"));
        assert!(!newer("v0.4.2", "0.4.2"));
        assert!(!newer("v0.4.1", "0.4.2"));
        assert!(!newer("n'importe quoi", "0.4.2"));
    }
}
