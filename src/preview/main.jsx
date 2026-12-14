// Entry for the isolated synthetic report preview (vite.preview.config.js). Not built for production.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import PreviewApp from './PreviewApp.jsx';

createRoot(document.getElementById('root')).render(<StrictMode><PreviewApp /></StrictMode>);
