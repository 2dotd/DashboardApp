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

export interface AdminOverviewResponse {
  ok?: boolean;
  artifacts?: AdminAppOverview[];
  apps?: AdminAppOverview[];
}
