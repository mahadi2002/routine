import { IDBKeyRange as MemoryKeyRange, indexedDB as memoryIndexedDB } from 'fake-indexeddb';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RoutineDB } from './db/db';
import { CATALOG } from './db/repo';
import { applyPublishedCatalog } from './sync/publishedCatalog';
import { copyLegacyData } from './sync/vault';
import './index.css';
import { App } from './ui/App';
import { ToastProvider } from './ui/components';
import { accountsConfigured, AccountProvider, getClient, hasStoredSession } from './ui/account';
import { DataProvider } from './ui/data';

// With accounts, a student's data is encrypted at rest: the app works from an in-memory database that is filled from
// the sealed vault once the student unlocks it (see src/sync/vault.ts). Without accounts (local builds), data is kept
// in IndexedDB as before.
const db = accountsConfigured ? new RoutineDB('routine-session', { indexedDB: memoryIndexedDB, IDBKeyRange: MemoryKeyRange }) : new RoutineDB();
// Data from before encryption is copied in (and deleted once it's sealed in the vault).
if (accountsConfigured) await copyLegacyData(db).catch(() => false);
// Programmes and course lists staff published replace the bundled ones (the account fetches newer ones for next time).
if (accountsConfigured) applyPublishedCatalog(CATALOG);
// Returning students need this first: start fetching it now, not after the first render.
if (accountsConfigured && hasStoredSession()) void getClient();

// The loading screen in index.html stays until the first real screen exists.
const root = document.getElementById('root')!;
const boot = document.getElementById('boot');
if (boot) {
  const finish = () => {
    observer.disconnect();
    boot.remove();
  };
  const observer = new MutationObserver(() => {
    if (root.querySelector('main, h1')) finish();
  });
  observer.observe(root, { childList: true, subtree: true });
  setTimeout(finish, 15_000);
}

createRoot(root).render(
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
