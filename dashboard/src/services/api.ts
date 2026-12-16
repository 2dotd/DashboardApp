const AUTH_TOKEN_KEY = 'dashboard_auth_token_v1';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiRequestConfig extends Omit<RequestInit, 'method' | 'body'> {
  baseUrl?: string;
}

async function request<T>(
  method: string,
  endpoint: string,
  body?: unknown,
  config: ApiRequestConfig = {},
): Promise<T> {
  const { baseUrl = '', headers, ...init } = config;
  const base = baseUrl.replace(/\/+$/, '');
  const token = typeof window !== 'undefined' ? localStorage.getItem(AUTH_TOKEN_KEY) : null;

  const mergedHeaders: Record<string, string> = {
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(headers as Record<string, string> | undefined),
  };

  const res = await fetch(`${base}${endpoint}`, {
    method,
    headers: mergedHeaders,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    ...init,
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new ApiError(data?.error ?? `HTTP ${res.status}`, res.status);
  }
  return data;
}

export const api = {
  get: <T = unknown>(endpoint: string, config?: ApiRequestConfig) =>
    request<T>('GET', endpoint, undefined, config),
  post: <T = unknown>(endpoint: string, body?: unknown, config?: ApiRequestConfig) =>
    request<T>('POST', endpoint, body, config),
  put: <T = unknown>(endpoint: string, body?: unknown, config?: ApiRequestConfig) =>
    request<T>('PUT', endpoint, body, config),
  patch: <T = unknown>(endpoint: string, body?: unknown, config?: ApiRequestConfig) =>
    request<T>('PATCH', endpoint, body, config),
  delete: <T = unknown>(endpoint: string, config?: ApiRequestConfig) =>
    request<T>('DELETE', endpoint, undefined, config),
};
