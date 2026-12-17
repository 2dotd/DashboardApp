use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use axum::extract::DefaultBodyLimit;
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};

use crate::api::{access_policy_routes, artifact_routes, auth_routes};
use crate::domain::repository::{AuthRepository, AuthUserRecord};
use crate::domain::version::DomainError;
use crate::service::access_control_service::AccessControlService;
use crate::service::commands::VersionService;

#[derive(Clone)]
pub struct AppState {
    pub service: Arc<VersionService>,
    pub auth_repo: Arc<dyn AuthRepository>,
    pub access_service: Arc<AccessControlService>,
    pub runtime_remotes: Arc<Mutex<HashMap<String, RuntimeRemote>>>,
    pub ttl_ms: i64,
    pub fallback_origin: String,
    pub remotes_dir: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuntimeRemote {
    pub name: String,
    pub label: String,
    #[serde(rename = "exposedModule")]
    pub exposed_module: String,
    pub description: String,
    pub version: String,
    pub owner: String,
    pub icon: String,
    pub color: String,
    pub tags: Vec<String>,
    pub entry: String,
    #[serde(rename = "registeredAt")]
    pub registered_at: i64,
    #[serde(rename = "lastSeen")]
    pub last_seen: i64,
}

impl IntoResponse for DomainError {
    fn into_response(self) -> Response {
        let status = match &self {
            DomainError::InvalidAppName(_) | DomainError::InvalidPayload(_) => StatusCode::BAD_REQUEST,
            DomainError::AppNotFound(_) | DomainError::VersionNotFound { .. } => StatusCode::NOT_FOUND,
            DomainError::CannotDeleteActiveVersion(_) => StatusCode::CONFLICT,
            DomainError::Storage(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        (
            status,
            Json(serde_json::json!({ "ok": false, "error": self.to_string() })),
        )
            .into_response()
    }
}

pub fn require_admin(state: &AppState, headers: &HeaderMap) -> Result<AuthUserRecord, Response> {
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|raw| raw.strip_prefix("Bearer "))
        .map(|s| s.trim().to_string())
        .filter(|t| !t.is_empty())
        .ok_or_else(|| {
            (
                StatusCode::UNAUTHORIZED,
                Json(serde_json::json!({ "ok": false, "error": "Chưa đăng nhập" })),
            )
                .into_response()
        })?;

    let user = match state.auth_repo.get_session_user(&token) {
        Ok(Some(u)) => u,
        Ok(None) => {
            return Err((
                StatusCode::UNAUTHORIZED,
                Json(serde_json::json!({ "ok": false, "error": "Phiên đăng nhập hết hạn" })),
            )
                .into_response());
        }
        Err(err) => return Err(err.into_response()),
    };

    if user.role != "admin" {
        return Err((
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "ok": false, "error": "Chỉ tài khoản admin mới có quyền truy cập" })),
        )
            .into_response());
    }

    Ok(user)
}

pub fn build_router(state: AppState, dist_dir: PathBuf) -> Router {
    let artifacts_service = ServeDir::new(&state.remotes_dir);
    let index_html = dist_dir.join("index.html");
    let spa_service = ServeDir::new(&dist_dir).not_found_service(ServeFile::new(index_html));

    Router::new()
        .merge(auth_routes::router())
        .merge(artifact_routes::router())
        .merge(access_policy_routes::router())
        .nest_service("/artifacts", artifacts_service)
        .fallback_service(spa_service)
        .layer(DefaultBodyLimit::max(40 * 1024 * 1024))
        .layer(CorsLayer::permissive())
        .with_state(state)
}
