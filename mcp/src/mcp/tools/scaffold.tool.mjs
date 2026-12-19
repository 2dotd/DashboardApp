import {
  daggerBuildSchema,
  scaffoldArtifactConfigSchema,
} from '../../modules/scaffold/scaffold.schema.mjs';
import { scaffoldService } from '../../modules/scaffold/scaffold.service.mjs';
import { withToolHandler } from '../mappers/mcp-response.mapper.mjs';

export function registerScaffoldTools(server, service = scaffoldService) {
  server.tool(
    'scaffold_artifact_config',
    'Scaffold remote.meta.json and module-federation.config.ts for a new artifact app to connect to the Dashboard.',
    scaffoldArtifactConfigSchema,
    withToolHandler((args) => service.scaffoldArtifactConfig(args)),
  );

  server.tool(
    'dagger_build',
    'Trigger Dagger Engine (docker compose) to build an artifact app with shared npm cache and automatically publish it to the Dashboard.',
    daggerBuildSchema,
    withToolHandler((args) => service.runDaggerBuild(args), 'Dagger build failed'),
  );
}
