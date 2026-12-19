use serde::{Deserialize, Serialize};

use crate::domain::version::DomainError;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthUserRecord {
    pub id: String,
    pub email: String,
    pub name: String,
    pub role: String,
    pub avatar_url: String,
}

pub trait AuthRepository: Send + Sync {
    fn authenticate(&self, email: &str, password: &str) -> Result<(String, AuthUserRecord), DomainError>;
    fn get_session_user(&self, token: &str) -> Result<Option<AuthUserRecord>, DomainError>;
    fn delete_session(&self, token: &str) -> Result<(), DomainError>;
    fn list_users(&self) -> Result<Vec<AuthUserRecord>, DomainError>;
}
