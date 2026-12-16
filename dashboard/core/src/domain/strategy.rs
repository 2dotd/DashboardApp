use crate::domain::version::AppVersion;

/// Strategy Pattern: chiến lược tự động sinh mã version mới khi app con upload build.
pub trait VersionNumberingStrategy: Send + Sync {
    fn next_version(&self, existing: &[AppVersion], requested_semver: Option<&str>) -> String;
}

/// Chiến lược mặc định: v1 -> v2 -> v3 ... (tăng dần theo số build).
pub struct AutoIncrementStrategy;

impl VersionNumberingStrategy for AutoIncrementStrategy {
    fn next_version(&self, existing: &[AppVersion], _requested_semver: Option<&str>) -> String {
        let max_num = existing
            .iter()
            .filter_map(|v| v.version.strip_prefix('v')?.parse::<u64>().ok())
            .max()
            .unwrap_or(0);
        format!("v{}", max_num + 1)
    }
}

/// Chiến lược Semver + Build number: 1.1.0+1 -> 1.1.0+2 ...
pub struct SemverBuildStrategy;

impl VersionNumberingStrategy for SemverBuildStrategy {
    fn next_version(&self, existing: &[AppVersion], requested_semver: Option<&str>) -> String {
        let base = requested_semver
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("1.0.0");
        let next_build = existing.len() + 1;
        format!("{base}+{next_build}")
    }
}
