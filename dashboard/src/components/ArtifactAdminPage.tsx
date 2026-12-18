import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@astryxdesign/core/AppShell';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { Selector } from '@astryxdesign/core/Selector';
import {
  SideNav,
  SideNavHeading,
  SideNavItem,
  SideNavSection,
} from '@astryxdesign/core/SideNav';
import { Spinner } from '@astryxdesign/core/Spinner';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import type {
  AdminAppOverview,
  AdminRoleItem,
  AdminUserItem,
  UserRolePolicyItem,
} from '@/types/artifact';
import type { HostContext, RemoteAppConfig } from '@/types/remote';
import {
  activateArtifactVersion,
  deleteArtifactVersion,
  fetchAdminOverview,
} from '@/services/artifactService';
import { AccessControlPanel } from '@/components/AccessControlPanel';
import { ArtifactDetail } from '@/components/ArtifactDetail';

interface ArtifactAdminPageProps {
  selectedAppName: string | null;
  user: { id: string; name: string; role: string };
  onSelectAdminApp: (name: string | null) => void;
  onOpenApp: (name: string) => void;
  onBackHome: () => void;
  onLogout: () => void;
  onNotify: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

type AdminSection = 'artifacts' | 'users' | 'roles' | 'access';
type UserRow = AdminUserItem & { policyCount: number } & Record<string, unknown>;
type RoleRow = AdminRoleItem & { policyCount: number } & Record<string, unknown>;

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

function readPreviewQuery(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('preview');
}

function writePreviewQuery(version: string | null): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (version) {
    url.searchParams.set('preview', version);
  } else {
    url.searchParams.delete('preview');
  }
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}

export const ArtifactAdminPage: React.FC<ArtifactAdminPageProps> = ({
  selectedAppName,
  user,
  onSelectAdminApp,
  onOpenApp,
  onBackHome,
  onLogout,
  onNotify,
}) => {
  const queryClient = useQueryClient();
  const [section, setSection] = useState<AdminSection>('artifacts');
  const [accessTargetUserId, setAccessTargetUserId] = useState<string | undefined>(undefined);
  const [previewArtifact, setPreviewArtifact] = useState<string | null>(() => readPreviewQuery());
  const prevAppNameRef = React.useRef<string | null>(selectedAppName);

  useEffect(() => {
    if (prevAppNameRef.current !== selectedAppName) {
      prevAppNameRef.current = selectedAppName;
      setPreviewArtifact(null);
      writePreviewQuery(null);
    }
    if (selectedAppName) {
      setSection('artifacts');
    }
  }, [selectedAppName]);

  const {
    data: overviewData,
    isLoading: loading,
    refetch: loadOverview,
  } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: fetchAdminOverview,
  });

  const apps: AdminAppOverview[] = useMemo(() => {
    if (!overviewData) return [];
    return Array.isArray(overviewData.artifacts)
      ? overviewData.artifacts
      : Array.isArray(overviewData.apps)
        ? overviewData.apps
        : [];
  }, [overviewData]);

  const users: AdminUserItem[] = useMemo(
    () => (Array.isArray(overviewData?.users) ? overviewData.users : []),
    [overviewData],
  );

  const roles: AdminRoleItem[] = useMemo(
    () => (Array.isArray(overviewData?.roles) ? overviewData.roles : []),
    [overviewData],
  );

  const policies: UserRolePolicyItem[] = useMemo(
    () => (Array.isArray(overviewData?.policies) ? overviewData.policies : []),
    [overviewData],
  );

  const selectedApp = selectedAppName
    ? apps.find((a) => a.name === selectedAppName) ?? null
    : null;

  useEffect(() => {
    if (selectedApp && !previewArtifact) {
      const fromQuery = readPreviewQuery();
      const validFromQuery =
        fromQuery && selectedApp.versions.some((v) => v.version === fromQuery) ? fromQuery : null;
      const initialArtifact =
        validFromQuery || selectedApp.active_version || selectedApp.versions[0]?.version || null;
      if (initialArtifact) setPreviewArtifact(initialArtifact);
    }
  }, [selectedApp, previewArtifact]);

  const activateMutation = useMutation({
    mutationFn: activateArtifactVersion,
    onSuccess: async (_data, { appName, artifact }) => {
      writePreviewQuery(null);
      onNotify(`Đã chuyển ${appName} sang chạy ${artifact}`, 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['artifacts'] }),
      ]);
    },
    onError: (err) => {
      onNotify(
        err instanceof Error ? err.message : 'Không thể kích hoạt artifact',
        'error',
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteArtifactVersion,
    onSuccess: async (_data, { appName, artifact }) => {
      writePreviewQuery(null);
      setPreviewArtifact(selectedApp?.active_version ?? null);
      onNotify(`Đã xoá ${appName}@${artifact}`, 'info');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['artifacts'] }),
      ]);
    },
    onError: (err) => {
      onNotify(
        err instanceof Error ? err.message : 'Không thể xoá artifact',
        'error',
      );
    },
  });

  const handleActivate = (appName: string, artifact: string) => {
    activateMutation.mutate({ appName, artifact });
  };

  const handleDeleteArtifact = (appName: string, artifact: string) => {
    deleteMutation.mutate({ appName, artifact });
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

  const userRows = useMemo<UserRow[]>(
    () =>
      users.map((u) => ({
        ...u,
        policyCount: policies.filter((p) => p.user_id === u.id).length,
      })),
    [users, policies],
  );

  const roleRows = useMemo<RoleRow[]>(
    () =>
      roles.map((r) => ({
        ...r,
        policyCount: policies.filter((p) => p.role_id === r.id).length,
      })),
    [roles, policies],
  );

  const userColumns = useMemo<TableColumn<UserRow>[]>(
    () => [
      {
        key: 'id',
        header: 'User ID',
        width: pixel(110),
        renderCell: (item) => <Text weight="medium">{item.id}</Text>,
      },
      {
        key: 'name',
        header: 'Họ tên',
        width: proportional(1.5),
        renderCell: (item) => <Text weight="medium">{item.name}</Text>,
      },
      {
        key: 'email',
        header: 'Email',
        width: proportional(2),
        renderCell: (item) => <Text color="secondary">{item.email}</Text>,
      },
      {
        key: 'role',
        header: 'Role mặc định',
        width: pixel(130),
        renderCell: (item) => <Badge variant="purple" label={item.role} />,
      },
      {
        key: 'policyCount',
        header: 'Policies',
        width: pixel(110),
        renderCell: (item) => <Badge variant="info" label={String(item.policyCount)} />,
      },
      {
        key: 'actions',
        header: 'Thao tác',
        width: pixel(160),
        align: 'end',
        renderCell: (item) => (
          <HStack hAlign="end">
            <Button
              size="sm"
              variant="secondary"
              label="Phân quyền →"
              onClick={() => {
                setAccessTargetUserId(item.id);
                setSection('access');
              }}
            />
          </HStack>
        ),
      },
    ],
    [],
  );

  const roleColumns = useMemo<TableColumn<RoleRow>[]>(
    () => [
      {
        key: 'id',
        header: 'Role ID',
        width: pixel(140),
        renderCell: (item) => <Badge variant="purple" label={item.id} />,
      },
      {
        key: 'name',
        header: 'Tên Role',
        width: proportional(1),
        renderCell: (item) => <Text weight="medium">{item.name}</Text>,
      },
      {
        key: 'description',
        header: 'Mô tả',
        width: proportional(2),
        renderCell: (item) => <Text color="secondary">{item.description || '—'}</Text>,
      },
      {
        key: 'policyCount',
        header: 'User Policies',
        width: pixel(130),
        renderCell: (item) => <Badge variant="info" label={String(item.policyCount)} />,
      },
    ],
    [],
  );

  const sideNav = (
    <SideNav
      header={<SideNavHeading heading="Admin Console" />}
      style={{ width: 240 }}
      footer={
        <VStack gap={2} padding={2}>
          <Button
            variant="secondary"
            size="sm"
            label="← Về DashboardApp"
            onClick={onBackHome}
          />
          <Button
            variant="ghost"
            size="sm"
            label="Đăng xuất"
            onClick={onLogout}
          />
        </VStack>
      }
    >
      <SideNavSection title="Quản lý">
        <SideNavItem
          label="Artifacts"
          isSelected={section === 'artifacts'}
          onClick={() => {
            setSection('artifacts');
          }}
        />
        <SideNavItem
          label="Users"
          isSelected={section === 'users'}
          onClick={() => {
            onSelectAdminApp(null);
            setSection('users');
          }}
        />
        <SideNavItem
          label="Roles"
          isSelected={section === 'roles'}
          onClick={() => {
            onSelectAdminApp(null);
            setSection('roles');
          }}
        />
        <SideNavItem
          label="Phân quyền"
          isSelected={section === 'access'}
          onClick={() => {
            onSelectAdminApp(null);
            setSection('access');
          }}
        />
      </SideNavSection>
    </SideNav>
  );

  const sectionTitle =
    section === 'artifacts'
      ? selectedApp
        ? selectedApp.label
        : 'Admin · Quản lý App & Artifact Build'
      : section === 'users'
        ? 'Admin · Danh sách Users'
        : section === 'roles'
          ? 'Admin · Danh sách Roles'
          : 'Admin · Phân quyền User–Role–Artifact';

  return (
    <AppShell
      variant="wash"
      height="fill"
      contentPadding={4}
      sideNav={sideNav}
    >
      <Card
        padding={5}
        elevation="low"
        style={{ borderRadius: 20, minHeight: 'calc(100vh - 32px)' }}
      >
        <VStack gap={4} width="100%">
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack vAlign="center" gap={3} wrap="wrap">
            {section === 'artifacts' && selectedApp && (
              <Button
                variant="secondary"
                size="sm"
                label="← Danh sách App"
                onClick={() => onSelectAdminApp(null)}
              />
            )}
            <Heading level={2}>{sectionTitle}</Heading>
            {section === 'artifacts' && selectedApp && (
              <Badge label={`Đang chạy: ${selectedApp.active_version || '—'}`} variant="success" />
            )}
          </HStack>

          <HStack vAlign="center" gap={2} wrap="wrap">
            {section === 'artifacts' && selectedApp && artifactOptions.length > 0 && (
              <>
                <Selector
                  label="Chọn artifact"
                  isLabelHidden
                  size="sm"
                  options={artifactOptions}
                  value={previewArtifact ?? selectedApp.active_version}
                  onChange={(val) => {
                    if (val) {
                      writePreviewQuery(val);
                      setPreviewArtifact(val);
                    }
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
            <Button variant="ghost" size="sm" label="Làm mới" onClick={() => void loadOverview()} />
          </HStack>
        </HStack>

        {loading ? (
          <VStack hAlign="center" vAlign="center" minHeight={240}>
            <Spinner size="lg" label="Đang tải dữ liệu từ dashboard-core..." />
          </VStack>
        ) : section === 'users' ? (
          <Card padding={4} elevation="low">
            <Table<UserRow>
              data={userRows}
              columns={userColumns}
              idKey="id"
              density="balanced"
              hasHover
              isStriped
            />
          </Card>
        ) : section === 'roles' ? (
          <Card padding={4} elevation="low">
            <Table<RoleRow>
              data={roleRows}
              columns={roleColumns}
              idKey="id"
              density="balanced"
              hasHover
              isStriped
            />
          </Card>
        ) : section === 'access' ? (
          <AccessControlPanel
            users={users}
            roles={roles}
            apps={apps}
            policies={policies}
            initialUserId={accessTargetUserId}
            onNotify={onNotify}
          />
        ) : apps.length === 0 ? (
          <Card padding={5}>
            <Text color="secondary">Chưa có artifact nào.</Text>
          </Card>
        ) : selectedApp ? (
          previewRemote && previewHost ? (
            <ArtifactDetail artifact={previewRemote} host={previewHost} />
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
      </Card>
    </AppShell>
  );
};
