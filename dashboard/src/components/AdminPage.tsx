import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { HostContext, RemoteAppConfig } from '../types/remote';
import { Artifact } from './Artifact';

interface AppArtifactItem {
  id: string;
  app_name: string;
  version: string;
  state: 'active' | 'archived';
  bundle_hash: string;
  file_count: number;
  created_at: number;
}

interface AdminAppOverview {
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

interface AdminPageProps {
  selectedAppName: string | null;
  user: { id: string; name: string; role: string };
  onSelectAdminApp: (name: string | null) => void;
  onOpenApp: (name: string) => void;
  onNotify: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

type CardVariant = 'blue' | 'teal' | 'purple' | 'green' | 'orange' | 'cyan' | 'pink';
const CARD_VARIANTS: CardVariant[] = ['blue', 'teal', 'purple', 'green', 'orange', 'cyan', 'pink'];

function pickCardVariant(color: string | undefined, index: number): CardVariant {
  const c = (color ?? '').toLowerCase();
  if (c.includes('0f766e') || c.includes('0d9488')) return 'teal';
  if (c.includes('059669') || c.includes('16a34a')) return 'green';
  if (c.includes('7c3aed') || c.includes('8b5cf6')) return 'purple';
  if (c.includes('ea580c') || c.includes('d97706')) return 'orange';
  if (c.includes('0891b2')) return 'cyan';
  if (c.includes('2563eb') || c.includes('3b82f6')) return 'blue';
  return CARD_VARIANTS[index % CARD_VARIANTS.length];
}

export const AdminPage: React.FC<AdminPageProps> = ({
  selectedAppName,
  user,
  onSelectAdminApp,
  onOpenApp,
  onNotify,
}) => {
  const [apps, setApps] = useState<AdminAppOverview[]>([]);
  const [loading, setLoading] = useState(true);
  const [previewArtifact, setPreviewArtifact] = useState<string | null>(null);

  useEffect(() => {
    setPreviewArtifact(null);
  }, [selectedAppName]);

  const loadOverview = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      setApps(Array.isArray(data.artifacts) ? data.artifacts : Array.isArray(data.apps) ? data.apps : []);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không tải được danh sách artifact từ core',
        'error',
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const selectedApp = selectedAppName
    ? apps.find((a) => a.name === selectedAppName) ?? null
    : null;

  useEffect(() => {
    if (selectedApp && !previewArtifact) {
      const initialArtifact = selectedApp.active_version || selectedApp.versions[0]?.version || null;
      if (initialArtifact) setPreviewArtifact(initialArtifact);
    }
  }, [selectedApp, previewArtifact]);

  const handleActivate = async (appName: string, artifact: string) => {
    try {
      const res = await fetch(
        `/api/artifacts/${encodeURIComponent(appName)}/versions/${encodeURIComponent(artifact)}/activate`,
        { method: 'POST' },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      onNotify(`Đã chuyển ${appName} sang chạy ${artifact}`, 'success');
      await loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể kích hoạt artifact',
        'error',
      );
    }
  };

  const handleDeleteArtifact = async (appName: string, artifact: string) => {
    try {
      const res = await fetch(
        `/api/artifacts/${encodeURIComponent(appName)}/versions/${encodeURIComponent(artifact)}`,
        { method: 'DELETE' },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      setPreviewArtifact(selectedApp?.active_version ?? null);
      onNotify(`Đã xoá ${appName}@${artifact}`, 'info');
      await loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể xoá artifact',
        'error',
      );
    }
  };

  const previewRemote = useMemo<RemoteAppConfig | null>(() => {
    if (!selectedApp || !previewArtifact) return null;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return {
      id: `preview:${selectedApp.name}:${previewArtifact}`,
      name: selectedApp.name,
      label: selectedApp.label,
      exposedModule: selectedApp.exposed_module || './App',
      entry: `${origin}/artifacts/${encodeURIComponent(selectedApp.name)}/versions/${encodeURIComponent(previewArtifact)}/mf-manifest.json`,
      version: previewArtifact,
      enabled: true,
      source: 'registry',
      status: 'online',
    };
  }, [selectedApp, previewArtifact]);

  const previewHost = useMemo<HostContext | null>(() => {
    if (!previewRemote) return null;
    return {
      hostName: 'DashboardApp',
      hostVersion: '1.1.0',
      user,
      theme: 'light',
      remote: {
        name: previewRemote.name,
        label: previewRemote.label,
        version: previewRemote.version,
        entry: previewRemote.entry,
      },
      peers: [],
      notify: onNotify,
      navigate: onOpenApp,
    };
  }, [previewRemote, user, onNotify, onOpenApp]);

  const artifactOptions = useMemo(() => {
    if (!selectedApp) return [];
    return selectedApp.versions.map((a) => ({
      value: a.version,
      label:
        a.version === selectedApp.active_version
          ? `${a.version} (Đang chạy)`
          : `${a.version} (${a.bundle_hash})`,
    }));
  }, [selectedApp]);

  const isPreviewingActive = Boolean(
    selectedApp && previewArtifact && selectedApp.active_version === previewArtifact,
  );

  return (
    <VStack gap={4} width="100%">
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
        <HStack vAlign="center" gap={3} wrap="wrap">
          {selectedApp && (
            <Button
              variant="secondary"
              size="sm"
              label="← Danh sách App"
              onClick={() => onSelectAdminApp(null)}
            />
          )}
          <Heading level={2}>
            {selectedApp ? selectedApp.label : 'Admin · Quản lý App & Artifact Build'}
          </Heading>
          {selectedApp && (
            <Badge label={`Đang chạy: ${selectedApp.active_version || '—'}`} variant="success" />
          )}
        </HStack>

        <HStack vAlign="center" gap={2} wrap="wrap">
          {selectedApp && artifactOptions.length > 0 && (
            <>
              <Selector
                label="Chọn artifact"
                isLabelHidden
                size="sm"
                options={artifactOptions}
                value={previewArtifact ?? selectedApp.active_version}
                onChange={(val) => {
                  if (val) setPreviewArtifact(val);
                }}
              />
              {previewArtifact && !isPreviewingActive && (
                <>
                  <Button
                    variant="primary"
                    size="sm"
                    label="Chọn chạy"
                    onClick={() => handleActivate(selectedApp.name, previewArtifact)}
                  />
                  <Button
                    variant="destructive"
                    size="sm"
                    label="Xoá artifact"
                    onClick={() => handleDeleteArtifact(selectedApp.name, previewArtifact)}
                  />
                </>
              )}
              <Button
                variant="secondary"
                size="sm"
                label="Mở App →"
                onClick={() => onOpenApp(selectedApp.name)}
              />
            </>
          )}
          <Button variant="ghost" size="sm" label="Làm mới" onClick={loadOverview} />
        </HStack>
      </HStack>

      {loading ? (
        <VStack hAlign="center" vAlign="center" minHeight={240}>
          <Spinner size="lg" label="Đang tải dữ liệu từ dashboard-core..." />
        </VStack>
      ) : apps.length === 0 ? (
        <Card padding={5}>
          <Text color="secondary">
            Chưa có app nào được publish artifact. Chạy <code>docker compose up -d --build</code> để các app con đẩy build lên.
          </Text>
        </Card>
      ) : selectedApp ? (
        previewRemote && previewHost ? (
          <Artifact artifact={previewRemote} host={previewHost} />
        ) : (
          <Card padding={5}>
            <Text color="secondary">App này chưa có artifact nào để xem trước.</Text>
          </Card>
        )
      ) : (
        <Grid columns={{ minWidth: 260 }} gap={4}>
          {apps.map((app, idx) => (
            <button
              key={app.name}
              type="button"
              className="astryx-card-btn"
              onClick={() => onSelectAdminApp(app.name)}
            >
              <Card padding={4} elevation="low" variant={pickCardVariant(app.color, idx)}>
                <VStack gap={2}>
                  <HStack hAlign="between" vAlign="center" gap={2}>
                    <Text weight="semibold" size="base">
                      {app.label}
                    </Text>
                    <Badge label={app.active_version || '—'} variant="success" />
                  </HStack>
                  {app.description && (
                    <Text type="supporting" color="secondary" maxLines={2}>
                      {app.description}
                    </Text>
                  )}
                  <HStack hAlign="between" vAlign="center">
                    <Text type="supporting" color="secondary">
                      {app.versions.length} artifact
                    </Text>
                    <Text type="supporting" color="secondary">
                      Chi tiết →
                    </Text>
                  </HStack>
                </VStack>
              </Card>
            </button>
          ))}
        </Grid>
      )}
    </VStack>
  );
};
