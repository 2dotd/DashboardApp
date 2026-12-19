import { artifactService } from '../../modules/artifact/artifact.service.mjs';

export function registerDashboardResources(server, service = artifactService) {
  server.resource(
    'dashboard_remotes',
    'dashboard://remotes',
    {
      description: 'List of Module Federation artifacts currently registered on the Dashboard.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const status = await service.getDashboardStatus();
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(status, null, 2),
          },
        ],
      };
    },
  );
}
