use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum DomainError {
    #[error("Tên app không hợp lệ: {0}")]
    InvalidAppName(String),
    #[error("Không tìm thấy app: {0}")]
    AppNotFound(String),
    #[error("Không tìm thấy version {version} của app {app}")]
    VersionNotFound { app: String, version: String },
    #[error("Không thể xoá version đang chạy (active): {0}. Hãy kích hoạt version khác trước.")]
    CannotDeleteActiveVersion(String),
    #[error("Payload không hợp lệ: {0}")]
    InvalidPayload(String),
    #[error("Lỗi lưu trữ: {0}")]
    Storage(String),
}

/// State Pattern: vòng đời của một version build.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VersionState {
    Active,
    Archived,
}

impl VersionState {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Archived => "archived",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "active" => Self::Active,
            _ => Self::Archived,
        }
    }

    pub fn can_delete(&self) -> bool {
        !matches!(self, Self::Active)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppRecord {
    pub name: String,
    pub label: String,
    pub exposed_module: String,
    pub description: String,
    pub icon: String,
    pub color: String,
    pub owner: String,
    pub tags: Vec<String>,
    pub active_version: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppVersion {
    pub id: String,
    pub app_name: String,
    pub version: String,
    pub state: VersionState,
    pub bundle_path: String,
    pub bundle_hash: String,
    pub file_count: usize,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AppWithVersions {
    #[serde(flatten)]
    pub app: AppRecord,
    pub entry: String,
    pub versions: Vec<AppVersion>,
}

pub fn is_valid_app_name(name: &str) -> bool {
    let mut chars = name.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}
