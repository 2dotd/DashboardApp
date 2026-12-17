use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::domain::strategy::VersionNumberingStrategy;
use crate::domain::version::{
    is_valid_app_name, AppRecord, AppVersion, AppWithVersions, DomainError, VersionState,
};
use crate::repository::traits::VersionRepository;

#[derive(Debug, Deserialize)]
pub struct PublishFileInput {
    pub path: String,
    pub data: String,
}

#[derive(Debug, Deserialize)]
pub struct PublishBuildInput {
    pub name: String,
    pub label: Option<String>,
    #[serde(rename = "exposedModule")]
    pub exposed_module: Option<String>,
    pub description: Option<String>,
    pub version: Option<String>,
    pub owner: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub tags: Option<Vec<String>>,
    pub files: Vec<PublishFileInput>,
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn sanitize_rel_path(raw: &str) -> Result<PathBuf, DomainError> {
    let trimmed = raw.trim().trim_start_matches('/');
    let p = Path::new(trimmed);
    if trimmed.is_empty() {
        return Err(DomainError::InvalidPayload("Đường dẫn file rỗng".to_string()));
    }
    for comp in p.components() {
        if matches!(comp, Component::ParentDir | Component::RootDir | Component::Prefix(_)) {
            return Err(DomainError::InvalidPayload(format!("Đường dẫn không hợp lệ: {raw}")));
        }
    }
    Ok(p.to_path_buf())
}

/// Command Pattern + Facade cho toàn bộ thao tác quản lý version và bundle.
pub struct VersionService {
    repo: Arc<dyn VersionRepository>,
    strategy: Arc<dyn VersionNumberingStrategy>,
    remotes_dir: PathBuf,
}

impl VersionService {
    pub fn new(
        repo: Arc<dyn VersionRepository>,
        strategy: Arc<dyn VersionNumberingStrategy>,
        remotes_dir: PathBuf,
    ) -> Self {
        Self {
            repo,
            strategy,
            remotes_dir,
        }
    }

    pub fn entry_path(app_name: &str, version: &str) -> String {
        format!("/artifacts/{app_name}/versions/{version}/mf-manifest.json")
    }

    /// Command 1: Publish build mới -> tự sinh version -> lưu bundle vào disk -> ghi SQLite & Activate.
    pub fn publish_build(&self, input: PublishBuildInput) -> Result<(AppRecord, AppVersion), DomainError> {
        let name = input.name.trim().to_string();
        if !is_valid_app_name(&name) {
            return Err(DomainError::InvalidAppName(name));
        }
        if input.files.is_empty() {
            return Err(DomainError::InvalidPayload("Danh sách files rỗng".to_string()));
        }
        if !input
            .files
            .iter()
            .any(|f| f.path.trim_start_matches('/') == "mf-manifest.json")
        {
            return Err(DomainError::InvalidPayload("Thiếu mf-manifest.json trong bundle".to_string()));
        }

        let existing_versions = self.repo.list_versions(&name)?;
        let version_tag = self
            .strategy
            .next_version(&existing_versions, input.version.as_deref());

        let version_dir = self.remotes_dir.join(&name).join("versions").join(&version_tag);
        if version_dir.exists() {
            std::fs::remove_dir_all(&version_dir)
                .map_err(|e| DomainError::Storage(e.to_string()))?;
        }
        std::fs::create_dir_all(&version_dir).map_err(|e| DomainError::Storage(e.to_string()))?;

        let mut hasher = Sha256::new();
        for f in &input.files {
            let rel = sanitize_rel_path(&f.path)?;
            let bytes = BASE64
                .decode(f.data.trim())
                .map_err(|e| DomainError::InvalidPayload(format!("Base64 lỗi ({}): {e}", f.path)))?;
            hasher.update(f.path.as_bytes());
            hasher.update(&bytes);
            let target = version_dir.join(rel);
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent).map_err(|e| DomainError::Storage(e.to_string()))?;
            }
            std::fs::write(&target, &bytes).map_err(|e| DomainError::Storage(e.to_string()))?;
        }

        let now = now_ms();
        let hash_hex = format!("{:x}", hasher.finalize());
        let app = AppRecord {
            name: name.clone(),
            label: input
                .label
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&name)
                .to_string(),
            exposed_module: input
                .exposed_module
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("./App")
                .to_string(),
            description: input.description.unwrap_or_default().trim().to_string(),
            icon: input
                .icon
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("📦")
                .to_string(),
            color: input
                .color
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("#2563eb")
                .to_string(),
            owner: input.owner.unwrap_or_default().trim().to_string(),
            tags: input.tags.unwrap_or_default(),
            active_version: version_tag.clone(),
            updated_at: now,
        };

        let ver = AppVersion {
            id: format!("{name}@{version_tag}"),
            app_name: name,
            version: version_tag,
            state: VersionState::Active,
            bundle_path: version_dir.to_string_lossy().to_string(),
            bundle_hash: hash_hex[..12].to_string(),
            file_count: input.files.len(),
            created_at: now,
        };

        self.repo.save_new_version_and_activate(&app, &ver)?;
        Ok((app, ver))
    }

    /// Command 2: Chọn version để chạy làm bản hiện tại của app.
    pub fn activate_version(&self, app_name: &str, version: &str) -> Result<AppWithVersions, DomainError> {
        let now = now_ms();
        self.repo.activate_version(app_name, version, now)?;
        self.get_app_with_versions(app_name, "")
    }

    /// Command 3: Xoá 1 version (không xoá được bản đang active) + xoá bundle trên disk.
    pub fn delete_version(&self, app_name: &str, version: &str) -> Result<(), DomainError> {
        let removed = self.repo.delete_version(app_name, version)?;
        let dir = Path::new(&removed.bundle_path);
        if dir.exists() {
            std::fs::remove_dir_all(dir).map_err(|e| DomainError::Storage(e.to_string()))?;
        }
        Ok(())
    }

    /// Xoá toàn bộ app + toàn bộ các version của app.
    pub fn delete_app(&self, app_name: &str) -> Result<bool, DomainError> {
        let ok = self.repo.delete_app(app_name)?;
        let app_dir = self.remotes_dir.join(app_name);
        if app_dir.exists() {
            std::fs::remove_dir_all(&app_dir).map_err(|e| DomainError::Storage(e.to_string()))?;
        }
        Ok(ok)
    }

    pub fn list_apps_with_versions(&self, origin: &str) -> Result<Vec<AppWithVersions>, DomainError> {
        let apps = self.repo.list_apps()?;
        let mut out = Vec::with_capacity(apps.len());
        for app in apps {
            let versions = self.repo.list_versions(&app.name)?;
            let entry = if app.active_version.is_empty() {
                String::new()
            } else {
                format!("{origin}{}", Self::entry_path(&app.name, &app.active_version))
            };
            out.push(AppWithVersions {
                app,
                entry,
                versions,
            });
        }
        Ok(out)
    }

    pub fn get_app_with_versions(
        &self,
        app_name: &str,
        origin: &str,
    ) -> Result<AppWithVersions, DomainError> {
        let app = self
            .repo
            .get_app(app_name)?
            .ok_or_else(|| DomainError::AppNotFound(app_name.to_string()))?;
        let versions = self.repo.list_versions(&app.name)?;
        let entry = if app.active_version.is_empty() {
            String::new()
        } else {
            format!("{origin}{}", Self::entry_path(&app.name, &app.active_version))
        };
        Ok(AppWithVersions {
            app,
            entry,
            versions,
        })
    }
}
