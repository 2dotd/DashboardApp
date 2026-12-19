import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.mjs';
import { collectFiles, resolveWorkspaceDir } from '../../infrastructure/fs/files.mjs';
import { artifactRepository } from './artifact.repository.mjs';

function extractArtifacts(data) {
  return data?.artifacts ?? data?.remotes ?? [];
}

export function createArtifactService(repo = artifactRepository) {
  return {
    async getDashboardStatus() {
      const data = await repo.listArtifacts();
      const artifacts = extractArtifacts(data);
      return {
        ok: true,
        dashboardUrl: env.dashboardUrl,
        totalArtifacts: artifacts.length,
        artifacts,
      };
    },

    async listArtifacts() {
      return repo.listArtifacts();
    },

    async registerArtifact(payload) {
      return repo.registerArtifact(payload);
    },

    async unregisterArtifact({ name }) {
      return repo.deleteArtifact(name);
    },

    async publishArtifact({ appDir }) {
      const resolvedDir = resolveWorkspaceDir(appDir);
      const distDir = path.join(resolvedDir, 'dist');
      const metaPath = path.join(resolvedDir, 'remote.meta.json');

      await fs.access(path.join(distDir, 'mf-manifest.json'));
      const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
      const files = await collectFiles(distDir);

      const payload = {
        ...meta,
        files: await Promise.all(
          files.map(async (f) => ({
            path: f.path,
            data: (await fs.readFile(f.abs)).toString('base64'),
          })),
        ),
      };

      return repo.publishArtifactBundle(payload);
    },

    async cleanArtifacts({ names, keep = [] } = {}) {
      const keepSet = new Set(keep);
      const listRes = await repo.listArtifacts();
      const current = extractArtifacts(listRes).map((a) => a.name);

      const targets = (names && names.length > 0 ? names : current).filter(
        (name) => !keepSet.has(name),
      );

      const deleted = [];
      const failed = [];

      for (const name of targets) {
        try {
          await repo.deleteArtifact(name);
          deleted.push(name);
        } catch (err) {
          failed.push({
            name,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      const afterRes = await repo.listArtifacts();
      const remaining = extractArtifacts(afterRes).map((a) => a.name);

      return {
        ok: failed.length === 0,
        deleted,
        failed,
        remaining,
      };
    },
  };
}

export const artifactService = createArtifactService();
