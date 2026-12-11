// SPDX-License-Identifier: AGPL-3.0-or-later
//! Minimal blocking REST client for a Fluxer-based Zuno server.
//!
//! Routes, auth header and payloads are taken from the Fluxer source
//! (github.com/fluxerapp/fluxer):
//!  - API is mounted at `/v1` under the instance's `endpoints.api`
//!    (fluxer_api/src/api/App.ts: `app.route('/v1', routes)`), discovered via
//!    `GET /.well-known/fluxer`.
//!  - Session tokens go in the raw `Authorization` header with no scheme
//!    (fluxer_api/src/api/middleware/UserMiddleware.ts `parseAuthHeader`).
//!  - `POST /auth/login` {email, password} -> {token, user_id, user} or
//!    {mfa: true, ticket, ...} (packages/schema/src/domains/auth/AuthSchemas.ts).

use serde_json::{json, Value};
use std::time::Duration;

/// The one place the default Zuno server lives.
pub const DEFAULT_SERVER: &str = "https://zunochat-app.onrender.com/";

const USER_AGENT: &str = "ZunoPhoenix/0.1 (Android; Rust)";

#[derive(Clone, Debug)]
pub struct Endpoints {
    /// e.g. https://host/api/v1
    pub api: String,
    /// e.g. wss://host/gateway
    pub gateway: String,
}

pub enum LoginResult {
    Ok { token: String, user_id: String, display: String },
    MfaRequired,
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(30))
        .timeout(Duration::from_secs(90))
        .user_agent(USER_AGENT)
        .build()
}

/// Normalise what the user typed into `https://host` (no trailing slash).
pub fn normalize_server(input: &str) -> String {
    let mut s = input.trim().to_string();
    if s.is_empty() {
        s = DEFAULT_SERVER.to_string();
    }
    if !s.starts_with("http://") && !s.starts_with("https://") {
        s = format!("https://{s}");
    }
    while s.ends_with('/') {
        s.pop();
    }
    s
}

fn readable_error(err: ureq::Error) -> String {
    match err {
        ureq::Error::Status(code, resp) => {
            let body: Value = resp.into_json().unwrap_or(Value::Null);
            let detail = body["errors"][0]["message"]
                .as_str()
                .or_else(|| body["message"].as_str())
                .map(str::to_string);
            match (code, detail) {
                (401, _) => "Your session has expired. Please sign in again.".into(),
                (429, _) => "Too many requests. Wait a moment and try again.".into(),
                (_, Some(d)) => d,
                (c, None) => format!("The server answered with error {c}."),
            }
        }
        ureq::Error::Transport(t) => format!("Can't reach the server ({}).", t.kind()),
    }
}

pub fn is_unauthorized(msg: &str) -> bool {
    msg.starts_with("Your session has expired")
}

/// Read `/.well-known/fluxer` to learn the API and gateway URLs.
pub fn discover(server: &str) -> Result<Endpoints, String> {
    let base = normalize_server(server);
    let host_ws = base.replacen("https://", "wss://", 1).replacen("http://", "ws://", 1);
    let fallback = Endpoints { api: format!("{base}/api/v1"), gateway: format!("{host_ws}/gateway") };
    match agent().get(&format!("{base}/.well-known/fluxer")).call() {
        Ok(resp) => {
            let v: Value = resp.into_json().map_err(|e| e.to_string())?;
            let api = v["endpoints"]["api_client"]
                .as_str()
                .or_else(|| v["endpoints"]["api"].as_str())
                .map(|a| format!("{}/v1", a.trim_end_matches('/')))
                .unwrap_or(fallback.api);
            let gateway = v["endpoints"]["gateway"]
                .as_str()
                .map(|g| g.trim_end_matches('/').to_string())
                .unwrap_or(fallback.gateway);
            Ok(Endpoints { api, gateway })
        }
        Err(ureq::Error::Status(404, _)) => Ok(fallback),
        Err(e) => Err(readable_error(e)),
    }
}

pub fn login(ep: &Endpoints, email: &str, password: &str) -> Result<LoginResult, String> {
    let resp = agent()
        .post(&format!("{}/auth/login", ep.api))
        .send_json(json!({ "email": email.trim(), "password": password }))
        .map_err(readable_error)?;
    let v: Value = resp.into_json().map_err(|e| e.to_string())?;
    if v["mfa"].as_bool() == Some(true) {
        return Ok(LoginResult::MfaRequired);
    }
    let token = v["token"].as_str().ok_or("The server did not return a session token.")?;
    let user_id = v["user_id"].as_str().unwrap_or_default().to_string();
    Ok(LoginResult::Ok { token: token.to_string(), user_id, display: user_display(&v["user"]) })
}

pub fn user_display(u: &Value) -> String {
    u["global_name"]
        .as_str()
        .filter(|s| !s.is_empty())
        .or_else(|| u["username"].as_str())
        .unwrap_or("Unknown")
        .to_string()
}

pub struct Client {
    pub ep: Endpoints,
    token: String,
    agent: ureq::Agent,
}

impl Client {
    pub fn new(ep: Endpoints, token: String) -> Self {
        Client { ep, token, agent: agent() }
    }

    fn get(&self, path: &str) -> Result<Value, String> {
        self.agent
            .get(&format!("{}{}", self.ep.api, path))
            .set("Authorization", &self.token)
            .call()
            .map_err(readable_error)?
            .into_json()
            .map_err(|e| e.to_string())
    }

    pub fn me(&self) -> Result<Value, String> {
        self.get("/users/@me")
    }

    /// GET /users/@me/guilds
    pub fn guilds(&self) -> Result<Vec<Value>, String> {
        Ok(self.get("/users/@me/guilds")?.as_array().cloned().unwrap_or_default())
    }

    /// GET /users/@me/channels (DMs and group DMs)
    pub fn private_channels(&self) -> Result<Vec<Value>, String> {
        Ok(self.get("/users/@me/channels")?.as_array().cloned().unwrap_or_default())
    }

    /// GET /guilds/:guild_id/channels
    pub fn guild_channels(&self, guild_id: &str) -> Result<Vec<Value>, String> {
        Ok(self.get(&format!("/guilds/{guild_id}/channels"))?.as_array().cloned().unwrap_or_default())
    }

    /// GET /channels/:channel_id/messages?limit=&before=  (newest first)
    pub fn messages(&self, channel_id: &str, before: Option<&str>, limit: u32) -> Result<Vec<Value>, String> {
        let mut path = format!("/channels/{channel_id}/messages?limit={limit}");
        if let Some(b) = before {
            path.push_str(&format!("&before={b}"));
        }
        Ok(self.get(&path)?.as_array().cloned().unwrap_or_default())
    }

    /// POST /channels/:channel_id/messages {content, nonce}
    pub fn send_message(&self, channel_id: &str, content: &str, nonce: &str) -> Result<Value, String> {
        self.agent
            .post(&format!("{}/channels/{channel_id}/messages", self.ep.api))
            .set("Authorization", &self.token)
            .send_json(json!({ "content": content, "nonce": nonce }))
            .map_err(readable_error)?
            .into_json()
            .map_err(|e| e.to_string())
    }

    /// POST /auth/logout (204)
    pub fn logout(&self) -> Result<(), String> {
        self.agent
            .post(&format!("{}/auth/logout", self.ep.api))
            .set("Authorization", &self.token)
            .call()
            .map(|_| ())
            .map_err(readable_error)
    }
}
