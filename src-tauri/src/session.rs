
use std::{collections::{HashMap, HashSet}, path::PathBuf, sync::{mpsc::{channel, Receiver, RecvTimeoutError, Sender}, OnceLock}, time::Duration};
use windows::{
    core::{w, Interface, PCWSTR},
    Win32::{
        Foundation::CloseHandle,
        Media::Audio::{eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator, DEVICE_STATE_ACTIVE},
        System::{
            Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED},
            Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS},
        },
    },
};

fn family(root: u32) -> HashSet<u32> {
    let mut parent = HashMap::new();
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return HashSet::from([root]) };
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut ok = Process32FirstW(snap, &mut e).is_ok();
        while ok {
            parent.insert(e.th32ProcessID, e.th32ParentProcessID);
            ok = Process32NextW(snap, &mut e).is_ok();
        }
        let _ = CloseHandle(snap);
    }
    let mut all = HashSet::from([root]);
    loop {
        let before = all.len();
        for (p, pp) in &parent {
            if all.contains(pp) {
                all.insert(*p);
            }
        }
        if all.len() == before {
            return all;
        }
    }
}

type Order = (f32, Sender<()>);
static ORDERS: OnceLock<Sender<Order>> = OnceLock::new();

struct Level {
    now: f32,
    base: Option<f32>,
    file: PathBuf,
}

unsafe fn pass(icon: &[u16], level: &mut Level) -> windows::core::Result<()> {
    let mine = family(std::process::id());
    let mut found = false;
    let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
    let devices = en.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
    for d in 0..devices.GetCount()? {
        let Ok(mgr) = devices.Item(d)?.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
        let sessions = mgr.GetSessionEnumerator()?;
        for i in 0..sessions.GetCount()? {
            let ctl = sessions.GetSession(i)?;
            let Ok(c2) = ctl.cast::<IAudioSessionControl2>() else { continue };
            if c2.GetProcessId().is_ok_and(|p| mine.contains(&p)) {
                let _ = ctl.SetDisplayName(w!("Rustune"), std::ptr::null());
                let _ = ctl.SetIconPath(PCWSTR(icon.as_ptr()), std::ptr::null());
                let Ok(vol) = ctl.cast::<ISimpleAudioVolume>() else { continue };
                if level.now < 1.0 && level.base.is_none() {
                    let base = vol.GetMasterVolume().unwrap_or(1.0);
                    let _ = std::fs::write(&level.file, base.to_string());
                    level.base = Some(base);
                }
                if let Some(base) = level.base {
                    let _ = vol.SetMasterVolume(base * level.now, std::ptr::null());
                    found = true;
                }
            }
        }
    }
    if level.now >= 1.0 && found {
        level.base = None;
        let _ = std::fs::remove_file(&level.file);
    }
    Ok(())
}

pub fn set(now: f32) {
    let Some(orders) = ORDERS.get() else { return };
    let (done, wait) = channel();
    if orders.send((now.clamp(0.0, 1.0), done)).is_ok() {
        let _ = wait.recv_timeout(Duration::from_millis(400));
    }
}

#[tauri::command]
pub async fn set_level(level: f32) {
    let _ = tauri::async_runtime::spawn_blocking(move || set(level)).await;
}

pub fn start(dir: PathBuf) {
    let Ok(exe) = std::env::current_exe() else { return };
    let icon: Vec<u16> = format!("{},0", exe.display()).encode_utf16().chain(Some(0)).collect();
    let file = dir.join("level.txt");
    let base = std::fs::read_to_string(&file).ok().and_then(|s| s.parse().ok()).filter(|b: &f32| (0.0..=1.0).contains(b));
    let (tx, rx): (Sender<Order>, Receiver<Order>) = channel();
    let _ = ORDERS.set(tx);
    std::thread::spawn(move || unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let mut level = Level { now: 1.0, base, file };
        loop {
            let _ = pass(&icon, &mut level);
            match rx.recv_timeout(Duration::from_secs(4)) {
                Ok((mut now, done)) => {
                    let mut waiting = vec![done];
                    while let Ok((n, d)) = rx.try_recv() {
                        now = n;
                        waiting.push(d);
                    }
                    level.now = now;
                    let _ = pass(&icon, &mut level);
                    waiting.iter().for_each(|d| { let _ = d.send(()); });
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    });
}
