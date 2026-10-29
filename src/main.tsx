import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RoutineDB } from './db/db';
import './index.css';
import { App } from './ui/App';
import { ToastProvider } from './ui/components';
import { AccountProvider } from './ui/account';
import { DataProvider } from './ui/data';

const db = new RoutineDB();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <DataProvider db={db}>
        <AccountProvider db={db}>
          <App />
        </AccountProvider>
      </DataProvider>
    </ToastProvider>
  </StrictMode>,
);
