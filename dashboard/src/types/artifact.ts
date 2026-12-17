export interface AppArtifactItem {
  id: string;
  app_name: string;
  version: string;
  state: 'active' | 'archived';
  bundle_hash: string;
  file_count: number;
  created_at: number;
}

export interface AdminAppOverview {
  name: string;
  label: string;
  description?: string;
  color?: string;
  exposed_module: string;
  owner: string;
  active_version: string;
  entry: string;
  versions: AppArtifactItem[];
}

export interface AdminUserItem {
  id: string;
  email: string;
  name: string;
  role: string;
  avatar_url: string;
}

export interface AdminRoleItem {
  id: string;
  name: string;
  description: string;
}

export type AccessType = 'ALLOW' | 'BLOCK';

export interface UserRolePolicyItem {
  user_id: string;
  role_id: string;
  access_type: AccessType;
  artifact_ids: string[];
}

export interface AdminOverviewResponse {
  ok?: boolean;
  artifacts?: AdminAppOverview[];
  apps?: AdminAppOverview[];
  users?: AdminUserItem[];
  roles?: AdminRoleItem[];
  policies?: UserRolePolicyItem[];
}
