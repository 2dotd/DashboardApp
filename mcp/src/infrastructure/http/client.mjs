import { env } from '../../config/env.mjs';
import { HttpError } from '../../shared/errors/base-error.mjs';
import { resolveDashboardUrl } from '../../shared/utils/url.mjs';

function buildClient({ baseUrl = env.dashboardUrl, headers: defaultHeaders = {} } = {}) {
  const defaultBase = resolveDashboardUrl(baseUrl, env.dashboardUrl);

  async function request(method, endpoint, { baseUrl: overrideBase, body, headers, ...init } = {}) {
    const base = resolveDashboardUrl(overrideBase, defaultBase);
    const url = `${base}${endpoint}`;

    let res;
    try {
      res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...defaultHeaders,
          ...headers,
        },
        body: body !== undefined && typeof body !== 'string' ? JSON.stringify(body) : body,
        ...init,
      });
    } catch (err) {
      throw new HttpError(`Không kết nối được tới ${url}`, {
        statusCode: 503,
        details: { url, method },
        cause: err,
      });
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new HttpError(data?.error ?? `HTTP ${res.status} từ ${url}`, {
        statusCode: res.status,
        details: { url, method, response: data },
      });
    }
    return data;
  }

  return {
    baseUrl: defaultBase,
    request,
    get: (endpoint, config) => request('GET', endpoint, config),
    post: (endpoint, body, config) => request('POST', endpoint, { ...config, body }),
    put: (endpoint, body, config) => request('PUT', endpoint, { ...config, body }),
    patch: (endpoint, body, config) => request('PATCH', endpoint, { ...config, body }),
    delete: (endpoint, config) => request('DELETE', endpoint, config),
  };
}

export const httpClient = {
  ...buildClient(),
  create: (options) => buildClient(options),
};
