import {
  dashboardStatusSchema,
  listArtifactsSchema,
} from '../../modules/artifact/artifact.schema.mjs';
import { artifactService } from '../../modules/artifact/artifact.service.mjs';
import { withToolHandler } from '../mappers/mcp-response.mapper.mjs';

export function registerDashboardTools(server, service = artifactService) {
  server.tool(
    'dashboard_status',
    'Check whether the Dashboard Host is running and list currently available artifacts.',
    dashboardStatusSchema,
    withToolHandler(() => service.getDashboardStatus(), 'Failed to connect to Dashboard'),
  );

  server.tool(
    'list_artifacts',
    'List all registered or published artifacts on the Dashboard.',
    listArtifactsSchema,
    withToolHandler(() => service.listArtifacts()),
  );
}
