import React from 'react';
import meta from '../remote.meta.json';

/** Phải khớp với HostContext của Dashboard (dashboard/src/types/remote.ts). */
export interface HostContext {
  hostName: string;
  hostVersion: string;
  user: { id: string; name: string; role: string };
  theme: 'dark' | 'light';
  remote: { name: string; label: string; version?: string; entry: string; registeredAt?: number };
  peers: Array<{ name: string; label: string; status: 'online' | 'offline' | 'unknown' }>;
  notify: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
  navigate: (remoteName: string) => void;
}

export const remoteMeta = meta;

/**
 * Thanh thông tin hiển thị: app con đang chạy độc lập hay trong Host,
 * metadata của chính nó, user từ Host và các app con khác (peers).
 */
export const HostBridge: React.FC<{ host?: HostContext; accent: string }> = ({ host, accent }) => {
  const registeredAt = host?.remote.registeredAt
    ? new Date(host.remote.registeredAt).toLocaleTimeString()
    : null;

  return (
    <div className="mfb-bar" style={{ borderColor: accent }}>
      <div className="mfb-group">
        <span className={`mfb-dot ${host ? 'mfb-dot-on' : ''}`} />
        <strong>{host ? `Đang chạy trong ${host.hostName} v${host.hostVersion}` : 'Đang chạy độc lập (standalone)'}</strong>
      </div>

      <div className="mfb-group">
        <span className="mfb-k">Remote</span>
        <code className="mfb-code">{meta.name}</code>
        <span className="mfb-k">Version</span>
        <span>v{meta.version}</span>
        <span className="mfb-k">Owner</span>
        <span>{meta.owner}</span>
        {registeredAt && (
          <>
            <span className="mfb-k">Đăng ký lúc</span>
            <span>{registeredAt}</span>
          </>
        )}
      </div>

      {host && (
        <div className="mfb-group">
          <span className="mfb-k">User</span>
          <span>
            {host.user.name} ({host.user.role})
          </span>
          {host.peers.length > 0 && <span className="mfb-k">Mở app khác</span>}
          {host.peers.map((p) => (
            <button
              key={p.name}
              type="button"
              className="mfb-btn"
              disabled={p.status === 'offline'}
              onClick={() => host.navigate(p.name)}
              title={p.status}
            >
              {p.label} →
            </button>
          ))}
          <button
            type="button"
            className="mfb-btn"
            onClick={() => host.notify(`Xin chào từ ${meta.label} v${meta.version}!`, 'info')}
          >
            Gửi thông báo tới Host
          </button>
        </div>
      )}
    </div>
  );
};
