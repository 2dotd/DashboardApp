mod api;
mod domain;
mod infrastructure;
mod service;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use api::routes::{build_router, AppState};
use domain::strategy::AutoIncrementStrategy;
use infrastructure::sqlite_access_policy_repo::SqliteAccessPolicyRepository;
use infrastructure::sqlite_auth_repo::SqliteAuthRepository;
use infrastructure::sqlite_db::open_sqlite_connection;
use infrastructure::sqlite_version_repo::SqliteVersionRepository;
use service::access_control_service::AccessControlService;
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
    let auth_repo = Arc::new(SqliteAuthRepository::new(db_conn.clone()));
    let access_policy_repo = Arc::new(SqliteAccessPolicyRepository::new(db_conn));
    let strategy = Arc::new(AutoIncrementStrategy);
    let service = Arc::new(VersionService::new(
        version_repo,
        strategy,
        remotes_dir.clone(),
    ));
    let access_service = Arc::new(AccessControlService::new(access_policy_repo));

    let state = AppState {
        service,
        auth_repo,
        access_service,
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

    #[test]
    fn user_role_artifact_access_policy_matrix_and_validation() {
        use domain::access_control::{AccessType, ArtifactAccessPolicy};
        use service::access_control_service::UpsertAccessPolicyInput;

        // 1. Domain matrix tests (ALLOW/BLOCK)
        let allow_empty = ArtifactAccessPolicy::new(AccessType::Allow, vec![]).unwrap();
        assert!(!allow_empty.can_access("remote_a"));

        let allow_some = ArtifactAccessPolicy::new(
            AccessType::Allow,
            vec!["remote_a".to_string(), "remote_b".to_string()],
        )
        .unwrap();
        assert!(allow_some.can_access("remote_a"));
        assert!(allow_some.can_access("remote_b"));
        assert!(!allow_some.can_access("remote_c"));

        let block_empty = ArtifactAccessPolicy::new(AccessType::Block, vec![]).unwrap();
        assert!(block_empty.can_access("remote_any_new"));

        let block_some = ArtifactAccessPolicy::new(
            AccessType::Block,
            vec!["remote_a".to_string(), "remote_b".to_string()],
        )
        .unwrap();
        assert!(!block_some.can_access("remote_a"));
        assert!(!block_some.can_access("remote_b"));
        assert!(block_some.can_access("remote_c"));

        // Duplicate artifact_ids must fail validation
        let dup = ArtifactAccessPolicy::new(
            AccessType::Allow,
            vec!["remote_a".to_string(), "remote_a".to_string()],
        );
        assert!(matches!(dup, Err(DomainError::InvalidPayload(_))));

        // 2. Integration with SQLite + AccessControlService
        let tmp = std::env::temp_dir().join(format!("acl-test-{}", service::commands::now_ms()));
        let db_conn = open_sqlite_connection(&tmp.join("registry.db")).unwrap();
        let version_repo = Arc::new(SqliteVersionRepository::new(db_conn.clone()));
        let policy_repo = Arc::new(SqliteAccessPolicyRepository::new(db_conn));
        let version_service = VersionService::new(version_repo, Arc::new(AutoIncrementStrategy), tmp.clone());
        let access_service = AccessControlService::new(policy_repo);

        // Publish 3 artifacts
        version_service.publish_build(sample_publish("remote_1")).unwrap();
        version_service.publish_build(sample_publish("remote_2")).unwrap();
        version_service.publish_build(sample_publish("remote_3")).unwrap();

        // Upsert ALLOW [remote_1, remote_2] for u-002 + editor
        let saved = access_service
            .upsert_policy(UpsertAccessPolicyInput {
                user_id: "u-002".to_string(),
                role_id: "editor".to_string(),
                access_type: "ALLOW".to_string(),
                artifact_ids: vec!["remote_1".to_string(), "remote_2".to_string()],
            })
            .unwrap();
        assert_eq!(saved.access_type, AccessType::Allow);
        assert!(access_service.can_access("u-002", Some("editor"), "remote_1").unwrap());
        assert!(!access_service.can_access("u-002", Some("editor"), "remote_3").unwrap());

        // No policy for u-002 + viewer -> Default Deny
        assert!(!access_service.can_access("u-002", Some("viewer"), "remote_1").unwrap());

        // Invalid access_type -> error
        let bad_type = access_service.upsert_policy(UpsertAccessPolicyInput {
            user_id: "u-002".to_string(),
            role_id: "editor".to_string(),
            access_type: "DENY_ALL".to_string(),
            artifact_ids: vec![],
        });
        assert!(matches!(bad_type, Err(DomainError::InvalidPayload(_))));

        // Non-existent artifact -> AppNotFound
        let missing_artifact = access_service.upsert_policy(UpsertAccessPolicyInput {
            user_id: "u-002".to_string(),
            role_id: "editor".to_string(),
            access_type: "ALLOW".to_string(),
            artifact_ids: vec!["remote_missing".to_string()],
        });
        assert!(matches!(missing_artifact, Err(DomainError::AppNotFound(_))));

        // Delete policy -> Default Deny
        assert!(access_service.delete_policy("u-002", "editor").unwrap());
        assert!(!access_service.can_access("u-002", Some("editor"), "remote_1").unwrap());

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
