import { registerDashboardResources } from './dashboard.resource.mjs';

export function registerAllResources(server, deps = {}) {
  registerDashboardResources(server, deps.artifactService);
}
