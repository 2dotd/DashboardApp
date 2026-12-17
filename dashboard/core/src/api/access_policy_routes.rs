use axum::extract::{Path as AxumPath, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get};
use axum::{Json, Router};
use serde::Deserialize;

use crate::api::routes::{require_admin, AppState};
use crate::service::access_control_service::UpsertAccessPolicyInput;

#[derive(Debug, Deserialize)]
pub struct ListPolicyQuery {
    pub user_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CheckAccessQuery {
    pub user_id: String,
    pub role_id: Option<String>,
    pub artifact_id: String,
}

/// GET /api/access-policies?user_id=...
async fn list_access_policies(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListPolicyQuery>,
) -> Response {
    if let Err(resp) = require_admin(&state, &headers) {
        return resp;
    }
    match state
        .access_service
        .list_policies(query.user_id.as_deref())
    {
        Ok(policies) => Json(serde_json::json!({ "ok": true, "policies": policies })).into_response(),
        Err(err) => err.into_response(),
    }
}

/// PUT /api/access-policies (và POST /api/access-policies)
async fn upsert_access_policy(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<UpsertAccessPolicyInput>,
) -> Response {
    if let Err(resp) = require_admin(&state, &headers) {
        return resp;
    }
    match state.access_service.upsert_policy(input) {
        Ok(policy) => Json(serde_json::json!({ "ok": true, "policy": policy })).into_response(),
        Err(err) => err.into_response(),
    }
}

/// GET /api/access-policies/check?user_id=...&role_id=...&artifact_id=...
async fn check_access_policy(
    State(state): State<AppState>,
    Query(query): Query<CheckAccessQuery>,
) -> Response {
    match state.access_service.can_access(
        &query.user_id,
        query.role_id.as_deref(),
        &query.artifact_id,
    ) {
        Ok(allowed) => Json(serde_json::json!({
            "ok": true,
            "allowed": allowed,
            "user_id": query.user_id,
            "role_id": query.role_id,
            "artifact_id": query.artifact_id,
        }))
        .into_response(),
        Err(err) => err.into_response(),
    }
}

/// DELETE /api/access-policies/{user_id}/{role_id}
async fn delete_access_policy(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath((user_id, role_id)): AxumPath<(String, String)>,
) -> Response {
    if let Err(resp) = require_admin(&state, &headers) {
        return resp;
    }
    match state.access_service.delete_policy(&user_id, &role_id) {
        Ok(deleted) => {
            let status = if deleted {
                StatusCode::OK
            } else {
                StatusCode::NOT_FOUND
            };
            (status, Json(serde_json::json!({ "ok": deleted }))).into_response()
        }
        Err(err) => err.into_response(),
    }
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/api/access-policies",
            get(list_access_policies).put(upsert_access_policy).post(upsert_access_policy),
        )
        .route("/api/access-policies/check", get(check_access_policy))
        .route(
            "/api/access-policies/{user_id}/{role_id}",
            delete(delete_access_policy),
        )
}
