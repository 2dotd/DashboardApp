use serde::{Deserialize, Serialize};

use crate::domain::access_control::UserRolePolicy;
use crate::domain::version::DomainError;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoleRecord {
    pub id: String,
    pub name: String,
    pub description: String,
}

pub trait AccessPolicyRepository: Send + Sync {
    fn list_roles(&self) -> Result<Vec<RoleRecord>, DomainError>;
    fn list_policies(&self, user_id: Option<&str>) -> Result<Vec<UserRolePolicy>, DomainError>;
    fn get_policy(&self, user_id: &str, role_id: &str) -> Result<Option<UserRolePolicy>, DomainError>;
    fn get_user_policies(&self, user_id: &str) -> Result<Vec<UserRolePolicy>, DomainError>;
    fn upsert_policy(&self, policy: &UserRolePolicy) -> Result<UserRolePolicy, DomainError>;
    fn delete_policy(&self, user_id: &str, role_id: &str) -> Result<bool, DomainError>;
}
