import React from 'react';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';

export interface ArtifactHostContext {
  hostName: string;
  hostVersion: string;
  user: { id: string; name: string; role: string };
  notify: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
  navigate: (artifactName: string) => void;
}

const App: React.FC<{ host?: ArtifactHostContext }> = () => {
  return (
    <Card padding={5} elevation="low">
      <VStack gap={2}>
        <Heading level={2}>Artifact Example</Heading>
        <Text color="secondary">
          Template trống sẵn sàng để xây dựng tính năng với SQLite3 và Astryx.
        </Text>
      </VStack>
    </Card>
  );
};

export default App;
