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
import { AdminPage } from './components/AdminPage';
import { LoginPage, type AuthUser } from './components/LoginPage';
import { RemoteAppView } from './components/RemoteAppView';
import { RemoteManager } from './components/RemoteManager';
import './App.css';

const POLL_MS = 5000;
const HOST_VERSION = '1.1.0';
const AUTH_STORAGE_KEY = 'dashboard_auth_user_v1';

function loadAuthUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

interface ToastItem {
  id: number;
  message: string;
  level: 'info' | 'success' | 'warning' | 'error';
}

function readRouteFromUrl(): { view: 'home' | 'admin' | 'app'; appName: string | null } {
  if (typeof window === 'undefined') return { view: 'home', appName: null };
  const path = window.location.pathname;
  if (path === '/admin' || path === '/admin/') {
    return { view: 'admin', appName: null };
  }
  const match = path.match(/^\/app\/([^/]+)\/?$/);
  if (match) {
    return { view: 'app', appName: decodeURIComponent(match[1]) };
  }
  return { view: 'home', appName: null };
}

export const App: React.FC = () => {
  const [user, setUser] = useState<AuthUser | null>(() => loadAuthUser());
  const [registry, setRegistry] = useState<RemoteAppConfig[]>([]);
  const [statics, setStatics] = useState<RemoteAppConfig[]>([]);
  const [manual] = useState<RemoteAppConfig[]>(() => loadManualRemotes());
  const [hidden] = useState<string[]>(() => loadHiddenNames());
  const [registryError, setRegistryError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const initialRoute = readRouteFromUrl();
  const [view, setView] = useState<'home' | 'admin' | 'app'>(initialRoute.view);
  const [activeName, setActiveName] = useState<string | null>(initialRoute.appName);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const knownStatus = useRef<Map<string, string>>(new Map());
  const initialized = useRef(false);

  const openRemote = useCallback((name: string | null) => {
    setView(name ? 'app' : 'home');
    setActiveName(name);
    const targetPath = name ? `/app/${encodeURIComponent(name)}` : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  }, []);

  const openAdmin = useCallback(() => {
    setView('admin');
    setActiveName(null);
    if (window.location.pathname !== '/admin') {
      window.history.pushState(null, '', '/admin');
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const r = readRouteFromUrl();
      setView(r.view);
      setActiveName(r.appName);
    };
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

  const handleLogin = useCallback((loggedUser: AuthUser) => {
    setUser(loggedUser);
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(loggedUser));
  }, []);

  const handleLogout = useCallback(() => {
    setUser(null);
    localStorage.removeItem(AUTH_STORAGE_KEY);
  }, []);

  const hostContext = useMemo<HostContext | null>(() => {
    if (!activeRemote || !user) return null;
    return {
      hostName: 'DashboardApp',
      hostVersion: HOST_VERSION,
      user: { id: user.id, name: user.name, role: user.role },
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

  if (!user) {
    return <LoginPage onLogin={handleLogin} />;
  }

  return (
    <VStack minHeight="100vh" className="host-page">
      <header className="host-topbar">
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={4} paddingInline={6} paddingBlock={3}>
          <HStack vAlign="center" gap={3} wrap="wrap">
            <Button
              variant="ghost"
              size="sm"
              label="DashboardApp"
              onClick={() => openRemote(null)}
            />
            {(activeRemote || view === 'admin') && (
              <Button
                variant="secondary"
                size="sm"
                label="← Quay lại"
                onClick={() => openRemote(null)}
              />
            )}
          </HStack>

          <HStack vAlign="center" gap={4} wrap="wrap">
            <Button
              variant={view === 'admin' ? 'primary' : 'secondary'}
              size="sm"
              label="Admin"
              onClick={openAdmin}
            />
            {registryError && (
              <HStack vAlign="center" gap={1.5}>
                <StatusDot variant="error" label="Registry lỗi" />
                <Text type="supporting" color="secondary">
                  Lỗi ({registryError})
                </Text>
              </HStack>
            )}
            <Text type="supporting" color="secondary">
              {user.name} ({user.role})
            </Text>
            <Button variant="ghost" size="sm" label="Đăng xuất" onClick={handleLogout} />
          </HStack>
        </HStack>
      </header>

      <main className="host-main">
        {view === 'admin' ? (
          <AdminPage onOpenApp={openRemote} />
        ) : loading && remotes.length === 0 ? (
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
