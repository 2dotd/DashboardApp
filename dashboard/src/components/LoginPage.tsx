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
}

const DEMO_ACCOUNTS: Array<{ email: string; password: string; user: AuthUser }> = [
  {
    email: 'admin@dashboard.vn',
    password: 'admin123',
    user: { id: 'u-001', name: 'Võ Tiến Đạt', email: 'admin@dashboard.vn', role: 'admin' },
  },
  {
    email: 'user@dashboard.vn',
    password: 'user123',
    user: { id: 'u-002', name: 'Thư ký HĐQT', email: 'user@dashboard.vn', role: 'editor' },
  },
];

interface LoginPageProps {
  onLogin: (user: AuthUser) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setError('Vui lòng nhập đầy đủ email và mật khẩu.');
      return;
    }

    const matched = DEMO_ACCOUNTS.find(
      (acc) => acc.email.toLowerCase() === trimmedEmail && acc.password === password,
    );

    if (!matched) {
      setError('Email hoặc mật khẩu không đúng. Dùng tài khoản demo bên dưới để đăng nhập.');
      return;
    }

    setError(null);
    onLogin(matched.user);
  };

  const fillDemo = () => {
    setEmail(DEMO_ACCOUNTS[0].email);
    setPassword(DEMO_ACCOUNTS[0].password);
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
                <Button type="submit" variant="primary" label="Đăng nhập vào Dashboard" />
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
