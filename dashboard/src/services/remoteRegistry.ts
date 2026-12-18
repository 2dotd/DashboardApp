import type React from 'react';
import { registerRemotes, loadRemote } from '@module-federation/enhanced/runtime';
import type {
  RegistryResponse,
  RemoteAppConfig,
  RemotesManifestFile,
} from '@/types/remote';
import { api } from '@/services/api';

const MANUAL_KEY = 'dashboard_host_manual_remotes_v2';
const HIDDEN_KEY = 'dashboard_host_hidden_remotes_v2';

export function buildRemoteModuleId(name: string, exposedModule: string): string {
  return `${name}/${exposedModule.replace(/^\.\//, '')}`;
}

// ---------------------------------------------------------------------------
// Nguồn 1: Registry API — app con tự đăng ký khi khởi động
// ---------------------------------------------------------------------------
export async function fetchRegisteredRemotes(): Promise<RemoteAppConfig[]> {
  const data = await api.get<RegistryResponse>('/api/artifacts', { cache: 'no-store' });
  return (data.artifacts ?? data.remotes ?? []).map((r) => ({
    ...r,
    id: `registry:${r.name}`,
    enabled: true,
    source: 'registry' as const,
  }));
}

// ---------------------------------------------------------------------------
// Nguồn 2: public/remotes.json — cấu hình tĩnh (tuỳ chọn)
// ---------------------------------------------------------------------------
export async function fetchStaticRemotes(): Promise<RemoteAppConfig[]> {
  try {
    const data = await api.get<RemotesManifestFile>('/remotes.json', { cache: 'no-store' });
    return (data.remotes ?? [])
      .filter((r) => r.name && r.entry)
      .map((r) => ({
        exposedModule: './App',
        label: r.name!,
        ...r,
        name: r.name!,
        entry: r.entry!,
        id: `static:${r.name}`,
        enabled: r.enabled ?? true,
        source: 'static' as const,
        status: 'unknown' as const,
      }));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Nguồn 3: thêm tay trên UI (lưu localStorage)
// ---------------------------------------------------------------------------
export function loadManualRemotes(): RemoteAppConfig[] {
  try {
    const list = JSON.parse(localStorage.getItem(MANUAL_KEY) ?? '[]') as RemoteAppConfig[];
    return Array.isArray(list) ? list.map((r) => ({ ...r, source: 'manual', status: 'unknown' })) : [];
  } catch {
    return [];
  }
}

export function saveManualRemotes(list: RemoteAppConfig[]): void {
  localStorage.setItem(MANUAL_KEY, JSON.stringify(list));
}

export function loadHiddenNames(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveHiddenNames(names: string[]): void {
  localStorage.setItem(HIDDEN_KEY, JSON.stringify(names));
}

/** Gộp 3 nguồn theo `name`, ưu tiên: registry > manual > static. */
export function mergeRemotes(
  registry: RemoteAppConfig[],
  manual: RemoteAppConfig[],
  statics: RemoteAppConfig[],
  hidden: string[],
): RemoteAppConfig[] {
  const byName = new Map<string, RemoteAppConfig>();
  for (const list of [statics, manual, registry]) {
    for (const r of list) byName.set(r.name, r);
  }
  return [...byName.values()].map((r) => ({ ...r, enabled: r.enabled && !hidden.includes(r.name) }));
}

// ---------------------------------------------------------------------------
// Đồng bộ với Module Federation runtime
// ---------------------------------------------------------------------------
const runtimeEntries = new Map<string, string>();
const loadedEntries = new Map<string, string>();

/**
 * Chỉ gọi `registerRemotes` cho remote mới hoặc đổi entry, để không làm mất
 * cache của remote đang chạy mỗi lần poll registry.
 */
export function syncRemotesWithRuntime(remotes: RemoteAppConfig[]): void {
  const changed = remotes
    .filter((r) => r.enabled && runtimeEntries.get(r.name) !== r.entry)
    .map((r) => ({ name: r.name, entry: r.entry }));

  if (changed.length === 0) return;
  registerRemotes(changed, { force: true });
  for (const r of changed) runtimeEntries.set(r.name, r.entry);
}

export async function fetchRemoteComponent<P extends object>(
  remote: RemoteAppConfig,
): Promise<{ default: React.ComponentType<P> }> {
  // Nếu tab hiện tại đã từng load một version khác của cùng remote,
  // webpackChunk/container cũ trên window sẽ xung đột module ID với bản mới
  // (gây lỗi kiểu "(0 , nK.GL) is not a function"). Reload trang để nạp sạch.
  const previousEntry = loadedEntries.get(remote.name);
  if (previousEntry && previousEntry !== remote.entry) {
    window.location.reload();
    return new Promise(() => {});
  }

  // Đảm bảo remote đã được registerRemotes() trước khi loadRemote()
  // (tránh lỗi #RUNTIME-004 khi React.lazy chạy trước useEffect).
  syncRemotesWithRuntime([remote]);
  loadedEntries.set(remote.name, remote.entry);

  const moduleId = buildRemoteModuleId(remote.name, remote.exposedModule || './App');
  const mod = await loadRemote<{ default?: React.ComponentType<P> } | React.ComponentType<P>>(moduleId);

  if (!mod) throw new Error(`Remote module "${moduleId}" returned empty.`);
  if (typeof mod === 'function') return { default: mod };
  if ('default' in mod && mod.default) return { default: mod.default };
  throw new Error(`Remote module "${moduleId}" does not have a default React component export.`);
}

export function formatRelativeTime(ts?: number, now = Date.now()): string {
  if (!ts) return '—';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 5) return 'vừa xong';
  if (s < 60) return `${s} giây trước`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} phút trước`;
  return `${Math.round(m / 60)} giờ trước`;
}
