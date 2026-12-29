import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { ENV_ERROR } from './lib/env'
import App from './App.jsx'
import ConfigErrorScreen from './components/ConfigErrorScreen.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'

const CHUNK_RELOAD_KEY = 'asc_chunk_reload_at';
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    try {
      const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
      if (Date.now() - last > 15000) {
        sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
        event.preventDefault();
        window.location.reload();
      }
    } catch {
      // ignore storage errors
    }
  });
}

const root = createRoot(document.getElementById('root'));

if (ENV_ERROR) {
  root.render(<ConfigErrorScreen error={ENV_ERROR} />);
} else {
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
}
