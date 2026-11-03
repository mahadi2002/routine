import { IDBKeyRange as MemoryKeyRange, indexedDB as memoryIndexedDB } from 'fake-indexeddb';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RoutineDB } from './db/db';
import { CATALOG } from './db/repo';
import { applyPublishedCatalog, refreshPublishedCatalog } from './sync/publishedCatalog';
import { copyLegacyData } from './sync/vault';
import './index.css';
import { App } from './ui/App';
import { ToastProvider } from './ui/components';
import { accountsConfigured, AccountProvider, getClient } from './ui/account';
import { DataProvider } from './ui/data';

// With accounts, a student's data is encrypted at rest: the app works from an in-memory database that is filled from
// the sealed vault once the student unlocks it (see src/sync/vault.ts). Without accounts (local builds), data is kept
// in IndexedDB as before.
const db = accountsConfigured ? new RoutineDB('routine-session', { indexedDB: memoryIndexedDB, IDBKeyRange: MemoryKeyRange }) : new RoutineDB();
// Data from before encryption is copied in (and deleted once it's sealed in the vault).
if (accountsConfigured) await copyLegacyData(db).catch(() => false);
// Programmes and course lists staff published replace the bundled ones; a newer version is fetched for next time.
if (accountsConfigured) {
  applyPublishedCatalog(CATALOG);
  void getClient().then(refreshPublishedCatalog, () => false);
}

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
