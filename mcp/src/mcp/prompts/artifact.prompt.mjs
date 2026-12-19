import { z } from 'zod';

export function registerArtifactPrompts(server) {
  server.prompt(
    'scaffold_artifact_guide',
    'Step-by-step guide to create and publish a new Module Federation artifact app in DashboardApp.',
    {
      appName: z.string().describe('Directory name for the new artifact app (e.g., job-list-app)'),
    },
    ({ appName }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Create a new Module Federation artifact app '${appName}' from the 'artifact-example/' template:`,
              `1. Copy artifact-example/ (excluding node_modules/ and dist/) to ${appName}/.`,
              '2. Update remote.meta.json (name must match ^[A-Za-z_][A-Za-z0-9_]*$).',
              '3. Persist all data via SQLite3 (sql.js) in src/db/sqliteClient.ts.',
              '4. Build the UI using @astryxdesign/core.',
              `5. Call the dagger_build tool with { "appDir": "${appName}" } to build and publish to the Dashboard.`,
            ].join('\n'),
          },
        },
      ],
    }),
  );
}
