import { httpClient } from '../../infrastructure/http/client.mjs';

export function createArtifactRepository(client = httpClient) {
  return {
    listArtifacts: () => client.get('/api/artifacts'),
    registerArtifact: (payload) => client.post('/api/artifacts/register', payload),
    publishArtifactBundle: (payload) => client.post('/api/artifacts/publish', payload),
    deleteArtifact: (name) => client.delete(`/api/artifacts/${encodeURIComponent(name)}`),
  };
}

export const artifactRepository = createArtifactRepository();
