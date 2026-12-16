import React, { Suspense, useMemo, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { Spinner } from '@astryxdesign/core/Spinner';
import { VStack } from '@astryxdesign/core/Stack';
import type { HostContext, RemoteAppConfig } from '../types/remote';
import { fetchRemoteComponent } from '../services/remoteRegistry';
import { ErrorBoundary } from './ErrorBoundary';

interface RemoteAppViewProps {
  remote: RemoteAppConfig;
  host: HostContext;
}

export const RemoteAppView: React.FC<RemoteAppViewProps> = ({ remote, host }) => {
  const [reloadKey, setReloadKey] = useState(0);
  const resetKey = `${remote.name}|${remote.entry}|${remote.exposedModule}|${remote.version}|${reloadKey}`;

  const LazyRemoteComponent = useMemo(
    () => React.lazy(() => fetchRemoteComponent<{ host: HostContext }>(remote)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resetKey],
  );

  return (
    <VStack gap={4}>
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
