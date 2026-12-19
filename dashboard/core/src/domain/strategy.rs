use crate::domain::version::ArtifactVersion;

pub trait VersionNumberingStrategy: Send + Sync {
    fn next_version(&self, existing: &[ArtifactVersion], requested_semver: Option<&str>) -> String;
}

pub struct AutoIncrementStrategy;

impl VersionNumberingStrategy for AutoIncrementStrategy {
    fn next_version(&self, existing: &[ArtifactVersion], _requested_semver: Option<&str>) -> String {
        let max_num = existing
            .iter()
            .filter_map(|v| v.version.strip_prefix('v')?.parse::<u64>().ok())
            .max()
            .unwrap_or(0);
        format!("v{}", max_num + 1)
    }
}

pub struct SemverBuildStrategy;

impl VersionNumberingStrategy for SemverBuildStrategy {
    fn next_version(&self, existing: &[ArtifactVersion], requested_semver: Option<&str>) -> String {
        let base = requested_semver
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("1.0.0");
        let next_build = existing.len() + 1;
        format!("{base}+{next_build}")
    }
}
