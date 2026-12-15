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
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { DON_VI, NGUON_CHI_DAO, NHOM_MUC_TIEU } from './data/danhMuc';
import { createDauMuc, listDauMuc, resetDb, updateTrangThai } from './db/sqliteClient';
import { DirectiveCharts } from './components/DirectiveCharts';
import { HostBridge, remoteMeta, type HostContext } from './HostBridge';
import type { DauMucItem } from './types/chidao';

const STATUS_META: Record<
  string,
  { label: string; dot: 'success' | 'warning' | 'error' | 'accent' | 'neutral'; next: string }
> = {
  chua_trien_khai: { label: 'Chưa triển khai', dot: 'neutral', next: 'da_giao_dau_moi' },
  da_giao_dau_moi: { label: 'Đã giao đầu mối', dot: 'accent', next: 'dang_thuc_hien' },
  dang_thuc_hien: { label: 'Đang thực hiện', dot: 'accent', next: 'cho_phe_duyet' },
  cho_phe_duyet: { label: 'Chờ phê duyệt', dot: 'warning', next: 'hoan_thanh_cho_nghiem_thu' },
  hoan_thanh_cho_nghiem_thu: { label: 'Chờ nghiệm thu', dot: 'warning', next: 'da_dong' },
  vuong_mac: { label: 'Vướng mắc', dot: 'error', next: 'dang_thuc_hien' },
  da_dong: { label: 'Đã đóng', dot: 'success', next: 'dang_thuc_hien' },
  da_huy: { label: 'Đã huỷ', dot: 'neutral', next: 'chua_trien_khai' },
};

function deadlineBadgeVariant(state: string): 'error' | 'warning' | 'success' | 'info' | 'neutral' {
  if (state === 'Quá hạn' || state === 'Nộp trễ hạn') return 'error';
  if (state === 'Cần xác minh ngày nộp' || state === 'Chưa đủ căn cứ') return 'warning';
  if (state === 'Nộp đúng hạn' || state === 'Còn hạn') return 'success';
  if (state === 'Chưa đến hạn') return 'info';
  return 'neutral';
}

export const App: React.FC<{ host?: HostContext }> = ({ host }) => {
  const [rows, setRows] = useState<DauMucItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'dashboard' | 'create'>('dashboard');

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [deadlineFilter, setDeadlineFilter] = useState('ALL');
  const [unitFilter, setUnitFilter] = useState('ALL');

  const [newTitle, setNewTitle] = useState('');
  const [newSource, setNewSource] = useState<string>(NGUON_CHI_DAO[0].ten_nguon);
  const [newGroup, setNewGroup] = useState<string>(NHOM_MUC_TIEU[0].ten_nhom);
  const [newUnit, setNewUnit] = useState<string>(DON_VI[0].ten_don_vi);
  const [newOwner, setNewOwner] = useState('');
  const [newDue, setNewDue] = useState(() => new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10));

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const data = await listDauMuc();
      setRows(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const metrics = useMemo(() => {
    const total = rows.length;
    const active = rows.filter((r) => ['dang_thuc_hien', 'da_giao_dau_moi', 'cho_phe_duyet'].includes(r.trang_thai)).length;
    const overdue = rows.filter((r) => r.tinh_trang_han === 'Quá hạn').length;
    const closed = rows.filter((r) => r.trang_thai === 'da_dong' || r.trang_thai === 'hoan_thanh_cho_nghiem_thu').length;
    return { total, active, overdue, closed };
  }, [rows]);

  const unitOptions = useMemo(() => {
    const units = [...new Set(rows.map((r) => r.ten_don_vi).filter(Boolean))].sort();
    return [{ value: 'ALL', label: 'Tất cả đơn vị' }, ...units.map((u) => ({ value: u, label: u }))];
  }, [rows]);

  const statusOptions = useMemo(
    () => [
      { value: 'ALL', label: 'Tất cả trạng thái' },
      ...Object.entries(STATUS_META).map(([value, m]) => ({ value, label: m.label })),
    ],
    [],
  );

  const deadlineOptions = useMemo(() => {
    const vals = [...new Set(rows.map((r) => r.tinh_trang_han).filter(Boolean))].sort();
    return [{ value: 'ALL', label: 'Tất cả tình trạng hạn' }, ...vals.map((v) => ({ value: v, label: v }))];
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== 'ALL' && r.trang_thai !== statusFilter) return false;
      if (deadlineFilter !== 'ALL' && r.tinh_trang_han !== deadlineFilter) return false;
      if (unitFilter !== 'ALL' && r.ten_don_vi !== unitFilter) return false;
      if (!q) return true;
      return (
        r.ma_dau_muc.toLowerCase().includes(q) ||
        r.ten_viec.toLowerCase().includes(q) ||
        r.ten_don_vi.toLowerCase().includes(q) ||
        r.nguoi_phu_trach.toLowerCase().includes(q)
      );
    });
  }, [rows, query, statusFilter, deadlineFilter, unitFilter]);

  const handleAdvanceStatus = async (row: DauMucItem) => {
    const next = STATUS_META[row.trang_thai]?.next ?? 'dang_thuc_hien';
    await updateTrangThai(row.ma_dau_muc, next);
    setRows((prev) => prev.map((r) => (r.ma_dau_muc === row.ma_dau_muc ? { ...r, trang_thai: next } : r)));
    host?.notify(`[Chỉ đạo] ${row.ma_dau_muc} → ${STATUS_META[next]?.label ?? next}`, 'info');
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const created = await createDauMuc({
      ten_viec: newTitle,
      ten_nguon: newSource,
      ten_nhom: newGroup,
      ten_don_vi: newUnit,
      nguoi_phu_trach: newOwner,
      han_hien_thi: newDue,
      uu_tien: 1,
    });
    setRows((prev) => [created, ...prev]);
    setNewTitle('');
    setNewOwner('');
    setTab('dashboard');
    host?.notify(`[Chỉ đạo] Đã thêm ${created.ma_dau_muc} vào SQLite3`, 'success');
  };

  const handleReset = async () => {
    setLoading(true);
    const fresh = await resetDb();
    setRows(fresh);
    setLoading(false);
    host?.notify('[Chỉ đạo] Đã khôi phục dữ liệu gốc từ chi-dao.db', 'info');
  };

  const columns: TableColumn<DauMucItem>[] = [
    {
      key: 'ma_dau_muc',
      header: 'Mã đầu mục',
      width: proportional(1, { minWidth: 130 }),
      renderCell: (r) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{r.ma_dau_muc}</Text>
          <Text type="supporting" color="secondary">{r.ten_nguon}</Text>
        </VStack>
      ),
    },
    {
      key: 'ten_viec',
      header: 'Nội dung chỉ đạo',
      width: proportional(2.2, { minWidth: 240 }),
      renderCell: (r) => (
        <VStack gap={0.5}>
          <Text maxLines={2}>{r.ten_viec}</Text>
          <Text type="supporting" color="secondary">
            {r.ten_nhom}{r.nguoi_phu_trach ? ` · ${r.nguoi_phu_trach}` : ''}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'ten_don_vi',
      header: 'Đơn vị đầu mối',
      width: proportional(1.2, { minWidth: 140 }),
    },
    {
      key: 'han_hien_thi',
      header: 'Hạn',
      width: proportional(0.9, { minWidth: 100 }),
      renderCell: (r) => (
        <VStack gap={1}>
          <Text type="code">{r.han_hien_thi || '—'}</Text>
          <Badge label={r.tinh_trang_han} variant={deadlineBadgeVariant(r.tinh_trang_han)} />
        </VStack>
      ),
    },
    {
      key: 'trang_thai',
      header: 'Trạng thái',
      width: proportional(1.1, { minWidth: 140 }),
      renderCell: (r) => {
        const meta = STATUS_META[r.trang_thai] ?? { label: r.trang_thai, dot: 'neutral' as const, next: 'dang_thuc_hien' };
        return (
          <HStack vAlign="center" gap={1.5}>
            <StatusDot variant={meta.dot} label={meta.label} />
            <Text>{meta.label}</Text>
          </HStack>
        );
      },
    },
    {
      key: 'action',
      header: 'Cập nhật',
      width: proportional(0.9, { minWidth: 110 }),
      renderCell: (r) => (
        <Button
          variant="secondary"
          size="sm"
          label="Chuyển bước"
          onClick={() => handleAdvanceStatus(r)}
        />
      ),
    },
  ];

  return (
    <VStack gap={4}>
      <HostBridge host={host} />

      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2}>Dashboard Quản lý Chỉ đạo · Văn phòng HĐQT</Heading>
          <Text color="secondary">
            Dữ liệu từ master_chi_dao.sqlite3 ({rows.length} đầu mục) · chạy SQLite3 WASM trực tiếp trên trình duyệt
          </Text>
        </VStack>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Button
            variant={tab === 'dashboard' ? 'primary' : 'secondary'}
            size="sm"
            label="Tổng quan & Danh sách"
            onClick={() => setTab('dashboard')}
          />
          <Button
            variant={tab === 'create' ? 'primary' : 'secondary'}
            size="sm"
            label="+ Nhập chỉ đạo mới"
            onClick={() => setTab('create')}
          />
          <Button variant="ghost" size="sm" label="Reset DB" onClick={handleReset} />
          <Badge label={`${remoteMeta.name} v${remoteMeta.version}`} variant="info" />
        </HStack>
      </HStack>

      {error && <Banner status="error" title="Lỗi SQLite3" description={error} />}

      <Grid columns={{ minWidth: 180 }} gap={3}>
        <Card padding={4}>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">Tổng đầu mục</Text>
            <Heading level={2}>{metrics.total}</Heading>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">Đang triển khai</Text>
            <Heading level={2}>{metrics.active}</Heading>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">Quá hạn</Text>
            <Heading level={2}>{metrics.overdue}</Heading>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">Đã đóng / Chờ nghiệm thu</Text>
            <Heading level={2}>{metrics.closed}</Heading>
          </VStack>
        </Card>
      </Grid>

      {tab === 'create' ? (
        <Card padding={4}>
          <form onSubmit={handleCreate}>
            <VStack gap={3}>
              <Heading level={3}>Nhập đầu mục chỉ đạo mới vào SQLite3</Heading>
              <TextArea
                label="Nội dung chỉ đạo *"
                value={newTitle}
                onChange={(v) => setNewTitle(v)}
              />
              <Grid columns={{ minWidth: 200 }} gap={3}>
                <Selector
                  label="Nguồn chỉ đạo"
                  options={NGUON_CHI_DAO.map((n) => ({ value: n.ten_nguon, label: n.ten_nguon }))}
                  value={newSource}
                  onChange={(v) => setNewSource(v ?? NGUON_CHI_DAO[0].ten_nguon)}
                />
                <Selector
                  label="Nhóm mục tiêu"
                  options={NHOM_MUC_TIEU.map((n) => ({ value: n.ten_nhom, label: n.ten_nhom }))}
                  value={newGroup}
                  onChange={(v) => setNewGroup(v ?? NHOM_MUC_TIEU[0].ten_nhom)}
                />
                <Selector
                  label="Đơn vị đầu mối"
                  options={DON_VI.map((d) => ({ value: d.ten_don_vi, label: d.ten_don_vi }))}
                  value={newUnit}
                  onChange={(v) => setNewUnit(v ?? DON_VI[0].ten_don_vi)}
                />
                <TextInput
                  label="Người phụ trách"
                  value={newOwner}
                  onChange={(v) => setNewOwner(v)}
                  placeholder="Nguyễn Văn A"
                />
                <TextInput
                  label="Hạn hoàn thành"
                  value={newDue}
                  onChange={(v) => setNewDue(v)}
                  placeholder="YYYY-MM-DD"
                />
              </Grid>
              <HStack hAlign="end" gap={2}>
                <Button variant="secondary" label="Huỷ" onClick={() => setTab('dashboard')} />
                <Button type="submit" variant="primary" label="Lưu vào SQLite3" />
              </HStack>
            </VStack>
          </form>
        </Card>
      ) : (
        <>
          <DirectiveCharts
            rows={filteredRows}
            onSelectDeadline={(key) => setDeadlineFilter((prev) => (prev === key ? 'ALL' : key))}
          />

          <Card padding={4}>
            <VStack gap={4}>
              <HStack hAlign="between" vAlign="end" wrap="wrap" gap={3}>
                <HStack vAlign="end" wrap="wrap" gap={3}>
                  <TextInput
                    label="Tìm kiếm"
                    isLabelHidden
                    type="search"
                    placeholder="Tìm mã, nội dung, đơn vị, người phụ trách..."
                    value={query}
                    onChange={(v) => setQuery(v)}
                    hasClear
                    width={280}
                  />
                  <Selector
                    label="Trạng thái"
                    isLabelHidden
                    options={statusOptions}
                    value={statusFilter}
                    onChange={(v) => setStatusFilter(v ?? 'ALL')}
                  />
                  <Selector
                    label="Tình trạng hạn"
                    isLabelHidden
                    options={deadlineOptions}
                    value={deadlineFilter}
                    onChange={(v) => setDeadlineFilter(v ?? 'ALL')}
                  />
                  <Selector
                    label="Đơn vị"
                    isLabelHidden
                    options={unitOptions}
                    value={unitFilter}
                    onChange={(v) => setUnitFilter(v ?? 'ALL')}
                  />
                </HStack>
                <Text type="supporting" color="secondary">
                  Hiển thị {filteredRows.length} / {rows.length} đầu mục
                </Text>
              </HStack>

              {loading ? (
                <VStack hAlign="center" vAlign="center" minHeight={220}>
                  <Spinner size="md" label="Đang tải dữ liệu từ chi-dao.db..." />
                </VStack>
              ) : (
                <Table
                  data={filteredRows}
                  columns={columns}
                  idKey="ma_dau_muc"
                  density="balanced"
                  hasHover
                />
              )}
            </VStack>
          </Card>
        </>
      )}
    </VStack>
  );
};

export default App;
