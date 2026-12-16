import React, { useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  avatar_url?: string;
}

interface LoginPageProps {
  onLogin: (user: AuthUser, token: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setError('Vui lòng nhập đầy đủ email và mật khẩu.');
      return;
    }

    try {
      setSubmitting(true);
      setError(null);
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmedEmail, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.user || !data?.token) {
        throw new Error(data?.error ?? `HTTP ${res.status}`);
      }
      onLogin(data.user as AuthUser, String(data.token));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng nhập thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemo = () => {
    setEmail('admin@dashboard.vn');
    setPassword('admin123');
    setError(null);
  };

  return (
    <VStack minHeight="100vh" hAlign="center" vAlign="center" padding={4} className="host-page">
      <VStack maxWidth={420} width="100%" gap={4}>
        <Card padding={6} elevation="med">
          <form onSubmit={handleSubmit}>
            <VStack gap={4}>
              <VStack gap={1}>
                <Heading level={2}>Đăng nhập</Heading>
                <Text type="supporting" color="secondary">
                  DashboardApp · Module Federation Host
                </Text>
              </VStack>

              {error && (
                <Banner
                  status="error"
                  title="Đăng nhập thất bại"
                  description={error}
                  isDismissable
                  onDismiss={() => setError(null)}
                />
              )}

              <TextInput
                label="Email"
                type="email"
                placeholder="admin@dashboard.vn"
                value={email}
                onChange={(val) => setEmail(val)}
                isRequired
                hasAutoFocus
              />

              <TextInput
                label="Mật khẩu"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(val) => setPassword(val)}
                isRequired
              />

              <VStack gap={2}>
                <Button
                  type="submit"
                  variant="primary"
                  label="Đăng nhập vào Dashboard"
                  isLoading={submitting}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  label="Điền tài khoản demo (admin)"
                  onClick={fillDemo}
                />
              </VStack>

              <Text type="supporting" color="secondary">
                Demo: <code>admin@dashboard.vn</code> / <code>admin123</code>
              </Text>
            </VStack>
          </form>
        </Card>
      </VStack>
    </VStack>
  );
};
