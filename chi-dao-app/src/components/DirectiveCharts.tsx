import React from 'react';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { DauMucItem } from '../types/chidao';

interface DirectiveChartsProps {
  rows: DauMucItem[];
  onSelectDeadline: (key: string) => void;
}

const CLOSED_STATUSES = new Set(['da_dong', 'hoan_thanh_cho_nghiem_thu', 'da_huy']);

function pct(part: number, total: number): string {
  if (!total) return '0%';
  return `${((part / total) * 100).toFixed(1).replace('.0', '').replace('.', ',')}%`;
}

export const DirectiveCharts: React.FC<DirectiveChartsProps> = ({ rows, onSelectDeadline }) => {
  // 1. Hiệu quả báo cáo đúng hạn
  const onTime = rows.filter((r) => r.tinh_trang_han === 'Nộp đúng hạn').length;
  const late = rows.filter((r) => r.tinh_trang_han === 'Nộp trễ hạn').length;
  const overdue = rows.filter((r) => r.tinh_trang_han === 'Quá hạn').length;
  const dueTotal = onTime + late + overdue;
  const onTimeRate = pct(onTime, dueTotal);

  const reportSlices = [
    { key: 'Nộp đúng hạn', label: 'Nộp đúng hạn', count: onTime, color: 'var(--color-data-green-3)' },
    { key: 'Nộp trễ hạn', label: 'Nộp trễ hạn', count: late, color: 'var(--color-data-orange-3)' },
    { key: 'Quá hạn', label: 'Quá hạn', count: overdue, color: 'var(--color-data-red-3)' },
  ];

  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const donutSegments = reportSlices.map((s) => {
    const length = dueTotal ? (s.count / dueTotal) * circumference : 0;
    const seg = { ...s, length, offset };
    offset += length;
    return seg;
  });

  // 2. Công việc theo mức độ ưu tiên (đang mở)
  const openRows = rows.filter((r) => !CLOSED_STATUSES.has(r.trang_thai));
  const p1 = openRows.filter((r) => r.uu_tien === 1).length;
  const p2 = openRows.filter((r) => r.uu_tien === 2).length;
  const p3 = openRows.filter((r) => r.uu_tien >= 3 || r.uu_tien <= 0).length;
  const openTotal = openRows.length;
  const priorityBars = [
    { label: 'Mức 1', count: p1, color: 'var(--color-data-red-3)' },
    { label: 'Mức 2', count: p2, color: 'var(--color-data-orange-3)' },
    { label: 'Mức 3', count: p3, color: 'var(--color-data-blue-3)' },
  ];

  // 3. Cơ cấu báo cáo (Định kỳ vs Một lần)
  const periodic = rows.filter((r) => r.loai_yeu_cau.toLowerCase().includes('định kỳ')).length;
  const oneTime = rows.length - periodic;
  const structTotal = Math.max(1, rows.length);

  return (
    <Grid columns={{ minWidth: 280 }} gap={4}>
      {/* 1. Hiệu quả báo cáo đúng hạn */}
      <Card padding={4}>
        <VStack gap={3}>
          <VStack gap={0.5}>
            <Heading level={3}>Hiệu quả báo cáo đúng hạn</Heading>
            <Text type="supporting" color="secondary">
              {dueTotal} mã đã đến hạn, gồm cả các mã quá hạn chưa ghi nhận nộp.
            </Text>
          </VStack>

          <HStack vAlign="center" gap={4} wrap="wrap">
            <svg width="116" height="116" viewBox="0 0 116 116" role="img" aria-label="Hiệu quả báo cáo đúng hạn">
              <circle
                cx="58"
                cy="58"
                r={radius}
                fill="none"
                stroke="var(--color-background-tertiary, #e2e8f0)"
                strokeWidth="16"
              />
              {donutSegments.map((seg) => (
                <circle
                  key={seg.key}
                  cx="58"
                  cy="58"
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="16"
                  strokeDasharray={`${seg.length} ${circumference - seg.length}`}
                  strokeDashoffset={-seg.offset}
                  transform="rotate(-90 58 58)"
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSelectDeadline(seg.key)}
                />
              ))}
              <text
                x="58"
                y="54"
                textAnchor="middle"
                fontSize="15"
                fontWeight="700"
                fill="var(--color-text-primary, #0f172a)"
              >
                {onTimeRate}
              </text>
              <text
                x="58"
                y="70"
                textAnchor="middle"
                fontSize="10"
                fill="var(--color-text-secondary, #64748b)"
              >
                đúng hạn
              </text>
            </svg>

            <VStack gap={1.5}>
              {reportSlices.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => onSelectDeadline(s.key)}
                  style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', textAlign: 'left' }}
                >
                  <HStack vAlign="center" gap={2}>
                    <svg width="10" height="10" aria-hidden="true">
                      <rect width="10" height="10" rx="3" fill={s.color} />
                    </svg>
                    <Text>
                      {s.label}: <strong>{s.count}</strong>
                    </Text>
                  </HStack>
                </button>
              ))}
            </VStack>
          </HStack>
        </VStack>
      </Card>

      {/* 2. Công việc theo mức độ ưu tiên */}
      <Card padding={4}>
        <VStack gap={3}>
          <VStack gap={0.5}>
            <Heading level={3}>Công việc theo mức độ ưu tiên</Heading>
            <Text type="supporting" color="secondary">
              {openTotal} công việc đang mở; không tính đã hoàn thành, đã đóng hoặc huỷ.
            </Text>
          </VStack>

          <VStack gap={3}>
            {priorityBars.map((b) => {
              const widthPct = openTotal ? Math.round((b.count / openTotal) * 100) : 0;
              return (
                <VStack key={b.label} gap={1}>
                  <HStack hAlign="between" vAlign="center">
                    <Text weight="medium">{b.label}</Text>
                    <Text type="code" hasTabularNumbers>
                      {b.count} ({pct(b.count, openTotal)})
                    </Text>
                  </HStack>
                  <svg width="100%" height="12" role="img" aria-label={`${b.label}: ${b.count}`}>
                    <rect width="100%" height="12" rx="6" fill="var(--color-background-tertiary, #e2e8f0)" />
                    <rect width={`${widthPct}%`} height="12" rx="6" fill={b.color} />
                  </svg>
                </VStack>
              );
            })}
          </VStack>
        </VStack>
      </Card>

      {/* 3. Cơ cấu báo cáo */}
      <Card padding={4}>
        <VStack gap={3}>
          <VStack gap={0.5}>
            <Heading level={3}>Cơ cấu báo cáo</Heading>
            <Text type="supporting" color="secondary">
              Phân loại theo tính chất định kỳ và thực hiện một lần ({rows.length} đầu mục).
            </Text>
          </VStack>

          <svg width="100%" height="26" role="img" aria-label="Cơ cấu báo cáo">
            <rect
              x="0"
              y="0"
              width={`${Math.round((periodic / structTotal) * 100)}%`}
              height="26"
              rx="6"
              fill="var(--color-data-purple-3)"
            />
            <rect
              x={`${Math.round((periodic / structTotal) * 100)}%`}
              y="0"
              width={`${Math.round((oneTime / structTotal) * 100)}%`}
              height="26"
              rx="6"
              fill="var(--color-data-cyan-3)"
            />
          </svg>

          <VStack gap={1.5}>
            <HStack hAlign="between" vAlign="center">
              <HStack vAlign="center" gap={2}>
                <svg width="10" height="10" aria-hidden="true">
                  <rect width="10" height="10" rx="3" fill="var(--color-data-purple-3)" />
                </svg>
                <Text>Định kỳ</Text>
              </HStack>
              <Text type="code" hasTabularNumbers>
                {periodic} ({pct(periodic, rows.length)})
              </Text>
            </HStack>
            <HStack hAlign="between" vAlign="center">
              <HStack vAlign="center" gap={2}>
                <svg width="10" height="10" aria-hidden="true">
                  <rect width="10" height="10" rx="3" fill="var(--color-data-cyan-3)" />
                </svg>
                <Text>Một lần</Text>
              </HStack>
              <Text type="code" hasTabularNumbers>
                {oneTime} ({pct(oneTime, rows.length)})
              </Text>
            </HStack>
          </VStack>
        </VStack>
      </Card>
    </Grid>
  );
};
