import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { Spinner } from '@astryxdesign/core/Spinner';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import type { HostContext, RemoteAppConfig } from './types/remote';
import {
  fetchRegisteredRemotes,
  fetchStaticRemotes,
  loadHiddenNames,
  loadManualRemotes,
  mergeRemotes,
  syncRemotesWithRuntime,
} from './services/remoteRegistry';
import { RemoteAppView } from './components/RemoteAppView';
import { RemoteManager } from './components/RemoteManager';
import './App.css';

const POLL_MS = 5000;
const HOST_VERSION = '1.1.0';
const DEMO_USER = { id: 'u-001', name: 'Võ Tiến Đạt', role: 'admin' };

interface ToastItem {
  id: number;
  message: string;
  level: 'info' | 'success' | 'warning' | 'error';
}

function readActiveNameFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/app\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export const App: React.FC = () => {
  const [registry, setRegistry] = useState<RemoteAppConfig[]>([]);
  const [statics, setStatics] = useState<RemoteAppConfig[]>([]);
  const [manual] = useState<RemoteAppConfig[]>(() => loadManualRemotes());
  const [hidden] = useState<string[]>(() => loadHiddenNames());
  const [registryError, setRegistryError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeName, setActiveName] = useState<string | null>(() => readActiveNameFromUrl());
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const knownStatus = useRef<Map<string, string>>(new Map());
  const initialized = useRef(false);

  const openRemote = useCallback((name: string | null) => {
    setActiveName(name);
    const targetPath = name ? `/app/${encodeURIComponent(name)}` : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => setActiveName(readActiveNameFromUrl());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const notify = useCallback<HostContext['notify']>((message, level = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, level }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  useEffect(() => {
    let alive = true;
    fetchStaticRemotes().then((list) => alive && setStatics(list));

    const tick = async () => {
      try {
        const list = await fetchRegisteredRemotes();
        if (!alive) return;
        setRegistry(list);
        setRegistryError(null);

        for (const r of list) {
          const prev = knownStatus.current.get(r.name);
          if (prev === undefined && initialized.current && r.status === 'online') {
            notify(`App con "${r.label}" vừa tự đăng ký vào Dashboard`, 'success');
          } else if (prev && prev !== r.status) {
            notify(`"${r.label}" chuyển sang ${r.status}`, r.status === 'online' ? 'success' : 'warning');
          }
          knownStatus.current.set(r.name, r.status);
        }
        initialized.current = true;
      } catch (err) {
        if (alive) setRegistryError(err instanceof Error ? err.message : String(err));
      } finally {
        if (alive) setLoading(false);
      }
    };

    tick();
    const timer = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [notify]);

  const remotes = useMemo(
    () => mergeRemotes(registry, manual, statics, hidden),
    [registry, manual, statics, hidden],
  );

  useEffect(() => {
    syncRemotesWithRuntime(remotes);
  }, [remotes]);

  const enabledRemotes = remotes.filter((r) => r.enabled);
  const activeRemote = enabledRemotes.find((r) => r.name === activeName) ?? null;

  const hostContext = useMemo<HostContext | null>(() => {
    if (!activeRemote) return null;
    return {
      hostName: 'DashboardApp',
      hostVersion: HOST_VERSION,
      user: DEMO_USER,
      theme: 'light',
      remote: {
        name: activeRemote.name,
        label: activeRemote.label,
        version: activeRemote.version,
        entry: activeRemote.entry,
        registeredAt: activeRemote.registeredAt,
      },
      peers: enabledRemotes
        .filter((r) => r.name !== activeRemote.name)
        .map((r) => ({ name: r.name, label: r.label, status: r.status })),
      notify,
      navigate: (name) => openRemote(name),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRemote?.name, activeRemote?.entry, activeRemote?.version, enabledRemotes.map((r) => r.name + r.status).join(), notify, openRemote]);

  const onlineCount = registry.filter((r) => r.status === 'online').length;

  return (
    <VStack minHeight="100vh" className="host-page">
      <header className="host-topbar">
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={4} paddingInline={6} paddingBlock={3}>
          <HStack vAlign="center" gap={3} wrap="wrap">
            <Button
              variant="ghost"
              size="sm"
              label={`DashboardApp v${HOST_VERSION}`}
              onClick={() => openRemote(null)}
            />
            {activeRemote && (
              <Button
                variant="secondary"
                size="sm"
                label={`← Danh sách App (${onlineCount}/${remotes.length})`}
                onClick={() => openRemote(null)}
              />
            )}
          </HStack>

          <HStack vAlign="center" gap={4} wrap="wrap">
            <HStack vAlign="center" gap={1.5}>
              <StatusDot
                variant={registryError ? 'error' : 'success'}
                label={registryError ? 'Registry lỗi' : 'Registry đang kết nối'}
                isPulsing={!registryError}
              />
              <Text type="supporting" color="secondary">
                {registryError ? `Lỗi (${registryError})` : `Registry · poll ${POLL_MS / 1000}s`}
              </Text>
            </HStack>
            <Text type="supporting" color="secondary">
              {DEMO_USER.name}
            </Text>
          </HStack>
        </HStack>
      </header>

      <main className="host-main">
        {loading && remotes.length === 0 ? (
          <VStack hAlign="center" vAlign="center" minHeight={300}>
            <Spinner size="lg" label="Đang kết nối registry..." />
          </VStack>
        ) : activeRemote && hostContext ? (
          <RemoteAppView remote={activeRemote} host={hostContext} />
        ) : (
          <VStack gap={4} maxWidth={1120} width="100%" className="manager-center">
            <Heading level={3}>Ứng dụng</Heading>
            <RemoteManager
              remotes={remotes}
              registryError={registryError}
              onSelectRemote={openRemote}
            />
          </VStack>
        )}
      </main>

      {toasts.length > 0 && (
        <aside className="toast-stack" aria-live="polite">
          <VStack gap={2}>
            {toasts.map((t) => (
              <Banner
                key={t.id}
                status={t.level}
                title={t.message}
                elevation="med"
                isDismissable
                onDismiss={() => setToasts((list) => list.filter((x) => x.id !== t.id))}
              />
            ))}
          </VStack>
        </aside>
      )}
    </VStack>
  );
};

export default App;
