export type RemoteSource = 'registry' | 'static' | 'manual';
export type RemoteStatus = 'online' | 'offline' | 'unknown';

export interface RemoteAppConfig {
  /** Unique identifier in the host UI */
  id: string;
  /** Module Federation `name` defined in the child app's config */
  name: string;
  /** Display name shown in the host sidebar */
  label: string;
  /** URL to mf-manifest.json (recommended) or remoteEntry.js */
  entry: string;
  /** Exposed module key from child app, e.g. "./App" */
  exposedModule: string;
  description?: string;
  /** Whether this remote is shown / loadable */
  enabled: boolean;

  // ---- Metadata app con tự gửi lên khi đăng ký ----
  version?: string;
  owner?: string;
  icon?: string;
  color?: string;
  tags?: string[];
  homepage?: string;

  // ---- Do Host / Registry tính toán ----
  source: RemoteSource;
  status: RemoteStatus;
  registeredAt?: number;
  lastSeen?: number;
}

export interface RemotesManifestFile {
  remotes: Array<Partial<RemoteAppConfig>>;
}

export interface RegistryResponse {
  ttlMs: number;
  serverTime: number;
  artifacts?: Array<Omit<RemoteAppConfig, 'id' | 'enabled' | 'source'>>;
  remotes?: Array<Omit<RemoteAppConfig, 'id' | 'enabled' | 'source'>>;
}

/**
 * Context Host truyền xuống cho app con qua props (`<RemoteApp host={...} />`).
 * App con có thể đọc thông tin Host và gọi lại Host qua các callback.
 */
export interface HostContext {
  hostName: string;
  hostVersion: string;
  user: { id: string; name: string; role: string };
  theme: 'dark' | 'light';
  remote: {
    name: string;
    label: string;
    version?: string;
    entry: string;
    registeredAt?: number;
  };
  /** Danh sách app con khác đang online (để app con có thể deep-link sang nhau) */
  peers: Array<{ name: string; label: string; status: RemoteStatus }>;
  /** Hiển thị thông báo trên Host */
  notify: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
  /** Điều hướng sang app con khác trong Host */
  navigate: (remoteName: string) => void;
}
