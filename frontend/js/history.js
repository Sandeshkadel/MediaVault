import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
const DB_NAME = 'mediavault-local-history', VERSION = 1, STORE = 'databases', KEY = 'history.sqlite';
let sqlPromise, idbPromise;
function openIdb() {
  if (!('indexedDB' in globalThis)) return Promise.resolve(null);
  if (!idbPromise) idbPromise = new Promise((resolve,reject) => {
    const req = indexedDB.open(DB_NAME,VERSION);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Cannot open local history.'));
  });
  return idbPromise;
}
async function loadBytes() {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve,reject) => {
    const tx = db.transaction(STORE,'readonly'), req = tx.objectStore(STORE).get(KEY);
    req.onsuccess = () => resolve(req.result ? new Uint8Array(req.result) : null);
    req.onerror = () => reject(req.error || new Error('Cannot read local history.'));
  });
}
async function persist(db) {
  const storage = await openIdb();
  if (!storage) return false;
  const data = db.export();
  return new Promise((resolve,reject) => {
    const tx = storage.transaction(STORE,'readwrite');
    tx.objectStore(STORE).put(data,KEY);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('Cannot save local history.'));
    tx.onabort = () => reject(tx.error || new Error('History save was aborted.'));
  });
}
async function database() {
  if (!sqlPromise) sqlPromise = (async () => {
    const [SQL, data] = await Promise.all([initSqlJs({locateFile:()=>wasmUrl}),loadBytes()]);
    const db = data ? new SQL.Database(data) : new SQL.Database();
    db.run(`CREATE TABLE IF NOT EXISTS download_history(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      source_url TEXT NOT NULL,
      platform TEXT NOT NULL,
      uploader TEXT,
      extension TEXT,
      quality TEXT,
      file_size INTEGER,
      created_at INTEGER NOT NULL,
      status TEXT NOT NULL
    )`);
    return db;
  })();
  return sqlPromise;
}
export async function addHistoryEntry(entry) {
  const db = await database();
  const stmt = db.prepare(`INSERT INTO download_history
    (title,source_url,platform,uploader,extension,quality,file_size,created_at,status)
    VALUES(?,?,?,?,?,?,?,?,?)`);
  try {
    stmt.run([
      String(entry.title || 'Untitled media').slice(0,240),
      String(entry.sourceUrl || '').slice(0,2048),
      String(entry.platform || 'Media').slice(0,80),
      String(entry.uploader || '').slice(0,120),
      String(entry.extension || '').slice(0,12),
      String(entry.quality || '').slice(0,80),
      Number.isFinite(Number(entry.fileSize)) ? Number(entry.fileSize) : null,
      Date.now(),
      String(entry.status || 'Download opened').slice(0,40)
    ]);
  } finally { stmt.free(); }
  db.run(`DELETE FROM download_history WHERE id NOT IN
    (SELECT id FROM download_history ORDER BY created_at DESC,id DESC LIMIT 100)`);
  await persist(db);
}
export async function getHistory(limit = 30) {
  const db = await database();
  const stmt = db.prepare(`SELECT id,title,source_url,platform,uploader,extension,quality,file_size,created_at,status
    FROM download_history ORDER BY created_at DESC,id DESC LIMIT ?`);
  try {
    stmt.bind([Math.max(1,Math.min(100,Number(limit) || 30))]);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally { stmt.free(); }
}
export async function clearHistory() {
  const db = await database(); db.run('DELETE FROM download_history'); await persist(db);
}
export async function isHistoryPersistent() { return Boolean(await openIdb()); }
