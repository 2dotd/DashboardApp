use std::sync::Arc;

use serde::Deserialize;

use crate::domain::access_control::{AccessType, UserRolePolicy};
use crate::domain::repository::{AccessPolicyRepository, RoleRecord};
use crate::domain::version::DomainError;

#[derive(Debug, Deserialize)]
pub struct UpsertAccessPolicyInput {
    pub user_id: String,
    pub role_id: String,
    pub access_type: String,
    pub artifact_ids: Vec<String>,
}

pub struct AccessControlService {
    repo: Arc<dyn AccessPolicyRepository>,
}

impl AccessControlService {
    pub fn new(repo: Arc<dyn AccessPolicyRepository>) -> Self {
        Self { repo }
    }

    pub fn list_roles(&self) -> Result<Vec<RoleRecord>, DomainError> {
        self.repo.list_roles()
    }

    pub fn list_policies(&self, user_id: Option<&str>) -> Result<Vec<UserRolePolicy>, DomainError> {
        self.repo.list_policies(user_id)
    }

    pub fn get_policy(
        &self,
        user_id: &str,
        role_id: &str,
    ) -> Result<Option<UserRolePolicy>, DomainError> {
        self.repo.get_policy(user_id, role_id)
    }

    pub fn upsert_policy(
        &self,
        input: UpsertAccessPolicyInput,
    ) -> Result<UserRolePolicy, DomainError> {
        let access_type = AccessType::parse(&input.access_type)?;
        let policy = UserRolePolicy::new(
            input.user_id,
            input.role_id,
            access_type,
            input.artifact_ids,
        )?;
        self.repo.upsert_policy(&policy)
    }

    pub fn delete_policy(&self, user_id: &str, role_id: &str) -> Result<bool, DomainError> {
        self.repo.delete_policy(user_id, role_id)
    }

    /// Kiểm tra quyền truy cập Artifact cho User (theo Role cụ thể hoặc toàn bộ Role của User).
    /// Mặc định Default Deny nếu không có policy nào.
    pub fn can_access(
        &self,
        user_id: &str,
        role_id: Option<&str>,
        artifact_id: &str,
    ) -> Result<bool, DomainError> {
        if let Some(rid) = role_id {
            let Some(policy) = self.repo.get_policy(user_id, rid)? else {
                return Ok(false);
            };
            return Ok(policy.to_policy().can_access(artifact_id));
        }

        let policies = self.repo.get_user_policies(user_id)?;
        if policies.is_empty() {
            return Ok(false);
        }
        Ok(policies
            .iter()
            .any(|p| p.to_policy().can_access(artifact_id)))
    }
}
