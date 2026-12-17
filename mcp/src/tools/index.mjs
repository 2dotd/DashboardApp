import { registerCleanArtifactsTool } from './clean-artifacts.mjs';
import { registerDaggerBuildTool } from './dagger-build.mjs';
import { registerDashboardStatusTool } from './dashboard-status.mjs';
import { registerListRemotesTool } from './list-remotes.mjs';
import { registerPublishRemoteTool } from './publish-remote.mjs';
import { registerRegisterRemoteTool } from './register-remote.mjs';
import { registerScaffoldRemoteConfigTool } from './scaffold-remote-config.mjs';
import { registerUnregisterRemoteTool } from './unregister-remote.mjs';

export function registerAllTools(server) {
  registerDashboardStatusTool(server);
  registerListRemotesTool(server);
  registerRegisterRemoteTool(server);
  registerPublishRemoteTool(server);
  registerUnregisterRemoteTool(server);
  registerScaffoldRemoteConfigTool(server);
  registerDaggerBuildTool(server);
  registerCleanArtifactsTool(server);
}
