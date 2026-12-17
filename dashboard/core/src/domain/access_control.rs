use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::domain::version::DomainError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum AccessType {
    Allow,
    Block,
}

impl AccessType {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Allow => "ALLOW",
            Self::Block => "BLOCK",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, DomainError> {
        match raw.trim().to_uppercase().as_str() {
            "ALLOW" => Ok(Self::Allow),
            "BLOCK" => Ok(Self::Block),
            other => Err(DomainError::InvalidPayload(format!(
                "access_type không hợp lệ: '{other}'. Chỉ chấp nhận ALLOW hoặc BLOCK."
            ))),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ArtifactAccessPolicy {
    pub access_type: AccessType,
    pub artifact_ids: Vec<String>,
}

impl ArtifactAccessPolicy {
    pub fn new(access_type: AccessType, artifact_ids: Vec<String>) -> Result<Self, DomainError> {
        let mut seen = HashSet::with_capacity(artifact_ids.len());
        let mut normalized = Vec::with_capacity(artifact_ids.len());
        for id in artifact_ids {
            let trimmed = id.trim().to_string();
            if trimmed.is_empty() {
                return Err(DomainError::InvalidPayload(
                    "artifact_ids không được chứa giá trị rỗng.".to_string(),
                ));
            }
            if !seen.insert(trimmed.clone()) {
                return Err(DomainError::InvalidPayload(format!(
                    "artifact_ids bị trùng lặp: '{trimmed}'."
                )));
            }
            normalized.push(trimmed);
        }
        Ok(Self {
            access_type,
            artifact_ids: normalized,
        })
    }

    pub fn can_access(&self, artifact_id: &str) -> bool {
        let contains = self.artifact_ids.iter().any(|id| id == artifact_id);
        match self.access_type {
            AccessType::Allow => contains,
            AccessType::Block => !contains,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserRolePolicy {
    pub user_id: String,
    pub role_id: String,
    pub access_type: AccessType,
    pub artifact_ids: Vec<String>,
}

impl UserRolePolicy {
    pub fn new(
        user_id: String,
        role_id: String,
        access_type: AccessType,
        artifact_ids: Vec<String>,
    ) -> Result<Self, DomainError> {
        let uid = user_id.trim().to_string();
        let rid = role_id.trim().to_string();
        if uid.is_empty() || rid.is_empty() {
            return Err(DomainError::InvalidPayload(
                "user_id và role_id không được để trống.".to_string(),
            ));
        }
        let policy = ArtifactAccessPolicy::new(access_type, artifact_ids)?;
        Ok(Self {
            user_id: uid,
            role_id: rid,
            access_type: policy.access_type,
            artifact_ids: policy.artifact_ids,
        })
    }

    pub fn to_policy(&self) -> ArtifactAccessPolicy {
        ArtifactAccessPolicy {
            access_type: self.access_type,
            artifact_ids: self.artifact_ids.clone(),
        }
    }
}
