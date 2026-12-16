use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use axum::extract::{DefaultBodyLimit, Path as AxumPath, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};

use crate::domain::version::{is_valid_app_name, DomainError};
use crate::repository::sqlite_repo::SqliteVersionRepository;
use crate::service::commands::{now_ms, PublishBuildInput, VersionService};

#[derive(Clone)]
pub struct AppState {
    pub service: Arc<VersionService>,
    pub repo: Arc<SqliteVersionRepository>,
    pub runtime_remotes: Arc<Mutex<HashMap<String, RuntimeRemote>>>,
    pub ttl_ms: i64,
    pub fallback_origin: String,
    pub remotes_dir: PathBuf,
}

#[derive(Debug, Deserialize)]
pub struct LoginInput {
    pub email: String,
    pub password: String,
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

#[derive(Debug, Deserialize)]
pub struct RegisterInput {
    pub name: String,
    pub entry: String,
    pub label: Option<String>,
    #[serde(rename = "exposedModule")]
    pub exposed_module: Option<String>,
    pub description: Option<String>,
    pub version: Option<String>,
    pub owner: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub tags: Option<Vec<String>>,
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

fn origin_of(headers: &HeaderMap, fallback: &str) -> String {
    let Some(host) = headers.get(header::HOST).and_then(|v| v.to_str().ok()) else {
        return fallback.to_string();
    };
    let proto = headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("http");
    format!("{proto}://{host}")
}

/// GET /api/remotes — trả danh sách app con (published từ SQLite + runtime heartbeat)
async fn list_remotes(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let origin = origin_of(&headers, &state.fallback_origin);
    let now = now_ms();

    let published = match state.service.list_apps_with_versions(&origin) {
        Ok(list) => list,
        Err(err) => return err.into_response(),
    };

    let mut items: Vec<serde_json::Value> = published
        .into_iter()
        .filter(|item| !item.entry.is_empty())
        .map(|item| {
            serde_json::json!({
                "name": item.app.name,
                "label": item.app.label,
                "exposedModule": item.app.exposed_module,
                "description": item.app.description,
                "version": item.app.active_version,
                "owner": item.app.owner,
                "icon": item.app.icon,
                "color": item.app.color,
                "tags": item.app.tags,
                "entry": item.entry,
                "persisted": true,
                "registeredAt": item.app.updated_at,
                "lastSeen": now,
                "status": "online",
                "versionsCount": item.versions.len(),
            })
        })
        .collect();

    if let Ok(mut rt) = state.runtime_remotes.lock() {
        let purge_ms = 10 * 60 * 1000;
        rt.retain(|_, r| now - r.last_seen <= purge_ms);
        for r in rt.values() {
            if items.iter().any(|x| x.get("name").and_then(|v| v.as_str()) == Some(&r.name)) {
                continue;
            }
            let status = if now - r.last_seen <= state.ttl_ms {
                "online"
            } else {
                "offline"
            };
            let mut val = serde_json::to_value(r).unwrap_or_default();
            if let Some(obj) = val.as_object_mut() {
                obj.insert("status".to_string(), serde_json::json!(status));
            }
            items.push(val);
        }
    }

    (
        StatusCode::OK,
        [(header::CACHE_CONTROL, HeaderValue::from_static("no-store"))],
        Json(serde_json::json!({
            "ttlMs": state.ttl_ms,
            "serverTime": now,
            "artifacts": items,
        })),
    )
        .into_response()
}

/// POST /api/artifacts/publish — artifact upload dist/, tự động sinh version mới trong SQLite
async fn publish_artifact(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<PublishBuildInput>,
) -> Response {
    let origin = origin_of(&headers, &state.fallback_origin);
    match state.service.publish_build(input) {
        Ok((app, ver)) => {
            let entry = format!("{origin}{}", VersionService::entry_path(&app.name, &ver.version));
            println!(
                "[core] published {}@{} ({} files, hash={}) -> {}",
                app.name, ver.version, ver.file_count, ver.bundle_hash, entry
            );
            (
                StatusCode::OK,
                Json(serde_json::json!({
                    "ok": true,
                    "entry": entry,
                    "version": ver.version,
                    "files": ver.file_count,
                    "artifact": app,
                    "versionRecord": ver,
                })),
            )
                .into_response()
        }
        Err(err) => err.into_response(),
    }
}

/// POST /api/artifacts/register — đăng ký / heartbeat từ artifact chạy độc lập
async fn register_artifact(
    State(state): State<AppState>,
    Json(input): Json<RegisterInput>,
) -> Response {
    let name = input.name.trim().to_string();
    if !is_valid_app_name(&name) {
        return DomainError::InvalidAppName(name).into_response();
    }
    let entry = input.entry.trim().to_string();
    if !entry.starts_with("http://") && !entry.starts_with("https://") {
        return DomainError::InvalidPayload("entry phải là URL http(s)".to_string()).into_response();
    }

    let now = now_ms();
    let mut rt = match state.runtime_remotes.lock() {
        Ok(g) => g,
        Err(e) => return DomainError::Storage(e.to_string()).into_response(),
    };
    let registered_at = rt.get(&name).map(|r| r.registered_at).unwrap_or(now);
    let rec = RuntimeRemote {
        name: name.clone(),
        label: input
            .label
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&name)
            .to_string(),
        exposed_module: input.exposed_module.unwrap_or_else(|| "./App".to_string()),
        description: input.description.unwrap_or_default(),
        version: input.version.unwrap_or_else(|| "1.0.0".to_string()),
        owner: input.owner.unwrap_or_default(),
        icon: input.icon.unwrap_or_else(|| "📦".to_string()),
        color: input.color.unwrap_or_else(|| "#2563eb".to_string()),
        tags: input.tags.unwrap_or_default(),
        entry,
        registered_at,
        last_seen: now,
    };
    rt.insert(name, rec.clone());

    Json(serde_json::json!({
        "ok": true,
        "heartbeatMs": state.ttl_ms / 3,
        "artifact": rec,
    }))
    .into_response()
}

/// DELETE /api/artifacts/:name — xoá artifact
async fn delete_artifact(
    State(state): State<AppState>,
    AxumPath(name): AxumPath<String>,
) -> Response {
    let rt_removed = state
        .runtime_remotes
        .lock()
        .map(|mut g| g.remove(&name).is_some())
        .unwrap_or(false);
    match state.service.delete_app(&name) {
        Ok(db_removed) => {
            let ok = rt_removed || db_removed;
            let status = if ok { StatusCode::OK } else { StatusCode::NOT_FOUND };
            (status, Json(serde_json::json!({ "ok": ok }))).into_response()
        }
        Err(err) => err.into_response(),
    }
}

/// GET /api/admin/overview — dữ liệu cho trang /admin (danh sách artifact & tất cả version)
async fn admin_overview(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let origin = origin_of(&headers, &state.fallback_origin);
    match state.service.list_apps_with_versions(&origin) {
        Ok(artifacts) => (
            StatusCode::OK,
            [(header::CACHE_CONTROL, HeaderValue::from_static("no-store"))],
            Json(serde_json::json!({
                "ok": true,
                "artifacts": artifacts,
            })),
        )
            .into_response(),
        Err(err) => err.into_response(),
    }
}

/// GET /api/artifacts/:name/versions
async fn get_artifact_versions(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(name): AxumPath<String>,
) -> Response {
    let origin = origin_of(&headers, &state.fallback_origin);
    match state.service.get_app_with_versions(&name, &origin) {
        Ok(artifact) => Json(serde_json::json!({ "ok": true, "artifact": artifact })).into_response(),
        Err(err) => err.into_response(),
    }
}

/// POST /api/artifacts/:name/versions/:version/activate — chọn version chạy hiện tại
async fn activate_artifact_version(
    State(state): State<AppState>,
    AxumPath((name, version)): AxumPath<(String, String)>,
) -> Response {
    match state.service.activate_version(&name, &version) {
        Ok(artifact) => {
            println!("[core] activated {name}@{version}");
            Json(serde_json::json!({ "ok": true, "artifact": artifact })).into_response()
        }
        Err(err) => err.into_response(),
    }
}

/// POST /api/auth/login
async fn auth_login(State(state): State<AppState>, Json(input): Json<LoginInput>) -> Response {
    match state.repo.authenticate(&input.email, &input.password) {
        Ok((token, user)) => Json(serde_json::json!({
            "ok": true,
            "token": token,
            "user": user,
        }))
        .into_response(),
        Err(err) => (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "ok": false, "error": err.to_string() })),
        )
            .into_response(),
    }
}

fn bearer_token(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    raw.strip_prefix("Bearer ").map(|s| s.trim().to_string())
}

/// GET /api/auth/me
async fn auth_me(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(token) = bearer_token(&headers) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "ok": false, "error": "Chưa đăng nhập" })),
        )
            .into_response();
    };
    match state.repo.get_session_user(&token) {
        Ok(Some(user)) => Json(serde_json::json!({ "ok": true, "user": user })).into_response(),
        Ok(None) => (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "ok": false, "error": "Phiên đăng nhập hết hạn" })),
        )
            .into_response(),
        Err(err) => err.into_response(),
    }
}

/// POST /api/auth/logout
async fn auth_logout(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Some(token) = bearer_token(&headers) {
        let _ = state.repo.delete_session(&token);
    }
    Json(serde_json::json!({ "ok": true })).into_response()
}

/// DELETE /api/artifacts/:name/versions/:version — xoá 1 version của artifact
async fn delete_artifact_version(
    State(state): State<AppState>,
    AxumPath((name, version)): AxumPath<(String, String)>,
) -> Response {
    match state.service.delete_version(&name, &version) {
        Ok(()) => {
            println!("[core] deleted {name}@{version}");
            Json(serde_json::json!({ "ok": true })).into_response()
        }
        Err(err) => err.into_response(),
    }
}

pub fn build_router(state: AppState, dist_dir: PathBuf) -> Router {
    let artifacts_service = ServeDir::new(&state.remotes_dir);
    let index_html = dist_dir.join("index.html");
    let spa_service = ServeDir::new(&dist_dir).not_found_service(ServeFile::new(index_html));

    Router::new()
        .route("/api/auth/login", post(auth_login))
        .route("/api/auth/me", get(auth_me))
        .route("/api/auth/logout", post(auth_logout))
        .route("/api/artifacts", get(list_remotes))
        .route("/api/artifacts/publish", post(publish_artifact))
        .route("/api/artifacts/register", post(register_artifact))
        .route("/api/artifacts/{name}", delete(delete_artifact))
        .route("/api/admin/overview", get(admin_overview))
        .route("/api/artifacts/{name}/versions", get(get_artifact_versions))
        .route(
            "/api/artifacts/{name}/versions/{version}/activate",
            post(activate_artifact_version),
        )
        .route(
            "/api/artifacts/{name}/versions/{version}",
            delete(delete_artifact_version),
        )
        .nest_service("/artifacts", artifacts_service)
        .fallback_service(spa_service)
        .layer(DefaultBodyLimit::max(40 * 1024 * 1024))
        .layer(CorsLayer::permissive())
        .with_state(state)
}
