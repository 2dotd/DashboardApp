use crate::domain::version::{Artifact, ArtifactVersion, DomainError};

pub trait VersionRepository: Send + Sync {
    fn list_apps(&self) -> Result<Vec<Artifact>, DomainError>;
    fn get_app(&self, name: &str) -> Result<Option<Artifact>, DomainError>;
    fn list_versions(&self, app_name: &str) -> Result<Vec<ArtifactVersion>, DomainError>;
    fn get_version(&self, app_name: &str, version: &str) -> Result<Option<ArtifactVersion>, DomainError>;

    fn save_new_version_and_activate(
        &self,
        app: &Artifact,
        version: &ArtifactVersion,
    ) -> Result<(), DomainError>;

    fn activate_version(&self, app_name: &str, version: &str, now: i64) -> Result<(), DomainError>;
    fn delete_version(&self, app_name: &str, version: &str) -> Result<ArtifactVersion, DomainError>;
    fn delete_app(&self, app_name: &str) -> Result<bool, DomainError>;
}
