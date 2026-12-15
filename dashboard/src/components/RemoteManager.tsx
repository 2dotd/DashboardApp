import React from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import type { RemoteAppConfig } from '../types/remote';

interface RemoteManagerProps {
  remotes: RemoteAppConfig[];
  registryError: string | null;
  onSelectRemote: (name: string) => void;
}

const STATUS_DOT_VARIANT = {
  online: 'success',
  offline: 'warning',
  unknown: 'neutral',
} as const;

export const RemoteManager: React.FC<RemoteManagerProps> = ({
  remotes,
  registryError,
  onSelectRemote,
}) => {
  const visibleRemotes = remotes.filter((r) => r.enabled);
  const online = remotes.filter((r) => r.status === 'online').length;
  const offline = remotes.filter((r) => r.status === 'offline').length;

  return (
    <VStack gap={5} maxWidth={1120} width="100%" className="manager-center">
      {registryError && (
        <Banner
          status="error"
          title="Không kết nối được Registry API"
          description={`${registryError}. App con sẽ không tự xuất hiện cho tới khi registry hoạt động.`}
        />
      )}

      <Grid columns={{ minWidth: 180 }} gap={3}>
        <Card padding={4}>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">
              Tổng app con
            </Text>
            <Heading level={2}>{remotes.length}</Heading>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">
              Online
            </Text>
            <Heading level={2}>{online}</Heading>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">
              Offline
            </Text>
            <Heading level={2}>{offline}</Heading>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">
              Tự đăng ký
            </Text>
            <Heading level={2}>{remotes.filter((r) => r.source === 'registry').length}</Heading>
          </VStack>
        </Card>
      </Grid>

      {visibleRemotes.length === 0 ? (
        <Card padding={5}>
          <Text color="secondary">
            Chưa có app con nào. Chạy <code>docker compose up -d app-avm</code> hoặc <code>npm run dev</code> trong{' '}
            <code>app-avm</code> / <code>app-cic</code> — app sẽ tự xuất hiện ở đây sau vài giây.
          </Text>
        </Card>
      ) : (
        <Grid columns={{ minWidth: 260 }} gap={4}>
          {visibleRemotes.map((r) => (
            <button
              key={r.name}
              type="button"
              className="astryx-card-btn"
              onClick={() => onSelectRemote(r.name)}
            >
              <Card padding={4} elevation="low">
                <HStack hAlign="between" vAlign="center" gap={3}>
                  <Text weight="semibold" size="base">
                    {r.label}
                  </Text>
                  <StatusDot
                    variant={STATUS_DOT_VARIANT[r.status]}
                    label={r.status}
                    isPulsing={r.status === 'online'}
                  />
                </HStack>
              </Card>
            </button>
          ))}
        </Grid>
      )}
    </VStack>
  );
};
