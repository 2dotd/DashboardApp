use rusqlite::{params, OptionalExtension};

use crate::domain::access_control::{AccessType, UserRolePolicy};
use crate::domain::repository::{AccessPolicyRepository, RoleRecord};
use crate::domain::version::DomainError;
use crate::infrastructure::sqlite::sqlite_db::SharedSqliteConn;

pub struct SqliteAccessPolicyRepository {
    conn: SharedSqliteConn,
}

impl SqliteAccessPolicyRepository {
    pub fn new(conn: SharedSqliteConn) -> Self {
        Self { conn }
    }

    fn row_to_policy(row: &rusqlite::Row<'_>) -> rusqlite::Result<UserRolePolicy> {
        let user_id: String = row.get("user_id")?;
        let role_id: String = row.get("role_id")?;
        let access_type_str: String = row.get("access_type")?;
        let artifact_ids_json: String = row.get("artifact_ids")?;

        let access_type = AccessType::parse(&access_type_str).unwrap_or(AccessType::Allow);
        let artifact_ids: Vec<String> =
            serde_json::from_str(&artifact_ids_json).unwrap_or_default();

        Ok(UserRolePolicy {
            user_id,
            role_id,
            access_type,
            artifact_ids,
        })
    }
}

impl AccessPolicyRepository for SqliteAccessPolicyRepository {
    fn list_roles(&self) -> Result<Vec<RoleRecord>, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        let mut stmt = conn
            .prepare("SELECT id, name, description FROM roles ORDER BY id ASC")
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(RoleRecord {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    description: r.get(2)?,
                })
            })
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| DomainError::Storage(e.to_string()))?);
        }
        Ok(out)
    }

    fn list_policies(&self, user_id: Option<&str>) -> Result<Vec<UserRolePolicy>, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        let mut out = Vec::new();
        if let Some(uid) = user_id {
            let mut stmt = conn
                .prepare(
                    "SELECT user_id, role_id, access_type, artifact_ids
                     FROM user_roles WHERE user_id = ?1 ORDER BY role_id ASC",
                )
                .map_err(|e| DomainError::Storage(e.to_string()))?;
            let rows = stmt
                .query_map(params![uid], Self::row_to_policy)
                .map_err(|e| DomainError::Storage(e.to_string()))?;
            for r in rows {
                out.push(r.map_err(|e| DomainError::Storage(e.to_string()))?);
            }
        } else {
            let mut stmt = conn
                .prepare(
                    "SELECT user_id, role_id, access_type, artifact_ids
                     FROM user_roles ORDER BY user_id ASC, role_id ASC",
                )
                .map_err(|e| DomainError::Storage(e.to_string()))?;
            let rows = stmt
                .query_map([], Self::row_to_policy)
                .map_err(|e| DomainError::Storage(e.to_string()))?;
            for r in rows {
                out.push(r.map_err(|e| DomainError::Storage(e.to_string()))?);
            }
        }
        Ok(out)
    }

    fn get_policy(&self, user_id: &str, role_id: &str) -> Result<Option<UserRolePolicy>, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        conn.query_row(
            "SELECT user_id, role_id, access_type, artifact_ids
             FROM user_roles WHERE user_id = ?1 AND role_id = ?2",
            params![user_id, role_id],
            Self::row_to_policy,
        )
        .optional()
        .map_err(|e| DomainError::Storage(e.to_string()))
    }

    fn get_user_policies(&self, user_id: &str) -> Result<Vec<UserRolePolicy>, DomainError> {
        self.list_policies(Some(user_id))
    }

    fn upsert_policy(&self, policy: &UserRolePolicy) -> Result<UserRolePolicy, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;

        let user_exists: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM users WHERE id = ?1",
                params![policy.user_id],
                |r| r.get(0),
            )
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        if user_exists == 0 {
            return Err(DomainError::InvalidPayload(format!(
                "Không tìm thấy user_id: '{}'",
                policy.user_id
            )));
        }

        let role_exists: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM roles WHERE id = ?1",
                params![policy.role_id],
                |r| r.get(0),
            )
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        if role_exists == 0 {
            return Err(DomainError::InvalidPayload(format!(
                "Không tìm thấy role_id: '{}'",
                policy.role_id
            )));
        }

        for artifact_id in &policy.artifact_ids {
            let exists: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM artifacts WHERE name = ?1",
                    params![artifact_id],
                    |r| r.get(0),
                )
                .map_err(|e| DomainError::Storage(e.to_string()))?;
            if exists == 0 {
                return Err(DomainError::AppNotFound(artifact_id.clone()));
            }
        }

        let artifact_ids_json = serde_json::to_string(&policy.artifact_ids)
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        conn.execute(
            "INSERT INTO user_roles (user_id, role_id, access_type, artifact_ids)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(user_id, role_id) DO UPDATE SET
                access_type = excluded.access_type,
                artifact_ids = excluded.artifact_ids",
            params![
                policy.user_id,
                policy.role_id,
                policy.access_type.as_str(),
                artifact_ids_json,
            ],
        )
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        Ok(policy.clone())
    }

    fn delete_policy(&self, user_id: &str, role_id: &str) -> Result<bool, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        let changes = conn
            .execute(
                "DELETE FROM user_roles WHERE user_id = ?1 AND role_id = ?2",
                params![user_id, role_id],
            )
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        Ok(changes > 0)
    }
}
