
use serde::{Deserialize, Serialize};
use std::{fmt::Write, fs, path::{Path, PathBuf}};
use windows::Win32::{
    Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator},
    System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED},
};
use winreg::{enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY}, RegKey};

const FILE: &str = "rustify.txt";
const NEUTRAL: &str = "# Rustune : mixeur inactif\r\n";
pub const FREQS: [u32; 10] = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mixer {
    enabled: bool,
    device: String,
    preamp: f32,
    bands: [f32; 10],
    bass: f32,
    bass_freq: f32,
    treble: f32,
    balance: f32,
    width: f32,
}

#[derive(Serialize)]
pub struct Device {
    id: String,
    name: String,
    apo: bool,
    default: bool,
}

#[derive(Serialize)]
pub struct AudioInfo {
    installed: bool,
    devices: Vec<Device>,
}

fn hklm(path: &str) -> Option<RegKey> {
    RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey_with_flags(path, KEY_READ | KEY_WOW64_64KEY).ok()
}

fn apo_path(value: &str) -> Option<PathBuf> {
    let p: String = hklm("SOFTWARE\\EqualizerAPO")?.get_value(value).ok()?;
    let p = PathBuf::from(p);
    p.is_dir().then_some(p)
}

fn is_guid(s: &str) -> bool {
    s.len() == 38 && s.starts_with('{') && s.ends_with('}') && s[1..37].bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
}

fn default_device() -> Option<String> {
    std::thread::spawn(|| unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).ok().ok()?;
        let id = (|| {
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
            let raw = en.GetDefaultAudioEndpoint(eRender, eConsole).ok()?.GetId().ok()?;
            let s = raw.to_string().ok();
            CoTaskMemFree(Some(raw.0 as *const _));
            s
        })();
        CoUninitialize();
        id?.rsplit('.').next().map(str::to_lowercase)
    })
    .join()
    .ok()
    .flatten()
    .filter(|g| is_guid(g))
}

fn devices() -> Vec<Device> {
    const RENDER: &str = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\Render";
    let Some(root) = hklm(RENDER) else { return vec![] };
    let default = default_device();
    let mut list: Vec<Device> = root
        .enum_keys()
        .flatten()
        .filter_map(|id| {
            let key = root.open_subkey(&id).ok()?;
            let state: u32 = key.get_value("DeviceState").ok()?;
            if state & 0xF != 1 || !is_guid(&id) {
                return None;
            }
            let props = key.open_subkey("Properties").ok()?;
            let name: String = props.get_value("{a45c254e-df1c-4efd-8020-67d146a850e0},2").ok()?;
            let card: String = props.get_value("{b3f8fa53-0004-438e-9003-51a46e139bfc},6").unwrap_or_default();
            Some(Device {
                name: if card.is_empty() { name } else { format!("{name} ({card})") },
                apo: hklm(&format!("SOFTWARE\\EqualizerAPO\\Child APOs\\{id}")).is_some(),
                default: default.as_deref() == Some(&id.to_lowercase()),
                id,
            })
        })
        .collect();
    list.sort_by(|a, b| b.default.cmp(&a.default).then_with(|| a.name.cmp(&b.name)));
    list
}

fn render(m: &Mixer, device: &str) -> String {
    let lim = |v: f32, lo: f32, hi: f32| if v.is_finite() { v.clamp(lo, hi) } else { 0.0 };
    let mut s = String::from("# Genere par Rustune, ne pas modifier\r\n");
    let _ = write!(s, "Stage: post-mix\r\nDevice: {device}\r\nPreamp: {:.2} dB\r\n", lim(m.preamp, -40.0, 12.0));
    for (f, g) in FREQS.iter().zip(m.bands) {
        let g = lim(g, -12.0, 12.0);
        if g.abs() >= 0.05 {
            let _ = write!(s, "Filter: ON PK Fc {f} Hz Gain {g:.1} dB Q 1.41\r\n");
        }
    }
    let bass = lim(m.bass, -12.0, 15.0);
    if bass.abs() >= 0.05 {
        let _ = write!(s, "Filter: ON LSC Fc {:.0} Hz Gain {bass:.1} dB Q 0.71\r\n", lim(m.bass_freq, 40.0, 200.0));
    }
    let treble = lim(m.treble, -12.0, 12.0);
    if treble.abs() >= 0.05 {
        let _ = write!(s, "Filter: ON HSC Fc 8000 Hz Gain {treble:.1} dB Q 0.71\r\n");
    }
    let width = lim(m.width, 0.0, 2.0);
    if (width - 1.0).abs() >= 0.01 {
        let (a, b) = ((1.0 + width) / 2.0, (1.0 - width) / 2.0);
        let _ = write!(s, "Copy: L={a:.3}*L+{b:.3}*R R={b:.3}*L+{a:.3}*R\r\n");
    }
    let bal = lim(m.balance, -1.0, 1.0);
    if bal.abs() >= 0.01 {
        let cut = (20.0 * (1.0 - bal.abs()).max(0.001).log10()).max(-60.0);
        let _ = write!(s, "Channel: {}\r\nPreamp: {cut:.2} dB\r\nChannel: all\r\n", if bal > 0.0 { "L" } else { "R" });
    }
    s.push_str("Device: all\r\nStage: post-mix capture\r\n");
    s
}

fn ensure_include(dir: &Path) -> std::io::Result<()> {
    let cfg = dir.join("config.txt");
    let mut raw = match fs::read(&cfg) {
        Ok(r) => r,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => vec![],
        Err(e) => return Err(e),
    };
    let line = format!("Include: {FILE}");
    if String::from_utf8_lossy(&raw).lines().any(|l| l.trim().eq_ignore_ascii_case(&line)) {
        return Ok(());
    }
    let backup = dir.join("config.avant-rustify.bak");
    if !raw.is_empty() && !backup.exists() {
        fs::write(&backup, &raw)?;
    }
    if !raw.is_empty() && !raw.ends_with(b"\n") {
        raw.extend_from_slice(b"\r\n");
    }
    raw.extend_from_slice(line.as_bytes());
    raw.extend_from_slice(b"\r\n");
    fs::write(cfg, raw)
}

pub fn neutral() {
    if let Some(f) = apo_path("ConfigPath").map(|d| d.join(FILE)).filter(|f| f.exists()) {
        let _ = fs::write(f, NEUTRAL);
    }
}

#[tauri::command]
pub async fn audio_info() -> AudioInfo {
    AudioInfo { installed: apo_path("ConfigPath").is_some(), devices: devices() }
}

#[tauri::command]
pub async fn audio_apply(mixer: Mixer) -> Result<(), String> {
    if !mixer.enabled {
        neutral();
        return Ok(());
    }
    let dir = apo_path("ConfigPath").ok_or("Equalizer APO n'est pas installé.")?;
    let device = if mixer.device.is_empty() {
        default_device().ok_or("Aucune sortie audio par défaut.")?
    } else if is_guid(&mixer.device) {
        mixer.device.clone()
    } else {
        return Err("Sortie audio invalide.".into());
    };
    let err = |e: std::io::Error| format!("Écriture impossible dans Equalizer APO : {e}");
    fs::write(dir.join(FILE), render(&mixer, &device)).map_err(err)?;
    ensure_include(&dir).map_err(err)
}

#[tauri::command]
pub async fn open_audio_tool(tool: String) -> Result<(), String> {
    match tool.as_str() {
        "windows" => open::that("ms-settings:apps-volume"),
        "download" => open::that("https://sourceforge.net/projects/equalizerapo/"),
        "devices" => {
            let dir = apo_path("InstallPath").ok_or("Equalizer APO n'est pas installé.")?;
            let exe = ["DeviceSelector.exe", "Configurator.exe"].iter().map(|n| dir.join(n)).find(|p| p.exists());
            open::that(exe.ok_or("Outil de sélection introuvable.")?)
        }
        _ => return Err("Outil inconnu.".into()),
    }
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn flat() -> Mixer {
        Mixer { enabled: true, device: String::new(), preamp: 0.0, bands: [0.0; 10], bass: 0.0, bass_freq: 100.0, treble: 0.0, balance: 0.0, width: 1.0 }
    }

    #[test]
    fn reglage_plat_sans_filtre() {
        let s = render(&flat(), "{x}");
        assert!(!s.contains("Filter") && !s.contains("Copy") && !s.contains("Channel"));
        assert!(s.contains("Stage: post-mix\r\nDevice: {x}\r\n"));
        assert!(s.ends_with("Device: all\r\nStage: post-mix capture\r\n"));
    }

    #[test]
    fn filtres_et_limites() {
        let mut m = flat();
        m.bands[0] = 99.0;
        m.bass = 6.0;
        m.width = 1.5;
        m.balance = 0.5;
        m.preamp = f32::NAN;
        let s = render(&m, "{x}");
        assert!(s.contains("Preamp: 0.00 dB"));
        assert!(s.contains("Filter: ON PK Fc 31 Hz Gain 12.0 dB Q 1.41"));
        assert!(s.contains("Filter: ON LSC Fc 100 Hz Gain 6.0 dB Q 0.71"));
        assert!(s.contains("Copy: L=1.250*L+-0.250*R R=-0.250*L+1.250*R"));
        assert!(s.contains("Channel: L\r\nPreamp: -6.02 dB"));
    }

    #[test]
    fn include_ajoute_une_fois_et_sauvegarde() {
        let dir = std::env::temp_dir().join(format!("rustify-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("config.txt"), "Preamp: -6 dB\r\nInclude: example.txt").unwrap();
        ensure_include(&dir).unwrap();
        ensure_include(&dir).unwrap();
        let got = fs::read_to_string(dir.join("config.txt")).unwrap();
        let bak = fs::read_to_string(dir.join("config.avant-rustify.bak")).unwrap();
        fs::remove_dir_all(&dir).unwrap();
        assert_eq!(got, "Preamp: -6 dB\r\nInclude: example.txt\r\nInclude: rustify.txt\r\n");
        assert_eq!(bak, "Preamp: -6 dB\r\nInclude: example.txt");
    }

    #[test]
    fn enumeration_des_sorties() {
        for d in devices() {
            println!("{} apo={} defaut={} {}", d.id, d.apo, d.default, d.name);
        }
    }
}
