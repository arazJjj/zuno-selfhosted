// SPDX-License-Identifier: AGPL-3.0-or-later
//! Tiny on-device storage in the app's private files directory.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Session {
    pub server: String,
    pub api: String,
    pub gateway: String,
    pub token: String,
    pub user_id: String,
    pub display: String,
}

pub struct Store {
    dir: PathBuf,
}

impl Store {
    pub fn new(dir: PathBuf) -> Store {
        let _ = std::fs::create_dir_all(&dir);
        Store { dir }
    }

    fn path(&self, name: &str) -> PathBuf {
        self.dir.join(name)
    }

    fn write_private(path: &Path, data: &[u8]) {
        let tmp = path.with_extension("tmp");
        if std::fs::write(&tmp, data).is_ok() {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600));
            }
            let _ = std::fs::rename(&tmp, path);
        }
    }

    pub fn welcome_seen(&self) -> bool {
        self.path("welcome_seen").exists()
    }

    pub fn set_welcome_seen(&self) {
        Self::write_private(&self.path("welcome_seen"), b"1");
    }

    pub fn last_server(&self) -> Option<String> {
        std::fs::read_to_string(self.path("server")).ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
    }

    pub fn set_last_server(&self, server: &str) {
        Self::write_private(&self.path("server"), server.as_bytes());
    }

    pub fn session(&self) -> Option<Session> {
        let raw = std::fs::read(self.path("session.json")).ok()?;
        let s: Session = serde_json::from_slice(&raw).ok()?;
        if s.token.is_empty() || s.api.is_empty() {
            None
        } else {
            Some(s)
        }
    }

    pub fn save_session(&self, s: &Session) {
        if let Ok(raw) = serde_json::to_vec(s) {
            Self::write_private(&self.path("session.json"), &raw);
        }
    }

    pub fn clear_session(&self) {
        let _ = std::fs::remove_file(self.path("session.json"));
    }
}
