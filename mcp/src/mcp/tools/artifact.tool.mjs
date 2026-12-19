import {
  cleanArtifactsSchema,
  publishRemoteSchema,
  registerRemoteSchema,
  unregisterRemoteSchema,
} from '../../modules/artifact/artifact.schema.mjs';
import { artifactService } from '../../modules/artifact/artifact.service.mjs';
import { errorResult, textResult } from '../../shared/utils/mcp-response.mjs';

export function registerArtifactTools(server, service = artifactService) {
  server.tool(
    'register_remote',
    'Đăng ký một app con Module Federation đang chạy tại entry URL (mf-manifest.json) vào Dashboard.',
    registerRemoteSchema,
    async (args) => {
      try {
        return textResult(await service.registerRemote(args));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    'unregister_remote',
    'Huỷ đăng ký và xoá bundle (nếu có) của một app con khỏi Dashboard.',
    unregisterRemoteSchema,
    async (args) => {
      try {
        return textResult(await service.unregisterRemote(args));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    'publish_remote',
    'Đọc dist/ (đã build) và remote.meta.json của một app con rồi publish thẳng lên Dashboard.',
    publishRemoteSchema,
    async (args) => {
      try {
        return textResult(await service.publishArtifact(args));
      } catch (err) {
        return errorResult(err, 'Publish thất bại');
      }
    },
  );

  server.tool(
    'clean_artifacts',
    'Xoá hàng loạt artifact trên Dashboard (xoá theo danh sách `names`, hoặc xoá tất cả trừ danh sách `keep`).',
    cleanArtifactsSchema,
    async (args) => {
      try {
        return textResult(await service.cleanArtifacts(args));
      } catch (err) {
        return errorResult(err, 'Clean artifacts thất bại');
      }
    },
  );
}
