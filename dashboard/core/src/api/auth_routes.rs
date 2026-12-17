use axum::extract::State;
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;

use crate::api::routes::AppState;

#[derive(Debug, Deserialize)]
pub struct LoginInput {
    pub email: String,
    pub password: String,
}

fn bearer_token(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    raw.strip_prefix("Bearer ").map(|s| s.trim().to_string())
}

/// POST /api/auth/login
async fn auth_login(State(state): State<AppState>, Json(input): Json<LoginInput>) -> Response {
    match state.auth_repo.authenticate(&input.email, &input.password) {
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

/// GET /api/auth/me
async fn auth_me(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(token) = bearer_token(&headers) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "ok": false, "error": "Chưa đăng nhập" })),
        )
            .into_response();
    };
    match state.auth_repo.get_session_user(&token) {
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
        let _ = state.auth_repo.delete_session(&token);
    }
    Json(serde_json::json!({ "ok": true })).into_response()
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/auth/login", post(auth_login))
        .route("/api/auth/me", get(auth_me))
        .route("/api/auth/logout", post(auth_logout))
}
