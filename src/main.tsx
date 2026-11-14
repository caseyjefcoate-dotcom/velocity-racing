import { createRoot } from 'react-dom/client';
import App from './App';
import './ui/styles.css';

// StrictMode is intentionally omitted: it double-mounts effects, which would
// create two WebGL renderers on the game canvas during development.
createRoot(document.getElementById('root')!).render(<App />);
