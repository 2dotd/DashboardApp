use serde::{Deserialize, Serialize};

use crate::domain::access_control::UserRolePolicy;
use crate::domain::version::{AppRecord, AppVersion, DomainError};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthUserRecord {
    pub id: String,
    pub email: String,
    pub name: String,
    pub role: String,
    pub avatar_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoleRecord {
    pub id: String,
    pub name: String,
    pub description: String,
}

/// Repository interface (Port) cho quản lý artifact và version.
pub trait VersionRepository: Send + Sync {
    fn list_apps(&self) -> Result<Vec<AppRecord>, DomainError>;
    fn get_app(&self, name: &str) -> Result<Option<AppRecord>, DomainError>;
    fn list_versions(&self, app_name: &str) -> Result<Vec<AppVersion>, DomainError>;
    fn get_version(&self, app_name: &str, version: &str) -> Result<Option<AppVersion>, DomainError>;

    /// Unit of Work: lưu app + version mới và đặt làm active trong 1 transaction.
    fn save_new_version_and_activate(
        &self,
        app: &AppRecord,
        version: &AppVersion,
    ) -> Result<(), DomainError>;

    /// Unit of Work: chuyển active_version sang version được chọn trong 1 transaction.
    fn activate_version(&self, app_name: &str, version: &str, now: i64) -> Result<(), DomainError>;

    /// Xoá 1 version (chỉ khi không phải active).
    fn delete_version(&self, app_name: &str, version: &str) -> Result<AppVersion, DomainError>;

    /// Xoá toàn bộ app và các version của nó.
    fn delete_app(&self, app_name: &str) -> Result<bool, DomainError>;
}

/// Repository interface (Port) cho xác thực người dùng & phiên đăng nhập.
pub trait AuthRepository: Send + Sync {
    fn authenticate(&self, email: &str, password: &str) -> Result<(String, AuthUserRecord), DomainError>;
    fn get_session_user(&self, token: &str) -> Result<Option<AuthUserRecord>, DomainError>;
    fn delete_session(&self, token: &str) -> Result<(), DomainError>;
    fn list_users(&self) -> Result<Vec<AuthUserRecord>, DomainError>;
}

/// Repository interface (Port) cho chính sách phân quyền User-Role-Artifact.
pub trait AccessPolicyRepository: Send + Sync {
    fn list_roles(&self) -> Result<Vec<RoleRecord>, DomainError>;
    fn list_policies(&self, user_id: Option<&str>) -> Result<Vec<UserRolePolicy>, DomainError>;
    fn get_policy(&self, user_id: &str, role_id: &str) -> Result<Option<UserRolePolicy>, DomainError>;
    fn get_user_policies(&self, user_id: &str) -> Result<Vec<UserRolePolicy>, DomainError>;
    fn upsert_policy(&self, policy: &UserRolePolicy) -> Result<UserRolePolicy, DomainError>;
    fn delete_policy(&self, user_id: &str, role_id: &str) -> Result<bool, DomainError>;
}
