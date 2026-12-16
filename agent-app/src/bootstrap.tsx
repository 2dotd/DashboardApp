import React from 'react';
import ReactDOM from 'react-dom/client';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import { Theme } from '@astryxdesign/core/theme';
import { VStack } from '@astryxdesign/core/Stack';
import { themes, defaultThemeSlug } from './astryx-themes';
import App from './App';

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <Theme theme={themes[defaultThemeSlug]}>
        <VStack maxWidth={1200} padding={6} width="100%">
          <App />
        </VStack>
      </Theme>
    </React.StrictMode>,
  );
}
