(() => {
  'use strict';

  const DB_NAME = 'aharane-library-cache-v1';
  const DB_VERSION = 1;
  const STORE = 'snapshots';
  const CACHE_KEY = 'current';
  const MAX_GROUPS = 200;
  const MAX_NODES = 1200;
  const MAX_ENGINES = 100;
  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!globalThis.isSecureContext || !globalThis.crypto?.subtle || !('indexedDB' in globalThis)) {
        reject(new Error('Persistent Library storage requires HTTPS, IndexedDB and Web Crypto.'));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) {
          request.result.createObjectStore(STORE, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      request.onerror = () => reject(request.error || new Error('The local Library database could not be opened.'));
      request.onblocked = () => reject(new Error('The local Library database is being upgraded in another tab.'));
    });
    dbPromise.catch(() => { dbPromise = null; });
    return dbPromise;
  }

  function validGroups(groups) {
    if (!Array.isArray(groups) || groups.length > MAX_GROUPS) return false;
    let count = 0;
    for (const group of groups) {
      if (!group || typeof group !== 'object' || !Array.isArray(group.nodes)) return false;
      if (typeof (group.category || group.name || '') !== 'string') return false;
      count += group.nodes.length;
      if (count > MAX_NODES) return false;
      for (const node of group.nodes) {
        if (!node || typeof node !== 'object' || typeof node.type !== 'string' ||
            !node.type || node.type.length > 128 || typeof node.name !== 'string') return false;
      }
    }
    return true;
  }

  function validCustomNodes(nodes) {
    return Array.isArray(nodes) && nodes.length <= MAX_NODES &&
      nodes.every(node => node && typeof node === 'object' &&
        (typeof node.type === 'string' || typeof node.id === 'string'));
  }

  function validEngines(engines) {
    return Array.isArray(engines) && engines.length <= MAX_ENGINES &&
      engines.every(engine => engine && typeof engine === 'object' &&
        typeof engine.id === 'string' && /^[a-z][a-z0-9_-]{0,47}$/.test(engine.id) &&
        typeof engine.name === 'string' && engine.name.length > 0 &&
        Number.isSafeInteger(Number(engine.version)) && Number(engine.version) >= 1);
  }

  function validate(input) {
    return Boolean(input && validGroups(input.groups) &&
      validCustomNodes(input.customNodes) && validEngines(input.engines));
  }

  function buildAssets(groups, customNodes, engines) {
    const assets = [];
    for (const engine of engines) {
      assets.push({
        id: engine.id, kind: 'engine', name: engine.name,
        version: String(engine.version), sha256: String(engine.sha256 || ''),
      });
    }
    for (const group of groups) {
      const category = String(group.category || group.name || 'Other');
      for (const node of group.nodes) {
        assets.push({
          id: node.type, kind: 'node', name: String(node.name || node.type),
          category, version: String(node.version || 1),
          engineId: String(node.engineId || ''),
          operationId: String(node.operationId || ''),
        });
      }
    }
    for (const node of customNodes) {
      const definition = node.definition || node;
      const id = String(node.type || node.id || definition.type || definition.id || '');
      if (!id) continue;
      assets.push({
        id, kind: 'node', name: String(definition.name || id),
        category: String(definition.category || 'Custom'),
        version: String(definition.version || node.version || 1),
        engineId: String(definition.engineId || ''),
        operationId: String(definition.operationId || ''),
        custom: true,
      });
    }
    return assets;
  }

  function canonical(snapshot) {
    return JSON.stringify({
      schemaVersion: snapshot.schemaVersion,
      groups: snapshot.groups,
      customNodes: snapshot.customNodes,
      engines: snapshot.engines,
      assets: snapshot.assets,
    });
  }

  async function checksum(snapshot) {
    const bytes = new TextEncoder().encode(canonical(snapshot));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  async function read() {
    const db = await openDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(CACHE_KEY);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('The cached Library could not be read.'));
    });
    if (!record) return null;
    if (record.schemaVersion !== DB_VERSION ||
        !validGroups(record.groups) ||
        !validCustomNodes(record.customNodes) ||
        !validEngines(record.engines) ||
        !Array.isArray(record.assets)) {
      throw new Error('The saved Library snapshot is invalid. The last stored record was preserved.');
    }
    const expected = await checksum(record);
    if (expected !== record.sha256) {
      throw new Error('The saved Library checksum does not match. Aharane kept the previous record and will not use it.');
    }
    return {
      groups: record.groups,
      customNodes: record.customNodes,
      engines: record.engines,
      assets: record.assets,
      catalogueVersion: record.catalogueVersion,
      sha256: record.sha256,
      savedAt: Number(record.savedAt) || 0,
      schemaVersion: record.schemaVersion,
    };
  }

  async function write(input) {
    const groups = input.groups;
    const customNodes = input.customNodes;
    const engines = input.engines;
    if (!validate({ groups, customNodes, engines })) {
      throw new Error('The server Library snapshot failed client schema validation. The last known-good snapshot was retained.');
    }
    const snapshot = {
      schemaVersion: DB_VERSION,
      groups: JSON.parse(JSON.stringify(groups)),
      customNodes: JSON.parse(JSON.stringify(customNodes)),
      engines: JSON.parse(JSON.stringify(engines)),
    };
    snapshot.assets = buildAssets(snapshot.groups, snapshot.customNodes, snapshot.engines);
    if (snapshot.assets.length > MAX_NODES + MAX_ENGINES) {
      throw new Error('The server Library snapshot exceeds the supported asset limit.');
    }
    snapshot.sha256 = await checksum(snapshot);
    snapshot.catalogueVersion = 'sha256-' + snapshot.sha256.slice(0, 24);
    snapshot.savedAt = Date.now();

    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ key: CACHE_KEY, ...snapshot });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('The new Library snapshot could not be saved.'));
      tx.onabort = () => reject(tx.error || new Error('Saving the Library snapshot was interrupted.'));
    });
    return {
      catalogueVersion: snapshot.catalogueVersion,
      sha256: snapshot.sha256,
      savedAt: snapshot.savedAt,
      schemaVersion: snapshot.schemaVersion,
      assetCount: snapshot.assets.length,
    };
  }

  async function clear() {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(CACHE_KEY);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('The saved Library snapshot could not be cleared.'));
    });
  }

  globalThis.AharaneLibraryLocalStore = Object.freeze({ read, write, clear, validate });
})();
