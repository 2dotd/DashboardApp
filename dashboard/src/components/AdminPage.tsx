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
import { RemoteAppView } from './RemoteAppView';

interface AppVersionItem {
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
  versions: AppVersionItem[];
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
  const [previewVersion, setPreviewVersion] = useState<string | null>(null);

  useEffect(() => {
    setPreviewVersion(null);
  }, [selectedAppName]);

  const loadOverview = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      setApps(Array.isArray(data.apps) ? data.apps : []);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không tải được danh sách version từ core',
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
    if (selectedApp && !previewVersion) {
      const initialVer = selectedApp.active_version || selectedApp.versions[0]?.version || null;
      if (initialVer) setPreviewVersion(initialVer);
    }
  }, [selectedApp, previewVersion]);

  const handleActivate = async (appName: string, version: string) => {
    try {
      const res = await fetch(
        `/api/apps/${encodeURIComponent(appName)}/versions/${encodeURIComponent(version)}/activate`,
        { method: 'POST' },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      onNotify(`Đã chuyển ${appName} sang chạy ${version}`, 'success');
      await loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể kích hoạt version',
        'error',
      );
    }
  };

  const handleDeleteVersion = async (appName: string, version: string) => {
    try {
      const res = await fetch(
        `/api/apps/${encodeURIComponent(appName)}/versions/${encodeURIComponent(version)}`,
        { method: 'DELETE' },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      setPreviewVersion(selectedApp?.active_version ?? null);
      onNotify(`Đã xoá ${appName}@${version}`, 'info');
      await loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể xoá version',
        'error',
      );
    }
  };

  const previewRemote = useMemo<RemoteAppConfig | null>(() => {
    if (!selectedApp || !previewVersion) return null;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return {
      id: `preview:${selectedApp.name}:${previewVersion}`,
      name: selectedApp.name,
      label: selectedApp.label,
      exposedModule: selectedApp.exposed_module || './App',
      entry: `${origin}/remotes/${encodeURIComponent(selectedApp.name)}/versions/${encodeURIComponent(previewVersion)}/mf-manifest.json`,
      version: previewVersion,
      enabled: true,
      source: 'registry',
      status: 'online',
    };
  }, [selectedApp, previewVersion]);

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

  const versionOptions = useMemo(() => {
    if (!selectedApp) return [];
    return selectedApp.versions.map((v) => ({
      value: v.version,
      label:
        v.version === selectedApp.active_version
          ? `${v.version} (Đang chạy)`
          : `${v.version} (${v.bundle_hash})`,
    }));
  }, [selectedApp]);

  const isPreviewingActive = Boolean(
    selectedApp && previewVersion && selectedApp.active_version === previewVersion,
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
            {selectedApp ? selectedApp.label : 'Admin · Quản lý App & Version Build'}
          </Heading>
          {selectedApp && (
            <Badge label={`Đang chạy: ${selectedApp.active_version || '—'}`} variant="success" />
          )}
        </HStack>

        <HStack vAlign="center" gap={2} wrap="wrap">
          {selectedApp && versionOptions.length > 0 && (
            <>
              <Selector
                label="Chọn version"
                isLabelHidden
                size="sm"
                options={versionOptions}
                value={previewVersion ?? selectedApp.active_version}
                onChange={(val) => {
                  if (val) setPreviewVersion(val);
                }}
              />
              {previewVersion && !isPreviewingActive && (
                <>
                  <Button
                    variant="primary"
                    size="sm"
                    label="Chọn chạy"
                    onClick={() => handleActivate(selectedApp.name, previewVersion)}
                  />
                  <Button
                    variant="destructive"
                    size="sm"
                    label="Xoá version"
                    onClick={() => handleDeleteVersion(selectedApp.name, previewVersion)}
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
            Chưa có app nào được publish version. Chạy <code>docker compose up -d --build</code> để các app con đẩy build lên.
          </Text>
        </Card>
      ) : selectedApp ? (
        previewRemote && previewHost ? (
          <RemoteAppView remote={previewRemote} host={previewHost} />
        ) : (
          <Card padding={5}>
            <Text color="secondary">App này chưa có version nào để xem trước.</Text>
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
                      {app.versions.length} version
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
