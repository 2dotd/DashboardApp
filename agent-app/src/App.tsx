import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Table, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
  createFinding,
  deleteFinding,
  listFindings,
  updateFindingStatus,
} from './db/sqliteClient';
import { HostBridge, remoteMeta, type HostContext } from './HostBridge';
import type { FindingItem, FindingStatus, Severity } from './types/finding';

const SEVERITY_BADGE: Record<Severity, 'error' | 'orange' | 'warning' | 'info'> = {
  Critical: 'error',
  High: 'orange',
  Medium: 'warning',
  Low: 'info',
};

const STATUS_DOT_VARIANT: Record<FindingStatus, 'error' | 'warning' | 'success'> = {
  Open: 'error',
  'In Progress': 'warning',
  Patched: 'success',
};

const NEXT_STATUS: Record<FindingStatus, FindingStatus> = {
  Open: 'In Progress',
  'In Progress': 'Patched',
  Patched: 'Open',
};

const SEVERITY_OPTIONS = [
  { value: 'ALL', label: 'All Severities' },
  { value: 'Critical', label: 'Critical' },
  { value: 'High', label: 'High' },
  { value: 'Medium', label: 'Medium' },
  { value: 'Low', label: 'Low' },
];

const ADD_SEVERITY_OPTIONS = SEVERITY_OPTIONS.filter((o) => o.value !== 'ALL');

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'Open', label: 'Open' },
  { value: 'In Progress', label: 'In Progress' },
  { value: 'Patched', label: 'Patched' },
];

export const App: React.FC<{ host?: HostContext }> = ({ host }) => {
  const [findings, setFindings] = useState<FindingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | Severity>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | FindingStatus>('ALL');

  const [newCve, setNewCve] = useState('');
  const [newAsset, setNewAsset] = useState('');
  const [newSeverity, setNewSeverity] = useState<Severity>('High');

  const isInsideHost = Boolean(host);

  const loadFromDb = useCallback(async () => {
    try {
      setLoading(true);
      const list = await listFindings();
      setFindings(list);
      setDbError(null);
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Không kết nối được SQLite3 API');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFromDb();
  }, [loadFromDb]);

  const filteredFindings = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return findings.filter((item) => {
      if (severityFilter !== 'ALL' && item.severity !== severityFilter) return false;
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!query) return true;
      return (
        item.cve.toLowerCase().includes(query) ||
        item.assetName.toLowerCase().includes(query) ||
        item.assetType.toLowerCase().includes(query) ||
        item.ipOrHost.toLowerCase().includes(query) ||
        item.owner.toLowerCase().includes(query)
      );
    });
  }, [findings, searchQuery, severityFilter, statusFilter]);

  const metrics = useMemo(() => {
    const uniqueAssets = new Set(findings.map((f) => f.assetName)).size;
    const criticalOpen = findings.filter(
      (f) => f.severity === 'Critical' && f.status !== 'Patched',
    ).length;
    const openOrActive = findings.filter((f) => f.status !== 'Patched').length;
    const patchedCount = findings.filter((f) => f.status === 'Patched').length;
    const patchRate = findings.length ? Math.round((patchedCount / findings.length) * 100) : 0;

    return { uniqueAssets, criticalOpen, openOrActive, patchRate };
  }, [findings]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCve.trim() || !newAsset.trim()) return;
    try {
      const created = await createFinding({
        cve: newCve.trim(),
        assetName: newAsset.trim(),
        severity: newSeverity,
        cvss: newSeverity === 'Critical' ? 9.5 : newSeverity === 'High' ? 8.0 : 5.5,
      });
      setFindings((prev) => [created, ...prev]);
      setNewCve('');
      setNewAsset('');
      host?.notify(`[Agent] Đã thêm ${created.cve} vào SQLite3`, 'success');
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Lỗi thêm bản ghi');
    }
  };

  const handleCycleStatus = async (item: FindingItem) => {
    const nextStatus = NEXT_STATUS[item.status];
    try {
      await updateFindingStatus(item.id, nextStatus);
      setFindings((prev) => prev.map((f) => (f.id === item.id ? { ...f, status: nextStatus } : f)));
      if (nextStatus === 'Patched') {
        host?.notify(`[Agent] ${item.cve} trên ${item.assetName} đã được vá`, 'success');
      }
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteFinding(id);
      setFindings((prev) => prev.filter((f) => f.id !== id));
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Lỗi xoá bản ghi');
    }
  };

  const columns: TableColumn<FindingItem>[] = [
    {
      key: 'cve',
      header: 'ID / CVE',
      width: proportional(1.4, { minWidth: 160 }),
      renderCell: (item) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{item.cve}</Text>
          <Text type="supporting" color="secondary">
            {item.id} · {item.detectedAt}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'assetName',
      header: 'Asset',
      width: proportional(1.5, { minWidth: 170 }),
      renderCell: (item) => (
        <VStack gap={0.5}>
          <Text weight="medium">{item.assetName}</Text>
          <Text type="supporting" color="secondary">
            {item.assetType} · {item.ipOrHost}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'severity',
      header: 'Severity',
      width: proportional(0.8, { minWidth: 95 }),
      renderCell: (item) => <Badge label={item.severity} variant={SEVERITY_BADGE[item.severity]} />,
    },
    {
      key: 'cvss',
      header: 'CVSS',
      width: proportional(0.6, { minWidth: 65 }),
      renderCell: (item) => (
        <Text type="code" hasTabularNumbers>
          {(item.cvss ?? 0).toFixed(1)}
        </Text>
      ),
    },
    {
      key: 'owner',
      header: 'Owner',
      width: proportional(0.9, { minWidth: 100 }),
    },
    {
      key: 'status',
      header: 'Status',
      width: proportional(1, { minWidth: 120 }),
      renderCell: (item) => (
        <HStack vAlign="center" gap={1.5}>
          <StatusDot variant={STATUS_DOT_VARIANT[item.status]} label={item.status} />
          <Text>{item.status}</Text>
        </HStack>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      width: proportional(1.3, { minWidth: 180 }),
      renderCell: (item) => (
        <HStack gap={1.5}>
          <Button
            variant="secondary"
            size="sm"
            label={`Set ${NEXT_STATUS[item.status]}`}
            onClick={() => handleCycleStatus(item)}
          />
          <Button
            variant="destructive"
            size="sm"
            label="Xoá"
            onClick={() => handleDelete(item.id)}
          />
        </HStack>
      ),
    },
  ];

  return (
    <VStack gap={4}>
      <HostBridge host={host} />

      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2}>{remoteMeta.label}</Heading>
          <Text color="secondary">
            Embedded SQLite3 (sql.js WASM + localStorage) trực tiếp trong trình duyệt
          </Text>
        </VStack>
        <Badge
          label={`${remoteMeta.name} v${remoteMeta.version}`}
          variant={isInsideHost ? 'success' : 'info'}
        />
      </HStack>

      {dbError && (
        <Banner
          status="warning"
          title="Chưa kết nối được SQLite3 API"
          description={dbError}
          endContent={<Button variant="secondary" size="sm" label="Thử lại" onClick={loadFromDb} />}
        />
      )}

      <Grid columns={{ minWidth: 180 }} gap={3}>
        <Card padding={4}>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">Monitored Assets</Text>
            <Heading level={2}>{metrics.uniqueAssets}</Heading>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">Open Critical CVEs</Text>
            <Heading level={2}>{metrics.criticalOpen}</Heading>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">Active Findings</Text>
            <Heading level={2}>{metrics.openOrActive}</Heading>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">Patch Compliance</Text>
            <Heading level={2}>{metrics.patchRate}%</Heading>
          </VStack>
        </Card>
      </Grid>

      <Card padding={4}>
        <form onSubmit={handleAdd}>
          <HStack vAlign="end" wrap="wrap" gap={3}>
            <TextInput
              label="CVE"
              placeholder="CVE-2026-1234"
              value={newCve}
              onChange={(val) => setNewCve(val)}
              width={180}
            />
            <TextInput
              label="Asset"
              placeholder="api-gateway-01"
              value={newAsset}
              onChange={(val) => setNewAsset(val)}
              width={220}
            />
            <Selector
              label="Severity"
              options={ADD_SEVERITY_OPTIONS}
              value={newSeverity}
              onChange={(val) => setNewSeverity((val ?? 'High') as Severity)}
            />
            <Button type="submit" variant="primary" label="+ Thêm vào DB" />
          </HStack>
        </form>
      </Card>

      <Card padding={4}>
        <VStack gap={4}>
          <HStack hAlign="between" vAlign="end" wrap="wrap" gap={3}>
            <HStack vAlign="end" wrap="wrap" gap={3}>
              <TextInput
                label="Search findings"
                isLabelHidden
                type="search"
                placeholder="Filter by CVE, asset, IP, or owner..."
                value={searchQuery}
                onChange={(val) => setSearchQuery(val)}
                hasClear
                width={260}
              />
              <Selector
                label="Severity"
                isLabelHidden
                options={SEVERITY_OPTIONS}
                value={severityFilter}
                onChange={(val) => setSeverityFilter((val ?? 'ALL') as 'ALL' | Severity)}
              />
              <Selector
                label="Status"
                isLabelHidden
                options={STATUS_OPTIONS}
                value={statusFilter}
                onChange={(val) => setStatusFilter((val ?? 'ALL') as 'ALL' | FindingStatus)}
              />
            </HStack>
            <Text type="supporting" color="secondary">
              Showing {filteredFindings.length} / {findings.length} findings
            </Text>
          </HStack>

          {loading ? (
            <VStack hAlign="center" vAlign="center" minHeight={200}>
              <Spinner size="md" label="Đang tải dữ liệu từ SQLite3..." />
            </VStack>
          ) : (
            <Table
              data={filteredFindings}
              columns={columns}
              idKey="id"
              density="balanced"
              hasHover
            />
          )}
        </VStack>
      </Card>
    </VStack>
  );
};

export default App;
