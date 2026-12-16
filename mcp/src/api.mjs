import { DEFAULT_DASHBOARD_URL } from './config.mjs';

async function request(method, endpoint, { baseUrl, body, headers, ...init } = {}) {
  const base = (baseUrl || DEFAULT_DASHBOARD_URL).replace(/\/+$/, '');
  const res = await fetch(`${base}${endpoint}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body !== undefined && typeof body !== 'string' ? JSON.stringify(body) : body,
    ...init,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error ?? `HTTP ${res.status} từ ${base}${endpoint}`);
  }
  return data;
}

export const api = {
  get: (endpoint, config) => request('GET', endpoint, config),
  post: (endpoint, body, config) => request('POST', endpoint, { ...config, body }),
  put: (endpoint, body, config) => request('PUT', endpoint, { ...config, body }),
  patch: (endpoint, body, config) => request('PATCH', endpoint, { ...config, body }),
  delete: (endpoint, config) => request('DELETE', endpoint, config),
};
