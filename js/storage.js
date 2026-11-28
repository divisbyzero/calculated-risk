// Where a running game's clues are kept so it can be resumed. A game doesn't
// change while it's played, so it is stored once when it starts. It goes in
// IndexedDB rather than localStorage because a game loaded with pictures
// carries them as data URLs, which can be far more than localStorage holds
// (about 5 MB). The scores and board, which change all the time but are
// small, are saved to localStorage by host.js.

import { APP_ID } from './config.js';

const DB_NAME = APP_ID;
const STORE = 'games';
const KEY = 'current'; // only one game is kept

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB isn’t available'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB is blocked'));
  });
}

async function run(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
  } finally {
    db.close();
  }
}

// record: { id, game }
export const putStoredGame = (record) => run('readwrite', (s) => s.put(record, KEY));
export const getStoredGame = () => run('readonly', (s) => s.get(KEY));
export const deleteStoredGame = () => run('readwrite', (s) => s.delete(KEY));
