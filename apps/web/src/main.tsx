import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, applyTheme } from './App.js';
import { loadPreference } from './theme/theme.js';
import { themeStylesheet } from './theme/tokens.js';
import './global.css';

// Tokens and theme go in before React renders, so the first paint already has the right colours.
const tokens = document.createElement('style');
tokens.id = 'pigeonlab-tokens';
tokens.textContent = themeStylesheet();
document.head.prepend(tokens);
applyTheme(loadPreference(window.localStorage));

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
