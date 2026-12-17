import type { AdminOverviewResponse } from '@/types/artifact';
import { api } from '@/services/api';

export interface ArtifactVersionParams {
  appName: string;
  artifact: string;
}

export const fetchAdminOverview = () =>
  api.get<AdminOverviewResponse>('/api/admin/overview', { cache: 'no-store' });

export const activateArtifactVersion = ({ appName, artifact }: ArtifactVersionParams) =>
  api.post(
    `/api/artifacts/${encodeURIComponent(appName)}/versions/${encodeURIComponent(artifact)}/activate`,
  );

export const deleteArtifactVersion = ({ appName, artifact }: ArtifactVersionParams) =>
  api.delete(
    `/api/artifacts/${encodeURIComponent(appName)}/versions/${encodeURIComponent(artifact)}`,
  );
