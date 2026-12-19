import { registerArtifactTools } from './artifact.tool.mjs';
import { registerDashboardTools } from './dashboard.tool.mjs';
import { registerScaffoldTools } from './scaffold.tool.mjs';

export function registerAllTools(server, deps = {}) {
  registerDashboardTools(server, deps.artifactService);
  registerArtifactTools(server, deps.artifactService);
  registerScaffoldTools(server, deps.scaffoldService);
}
