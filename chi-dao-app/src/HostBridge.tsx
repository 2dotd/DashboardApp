import React from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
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
export const HostBridge: React.FC<{ host?: HostContext }> = ({ host }) => {
  const registeredAt = host?.remote.registeredAt
    ? new Date(host.remote.registeredAt).toLocaleTimeString()
    : null;

  return (
    <Card padding={3} variant="muted">
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
        <HStack vAlign="center" gap={2} wrap="wrap">
          <StatusDot
            variant={host ? 'success' : 'neutral'}
            label={host ? 'Connected to Host' : 'Standalone'}
            isPulsing={Boolean(host)}
          />
          <Text weight="semibold">
            {host ? `Đang chạy trong ${host.hostName} v${host.hostVersion}` : 'Đang chạy độc lập (standalone)'}
          </Text>
          <Badge label={meta.name} variant="info" />
          <Badge label={`v${meta.version}`} variant="neutral" />
          <Text type="supporting" color="secondary">
            Owner: {meta.owner}
            {registeredAt ? ` · Đăng ký lúc ${registeredAt}` : ''}
          </Text>
        </HStack>

        {host && (
          <HStack vAlign="center" gap={2} wrap="wrap">
            <Text type="supporting" color="secondary">
              {host.user.name} ({host.user.role})
            </Text>
            {host.peers.map((p) => (
              <Button
                key={p.name}
                variant="secondary"
                size="sm"
                label={`${p.label} →`}
                isDisabled={p.status === 'offline'}
                onClick={() => host.navigate(p.name)}
              />
            ))}
            <Button
              variant="secondary"
              size="sm"
              label="Gửi thông báo tới Host"
              onClick={() => host.notify(`Xin chào từ ${meta.label} v${meta.version}!`, 'info')}
            />
          </HStack>
        )}
      </HStack>
    </Card>
  );
};
