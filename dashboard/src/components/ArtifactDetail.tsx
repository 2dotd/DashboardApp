import React, { Suspense, useMemo, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { Spinner } from '@astryxdesign/core/Spinner';
import { VStack } from '@astryxdesign/core/Stack';
import type { HostContext, RemoteAppConfig } from '@/types/remote';
import { fetchRemoteComponent } from '@/services/remoteRegistry';
import { ErrorBoundary } from '@/components/ErrorBoundary';

interface ArtifactDetailProps {
  artifact: RemoteAppConfig;
  host: HostContext;
}

export const ArtifactDetail: React.FC<ArtifactDetailProps> = ({ artifact, host }) => {
  const [reloadKey, setReloadKey] = useState(0);
  const resetKey = `${artifact.name}|${artifact.entry}|${artifact.exposedModule}|${artifact.version}|${reloadKey}`;

  const LazyArtifactComponent = useMemo(
    () => React.lazy(() => fetchRemoteComponent<{ host: HostContext }>(artifact)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resetKey],
  );

  return (
    <VStack gap={4}>
      {artifact.status === 'offline' && (
        <Banner
          status="warning"
          title={`Artifact ${artifact.label} đã mất heartbeat`}
          description="Có thể container đã dừng. Phần đã tải vẫn hiển thị, nhưng tải lại sẽ lỗi cho tới khi artifact chạy lại."
        />
      )}

      <Card padding={4} minHeight={420}>
        <ErrorBoundary
          resetKey={resetKey}
          remoteName={artifact.label}
          remoteEntry={artifact.entry}
          onRetry={() => setReloadKey((k) => k + 1)}
        >
          <Suspense
            fallback={
              <VStack hAlign="center" vAlign="center" minHeight={300}>
                <Spinner size="lg" label={`Đang tải artifact ${artifact.label}...`} />
              </VStack>
            }
          >
            <LazyArtifactComponent host={host} />
          </Suspense>
        </ErrorBoundary>
      </Card>
    </VStack>
  );
};
