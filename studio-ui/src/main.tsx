import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {registerOfflineShell} from './services/offlineWeb';

createRoot(document.getElementById('root')!).render(<App />);

void registerOfflineShell();
