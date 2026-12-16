import React from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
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

type CardVariant = 'blue' | 'teal' | 'purple' | 'green' | 'orange' | 'cyan' | 'pink';

const CARD_VARIANTS: CardVariant[] = ['blue', 'teal', 'purple', 'green', 'orange', 'cyan', 'pink'];

function pickCardVariant(remote: RemoteAppConfig, index: number): CardVariant {
  const c = (remote.color ?? '').toLowerCase();
  if (c.includes('0f766e') || c.includes('0d9488')) return 'teal';
  if (c.includes('059669') || c.includes('16a34a')) return 'green';
  if (c.includes('7c3aed') || c.includes('8b5cf6')) return 'purple';
  if (c.includes('ea580c') || c.includes('d97706')) return 'orange';
  if (c.includes('0891b2')) return 'cyan';
  if (c.includes('2563eb') || c.includes('3b82f6')) return 'blue';
  return CARD_VARIANTS[index % CARD_VARIANTS.length];
}

export const RemoteManager: React.FC<RemoteManagerProps> = ({
  remotes,
  registryError,
  onSelectRemote,
}) => {
  const visibleRemotes = remotes.filter((r) => r.enabled);

  return (
    <VStack gap={5} width="100%">
      {registryError && (
        <Banner
          status="error"
          title="Không kết nối được Registry API"
          description={`${registryError}. App con sẽ không tự xuất hiện cho tới khi registry hoạt động.`}
        />
      )}

      {visibleRemotes.length === 0 ? (
        <Card padding={5}>
          <Text color="secondary">
            Chưa có app con nào. Chạy <code>docker compose up -d</code> để các app con tự đẩy build lên Dashboard.
          </Text>
        </Card>
      ) : (
        <Grid columns={{ minWidth: 260 }} gap={4}>
          {visibleRemotes.map((r, idx) => (
            <button
              key={r.name}
              type="button"
              className="astryx-card-btn"
              onClick={() => onSelectRemote(r.name)}
            >
              <Card padding={4} elevation="low" variant={pickCardVariant(r, idx)}>
                <VStack gap={2}>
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
                  {r.description && (
                    <Text type="supporting" color="secondary" maxLines={2}>
                      {r.description}
                    </Text>
                  )}
                </VStack>
              </Card>
            </button>
          ))}
        </Grid>
      )}
    </VStack>
  );
};
