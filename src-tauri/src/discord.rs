use discord_rich_presence::{
    activity::{Activity, ActivityType, Assets, Button, Timestamps},
    DiscordIpc, DiscordIpcClient,
};
use serde::Deserialize;
use serde_json::json;
use std::{
    sync::{
        mpsc::{channel, Receiver, RecvTimeoutError, Sender},
        Mutex, OnceLock,
    },
    time::{Duration, Instant},
};

const REPO: &str = "https://github.com/domiciliation/Rustune";
const GAP: Duration = Duration::from_secs(4);
const RETRY: Duration = Duration::from_secs(15);

static ORDERS: OnceLock<Sender<Option<Presence>>> = OnceLock::new();
static STATUS: Mutex<String> = Mutex::new(String::new());

#[derive(Deserialize, Clone)]
pub struct Presence {
    app: String,
    title: String,
    artist: String,
    cover: String,
    photo: String,
    start: i64,
    end: i64,
    buttons: bool,
}

fn say(s: &str) {
    *STATUS.lock().unwrap() = s.into();
}

fn fit(s: &str) -> String {
    let mut out: String = s.trim().chars().take(120).collect();
    while out.chars().count() < 2 {
        out.push('\u{200b}');
    }
    out
}

fn activity(p: &Presence) -> Activity<'static> {
    let web = |s: &str| s.starts_with("https://") && s.len() <= 256;
    let mut a = Activity::new()
        .name("Rustune")
        .activity_type(ActivityType::Listening)
        .details(fit(&p.title))
        .state(fit(&p.artist));
    if web(&p.cover) {
        let mut art = Assets::new().large_image(p.cover.clone());
        if web(&p.photo) {
            art = art.small_image(p.photo.clone()).small_text(fit(&p.artist));
        }
        a = a.assets(art);
    }
    if p.end > p.start {
        a = a.timestamps(Timestamps::new().start(p.start).end(p.end));
    }
    if p.buttons {
        a = a.buttons(vec![
            Button::new("Download Rustune", format!("{REPO}/releases/latest")),
            Button::new("Join the Community", REPO),
        ]);
    }
    a
}

fn connect(app: &str) -> Result<DiscordIpcClient, String> {
    let mut c = DiscordIpcClient::new(app);
    c.connect_ipc().map_err(|_| "closed".to_string())?;
    c.send(json!({ "v": 1, "client_id": app }), 0).map_err(|_| "closed".to_string())?;
    let (op, _) = c.recv().map_err(|_| "closed".to_string())?;
    if op == 2 {
        return Err("bad_id".into());
    }
    Ok(c)
}

fn push(c: &mut DiscordIpcClient, p: Option<&Presence>) -> Result<(), String> {
    let sent = match p {
        Some(p) => c.set_activity(activity(p)),
        None => c.clear_activity(),
    };
    sent.map_err(|_| "closed".to_string())?;
    let (op, back) = c.recv().map_err(|_| "closed".to_string())?;
    if op == 2 {
        return Err("closed".into());
    }
    if back["evt"] == "ERROR" {
        return Err(format!("error: {}", back["data"]["message"].as_str().unwrap_or("")));
    }
    Ok(())
}

fn run(rx: Receiver<Option<Presence>>) {
    let mut client: Option<(String, DiscordIpcClient)> = None;
    let mut want: Option<Presence> = None;
    let mut dirty = false;
    let mut next = Instant::now();
    loop {
        let got = if dirty {
            rx.recv_timeout(next.saturating_duration_since(Instant::now()))
        } else {
            rx.recv().map_err(|_| RecvTimeoutError::Disconnected)
        };
        match got {
            Ok(p) => {
                want = p;
                dirty = true;
                continue;
            }
            Err(RecvTimeoutError::Disconnected) => return,
            Err(RecvTimeoutError::Timeout) => {}
        }
        next = Instant::now() + GAP;
        dirty = false;
        let Some(p) = &want else {
            if let Some((_, mut c)) = client.take() {
                let _ = push(&mut c, None);
                let _ = c.close();
            }
            say("");
            continue;
        };
        if client.as_ref().is_some_and(|(id, _)| *id != p.app) {
            if let Some((_, mut c)) = client.take() {
                let _ = c.close();
            }
        }
        if client.is_none() {
            match connect(&p.app) {
                Ok(c) => client = Some((p.app.clone(), c)),
                Err(e) => {
                    say(&e);
                    dirty = e != "bad_id";
                    next = Instant::now() + RETRY;
                    continue;
                }
            }
        }
        if let Some((_, c)) = &mut client {
            match push(c, Some(p)) {
                Ok(()) => say("on"),
                Err(e) => {
                    say(&e);
                    if e == "closed" {
                        client = None;
                        dirty = true;
                    }
                }
            }
        }
    }
}

#[tauri::command]
pub fn set_presence(presence: Option<Presence>) {
    let orders = ORDERS.get_or_init(|| {
        let (tx, rx) = channel();
        std::thread::spawn(move || run(rx));
        tx
    });
    let _ = orders.send(presence);
}

#[tauri::command]
pub fn presence_status() -> String {
    STATUS.lock().unwrap().clone()
}
