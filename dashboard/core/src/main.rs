mod api;
mod domain;
mod infrastructure;
mod service;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use api::routes::{build_router, AppState};
use domain::strategy::AutoIncrementStrategy;
use infrastructure::sqlite_auth_repo::SqliteAuthRepository;
use infrastructure::sqlite_db::open_sqlite_connection;
use infrastructure::sqlite_version_repo::SqliteVersionRepository;
use service::commands::VersionService;

#[tokio::main]
async fn main() {
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(80);
    let remotes_dir = PathBuf::from(
        std::env::var("REMOTES_DIR").unwrap_or_else(|_| "/srv/remotes".to_string()),
    );
    let db_path = PathBuf::from(
        std::env::var("REGISTRY_DB_PATH")
            .unwrap_or_else(|_| remotes_dir.join("registry.db").to_string_lossy().to_string()),
    );
    let dist_dir = PathBuf::from(
        std::env::var("DIST_DIR").unwrap_or_else(|_| "/app/dist".to_string()),
    );
    let ttl_ms: i64 = std::env::var("REGISTRY_TTL_MS")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(30_000);
    let fallback_origin = std::env::var("PUBLIC_BASE_URL")
        .unwrap_or_else(|_| "http://localhost:3001".to_string())
        .trim_end_matches('/')
        .to_string();

    std::fs::create_dir_all(&remotes_dir).expect("Failed to create REMOTES_DIR");

    let db_conn = open_sqlite_connection(&db_path).expect("Failed to open SQLite registry.db");
    let version_repo = Arc::new(SqliteVersionRepository::new(db_conn.clone()));
    let auth_repo = Arc::new(SqliteAuthRepository::new(db_conn));
    let strategy = Arc::new(AutoIncrementStrategy);
    let service = Arc::new(VersionService::new(
        version_repo,
        strategy,
        remotes_dir.clone(),
    ));

    let state = AppState {
        service,
        auth_repo,
        runtime_remotes: Arc::new(Mutex::new(HashMap::new())),
        ttl_ms,
        fallback_origin,
        remotes_dir,
    };

    let app = build_router(state, dist_dir.clone());
    let addr = format!("0.0.0.0:{port}");
    let listener = tokio::net::TcpListener::bind(&addr)
        .await
        .expect("Failed to bind port");

    println!(
        "[dashboard-core] Rust + SQLite3 listening on {addr} (dist: {}, db: {})",
        dist_dir.display(),
        db_path.display()
    );
    axum::serve(listener, app).await.expect("Server error");
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
    use domain::version::{DomainError, VersionState};
    use service::commands::{PublishBuildInput, PublishFileInput};

    fn sample_publish(name: &str) -> PublishBuildInput {
        PublishBuildInput {
            name: name.to_string(),
            label: Some("Test App".to_string()),
            exposed_module: Some("./App".to_string()),
            description: None,
            version: None,
            owner: Some("QA".to_string()),
            icon: Some("🧪".to_string()),
            color: None,
            tags: None,
            files: vec![PublishFileInput {
                path: "mf-manifest.json".to_string(),
                data: BASE64.encode(b"{\"name\":\"test\"}"),
            }],
        }
    }

    #[test]
    fn lifecycle_publish_activate_delete() {
        let tmp = std::env::temp_dir().join(format!("core-test-{}", service::commands::now_ms()));
        let repo = Arc::new(SqliteVersionRepository::open(&tmp.join("registry.db")).unwrap());
        let service = VersionService::new(repo, Arc::new(AutoIncrementStrategy), tmp.clone());

        let (_, v1) = service.publish_build(sample_publish("remote_demo")).unwrap();
        assert_eq!(v1.version, "v1");
        assert_eq!(v1.state, VersionState::Active);

        let (_, v2) = service.publish_build(sample_publish("remote_demo")).unwrap();
        assert_eq!(v2.version, "v2");
        assert_eq!(v2.state, VersionState::Active);

        // Cannot delete active v2
        let err = service.delete_version("remote_demo", "v2").unwrap_err();
        assert!(matches!(err, DomainError::CannotDeleteActiveVersion(_)));

        // Activate v1, then v2 becomes archived and can be deleted
        let after = service.activate_version("remote_demo", "v1").unwrap();
        assert_eq!(after.app.active_version, "v1");
        service.delete_version("remote_demo", "v2").unwrap();

        let remaining = service.get_app_with_versions("remote_demo", "").unwrap();
        assert_eq!(remaining.versions.len(), 1);
        assert_eq!(remaining.versions[0].version, "v1");

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
