import {
  cleanArtifactsSchema,
  publishRemoteSchema,
  registerRemoteSchema,
  unregisterRemoteSchema,
} from '../../modules/artifact/artifact.schema.mjs';
import { artifactService } from '../../modules/artifact/artifact.service.mjs';
import { withToolHandler } from '../mappers/mcp-response.mapper.mjs';

export function registerArtifactTools(server, service = artifactService) {
  server.tool(
    'register_remote',
    'Đăng ký một app con Module Federation đang chạy tại entry URL (mf-manifest.json) vào Dashboard.',
    registerRemoteSchema,
    withToolHandler((args) => service.registerRemote(args)),
  );

  server.tool(
    'unregister_remote',
    'Huỷ đăng ký và xoá bundle (nếu có) của một app con khỏi Dashboard.',
    unregisterRemoteSchema,
    withToolHandler((args) => service.unregisterRemote(args)),
  );

  server.tool(
    'publish_remote',
    'Đọc dist/ (đã build) và remote.meta.json của một app con rồi publish thẳng lên Dashboard.',
    publishRemoteSchema,
    withToolHandler((args) => service.publishArtifact(args), 'Publish thất bại'),
  );

  server.tool(
    'clean_artifacts',
    'Xoá hàng loạt artifact trên Dashboard (xoá theo danh sách `names`, hoặc xoá tất cả trừ danh sách `keep`).',
    cleanArtifactsSchema,
    withToolHandler((args) => service.cleanArtifacts(args), 'Clean artifacts thất bại'),
  );
}
