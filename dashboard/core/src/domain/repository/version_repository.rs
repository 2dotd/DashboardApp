use crate::domain::version::{AppRecord, AppVersion, DomainError};

pub trait VersionRepository: Send + Sync {
    fn list_apps(&self) -> Result<Vec<AppRecord>, DomainError>;
    fn get_app(&self, name: &str) -> Result<Option<AppRecord>, DomainError>;
    fn list_versions(&self, app_name: &str) -> Result<Vec<AppVersion>, DomainError>;
    fn get_version(&self, app_name: &str, version: &str) -> Result<Option<AppVersion>, DomainError>;

    fn save_new_version_and_activate(
        &self,
        app: &AppRecord,
        version: &AppVersion,
    ) -> Result<(), DomainError>;

    fn activate_version(&self, app_name: &str, version: &str, now: i64) -> Result<(), DomainError>;
    fn delete_version(&self, app_name: &str, version: &str) -> Result<AppVersion, DomainError>;
    fn delete_app(&self, app_name: &str) -> Result<bool, DomainError>;
}
