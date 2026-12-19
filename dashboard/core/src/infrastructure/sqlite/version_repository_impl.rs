use std::path::Path;

use rusqlite::{params, OptionalExtension};

use crate::domain::repository::VersionRepository;
use crate::domain::version::{Artifact, ArtifactVersion, DomainError, VersionState};
use crate::infrastructure::sqlite::sqlite_db::{open_sqlite_connection, SharedSqliteConn};

pub struct VersionRepositoryImpl {
    conn: SharedSqliteConn,
}

impl VersionRepositoryImpl {
    pub fn new(conn: SharedSqliteConn) -> Self {
        Self { conn }
    }

    pub fn open(db_path: &Path) -> Result<Self, DomainError> {
        let conn = open_sqlite_connection(db_path)?;
        Ok(Self::new(conn))
    }

    fn row_to_app(row: &rusqlite::Row<'_>) -> rusqlite::Result<Artifact> {
        let tags_json: String = row.get("tags_json")?;
        let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
        Ok(Artifact {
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

    fn row_to_version(row: &rusqlite::Row<'_>) -> rusqlite::Result<ArtifactVersion> {
        let state_str: String = row.get("state")?;
        let count_i64: i64 = row.get("file_count")?;
        Ok(ArtifactVersion {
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

impl VersionRepository for VersionRepositoryImpl {
    fn list_apps(&self) -> Result<Vec<Artifact>, DomainError> {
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

    fn get_app(&self, name: &str) -> Result<Option<Artifact>, DomainError> {
        let conn = self.conn.lock().map_err(|e| DomainError::Storage(e.to_string()))?;
        conn.query_row("SELECT * FROM artifacts WHERE name = ?1", params![name], Self::row_to_app)
            .optional()
            .map_err(|e| DomainError::Storage(e.to_string()))
    }

    fn list_versions(&self, app_name: &str) -> Result<Vec<ArtifactVersion>, DomainError> {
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

    fn get_version(&self, app_name: &str, version: &str) -> Result<Option<ArtifactVersion>, DomainError> {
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
        app: &Artifact,
        version: &ArtifactVersion,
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

    fn delete_version(&self, app_name: &str, version: &str) -> Result<ArtifactVersion, DomainError> {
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
