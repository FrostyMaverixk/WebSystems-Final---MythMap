import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/atlas.css';
import App from './App.jsx';
import { ConfirmProvider } from './components/ConfirmModal.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ConfirmProvider>
      <App />
    </ConfirmProvider>
  </StrictMode>
);
