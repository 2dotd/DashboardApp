import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxList, CheckboxListItem } from '@astryxdesign/core/CheckboxList';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { deleteAccessPolicy, upsertAccessPolicy } from '@/services/artifactService';
import type {
  AccessType,
  AdminAppOverview,
  AdminRoleItem,
  AdminUserItem,
  UserRolePolicyItem,
} from '@/types/artifact';

interface AccessControlPanelProps {
  users: AdminUserItem[];
  roles: AdminRoleItem[];
  apps: AdminAppOverview[];
  policies: UserRolePolicyItem[];
  initialUserId?: string;
  onNotify: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

type PolicyRow = UserRolePolicyItem & { policyKey: string } & Record<string, unknown>;

const ACCESS_TYPE_OPTIONS = [
  { value: 'ALLOW', label: 'ALLOW (Allowlist — Chỉ cho phép các Artifact đã chọn)' },
  { value: 'BLOCK', label: 'BLOCK (Blocklist — Cho phép tất cả trừ Artifact đã chọn)' },
];

export const AccessControlPanel: React.FC<AccessControlPanelProps> = ({
  users,
  roles,
  apps,
  policies,
  initialUserId,
  onNotify,
}) => {
  const queryClient = useQueryClient();
  const [userId, setUserId] = useState<string>(initialUserId || users[0]?.id || '');
  const [roleId, setRoleId] = useState<string>(roles[0]?.id || '');
  const [accessType, setAccessType] = useState<AccessType>('ALLOW');
  const [artifactIds, setArtifactIds] = useState<string[]>([]);

  useEffect(() => {
    if (initialUserId) {
      setUserId(initialUserId);
    } else if (!userId && users[0]?.id) {
      setUserId(users[0].id);
    }
  }, [initialUserId, userId, users]);

  useEffect(() => {
    if (!roleId && roles[0]?.id) {
      setRoleId(roles[0].id);
    }
  }, [roleId, roles]);

  useEffect(() => {
    if (!userId || !roleId) return;
    const existing = policies.find((p) => p.user_id === userId && p.role_id === roleId);
    if (existing) {
      setAccessType(existing.access_type);
      setArtifactIds(existing.artifact_ids);
    } else {
      setAccessType('ALLOW');
      setArtifactIds([]);
    }
  }, [userId, roleId, policies]);

  const upsertMutation = useMutation({
    mutationFn: upsertAccessPolicy,
    onSuccess: async (res) => {
      onNotify(
        `Đã lưu policy ${res.policy.access_type} cho ${res.policy.user_id} · ${res.policy.role_id}`,
        'success',
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['artifacts'] }),
      ]);
    },
    onError: (err) => {
      onNotify(err instanceof Error ? err.message : 'Không thể lưu phân quyền', 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ uid, rid }: { uid: string; rid: string }) => deleteAccessPolicy(uid, rid),
    onSuccess: async () => {
      onNotify('Đã xoá policy (mặc định Default Deny).', 'info');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['artifacts'] }),
      ]);
    },
    onError: (err) => {
      onNotify(err instanceof Error ? err.message : 'Không thể xoá policy', 'error');
    },
  });

  const userOptions = useMemo(
    () =>
      users.map((u) => ({
        value: u.id,
        label: `${u.name} (${u.email})`,
      })),
    [users],
  );

  const roleOptions = useMemo(
    () =>
      roles.map((r) => ({
        value: r.id,
        label: `${r.name} (${r.id})`,
      })),
    [roles],
  );

  const userMap = useMemo(() => {
    const m = new Map<string, AdminUserItem>();
    for (const u of users) m.set(u.id, u);
    return m;
  }, [users]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || !roleId) return;
    upsertMutation.mutate({
      user_id: userId,
      role_id: roleId,
      access_type: accessType,
      artifact_ids: artifactIds,
    });
  };

  const columns = useMemo<TableColumn<PolicyRow>[]>(
    () => [
      {
        key: 'user_id',
        header: 'User',
        width: proportional(1.5),
        renderCell: (item) => {
          const u = userMap.get(item.user_id);
          return (
            <VStack gap={0}>
              <Text weight="medium">{u ? u.name : item.user_id}</Text>
              {u && (
                <Text type="supporting" color="secondary">
                  {u.email} ({item.user_id})
                </Text>
              )}
            </VStack>
          );
        },
      },
      {
        key: 'role_id',
        header: 'Role',
        width: pixel(120),
        renderCell: (item) => <Badge variant="purple" label={item.role_id} />,
      },
      {
        key: 'access_type',
        header: 'Access Type',
        width: pixel(120),
        renderCell: (item) => (
          <Badge
            variant={item.access_type === 'ALLOW' ? 'success' : 'error'}
            label={item.access_type}
          />
        ),
      },
      {
        key: 'artifact_ids',
        header: 'Artifact IDs',
        width: proportional(2),
        renderCell: (item) =>
          item.artifact_ids.length === 0 ? (
            <Text color="secondary">
              {item.access_type === 'ALLOW' ? '[] (Chặn tất cả)' : '[] (Cho phép tất cả)'}
            </Text>
          ) : (
            <HStack gap={1} wrap="wrap">
              {item.artifact_ids.map((id) => (
                <Badge key={id} variant="neutral" label={id} />
              ))}
            </HStack>
          ),
      },
      {
        key: 'actions',
        header: 'Thao tác',
        width: pixel(160),
        align: 'end',
        renderCell: (item) => (
          <HStack gap={2} hAlign="end">
            <Button
              size="sm"
              variant="secondary"
              label="Sửa"
              onClick={() => {
                setUserId(item.user_id);
                setRoleId(item.role_id);
                setAccessType(item.access_type);
                setArtifactIds(item.artifact_ids);
              }}
            />
            <Button
              size="sm"
              variant="destructive"
              label="Xoá"
              onClick={() => deleteMutation.mutate({ uid: item.user_id, rid: item.role_id })}
            />
          </HStack>
        ),
      },
    ],
    [deleteMutation, userMap],
  );

  const policyRows = useMemo<PolicyRow[]>(
    () =>
      policies.map((p) => ({
        ...p,
        policyKey: `${p.user_id}:${p.role_id}`,
      })),
    [policies],
  );

  return (
    <VStack gap={5} width="100%">
      <Card padding={5} elevation="low">
        <VStack gap={4}>
          <VStack gap={1}>
            <Heading level={3}>Cấu hình User · Role · Artifact Access Policy</Heading>
            <Text color="secondary">
              Mỗi cặp User–Role có duy nhất một Access Policy (ALLOW hoặc BLOCK) áp dụng trên danh
              sách Artifact ID.
            </Text>
          </VStack>

          <Divider />

          <form onSubmit={handleSave}>
            <VStack gap={4}>
              <HStack gap={3} wrap="wrap" vAlign="end">
                <VStack style={{ flex: 1, minWidth: 220 }}>
                  <Selector
                    label="User"
                    options={userOptions}
                    value={userId}
                    onChange={(val) => val && setUserId(val)}
                    placeholder="Chọn user..."
                  />
                </VStack>
                <VStack style={{ flex: 1, minWidth: 180 }}>
                  <Selector
                    label="Role"
                    options={roleOptions}
                    value={roleId}
                    onChange={(val) => val && setRoleId(val)}
                    placeholder="Chọn role..."
                  />
                </VStack>
                <VStack style={{ flex: 1.5, minWidth: 260 }}>
                  <Selector
                    label="Access Type"
                    options={ACCESS_TYPE_OPTIONS}
                    value={accessType}
                    onChange={(val) => {
                      if (val === 'ALLOW' || val === 'BLOCK') setAccessType(val);
                    }}
                  />
                </VStack>
              </HStack>

              <CheckboxList
                label="Danh sách Artifact (artifact_ids)"
                isLabelHidden
                value={artifactIds}
                onChange={setArtifactIds}
              >
                {apps.map((app) => (
                  <CheckboxListItem
                    key={app.name}
                    value={app.name}
                    label={`${app.label} (${app.name})`}
                  />
                ))}
              </CheckboxList>

              <HStack gap={2}>
                <Button
                  type="submit"
                  variant="primary"
                  label="Lưu phân quyền"
                  isLoading={upsertMutation.isPending}
                  isDisabled={!userId || !roleId}
                />
                <Button
                  type="button"
                  variant="ghost"
                  label="Bỏ chọn tất cả"
                  onClick={() => setArtifactIds([])}
                />
              </HStack>
            </VStack>
          </form>
        </VStack>
      </Card>

      <Card padding={5} elevation="low">
        <VStack gap={4}>
          <Heading level={3}>Danh sách Access Policy hiện tại</Heading>
          {policies.length === 0 ? (
            <EmptyState
              title="Chưa có Access Policy nào"
              description="Tất cả truy cập đang ở trạng thái Default Deny. Hãy cấu hình policy phía trên."
            />
          ) : (
            <Table<PolicyRow>
              data={policyRows}
              columns={columns}
              idKey="policyKey"
              density="balanced"
              hasHover
              isStriped
            />
          )}
        </VStack>
      </Card>
    </VStack>
  );
};
