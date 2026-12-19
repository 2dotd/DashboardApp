use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};

use crate::domain::version::DomainError;

pub type SharedSqliteConn = Arc<Mutex<Connection>>;

pub fn hash_password(password: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"dashboard-auth-salt:");
    hasher.update(password.as_bytes());
    format!("{:x}", hasher.finalize())
}

pub fn current_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn open_sqlite_connection(db_path: &Path) -> Result<SharedSqliteConn, DomainError> {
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
        CREATE TABLE IF NOT EXISTS roles (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS user_roles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT NOT NULL,
            role_id TEXT NOT NULL,
            access_type TEXT NOT NULL DEFAULT 'ALLOW' CHECK(access_type IN ('ALLOW', 'BLOCK')),
            artifact_ids TEXT NOT NULL DEFAULT '[]',
            UNIQUE(user_id, role_id),
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY(role_id) REFERENCES roles(id) ON DELETE CASCADE
        );
        ",
    )
    .map_err(|e| DomainError::Storage(e.to_string()))?;

    let now = current_ms();
    let default_users = [
        ("u-001", "admin@dashboard.vn", hash_password("123456"), "Võ Tiến Đạt", "admin"),
        ("u-002", "user@dashboard.vn", hash_password("123456"), "Thư ký HĐQT", "editor"),
        ("u-003", "user1@dashboard.vn", hash_password("123456"), "Nguyễn Văn An", "editor"),
        ("u-004", "user2@dashboard.vn", hash_password("123456"), "Trần Thị Bình", "editor"),
        ("u-005", "viewer@dashboard.vn", hash_password("123456"), "Lê Minh Châu", "viewer"),
    ];
    for (id, email, pw_hash, name, role) in default_users {
        let _ = conn.execute(
            "INSERT INTO users (id, email, password_hash, name, role, avatar_url, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET password_hash = excluded.password_hash",
            params![id, email, pw_hash, name, role, "", now],
        );
    }

    let role_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM roles", [], |r| r.get(0))
        .unwrap_or(0);
    if role_count == 0 {
        let _ = conn.execute(
            "INSERT INTO roles (id, name, description) VALUES (?1, ?2, ?3)",
            params!["admin", "Administrator", "Toàn quyền quản trị hệ thống"],
        );
        let _ = conn.execute(
            "INSERT INTO roles (id, name, description) VALUES (?1, ?2, ?3)",
            params!["editor", "Editor", "Người dùng chỉnh sửa và sử dụng artifact"],
        );
        let _ = conn.execute(
            "INSERT INTO roles (id, name, description) VALUES (?1, ?2, ?3)",
            params!["viewer", "Viewer", "Người xem chỉ đọc"],
        );
    }

    let user_role_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM user_roles", [], |r| r.get(0))
        .unwrap_or(0);
    if user_role_count == 0 {
        let _ = conn.execute(
            "INSERT OR IGNORE INTO user_roles (user_id, role_id, access_type, artifact_ids)
             VALUES (?1, ?2, ?3, ?4)",
            params!["u-001", "admin", "BLOCK", "[]"],
        );
        let _ = conn.execute(
            "INSERT OR IGNORE INTO user_roles (user_id, role_id, access_type, artifact_ids)
             VALUES (?1, ?2, ?3, ?4)",
            params!["u-002", "editor", "BLOCK", "[]"],
        );
    }

    Ok(Arc::new(Mutex::new(conn)))
}
