import React, { Suspense, useMemo, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Spinner } from '@astryxdesign/core/Spinner';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import type { HostContext, RemoteAppConfig } from '../types/remote';
import { buildRemoteModuleId, fetchRemoteComponent, formatRelativeTime } from '../services/remoteRegistry';
import { ErrorBoundary } from './ErrorBoundary';

interface RemoteAppViewProps {
  remote: RemoteAppConfig;
  host: HostContext;
}

const STATUS_DOT_VARIANT = {
  online: 'success',
  offline: 'warning',
  unknown: 'neutral',
} as const;

export const RemoteAppView: React.FC<RemoteAppViewProps> = ({ remote, host }) => {
  const [reloadKey, setReloadKey] = useState(0);
  const resetKey = `${remote.name}|${remote.entry}|${remote.exposedModule}|${remote.version}|${reloadKey}`;

  const LazyRemoteComponent = useMemo(
    () => React.lazy(() => fetchRemoteComponent<{ host: HostContext }>(remote)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resetKey],
  );

  const moduleId = buildRemoteModuleId(remote.name, remote.exposedModule || './App');

  return (
    <VStack gap={4}>
      <Card padding={3}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack vAlign="center" gap={2} wrap="wrap">
            <StatusDot
              variant={STATUS_DOT_VARIANT[remote.status]}
              label={remote.status}
              isPulsing={remote.status === 'online'}
            />
            <Text weight="semibold">{remote.label}</Text>
            {remote.version && <Badge label={`v${remote.version}`} variant="neutral" />}
            <Badge label={moduleId} variant="info" />
            <Text type="supporting" color="secondary">
              {remote.entry}
              {remote.lastSeen ? ` · heartbeat ${formatRelativeTime(remote.lastSeen)}` : ''}
            </Text>
          </HStack>
          <Button
            variant="secondary"
            size="sm"
            label="Reload Remote"
            onClick={() => setReloadKey((k) => k + 1)}
          />
        </HStack>
      </Card>

      {remote.status === 'offline' && (
        <Banner
          status="warning"
          title={`App con ${remote.label} đã mất heartbeat`}
          description="Có thể container đã dừng. Phần đã tải vẫn hiển thị, nhưng tải lại sẽ lỗi cho tới khi app con chạy lại."
        />
      )}

      <Card padding={4} minHeight={420}>
        <ErrorBoundary
          resetKey={resetKey}
          remoteName={remote.label}
          remoteEntry={remote.entry}
          onRetry={() => setReloadKey((k) => k + 1)}
        >
          <Suspense
            fallback={
              <VStack hAlign="center" vAlign="center" minHeight={300}>
                <Spinner size="lg" label={`Đang tải app con ${remote.label}...`} />
              </VStack>
            }
          >
            <LazyRemoteComponent host={host} />
          </Suspense>
        </ErrorBoundary>
      </Card>
    </VStack>
  );
};
