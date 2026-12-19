use rusqlite::{params, OptionalExtension};

use crate::domain::repository::{AuthRepository, AuthUserRecord};
use crate::domain::version::DomainError;
use crate::infrastructure::sqlite::sqlite_db::{current_ms, hash_password, SharedSqliteConn};

pub struct SqliteAuthRepository {
    conn: SharedSqliteConn,
}

impl SqliteAuthRepository {
    pub fn new(conn: SharedSqliteConn) -> Self {
        Self { conn }
    }
}

impl AuthRepository for SqliteAuthRepository {
    fn authenticate(&self, email: &str, password: &str) -> Result<(String, AuthUserRecord), DomainError> {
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

    fn get_session_user(&self, token: &str) -> Result<Option<AuthUserRecord>, DomainError> {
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

    fn delete_session(&self, token: &str) -> Result<(), DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        conn.execute("DELETE FROM sessions WHERE token = ?1", params![token])
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        Ok(())
    }

    fn list_users(&self) -> Result<Vec<AuthUserRecord>, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        let mut stmt = conn
            .prepare("SELECT id, email, name, role, avatar_url FROM users ORDER BY created_at ASC, id ASC")
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(AuthUserRecord {
                    id: r.get(0)?,
                    email: r.get(1)?,
                    name: r.get(2)?,
                    role: r.get(3)?,
                    avatar_url: r.get(4)?,
                })
            })
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| DomainError::Storage(e.to_string()))?);
        }
        Ok(out)
    }
}
