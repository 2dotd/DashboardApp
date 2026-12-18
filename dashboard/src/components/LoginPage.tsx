import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { VStack } from '@astryxdesign/core/Stack';
import { TextInput } from '@astryxdesign/core/TextInput';
import { login } from '@/services/authService';
import type { AuthUser } from '@/types/auth';

export type { AuthUser };

interface LoginPageProps {
  onLogin: (user: AuthUser, token: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loginMutation = useMutation({
    mutationFn: login,
    onSuccess: (data) => {
      if (!data?.user || !data?.token) {
        setError('Phản hồi đăng nhập không hợp lệ.');
        return;
      }
      onLogin(data.user, String(data.token));
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Đăng nhập thất bại.');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setError('Vui lòng nhập đầy đủ email và mật khẩu.');
      return;
    }
    setError(null);
    loginMutation.mutate({ email: trimmedEmail, password });
  };

  return (
    <VStack minHeight="100vh" hAlign="center" vAlign="center" padding={4} className="host-page">
      <VStack maxWidth={420} width="100%" gap={4}>
        <Card padding={6} elevation="med">
          <form onSubmit={handleSubmit}>
            <VStack gap={4}>
              <VStack hAlign="center">
                <Heading level={2}>Artifact Builder</Heading>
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

              <Button
                type="submit"
                variant="primary"
                label="Đăng nhập"
                isLoading={loginMutation.isPending}
              />
            </VStack>
          </form>
        </Card>
      </VStack>
    </VStack>
  );
};
