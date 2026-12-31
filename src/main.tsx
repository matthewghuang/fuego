import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { setupMonaco } from './scripting/monacoSetup';
import './styles.css';

setupMonaco();

registerSW({
  immediate: true,
  onRegisterError() {
    // The app remains fully functional online when service workers are unavailable.
  },
});

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root was not found.');

createRoot(container).render(<App />);
