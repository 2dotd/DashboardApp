import {
  daggerBuildSchema,
  scaffoldRemoteConfigSchema,
} from '../../modules/scaffold/scaffold.schema.mjs';
import { scaffoldService } from '../../modules/scaffold/scaffold.service.mjs';
import { errorResult, textResult } from '../../shared/utils/mcp-response.mjs';

export function registerScaffoldTools(server, service = scaffoldService) {
  server.tool(
    'scaffold_remote_config',
    'Tạo nhanh remote.meta.json và module-federation.config.ts cho một app con mới để kết nối vào Dashboard.',
    scaffoldRemoteConfigSchema,
    async (args) => {
      try {
        return textResult(await service.scaffoldRemoteConfig(args));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    'dagger_build',
    'Ra lệnh cho Dagger Engine (docker compose) build một app con với shared npm cache và tự động publish lên Dashboard.',
    daggerBuildSchema,
    async (args) => {
      try {
        return textResult(await service.runDaggerBuild(args));
      } catch (err) {
        return errorResult(err, 'Dagger build thất bại');
      }
    },
  );
}
