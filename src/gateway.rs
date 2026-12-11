// SPDX-License-Identifier: AGPL-3.0-or-later
//! Fluxer gateway client on one plain thread (no async runtime).
//!
//! Protocol, from fluxer_gateway (Gleam) in github.com/fluxerapp/fluxer:
//!  - connect `wss://.../gateway?v=1&encoding=json` (gateway/socket.gleam)
//!  - server sends HELLO `{"op":10,"d":{"heartbeat_interval":N}}` (gateway/encode.gleam)
//!  - client sends IDENTIFY `{"op":2,"d":{"token","properties":{"os","browser","device"},"flags"}}`
//!    (gateway/identify.gleam: token + properties{os,browser,device} required)
//!  - heartbeat `{"op":1,"d":<last seq or null>}`, ack op 11 (gateway/socket.gleam)
//!  - dispatch `{"op":0,"t":EVENT,"s":seq,"d":{...}}`
//!  - op 7 reconnect, op 9 invalid session
//!  - op 14 lazy request `{"subscriptions":{"<guild_id>":{"active":true}}}` marks a
//!    guild active so a large guild still delivers its messages (session/subscriptions.gleam)

use serde_json::{json, Value};
use std::net::TcpStream;
use std::sync::mpsc::{self, Receiver, Sender, TryRecvError};
use std::time::{Duration, Instant};
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Message, WebSocket};

pub enum GwEvent {
    Connecting,
    Ready,
    Dispatch(String, Value),
    AuthFailed,
}

pub enum GwCmd {
    ActivateGuild(String),
    Stop,
}

pub struct Gateway {
    tx: Sender<GwCmd>,
}

impl Gateway {
    pub fn start(url: String, token: String, on_event: impl Fn(GwEvent) + Send + 'static) -> Gateway {
        let (tx, rx) = mpsc::channel();
        std::thread::Builder::new()
            .name("zuno-gateway".into())
            .spawn(move || run(url, token, rx, on_event))
            .ok();
        Gateway { tx }
    }

    pub fn activate_guild(&self, guild_id: &str) {
        let _ = self.tx.send(GwCmd::ActivateGuild(guild_id.to_string()));
    }

    pub fn stop(&self) {
        let _ = self.tx.send(GwCmd::Stop);
    }
}

impl Drop for Gateway {
    fn drop(&mut self) {
        let _ = self.tx.send(GwCmd::Stop);
    }
}

enum Outcome {
    Reconnect,
    Stop,
    AuthFailed,
}

fn run(url: String, token: String, rx: Receiver<GwCmd>, on_event: impl Fn(GwEvent)) {
    let sep = if url.contains('?') { '&' } else { '?' };
    let full = format!("{url}{sep}v=1&encoding=json");
    let mut backoff = Duration::from_secs(2);
    let mut active_guild: Option<String> = None;
    loop {
        on_event(GwEvent::Connecting);
        match session(&full, &token, &rx, &on_event, &mut active_guild) {
            Outcome::Stop => return,
            Outcome::AuthFailed => {
                on_event(GwEvent::AuthFailed);
                return;
            }
            Outcome::Reconnect => {}
        }
        // Wait before reconnecting, but stay responsive to Stop.
        let until = Instant::now() + backoff;
        while Instant::now() < until {
            match rx.recv_timeout(Duration::from_millis(250)) {
                Ok(GwCmd::Stop) | Err(mpsc::RecvTimeoutError::Disconnected) => return,
                Ok(GwCmd::ActivateGuild(g)) => active_guild = Some(g),
                Err(mpsc::RecvTimeoutError::Timeout) => {}
            }
        }
        backoff = (backoff * 2).min(Duration::from_secs(30));
    }
}

fn set_read_timeout(ws: &WebSocket<MaybeTlsStream<TcpStream>>, t: Duration) {
    match ws.get_ref() {
        MaybeTlsStream::Plain(s) => {
            let _ = s.set_read_timeout(Some(t));
        }
        MaybeTlsStream::Rustls(s) => {
            let _ = s.get_ref().set_read_timeout(Some(t));
        }
        _ => {}
    }
}

fn lazy_request(guild_id: &str) -> String {
    let mut subs = serde_json::Map::new();
    subs.insert(guild_id.to_string(), json!({ "active": true }));
    json!({ "op": 14, "d": { "subscriptions": Value::Object(subs) } }).to_string()
}

fn session(
    url: &str,
    token: &str,
    rx: &Receiver<GwCmd>,
    on_event: &impl Fn(GwEvent),
    active_guild: &mut Option<String>,
) -> Outcome {
    let mut ws = match tungstenite::connect(url) {
        Ok((ws, _)) => ws,
        Err(_) => return Outcome::Reconnect,
    };
    set_read_timeout(&ws, Duration::from_millis(500));

    let mut seq: Option<i64> = None;
    let mut interval = Duration::from_secs(40);
    let mut next_beat: Option<Instant> = None;
    let mut identified = false;

    loop {
        // Commands from the UI thread.
        loop {
            match rx.try_recv() {
                Ok(GwCmd::Stop) | Err(TryRecvError::Disconnected) => {
                    let _ = ws.close(None);
                    let _ = ws.flush();
                    return Outcome::Stop;
                }
                Ok(GwCmd::ActivateGuild(g)) => {
                    if identified && ws.send(Message::Text(lazy_request(&g))).is_err() {
                        *active_guild = Some(g);
                        return Outcome::Reconnect;
                    }
                    *active_guild = Some(g);
                }
                Err(TryRecvError::Empty) => break,
            }
        }

        if let Some(at) = next_beat {
            if Instant::now() >= at {
                let beat = json!({ "op": 1, "d": seq }).to_string();
                if ws.send(Message::Text(beat)).is_err() {
                    return Outcome::Reconnect;
                }
                next_beat = Some(Instant::now() + interval);
            }
        }

        let msg = match ws.read() {
            Ok(m) => m,
            Err(tungstenite::Error::Io(e))
                if e.kind() == std::io::ErrorKind::WouldBlock || e.kind() == std::io::ErrorKind::TimedOut =>
            {
                continue
            }
            Err(_) => return Outcome::Reconnect,
        };

        let text = match msg {
            Message::Text(t) => t,
            Message::Close(frame) => {
                let code = frame.map(|f| u16::from(f.code)).unwrap_or(1000);
                // 4004 authentication failed (Discord-compatible close codes).
                return if code == 4004 { Outcome::AuthFailed } else { Outcome::Reconnect };
            }
            _ => continue,
        };

        let v: Value = match serde_json::from_str(&text) {
            Ok(v) => v,
            Err(_) => continue,
        };
        match v["op"].as_i64().unwrap_or(-1) {
            10 => {
                let ms = v["d"]["heartbeat_interval"].as_u64().unwrap_or(40_000);
                interval = Duration::from_millis(ms);
                // first beat a little early, then on the interval
                next_beat = Some(Instant::now() + interval / 2);
                let identify = json!({
                    "op": 2,
                    "d": {
                        "token": token,
                        "properties": {
                            "os": "Android",
                            "browser": "Zuno Phoenix",
                            "device": "Zuno Phoenix",
                            "mobile": true
                        },
                        "flags": 0
                    }
                });
                if ws.send(Message::Text(identify.to_string())).is_err() {
                    return Outcome::Reconnect;
                }
                identified = true;
                if let Some(g) = active_guild.as_ref() {
                    let _ = ws.send(Message::Text(lazy_request(g)));
                }
            }
            0 => {
                if let Some(s) = v["s"].as_i64() {
                    seq = Some(s);
                }
                let t = v["t"].as_str().unwrap_or("").to_string();
                if t == "READY" {
                    on_event(GwEvent::Ready);
                } else {
                    let d = v.get("d").cloned().unwrap_or(Value::Null);
                    on_event(GwEvent::Dispatch(t, d));
                }
            }
            1 => {
                let beat = json!({ "op": 1, "d": seq }).to_string();
                if ws.send(Message::Text(beat)).is_err() {
                    return Outcome::Reconnect;
                }
            }
            7 | 9 => return Outcome::Reconnect,
            _ => {}
        }
    }
}
