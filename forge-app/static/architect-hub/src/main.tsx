import React from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import App from './App';
import './styles.css';

// Enable Atlassian Design System (--ds-*) theme tokens (Light & Dark mode)
view.theme.enable().catch(() => {
  // Ignore outside Forge iframe
});

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
