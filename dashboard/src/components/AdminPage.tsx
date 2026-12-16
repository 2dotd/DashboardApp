import React, { useCallback, useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Spinner } from '@astryxdesign/core/Spinner';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Table, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';

interface AppVersionItem extends Record<string, unknown> {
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
  exposed_module: string;
  owner: string;
  active_version: string;
  entry: string;
  versions: AppVersionItem[];
}

interface AdminPageProps {
  onOpenApp: (name: string) => void;
}

export const AdminPage: React.FC<AdminPageProps> = ({ onOpenApp }) => {
  const [apps, setApps] = useState<AdminAppOverview[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ status: 'success' | 'error'; title: string } | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      setApps(Array.isArray(data.apps) ? data.apps : []);
    } catch (err) {
      setNotice({
        status: 'error',
        title: err instanceof Error ? err.message : 'Không tải được danh sách version từ core',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleActivate = async (appName: string, version: string) => {
    try {
      const res = await fetch(
        `/api/apps/${encodeURIComponent(appName)}/versions/${encodeURIComponent(version)}/activate`,
        { method: 'POST' },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      setNotice({ status: 'success', title: `Đã chuyển ${appName} sang chạy ${version}` });
      await loadOverview();
    } catch (err) {
      setNotice({
        status: 'error',
        title: err instanceof Error ? err.message : 'Không thể kích hoạt version',
      });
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
      setNotice({ status: 'success', title: `Đã xoá ${appName}@${version}` });
      await loadOverview();
    } catch (err) {
      setNotice({
        status: 'error',
        title: err instanceof Error ? err.message : 'Không thể xoá version',
      });
    }
  };

  const buildColumns = (appName: string): TableColumn<AppVersionItem>[] => [
    {
      key: 'version',
      header: 'Version',
      width: proportional(0.8, { minWidth: 90 }),
      renderCell: (v) => <Text weight="semibold">{v.version}</Text>,
    },
    {
      key: 'state',
      header: 'Trạng thái',
      width: proportional(1, { minWidth: 120 }),
      renderCell: (v) => (
        <HStack vAlign="center" gap={1.5}>
          <StatusDot
            variant={v.state === 'active' ? 'success' : 'neutral'}
            label={v.state}
            isPulsing={v.state === 'active'}
          />
          <Badge
            label={v.state === 'active' ? 'Đang chạy' : 'Lưu trữ'}
            variant={v.state === 'active' ? 'success' : 'neutral'}
          />
        </HStack>
      ),
    },
    {
      key: 'bundle_hash',
      header: 'Build Hash',
      width: proportional(1, { minWidth: 110 }),
      renderCell: (v) => <Text type="code">{v.bundle_hash}</Text>,
    },
    {
      key: 'file_count',
      header: 'Số file',
      width: proportional(0.7, { minWidth: 80 }),
      renderCell: (v) => <Text hasTabularNumbers>{v.file_count}</Text>,
    },
    {
      key: 'created_at',
      header: 'Thời gian build',
      width: proportional(1.4, { minWidth: 160 }),
      renderCell: (v) => (
        <Text type="supporting" color="secondary">
          {new Date(v.created_at).toLocaleString()}
        </Text>
      ),
    },
    {
      key: 'actions',
      header: 'Thao tác',
      width: proportional(1.3, { minWidth: 180 }),
      renderCell: (v) => (
        <HStack gap={1.5}>
          {v.state !== 'active' && (
            <Button
              variant="primary"
              size="sm"
              label="Chọn chạy"
              onClick={() => handleActivate(appName, v.version)}
            />
          )}
          <Button
            variant="destructive"
            size="sm"
            label="Xoá"
            isDisabled={v.state === 'active'}
            onClick={() => handleDeleteVersion(appName, v.version)}
          />
        </HStack>
      ),
    },
  ];

  return (
    <VStack gap={4} maxWidth={1120} width="100%" className="manager-center">
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2}>Admin · Quản lý App &amp; Version Build</Heading>
          <Text color="secondary">
            Danh sách các app con đã build và các version lưu trong SQLite3 (dashboard-core).
          </Text>
        </VStack>
        <Button variant="secondary" size="sm" label="Làm mới" onClick={loadOverview} />
      </HStack>

      {notice && (
        <Banner
          status={notice.status}
          title={notice.title}
          isDismissable
          onDismiss={() => setNotice(null)}
        />
      )}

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
      ) : (
        <VStack gap={4}>
          {apps.map((app) => (
            <Card key={app.name} padding={4}>
              <VStack gap={3}>
                <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                  <HStack vAlign="center" gap={2} wrap="wrap">
                    <Heading level={3}>{app.label}</Heading>
                    <Badge label={app.name} variant="info" />
                    <Badge label={`Active: ${app.active_version || '—'}`} variant="success" />
                  </HStack>
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Mở App →"
                    onClick={() => onOpenApp(app.name)}
                  />
                </HStack>

                <Table
                  data={app.versions}
                  columns={buildColumns(app.name)}
                  idKey="id"
                  density="balanced"
                  hasHover
                />
              </VStack>
            </Card>
          ))}
        </VStack>
      )}
    </VStack>
  );
};
