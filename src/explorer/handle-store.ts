import type { BookmarkedFolderRecord, RecentFolderRecord } from '../shared/types';

const DB_NAME = 'chromex-md-db';
const DB_VERSION = 3;
const STORE_NAME = 'recentFolders';
const BOOKMARKS_STORE = 'bookmarkedFolders';
const SESSION_STORE = 'sessionState';
const MAX_RECENT = 10;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(BOOKMARKS_STORE)) {
        db.createObjectStore(BOOKMARKS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SESSION_STORE)) {
        db.createObjectStore(SESSION_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function listRecentFolders(): Promise<RecentFolderRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as RecentFolderRecord[]).sort(
        (a, b) => b.lastOpened - a.lastOpened
      );
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveRecentFolder(handle: FileSystemDirectoryHandle): Promise<RecentFolderRecord> {
  const existing = await listRecentFolders();
  let matchId: string | null = null;

  for (const item of existing) {
    try {
      if (await item.handle.isSameEntry(handle)) {
        matchId = item.id;
        break;
      }
    } catch {
      // Ignore stale handle comparison errors
    }
  }

  const record: RecentFolderRecord = {
    id: matchId ?? `${handle.name}-${Date.now()}`,
    name: handle.name,
    handle,
    lastOpened: Date.now(),
  };

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  // Trim oldest entries beyond MAX_RECENT
  const updated = await listRecentFolders();
  if (updated.length > MAX_RECENT) {
    const dbTrim = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = dbTrim.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const old of updated.slice(MAX_RECENT)) {
        store.delete(old.id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  return record;
}

export async function removeRecentFolder(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearRecentFolders(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listBookmarkedFolders(): Promise<BookmarkedFolderRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BOOKMARKS_STORE, 'readonly');
    const store = tx.objectStore(BOOKMARKS_STORE);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as BookmarkedFolderRecord[]).sort(
        (a, b) => b.createdAt - a.createdAt
      );
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function findBookmarkByHandle(
  handle: FileSystemDirectoryHandle
): Promise<BookmarkedFolderRecord | null> {
  const existing = await listBookmarkedFolders();
  for (const item of existing) {
    try {
      if (await item.handle.isSameEntry(handle)) {
        return item;
      }
    } catch {
      // Ignore stale handle comparison errors
    }
  }
  return null;
}

export async function toggleBookmarkFolder(
  handle: FileSystemDirectoryHandle,
  label?: string
): Promise<{ bookmarked: boolean; record?: BookmarkedFolderRecord }> {
  const existing = await findBookmarkByHandle(handle);
  if (existing) {
    await removeBookmarkedFolder(existing.id);
    return { bookmarked: false };
  }

  const record: BookmarkedFolderRecord = {
    id: `bm-${handle.name}-${Date.now()}`,
    name: handle.name,
    label: label && label !== handle.name ? label : undefined,
    handle,
    createdAt: Date.now(),
  };

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(BOOKMARKS_STORE, 'readwrite');
    tx.objectStore(BOOKMARKS_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return { bookmarked: true, record };
}

export async function removeBookmarkedFolder(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(BOOKMARKS_STORE, 'readwrite');
    tx.objectStore(BOOKMARKS_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearBookmarkedFolders(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(BOOKMARKS_STORE, 'readwrite');
    tx.objectStore(BOOKMARKS_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveLastRootHandle(
  handle: FileSystemDirectoryHandle
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SESSION_STORE, 'readwrite');
    tx.objectStore(SESSION_STORE).put({
      id: 'active',
      handle,
      updatedAt: Date.now(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadLastRootHandle(): Promise<FileSystemDirectoryHandle | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SESSION_STORE, 'readonly');
    const req = tx.objectStore(SESSION_STORE).get('active');
    req.onsuccess = () => {
      const result = req.result as { handle?: FileSystemDirectoryHandle } | undefined;
      resolve(result?.handle ?? null);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function hasDirectoryReadPermission(
  handle: FileSystemDirectoryHandle
): Promise<boolean> {
  const permApi = handle as FileSystemDirectoryHandle & {
    queryPermission?: (desc: { mode: 'read' }) => Promise<PermissionState>;
  };
  if (typeof permApi.queryPermission === 'function') {
    const current = await permApi.queryPermission({ mode: 'read' });
    return current === 'granted';
  }
  return true;
}

export async function ensureDirectoryPermission(
  handle: FileSystemDirectoryHandle
): Promise<boolean> {
  const permApi = handle as FileSystemDirectoryHandle & {
    queryPermission?: (desc: { mode: 'read' }) => Promise<PermissionState>;
    requestPermission?: (desc: { mode: 'read' }) => Promise<PermissionState>;
  };

  if (typeof permApi.queryPermission === 'function') {
    const current = await permApi.queryPermission({ mode: 'read' });
    if (current === 'granted') return true;
  }
  if (typeof permApi.requestPermission === 'function') {
    const requested = await permApi.requestPermission({ mode: 'read' });
    return requested === 'granted';
  }
  return true;
}
