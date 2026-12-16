import type { AuthLoginResponse, AuthMeResponse } from '@/types/auth';
import { api } from '@/services/api';

export interface LoginPayload {
  email: string;
  password: string;
}

export const login = (payload: LoginPayload) =>
  api.post<AuthLoginResponse>('/api/auth/login', payload);

export const getMe = () =>
  api.get<AuthMeResponse>('/api/auth/me', { cache: 'no-store' });

export const logout = () => api.post('/api/auth/logout');
