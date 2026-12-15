import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';

if (typeof document !== 'undefined') {
  document.body.style.margin = '0';
  document.body.style.backgroundColor = '#0b1120';
}

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <div style={{ maxWidth: 1200, margin: '0 auto', padding: 24 }}>
        <App />
      </div>
    </React.StrictMode>,
  );
}
