// SPDX-License-Identifier: AGPL-3.0-or-later
//! Zuno Phoenix: a native Rust (Slint) Android client for Zuno, a Fluxer-based chat server.

mod api;
mod gateway;
mod store;

use serde_json::Value;
use slint::{Color, ComponentHandle, Model, ModelRc, SharedString, Timer, VecModel};
use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

slint::include_modules!();

const PAGE_WELCOME: i32 = 0;
const PAGE_LOGIN: i32 = 1;
const PAGE_HOME: i32 = 2;
const PAGE_CHAT: i32 = 3;
const PAGE_SIZE: u32 = 50;
const DMS: &str = "@me";

#[derive(Clone)]
struct Row {
    id: String,
    author_id: String,
    author: String,
    content: String,
    epoch: i64,
    nonce: Option<String>,
    pending: bool,
}

struct State {
    store: store::Store,
    session: Option<store::Session>,
    client: Option<Arc<api::Client>>,
    gateway: Option<gateway::Gateway>,
    guild: String,
    channel: Option<String>,
    rows: Vec<Row>,
    guilds: Rc<VecModel<GuildItem>>,
    channels: Rc<VecModel<ChannelItem>>,
    messages: Rc<VecModel<MessageItem>>,
    nonce_counter: u64,
    generation: u64,
}

thread_local! {
    static STATE: RefCell<Option<State>> = const { RefCell::new(None) };
}

fn with_state<R>(f: impl FnOnce(&mut State) -> R) -> Option<R> {
    STATE.with(|s| s.borrow_mut().as_mut().map(f))
}

/// Run blocking work on a worker thread, then hand the result back to the UI thread.
fn spawn_bg<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static, done: impl FnOnce(T) + Send + 'static) {
    std::thread::spawn(move || {
        let result = work();
        let _ = slint::invoke_from_event_loop(move || done(result));
    });
}

#[cfg(target_os = "android")]
#[no_mangle]
fn android_main(app: slint::android::AndroidApp) {
    let dir = app
        .internal_data_path()
        .unwrap_or_else(|| PathBuf::from("/data/data/chat.zuno.phoenix/files"));
    slint::android::init(app).expect("Slint Android backend failed to start");
    run(dir);
}

pub fn run(data_dir: PathBuf) {
    let _ = rustls::crypto::ring::default_provider().install_default();

    let ui = AppWindow::new().expect("UI failed to build");
    let store = store::Store::new(data_dir);
    let guilds = Rc::new(VecModel::<GuildItem>::default());
    let channels = Rc::new(VecModel::<ChannelItem>::default());
    let messages = Rc::new(VecModel::<MessageItem>::default());
    ui.set_guilds(ModelRc::from(guilds.clone()));
    ui.set_channels(ModelRc::from(channels.clone()));
    ui.set_messages(ModelRc::from(messages.clone()));

    let session = store.session();
    let server = store.last_server().unwrap_or_else(|| api::DEFAULT_SERVER.to_string());
    ui.set_server(server.into());
    let page = if !store.welcome_seen() {
        PAGE_WELCOME
    } else if session.is_some() {
        PAGE_HOME
    } else {
        PAGE_LOGIN
    };
    ui.set_page(page);

    STATE.with(|s| {
        *s.borrow_mut() = Some(State {
            store,
            session: None,
            client: None,
            gateway: None,
            guild: DMS.into(),
            channel: None,
            rows: Vec::new(),
            guilds,
            channels,
            messages,
            nonce_counter: 0,
            generation: 0,
        })
    });

    if let Some(sess) = session {
        start_session(&ui, sess);
    }

    let w = ui.as_weak();
    ui.on_welcome_done(move || {
        let Some(ui) = w.upgrade() else { return };
        let has_session = with_state(|s| {
            s.store.set_welcome_seen();
            s.session.is_some()
        })
        .unwrap_or(false);
        ui.set_page(if has_session { PAGE_HOME } else { PAGE_LOGIN });
    });

    let w = ui.as_weak();
    ui.on_login(move || {
        if let Some(ui) = w.upgrade() {
            do_login(&ui);
        }
    });

    let w = ui.as_weak();
    ui.on_select_guild(move |id| {
        if let Some(ui) = w.upgrade() {
            select_guild(&ui, id.to_string());
        }
    });

    let w = ui.as_weak();
    ui.on_open_channel(move |id, name| {
        if let Some(ui) = w.upgrade() {
            open_channel(&ui, id.to_string(), name.to_string());
        }
    });

    let w = ui.as_weak();
    ui.on_back(move || {
        let Some(ui) = w.upgrade() else { return };
        with_state(|s| {
            s.channel = None;
            s.rows.clear();
            s.messages.set_vec(Vec::new());
        });
        ui.set_can_load_older(false);
        ui.set_page(PAGE_HOME);
    });

    let w = ui.as_weak();
    ui.on_load_older(move || {
        let Some(ui) = w.upgrade() else { return };
        let target = with_state(|s| (s.channel.clone(), s.rows.first().map(|r| r.id.clone()))).flatten_pair();
        if let Some((channel, oldest)) = target {
            load_messages(&ui, channel, oldest);
        }
    });

    let w = ui.as_weak();
    ui.on_send(move || {
        if let Some(ui) = w.upgrade() {
            send_message(&ui);
        }
    });

    let w = ui.as_weak();
    ui.on_logout(move || {
        if let Some(ui) = w.upgrade() {
            logout(&ui, None);
        }
    });

    ui.run().expect("UI event loop failed");
    with_state(|s| {
        if let Some(gw) = s.gateway.take() {
            gw.stop();
        }
    });
}

trait FlattenPair {
    fn flatten_pair(self) -> Option<(String, Option<String>)>;
}

impl FlattenPair for Option<(Option<String>, Option<String>)> {
    fn flatten_pair(self) -> Option<(String, Option<String>)> {
        match self {
            Some((Some(c), o)) => Some((c, o)),
            _ => None,
        }
    }
}

fn toast(ui: &AppWindow, msg: &str) {
    let text: SharedString = msg.into();
    ui.set_toast(text.clone());
    let w = ui.as_weak();
    Timer::single_shot(Duration::from_secs(4), move || {
        if let Some(ui) = w.upgrade() {
            if ui.get_toast() == text {
                ui.set_toast(SharedString::default());
            }
        }
    });
}

/// Handle a failed request: an expired session signs out, anything else shows a toast.
fn report_error(ui: &AppWindow, err: &str) {
    if api::is_unauthorized(err) {
        logout(ui, Some(err.to_string()));
    } else {
        toast(ui, err);
    }
}

fn client(generation: Option<u64>) -> Option<Arc<api::Client>> {
    with_state(|s| match generation {
        Some(g) if g != s.generation => None,
        _ => s.client.clone(),
    })
    .flatten()
}

fn current_generation() -> u64 {
    with_state(|s| s.generation).unwrap_or(0)
}

// ---------------------------------------------------------------- login / session

fn do_login(ui: &AppWindow) {
    if ui.get_busy() {
        return;
    }
    let server = api::normalize_server(&ui.get_server());
    let email = ui.get_email().trim().to_string();
    let password = ui.get_password().to_string();
    if email.is_empty() || password.is_empty() {
        ui.set_login_error("Enter your email and password.".into());
        return;
    }
    ui.set_server(server.clone().into());
    ui.set_login_error(SharedString::default());
    ui.set_busy(true);
    let w = ui.as_weak();
    let server_bg = server.clone();
    spawn_bg(
        move || {
            let ep = api::discover(&server_bg)?;
            let res = api::login(&ep, &email, &password)?;
            Ok::<_, String>((ep, res))
        },
        move |result| {
            let Some(ui) = w.upgrade() else { return };
            ui.set_busy(false);
            match result {
                Ok((ep, api::LoginResult::Ok { token, user_id, display })) => {
                    ui.set_password(SharedString::default());
                    let sess = store::Session {
                        server: server.clone(),
                        api: ep.api,
                        gateway: ep.gateway,
                        token,
                        user_id,
                        display,
                    };
                    with_state(|s| {
                        s.store.set_last_server(&server);
                        s.store.save_session(&sess);
                    });
                    start_session(&ui, sess);
                    ui.set_page(PAGE_HOME);
                }
                Ok((_, api::LoginResult::MfaRequired)) => {
                    ui.set_login_error(
                        "This account has two-factor authentication (MFA) turned on. Zuno Phoenix can't \
                         finish an MFA sign-in yet. Sign in with the Zuno web app, or turn MFA off there \
                         under User Settings, then try again."
                            .into(),
                    );
                }
                Err(e) => ui.set_login_error(e.into()),
            }
        },
    );
}

fn start_session(ui: &AppWindow, sess: store::Session) {
    let ep = api::Endpoints { api: sess.api.clone(), gateway: sess.gateway.clone() };
    let client = Arc::new(api::Client::new(ep, sess.token.clone()));
    ui.set_me_name(sess.display.clone().into());
    ui.set_live(false);
    ui.set_status_text("Connecting...".into());

    let w = ui.as_weak();
    let gw = gateway::Gateway::start(sess.gateway.clone(), sess.token.clone(), move |ev| {
        let w = w.clone();
        let _ = slint::invoke_from_event_loop(move || {
            if let Some(ui) = w.upgrade() {
                on_gateway(&ui, ev);
            }
        });
    });

    with_state(|s| {
        if let Some(old) = s.gateway.take() {
            old.stop();
        }
        s.generation += 1;
        s.client = Some(client);
        s.gateway = Some(gw);
        s.session = Some(sess);
    });

    load_guilds(ui);
    select_guild(ui, DMS.to_string());
}

fn logout(ui: &AppWindow, reason: Option<String>) {
    let (client, gw) = with_state(|s| {
        s.generation += 1;
        s.session = None;
        s.channel = None;
        s.rows.clear();
        s.guild = DMS.into();
        s.guilds.set_vec(Vec::new());
        s.channels.set_vec(Vec::new());
        s.messages.set_vec(Vec::new());
        s.store.clear_session();
        (s.client.take(), s.gateway.take())
    })
    .unwrap_or((None, None));
    if let Some(gw) = gw {
        gw.stop();
    }
    if reason.is_none() {
        if let Some(c) = client {
            // Revoke the token on the server; ignore failures (we've already forgotten it locally).
            std::thread::spawn(move || {
                let _ = c.logout();
            });
        }
    }
    ui.set_me_name(SharedString::default());
    ui.set_live(false);
    ui.set_status_text("Offline".into());
    ui.set_draft(SharedString::default());
    ui.set_password(SharedString::default());
    ui.set_login_error(reason.unwrap_or_default().into());
    ui.set_page(PAGE_LOGIN);
}

// ---------------------------------------------------------------- gateway

fn on_gateway(ui: &AppWindow, ev: gateway::GwEvent) {
    match ev {
        gateway::GwEvent::Connecting => {
            ui.set_live(false);
            ui.set_status_text("Connecting...".into());
        }
        gateway::GwEvent::Ready => {
            ui.set_live(true);
            ui.set_status_text("Live".into());
        }
        gateway::GwEvent::AuthFailed => {
            logout(ui, Some("Your session has expired. Please sign in again.".into()));
        }
        gateway::GwEvent::Dispatch(t, d) => match t.as_str() {
            "MESSAGE_CREATE" => on_message_create(ui, &d),
            "MESSAGE_UPDATE" => on_message_update(&d),
            "MESSAGE_DELETE" => on_message_delete(&d),
            "GUILD_CREATE" | "GUILD_DELETE" => load_guilds(ui),
            _ => {}
        },
    }
}

fn on_message_create(ui: &AppWindow, d: &Value) {
    let channel_id = d["channel_id"].as_str().unwrap_or_default();
    let changed = with_state(|s| {
        if s.channel.as_deref() != Some(channel_id) {
            return false;
        }
        let row = row_from(d);
        if s.rows.iter().any(|r| r.id == row.id) {
            return false;
        }
        if let Some(nonce) = d["nonce"].as_str() {
            if let Some(i) = s.rows.iter().position(|r| r.pending && r.nonce.as_deref() == Some(nonce)) {
                s.rows[i] = row;
                let item = item_for(&s.rows, i);
                s.messages.set_row_data(i, item);
                return false;
            }
        }
        s.rows.push(row);
        let i = s.rows.len() - 1;
        s.messages.push(item_for(&s.rows, i));
        true
    })
    .unwrap_or(false);
    if changed && ui.get_page() == PAGE_CHAT {
        scroll_bottom_soon(ui);
    }
}

fn on_message_update(d: &Value) {
    let Some(id) = d["id"].as_str() else { return };
    let Some(content) = d["content"].as_str() else { return };
    with_state(|s| {
        if s.channel.as_deref() != d["channel_id"].as_str() {
            return;
        }
        if let Some(i) = s.rows.iter().position(|r| r.id == id) {
            s.rows[i].content = content.to_string();
            let item = item_for(&s.rows, i);
            s.messages.set_row_data(i, item);
        }
    });
}

fn on_message_delete(d: &Value) {
    let Some(id) = d["id"].as_str() else { return };
    with_state(|s| {
        if let Some(i) = s.rows.iter().position(|r| r.id == id) {
            s.rows.remove(i);
            s.messages.remove(i);
            if i < s.rows.len() {
                let item = item_for(&s.rows, i);
                s.messages.set_row_data(i, item);
            }
        }
    });
}

// ---------------------------------------------------------------- guilds & channels

fn initials(name: &str) -> String {
    let mut out = String::new();
    for word in name.split_whitespace().take(2) {
        if let Some(c) = word.chars().next() {
            out.extend(c.to_uppercase());
        }
    }
    if out.is_empty() {
        "?".into()
    } else {
        out
    }
}

fn load_guilds(ui: &AppWindow) {
    let gen = current_generation();
    let Some(client) = client(Some(gen)) else { return };
    let w = ui.as_weak();
    spawn_bg(
        move || client.guilds(),
        move |result| {
            let Some(ui) = w.upgrade() else { return };
            if current_generation() != gen {
                return;
            }
            match result {
                Ok(list) => {
                    let mut items = vec![GuildItem {
                        id: DMS.into(),
                        name: "Direct Messages".into(),
                        initials: "DM".into(),
                    }];
                    for g in &list {
                        let name = g["name"].as_str().unwrap_or("Server");
                        items.push(GuildItem {
                            id: g["id"].as_str().unwrap_or_default().into(),
                            name: name.into(),
                            initials: initials(name).into(),
                        });
                    }
                    with_state(|s| s.guilds.set_vec(items));
                }
                Err(e) => report_error(&ui, &e),
            }
        },
    );
}

fn guild_name(id: &str) -> String {
    if id == DMS {
        return "Direct Messages".into();
    }
    with_state(|s| s.guilds.iter().find(|g| g.id == id).map(|g| g.name.to_string()))
        .flatten()
        .unwrap_or_else(|| "Server".into())
}

fn snowflake_key(id: &str) -> (usize, String) {
    (id.len(), id.to_string())
}

fn dm_name(c: &Value) -> String {
    if let Some(n) = c["name"].as_str().filter(|n| !n.is_empty()) {
        return n.to_string();
    }
    if c["type"].as_i64() == Some(999) {
        return "Notes".into();
    }
    let names: Vec<String> = c["recipients"]
        .as_array()
        .map(|r| r.iter().map(api::user_display).collect())
        .unwrap_or_default();
    if names.is_empty() {
        "Direct Message".into()
    } else {
        names.join(", ")
    }
}

fn chan_pos(c: &Value) -> i64 {
    c["position"].as_i64().unwrap_or(0)
}

fn chan_text_like(c: &Value) -> bool {
    matches!(c["type"].as_i64(), Some(0) | Some(5))
}

fn chan_sort_key(c: &Value) -> (i64, (usize, String)) {
    (chan_pos(c), snowflake_key(c["id"].as_str().unwrap_or_default()))
}

fn chan_item(c: &Value) -> ChannelItem {
    ChannelItem {
        id: c["id"].as_str().unwrap_or_default().into(),
        name: c["name"].as_str().unwrap_or("channel").into(),
        kind: c["type"].as_i64().unwrap_or(0) as i32,
        header: false,
    }
}

fn chan_children<'a>(list: &'a [Value], parent: Option<&str>) -> Vec<&'a Value> {
    let mut v: Vec<&'a Value> = list
        .iter()
        .filter(|c| chan_text_like(c) && c["parent_id"].as_str() == parent)
        .collect();
    v.sort_by_key(|c| chan_sort_key(c));
    v
}

fn arrange_guild_channels(list: &[Value]) -> Vec<ChannelItem> {
    let mut cats: Vec<&Value> = list.iter().filter(|c| c["type"].as_i64() == Some(4)).collect();
    cats.sort_by_key(|c| chan_sort_key(c));
    let mut out: Vec<ChannelItem> = chan_children(list, None).into_iter().map(chan_item).collect();
    // Channels whose parent category is unknown still show up.
    let cat_ids: Vec<&str> = cats.iter().filter_map(|c| c["id"].as_str()).collect();
    for c in list.iter() {
        if !chan_text_like(c) {
            continue;
        }
        if let Some(p) = c["parent_id"].as_str() {
            if !cat_ids.contains(&p) {
                out.push(chan_item(c));
            }
        }
    }
    for cat in cats {
        let kids = chan_children(list, cat["id"].as_str());
        if kids.is_empty() {
            continue;
        }
        out.push(ChannelItem {
            id: cat["id"].as_str().unwrap_or_default().into(),
            name: cat["name"].as_str().unwrap_or("").to_uppercase().into(),
            kind: 4,
            header: true,
        });
        out.extend(kids.into_iter().map(chan_item));
    }
    out
}

fn select_guild(ui: &AppWindow, id: String) {
    let gen = current_generation();
    let Some(client) = client(Some(gen)) else { return };
    with_state(|s| {
        s.guild = id.clone();
        s.channels.set_vec(Vec::new());
        if id != DMS {
            if let Some(gw) = &s.gateway {
                gw.activate_guild(&id);
            }
        }
    });
    ui.set_selected_guild(id.clone().into());
    ui.set_selected_guild_name(guild_name(&id).into());
    ui.set_channels_loading(true);
    let w = ui.as_weak();
    let gid = id.clone();
    spawn_bg(
        move || {
            if gid == DMS {
                client.private_channels().map(|mut list| {
                    list.sort_by_key(|c| {
                        std::cmp::Reverse(snowflake_key(
                            c["last_message_id"].as_str().or(c["id"].as_str()).unwrap_or_default(),
                        ))
                    });
                    list.iter()
                        .map(|c| ChannelItem {
                            id: c["id"].as_str().unwrap_or_default().into(),
                            name: dm_name(c).into(),
                            kind: c["type"].as_i64().unwrap_or(1) as i32,
                            header: false,
                        })
                        .collect::<Vec<_>>()
                })
            } else {
                client.guild_channels(&gid).map(|list| arrange_guild_channels(&list))
            }
        },
        move |result| {
            let Some(ui) = w.upgrade() else { return };
            if current_generation() != gen || with_state(|s| s.guild != id).unwrap_or(true) {
                return;
            }
            ui.set_channels_loading(false);
            match result {
                Ok(items) => {
                    if items.is_empty() {
                        toast(&ui, if id == DMS { "No direct messages yet." } else { "No text channels here." });
                    }
                    with_state(|s| s.channels.set_vec(items));
                }
                Err(e) => report_error(&ui, &e),
            }
        },
    );
}

// ---------------------------------------------------------------- messages

fn open_channel(ui: &AppWindow, id: String, name: String) {
    let is_dm = with_state(|s| s.guild == DMS).unwrap_or(true);
    with_state(|s| {
        s.channel = Some(id.clone());
        s.rows.clear();
        s.messages.set_vec(Vec::new());
    });
    ui.set_channel_name((if is_dm { name } else { format!("#{name}") }).into());
    ui.set_draft(SharedString::default());
    ui.set_can_load_older(false);
    ui.set_page(PAGE_CHAT);
    load_messages(ui, id, None);
}

fn row_from(m: &Value) -> Row {
    let mut content = m["content"].as_str().unwrap_or_default().to_string();
    let attachments = m["attachments"].as_array().map(|a| a.len()).unwrap_or(0);
    if attachments > 0 {
        let note = if attachments == 1 { "[1 attachment]".to_string() } else { format!("[{attachments} attachments]") };
        content = if content.is_empty() { note } else { format!("{content}\n{note}") };
    }
    if content.is_empty() && m["embeds"].as_array().map(|e| !e.is_empty()).unwrap_or(false) {
        content = "[embed]".into();
    }
    if content.is_empty() && m["sticker_items"].as_array().map(|e| !e.is_empty()).unwrap_or(false) {
        content = "[sticker]".into();
    }
    Row {
        id: m["id"].as_str().unwrap_or_default().to_string(),
        author_id: m["author"]["id"].as_str().unwrap_or_default().to_string(),
        author: api::user_display(&m["author"]),
        content,
        epoch: m["timestamp"].as_str().and_then(parse_iso).unwrap_or(0),
        nonce: m["nonce"].as_str().map(str::to_string),
        pending: false,
    }
}

const TINTS: [(u8, u8, u8); 8] = [
    (0xD0, 0x42, 0x2C),
    (0x58, 0x65, 0xF2),
    (0x23, 0xA5, 0x5A),
    (0xC9, 0x8A, 0x1A),
    (0xEB, 0x45, 0x9E),
    (0x2F, 0x8F, 0xAB),
    (0x8E, 0x44, 0xAD),
    (0xD3, 0x65, 0x1B),
];

fn tint_for(id: &str) -> Color {
    let h = id.bytes().fold(7u32, |a, b| a.wrapping_mul(31).wrapping_add(b as u32));
    let (r, g, b) = TINTS[(h as usize) % TINTS.len()];
    Color::from_rgb_u8(r, g, b)
}

fn item_for(rows: &[Row], i: usize) -> MessageItem {
    let r = &rows[i];
    let grouped = i > 0 && {
        let p = &rows[i - 1];
        p.author_id == r.author_id && (r.epoch - p.epoch).abs() < 7 * 60
    };
    MessageItem {
        id: r.id.clone().into(),
        author: r.author.clone().into(),
        initials: initials(&r.author).into(),
        content: r.content.clone().into(),
        time: format_time(r.epoch).into(),
        tint: tint_for(&r.author_id),
        grouped,
        pending: r.pending,
    }
}

fn scroll_bottom_soon(ui: &AppWindow) {
    let w = ui.as_weak();
    Timer::single_shot(Duration::from_millis(40), move || {
        if let Some(ui) = w.upgrade() {
            ui.invoke_scroll_to_bottom();
        }
    });
}

fn load_messages(ui: &AppWindow, channel: String, before: Option<String>) {
    if ui.get_messages_loading() {
        return;
    }
    let gen = current_generation();
    let Some(client) = client(Some(gen)) else { return };
    ui.set_messages_loading(true);
    let w = ui.as_weak();
    let ch = channel.clone();
    let older = before.is_some();
    spawn_bg(
        move || client.messages(&ch, before.as_deref(), PAGE_SIZE),
        move |result| {
            let Some(ui) = w.upgrade() else { return };
            ui.set_messages_loading(false);
            if current_generation() != gen || with_state(|s| s.channel.as_deref() != Some(channel.as_str())).unwrap_or(true) {
                return;
            }
            match result {
                Ok(mut list) => {
                    let full_page = list.len() as u32 >= PAGE_SIZE;
                    list.reverse(); // API returns newest first
                    let batch: Vec<Row> = list.iter().map(row_from).collect();
                    with_state(|s| {
                        let existing: std::collections::HashSet<String> = s.rows.iter().map(|r| r.id.clone()).collect();
                        let batch: Vec<Row> = batch.into_iter().filter(|r| !existing.contains(&r.id)).collect();
                        if older {
                            let n = batch.len();
                            let mut rows = batch;
                            rows.extend(s.rows.drain(..));
                            s.rows = rows;
                            for i in 0..n {
                                s.messages.insert(i, item_for(&s.rows, i));
                            }
                            if n < s.rows.len() {
                                let item = item_for(&s.rows, n);
                                s.messages.set_row_data(n, item);
                            }
                        } else {
                            s.rows = batch;
                            let items: Vec<MessageItem> = (0..s.rows.len()).map(|i| item_for(&s.rows, i)).collect();
                            s.messages.set_vec(items);
                        }
                    });
                    ui.set_can_load_older(full_page);
                    if !older {
                        scroll_bottom_soon(&ui);
                    }
                }
                Err(e) => report_error(&ui, &e),
            }
        },
    );
}

fn send_message(ui: &AppWindow) {
    let text = ui.get_draft().trim().to_string();
    if text.is_empty() {
        return;
    }
    let gen = current_generation();
    let Some(client) = client(Some(gen)) else { return };
    let prepared = with_state(|s| {
        let channel = s.channel.clone()?;
        s.nonce_counter += 1;
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let nonce = format!("{}{:04}", now, s.nonce_counter % 10_000);
        let (me_id, me_name) = s
            .session
            .as_ref()
            .map(|x| (x.user_id.clone(), x.display.clone()))
            .unwrap_or_default();
        s.rows.push(Row {
            id: format!("pending-{nonce}"),
            author_id: me_id,
            author: me_name,
            content: text.clone(),
            epoch: (now / 1000) as i64,
            nonce: Some(nonce.clone()),
            pending: true,
        });
        let i = s.rows.len() - 1;
        s.messages.push(item_for(&s.rows, i));
        Some((channel, nonce))
    })
    .flatten();
    let Some((channel, nonce)) = prepared else { return };
    ui.set_draft(SharedString::default());
    scroll_bottom_soon(ui);
    let w = ui.as_weak();
    let ch = channel.clone();
    let n = nonce.clone();
    let original = text.clone();
    spawn_bg(
        move || client.send_message(&ch, &text, &n),
        move |result| {
            let Some(ui) = w.upgrade() else { return };
            if current_generation() != gen {
                return;
            }
            with_state(|s| {
                if s.channel.as_deref() != Some(channel.as_str()) {
                    return;
                }
                let Some(i) = s.rows.iter().position(|r| r.pending && r.nonce.as_deref() == Some(nonce.as_str())) else {
                    return;
                };
                match &result {
                    Ok(m) => {
                        let row = row_from(m);
                        if s.rows.iter().any(|r| r.id == row.id) {
                            s.rows.remove(i);
                            s.messages.remove(i);
                        } else {
                            s.rows[i] = row;
                            let item = item_for(&s.rows, i);
                            s.messages.set_row_data(i, item);
                        }
                    }
                    Err(_) => {
                        s.rows.remove(i);
                        s.messages.remove(i);
                    }
                }
            });
            if let Err(e) = result {
                if api::is_unauthorized(&e) {
                    logout(&ui, Some(e));
                } else {
                    if ui.get_draft().is_empty() {
                        ui.set_draft(original.clone().into());
                    }
                    toast(&ui, &format!("Message not sent: {e}"));
                }
            }
        },
    );
}

// ---------------------------------------------------------------- time

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Parse an ISO 8601 timestamp like 2026-12-11T22:22:24.123+00:00 into Unix seconds.
fn parse_iso(ts: &str) -> Option<i64> {
    let num = |a: usize, l: usize| -> Option<i64> { ts.get(a..a + l)?.parse::<i64>().ok() };
    let (y, mo, d, h, mi, s) = (num(0, 4)?, num(5, 2)?, num(8, 2)?, num(11, 2)?, num(14, 2)?, num(17, 2)?);
    let rest = ts.get(19..).unwrap_or("");
    let rest = rest.trim_start_matches(|c: char| c == '.' || c.is_ascii_digit());
    let offset = match rest.chars().next() {
        Some(sign @ ('+' | '-')) => {
            let oh = rest.get(1..3).and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
            let om = rest.get(4..6).and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
            let o = oh * 3600 + om * 60;
            if sign == '-' {
                -o
            } else {
                o
            }
        }
        _ => 0,
    };
    Some(days_from_civil(y, mo, d) * 86_400 + h * 3600 + mi * 60 + s - offset)
}

fn local_parts(epoch: i64) -> (i32, i32, i32, i32, i32) {
    // SAFETY: localtime_r writes into the tm we own; time_t is a plain integer.
    unsafe {
        let t: libc::time_t = epoch as libc::time_t;
        let mut tm: libc::tm = std::mem::zeroed();
        libc::localtime_r(&t, &mut tm);
        (tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday, tm.tm_hour, tm.tm_min)
    }
}

fn format_time(epoch: i64) -> String {
    if epoch <= 0 {
        return String::new();
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let (y, mo, d, h, mi) = local_parts(epoch);
    let (ny, nmo, nd, _, _) = local_parts(now);
    if (y, mo, d) == (ny, nmo, nd) {
        format!("Today at {h:02}:{mi:02}")
    } else {
        format!("{y}-{mo:02}-{d:02} {h:02}:{mi:02}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iso_parsing() {
        assert_eq!(parse_iso("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(parse_iso("2026-12-11T22:22:24.123+00:00"), Some(1_797_027_744));
        assert_eq!(parse_iso("2026-12-11T23:22:24+01:00"), Some(1_797_027_744));
    }

    #[test]
    fn server_normalising() {
        assert_eq!(api::normalize_server(" zunochat-app.onrender.com/ "), "https://zunochat-app.onrender.com");
        assert_eq!(api::normalize_server(""), "https://zunochat-app.onrender.com");
    }

    #[test]
    fn guild_channel_order() {
        let list: Vec<Value> = serde_json::from_str(
            r#"[{"id":"10","type":4,"name":"Talk","position":1},
                {"id":"11","type":0,"name":"general","position":0,"parent_id":"10"},
                {"id":"12","type":0,"name":"lobby","position":0},
                {"id":"13","type":2,"name":"voice","position":0,"parent_id":"10"}]"#,
        )
        .unwrap();
        let out = arrange_guild_channels(&list);
        let names: Vec<String> = out.iter().map(|c| c.name.to_string()).collect();
        assert_eq!(names, vec!["lobby", "TALK", "general"]);
    }
}
