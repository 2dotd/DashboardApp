use crate::domain::version::{AppRecord, AppVersion, DomainError};

/// Repository Pattern: tách biệt truy cập dữ liệu SQLite3 khỏi business logic.
pub trait VersionRepository: Send + Sync {
    fn list_apps(&self) -> Result<Vec<AppRecord>, DomainError>;
    fn get_app(&self, name: &str) -> Result<Option<AppRecord>, DomainError>;
    fn list_versions(&self, app_name: &str) -> Result<Vec<AppVersion>, DomainError>;
    fn get_version(&self, app_name: &str, version: &str) -> Result<Option<AppVersion>, DomainError>;

    /// Unit of Work: lưu app + version mới và đặt làm active trong 1 SQLite transaction.
    fn save_new_version_and_activate(
        &self,
        app: &AppRecord,
        version: &AppVersion,
    ) -> Result<(), DomainError>;

    /// Unit of Work: chuyển active_version sang version được chọn trong 1 SQLite transaction.
    fn activate_version(&self, app_name: &str, version: &str, now: i64) -> Result<(), DomainError>;

    /// Xoá 1 version khỏi SQLite (chỉ khi không phải active).
    fn delete_version(&self, app_name: &str, version: &str) -> Result<AppVersion, DomainError>;

    /// Xoá toàn bộ app và các version của nó.
    fn delete_app(&self, app_name: &str) -> Result<bool, DomainError>;
}
