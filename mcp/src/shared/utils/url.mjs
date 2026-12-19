export function stripTrailingSlashes(url) {
  return String(url ?? '').trim().replace(/\/+$/, '');
}

export function resolveDashboardUrl(url, fallback) {
  const candidate = url && String(url).trim() ? url : fallback;
  return stripTrailingSlashes(candidate);
}
