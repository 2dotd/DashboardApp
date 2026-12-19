import {
  cleanArtifactsSchema,
  publishArtifactSchema,
  registerArtifactSchema,
  unregisterArtifactSchema,
} from '../../modules/artifact/artifact.schema.mjs';
import { artifactService } from '../../modules/artifact/artifact.service.mjs';
import { withToolHandler } from '../mappers/mcp-response.mapper.mjs';

export function registerArtifactTools(server, service = artifactService) {
  server.tool(
    'register_artifact',
    'Register a running Module Federation artifact at its entry URL (mf-manifest.json) with the Dashboard.',
    registerArtifactSchema,
    withToolHandler((args) => service.registerArtifact(args)),
  );

  server.tool(
    'unregister_artifact',
    'Unregister an artifact and delete its stored bundle (if any) from the Dashboard.',
    unregisterArtifactSchema,
    withToolHandler((args) => service.unregisterArtifact(args)),
  );

  server.tool(
    'publish_artifact',
    'Read dist/ (pre-built) and remote.meta.json of an artifact app and publish it directly to the Dashboard.',
    publishArtifactSchema,
    withToolHandler((args) => service.publishArtifact(args), 'Publish failed'),
  );

  server.tool(
    'clean_artifacts',
    'Batch delete artifacts from the Dashboard (delete by `names`, or delete all except `keep`).',
    cleanArtifactsSchema,
    withToolHandler((args) => service.cleanArtifacts(args), 'Clean artifacts failed'),
  );
}
