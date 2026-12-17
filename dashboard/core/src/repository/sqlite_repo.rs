use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use crate::domain::version::{AppRecord, AppVersion, DomainError, VersionState};
use crate::repository::traits::VersionRepository;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthUserRecord {
    pub id: String,
    pub email: String,
    pub name: String,
    pub role: String,
    pub avatar_url: String,
}

fn hash_password(password: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"dashboard-auth-salt:");
    hasher.update(password.as_bytes());
    format!("{:x}", hasher.finalize())
}

fn current_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub struct SqliteVersionRepository {
    conn: Mutex<Connection>,
}

impl SqliteVersionRepository {
    pub fn open(db_path: &Path) -> Result<Self, DomainError> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| DomainError::Storage(e.to_string()))?;
        }
        let conn = Connection::open(db_path).map_err(|e| DomainError::Storage(e.to_string()))?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE IF NOT EXISTS artifacts (
                name TEXT PRIMARY KEY,
                label TEXT NOT NULL,
                exposed_module TEXT NOT NULL DEFAULT './App',
                description TEXT NOT NULL DEFAULT '',
                icon TEXT NOT NULL DEFAULT '',
                color TEXT NOT NULL DEFAULT '#2563eb',
                owner TEXT NOT NULL DEFAULT '',
                tags_json TEXT NOT NULL DEFAULT '[]',
                active_version TEXT NOT NULL DEFAULT '',
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS artifact_versions (
                id TEXT PRIMARY KEY,
                artifact_name TEXT NOT NULL,
                version TEXT NOT NULL,
                state TEXT NOT NULL,
                bundle_path TEXT NOT NULL,
                bundle_hash TEXT NOT NULL,
                file_count INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL,
                UNIQUE(artifact_name, version),
                FOREIGN KEY(artifact_name) REFERENCES artifacts(name) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                name TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'user',
                avatar_url TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                expires_at INTEGER NOT NULL,
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            ",
        )
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        let user_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))
            .unwrap_or(0);
        if user_count == 0 {
            let now = current_ms();
            let _ = conn.execute(
                "INSERT INTO users (id, email, password_hash, name, role, avatar_url, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    "u-001",
                    "admin@dashboard.vn",
                    hash_password("admin123"),
                    "Võ Tiến Đạt",
                    "admin",
                    "",
                    now
                ],
            );
            let _ = conn.execute(
                "INSERT INTO users (id, email, password_hash, name, role, avatar_url, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    "u-002",
                    "user@dashboard.vn",
                    hash_password("user123"),
                    "Thư ký HĐQT",
                    "editor",
                    "",
                    now
                ],
            );
        }

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn authenticate(&self, email: &str, password: &str) -> Result<(String, AuthUserRecord), DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        let normalized = email.trim().to_lowercase();
        let row: Option<(String, String, String, String, String, String)> = conn
            .query_row(
                "SELECT id, email, password_hash, name, role, avatar_url FROM users WHERE lower(email) = ?1",
                params![normalized],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .optional()
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        let Some((id, user_email, pw_hash, name, role, avatar_url)) = row else {
            return Err(DomainError::InvalidPayload("Email hoặc mật khẩu không đúng.".to_string()));
        };
        if pw_hash != hash_password(password) {
            return Err(DomainError::InvalidPayload("Email hoặc mật khẩu không đúng.".to_string()));
        }

        let now = current_ms();
        let token_seed = format!("{id}:{now}:{}", pw_hash);
        let token = hash_password(&token_seed);
        let expires_at = now + 7 * 24 * 60 * 60 * 1000;
        conn.execute(
            "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)",
            params![token, id, now, expires_at],
        )
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        Ok((
            token,
            AuthUserRecord {
                id,
                email: user_email,
                name,
                role,
                avatar_url,
            },
        ))
    }

    pub fn get_session_user(&self, token: &str) -> Result<Option<AuthUserRecord>, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        let now = current_ms();
        conn.query_row(
            "SELECT u.id, u.email, u.name, u.role, u.avatar_url
             FROM sessions s
             JOIN users u ON u.id = s.user_id
             WHERE s.token = ?1 AND s.expires_at > ?2",
            params![token, now],
            |r| {
                Ok(AuthUserRecord {
                    id: r.get(0)?,
                    email: r.get(1)?,
                    name: r.get(2)?,
                    role: r.get(3)?,
                    avatar_url: r.get(4)?,
                })
            },
        )
        .optional()
        .map_err(|e| DomainError::Storage(e.to_string()))
    }

    pub fn delete_session(&self, token: &str) -> Result<(), DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        conn.execute("DELETE FROM sessions WHERE token = ?1", params![token])
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        Ok(())
    }

    fn row_to_app(row: &rusqlite::Row<'_>) -> rusqlite::Result<AppRecord> {
        let tags_json: String = row.get("tags_json")?;
        let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
        Ok(AppRecord {
            name: row.get("name")?,
            label: row.get("label")?,
            exposed_module: row.get("exposed_module")?,
            description: row.get("description")?,
            icon: row.get("icon")?,
            color: row.get("color")?,
            owner: row.get("owner")?,
            tags,
            active_version: row.get("active_version")?,
            updated_at: row.get("updated_at")?,
        })
    }

    fn row_to_version(row: &rusqlite::Row<'_>) -> rusqlite::Result<AppVersion> {
        let state_str: String = row.get("state")?;
        let count_i64: i64 = row.get("file_count")?;
        Ok(AppVersion {
            id: row.get("id")?,
            app_name: row.get("artifact_name")?,
            version: row.get("version")?,
            state: VersionState::from_db(&state_str),
            bundle_path: row.get("bundle_path")?,
            bundle_hash: row.get("bundle_hash")?,
            file_count: count_i64.max(0) as usize,
            created_at: row.get("created_at")?,
        })
    }
}

impl VersionRepository for SqliteVersionRepository {
    fn list_apps(&self) -> Result<Vec<AppRecord>, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        let mut stmt = conn
            .prepare("SELECT * FROM artifacts ORDER BY label ASC")
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        let rows = stmt
            .query_map([], Self::row_to_app)
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| DomainError::Storage(e.to_string()))?);
        }
        Ok(out)
    }

    fn get_app(&self, name: &str) -> Result<Option<AppRecord>, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        conn.query_row("SELECT * FROM artifacts WHERE name = ?1", params![name], Self::row_to_app)
            .optional()
            .map_err(|e| DomainError::Storage(e.to_string()))
    }

    fn list_versions(&self, app_name: &str) -> Result<Vec<AppVersion>, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        let mut stmt = conn
            .prepare("SELECT * FROM artifact_versions WHERE artifact_name = ?1 ORDER BY created_at DESC")
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        let rows = stmt
            .query_map(params![app_name], Self::row_to_version)
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| DomainError::Storage(e.to_string()))?);
        }
        Ok(out)
    }

    fn get_version(&self, app_name: &str, version: &str) -> Result<Option<AppVersion>, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        conn.query_row(
            "SELECT * FROM artifact_versions WHERE artifact_name = ?1 AND version = ?2",
            params![app_name, version],
            Self::row_to_version,
        )
        .optional()
        .map_err(|e| DomainError::Storage(e.to_string()))
    }

    fn save_new_version_and_activate(
        &self,
        app: &AppRecord,
        version: &AppVersion,
    ) -> Result<(), DomainError> {
        let mut conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        let tx = conn.transaction().map_err(|e| DomainError::Storage(e.to_string()))?;
        let tags_json = serde_json::to_string(&app.tags).unwrap_or_else(|_| "[]".to_string());

        tx.execute(
            "INSERT INTO artifacts (name, label, exposed_module, description, icon, color, owner, tags_json, active_version, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(name) DO UPDATE SET
                label = excluded.label,
                exposed_module = excluded.exposed_module,
                description = excluded.description,
                icon = excluded.icon,
                color = excluded.color,
                owner = excluded.owner,
                tags_json = excluded.tags_json,
                active_version = excluded.active_version,
                updated_at = excluded.updated_at",
            params![
                app.name,
                app.label,
                app.exposed_module,
                app.description,
                app.icon,
                app.color,
                app.owner,
                tags_json,
                version.version,
                app.updated_at,
            ],
        )
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        tx.execute(
            "UPDATE artifact_versions SET state = 'archived' WHERE artifact_name = ?1 AND state = 'active'",
            params![app.name],
        )
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        tx.execute(
            "INSERT INTO artifact_versions (id, artifact_name, version, state, bundle_path, bundle_hash, file_count, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                version.id,
                version.app_name,
                version.version,
                version.state.as_str(),
                version.bundle_path,
                version.bundle_hash,
                version.file_count as i64,
                version.created_at,
            ],
        )
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        tx.commit().map_err(|e| DomainError::Storage(e.to_string()))
    }

    fn activate_version(&self, app_name: &str, version: &str, now: i64) -> Result<(), DomainError> {
        let mut conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        let tx = conn.transaction().map_err(|e| DomainError::Storage(e.to_string()))?;

        let updated = tx
            .execute(
                "UPDATE artifact_versions SET state = 'active' WHERE artifact_name = ?1 AND version = ?2",
                params![app_name, version],
            )
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        if updated == 0 {
            return Err(DomainError::VersionNotFound {
                app: app_name.to_string(),
                version: version.to_string(),
            });
        }

        tx.execute(
            "UPDATE artifact_versions SET state = 'archived' WHERE artifact_name = ?1 AND version != ?2",
            params![app_name, version],
        )
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        tx.execute(
            "UPDATE artifacts SET active_version = ?1, updated_at = ?2 WHERE name = ?3",
            params![version, now, app_name],
        )
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        tx.commit().map_err(|e| DomainError::Storage(e.to_string()))
    }

    fn delete_version(&self, app_name: &str, version: &str) -> Result<AppVersion, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        let existing = conn
            .query_row(
                "SELECT * FROM artifact_versions WHERE artifact_name = ?1 AND version = ?2",
                params![app_name, version],
                Self::row_to_version,
            )
            .optional()
            .map_err(|e| DomainError::Storage(e.to_string()))?
            .ok_or_else(|| DomainError::VersionNotFound {
                app: app_name.to_string(),
                version: version.to_string(),
            })?;

        if !existing.state.can_delete() {
            return Err(DomainError::CannotDeleteActiveVersion(version.to_string()));
        }

        conn.execute(
            "DELETE FROM artifact_versions WHERE artifact_name = ?1 AND version = ?2",
            params![app_name, version],
        )
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        Ok(existing)
    }

    fn delete_app(&self, app_name: &str) -> Result<bool, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        let changes = conn
            .execute("DELETE FROM artifacts WHERE name = ?1", params![app_name])
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        Ok(changes > 0)
    }
}
