// lib/importedFiles.js
//
// Files of projects imported into Deployer.io (folder, .zip, GitHub), kept in
// this browser's IndexedDB so an imported project can be redeployed after a
// reload. Too big for localStorage; never sent anywhere except a deploy.
//
//   saveImported(id, { files, detail, origin }) · loadImported(id) · removeImported(id)
//
// Every call resolves (null / false on failure) — storage can be blocked or
// full, and the caller then just keeps the files for this visit.

const DB = 'aakaario-deployer';
const STORE = 'imports';

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no IndexedDB'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  try {
    const db = await open();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => (db.close(), resolve(req?.result));
      tx.onerror = tx.onabort = () => (db.close(), reject(tx.error));
    });
  } catch {
    return undefined;
  }
}

export async function saveImported(id, payload) {
  const ok = await run('readwrite', (s) => s.put({ ...payload, savedAt: Date.now() }, id));
  return ok !== undefined;
}

export async function loadImported(id) {
  return (await run('readonly', (s) => s.get(id))) || null;
}

export async function removeImported(id) {
  await run('readwrite', (s) => s.delete(id));
}
