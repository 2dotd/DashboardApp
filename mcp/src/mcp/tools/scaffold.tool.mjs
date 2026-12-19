import {
  daggerBuildSchema,
  scaffoldRemoteConfigSchema,
} from '../../modules/scaffold/scaffold.schema.mjs';
import { scaffoldService } from '../../modules/scaffold/scaffold.service.mjs';
import { withToolHandler } from '../mappers/mcp-response.mapper.mjs';

export function registerScaffoldTools(server, service = scaffoldService) {
  server.tool(
    'scaffold_remote_config',
    'Tạo nhanh remote.meta.json và module-federation.config.ts cho một app con mới để kết nối vào Dashboard.',
    scaffoldRemoteConfigSchema,
    withToolHandler((args) => service.scaffoldRemoteConfig(args)),
  );

  server.tool(
    'dagger_build',
    'Ra lệnh cho Dagger Engine (docker compose) build một app con với shared npm cache và tự động publish lên Dashboard.',
    daggerBuildSchema,
    withToolHandler((args) => service.runDaggerBuild(args), 'Dagger build thất bại'),
  );
}
