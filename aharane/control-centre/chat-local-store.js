(() => {
  'use strict';

  const DB_NAME = 'aharane-encrypted-chat-cache-v1';
  const DB_VERSION = 2;
  const MAX_CACHED_CHATS = 150;
  const MAX_MESSAGE_CACHE_BYTES = 20 * 1024 * 1024;
  const MAX_OUTBOX_ITEMS = 100;
  const MAX_OUTBOX_BYTES = 80 * 1024 * 1024;
  const MAX_ATTACHMENT_BYTES = 24 * 1024 * 1024;
  const MAX_MEDIA_CACHE_BYTES = 80 * 1024 * 1024;
  const MAX_MEDIA_CACHE_ITEMS = 300;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let databasePromise = null;
  const keyPromises = new Map();

  function openDatabase() {
    if (databasePromise) return databasePromise;
    databasePromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in globalThis) || !globalThis.isSecureContext ||
          !globalThis.crypto?.subtle) {
        reject(new Error('Encrypted browser storage is unavailable. Open Aharane over HTTPS in a supported browser.'));
        return;
      }
      let request;
      try {
        request = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (error) {
        reject(error);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('keys')) db.createObjectStore('keys', { keyPath: 'scope' });
        if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          databasePromise = null;
          keyPromises.clear();
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error || new Error('Encrypted chat storage could not be opened.'));
      request.onblocked = () => reject(new Error('Encrypted chat storage is blocked by another Aharane tab. Close the other tab and retry.'));
    });
    databasePromise.catch(() => { databasePromise = null; });
    return databasePromise;
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Encrypted chat storage request failed.'));
    });
  }

  async function get(storeName, key) {
    const db = await openDatabase();
    const tx = db.transaction(storeName, 'readonly');
    return requestResult(tx.objectStore(storeName).get(key));
  }

  async function getAll(storeName) {
    const db = await openDatabase();
    const tx = db.transaction(storeName, 'readonly');
    return requestResult(tx.objectStore(storeName).getAll());
  }

  async function put(storeName, value) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('Encrypted chat storage could not be saved.'));
      tx.onabort = () => reject(tx.error || new Error('Encrypted chat storage write was interrupted.'));
    });
  }

  async function remove(storeName, key) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('Encrypted chat storage could not be updated.'));
      tx.onabort = () => reject(tx.error || new Error('Encrypted chat storage update was interrupted.'));
    });
  }

  async function digest(value) {
    const bytes = encoder.encode(String(value));
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  async function resolveScope(account, ownerIdentity) {
    if (account !== 'private' && account !== 'public') throw new Error('Unknown WhatsApp account cache scope.');
    if (!globalThis.isSecureContext || !globalThis.crypto?.subtle || !('indexedDB' in globalThis)) {
      throw new Error('Encrypted browser storage requires HTTPS and Web Crypto.');
    }
    const identity = String(ownerIdentity || '').trim();
    if (identity.replace(/\|/g, '').trim()) {
      const scope = 'aharane-chat-v1:' + account + ':' + await digest(identity);
      await put('meta', { key: 'last-scope:' + account, scope, updatedAt: Date.now() });
      return scope;
    }
    const saved = await get('meta', 'last-scope:' + account);
    return saved?.scope || null;
  }

  async function getKey(scope, create) {
    if (keyPromises.has(scope)) return keyPromises.get(scope);
    const operation = (async () => {
      const saved = await get('keys', scope);
      if (saved?.key) return saved.key;
      const existing = (await getAll('records')).some(row => row.scope === scope);
      if (!create) {
        if (existing) throw new Error('The encrypted chat key is missing. Aharane kept your saved data and did not replace it.');
        return null;
      }
      if (existing) throw new Error('The encrypted chat key is unavailable. Aharane refused to create a replacement key for existing messages.');
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await put('keys', { scope, key, createdAt: Date.now() });
      return key;
    })();
    keyPromises.set(scope, operation);
    try {
      return await operation;
    } catch (error) {
      keyPromises.delete(scope);
      throw error;
    }
  }

  async function encryptBytes(scope, bytes, createKey) {
    const key = await getKey(scope, createKey);
    if (!key) return null;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
    return { iv: iv.buffer, ciphertext, sizeBytes: bytes.byteLength };
  }

  async function decryptBytes(scope, record) {
    const key = await getKey(scope, false);
    if (!key) return null;
    try {
      return await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: new Uint8Array(record.iv) },
        key,
        record.ciphertext
      );
    } catch (error) {
      throw new Error('Saved chat data could not be decrypted. It was not cleared or replaced.');
    }
  }

  async function pruneMessages(scope) {
    const rows = (await getAll('records'))
      .filter(row => row.scope === scope && row.type === 'messages')
      .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    let chats = 0;
    let bytes = 0;
    const removeIds = [];
    for (const row of rows) {
      const size = Number(row.sizeBytes) || Number(row.ciphertext?.byteLength) || 0;
      if (chats < MAX_CACHED_CHATS && bytes + size <= MAX_MESSAGE_CACHE_BYTES) {
        chats++;
        bytes += size;
      } else {
        removeIds.push(row.id);
      }
    }
    if (!removeIds.length) return;
    const db = await openDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite');
      const store = tx.objectStore('records');
      for (const id of removeIds) store.delete(id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('Old chat cache could not be pruned.'));
      tx.onabort = () => reject(tx.error || new Error('Old chat cache pruning was interrupted.'));
    });
  }

  async function writeRecord(account, ownerIdentity, type, identity, value) {
    const scope = await resolveScope(account, ownerIdentity);
    if (!scope) return false;
    const bytes = encoder.encode(JSON.stringify(value));
    const limit = type === 'messages' ? 4 * 1024 * 1024 : 40 * 1024 * 1024;
    if (bytes.byteLength > limit) throw new Error('This encrypted chat record is too large to save locally.');
    const encrypted = await encryptBytes(scope, bytes, true);
    const id = scope + ':' + await digest(type + '|' + String(identity || ''));
    await put('records', {
      id, scope, type, iv: encrypted.iv, ciphertext: encrypted.ciphertext,
      sizeBytes: bytes.byteLength, updatedAt: Date.now(),
    });
    if (type === 'messages') await pruneMessages(scope);
    return true;
  }

  async function readRecord(account, ownerIdentity, type, identity) {
    const scope = await resolveScope(account, ownerIdentity);
    if (!scope) return null;
    const id = scope + ':' + await digest(type + '|' + String(identity || ''));
    const record = await get('records', id);
    if (!record) return null;
    if (record.scope !== scope || record.type !== type) throw new Error('Saved chat data belongs to a different account scope.');
    const clear = await decryptBytes(scope, record);
    if (!clear) return null;
    try {
      return JSON.parse(decoder.decode(clear));
    } catch {
      throw new Error('Saved chat data is incomplete or invalid. Aharane kept the encrypted record.');
    }
  }

  async function pruneMedia(scope) {
    const rows = (await getAll('records'))
      .filter(row => row.scope === scope && row.type === 'media')
      .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    let bytes = 0, count = 0;
    const removeIds = [];
    for (const row of rows) {
      const size = Number(row.sizeBytes) || Number(row.ciphertext?.byteLength) || 0;
      if (count < MAX_MEDIA_CACHE_ITEMS && bytes + size <= MAX_MEDIA_CACHE_BYTES) { count++; bytes += size; }
      else removeIds.push(row.id);
    }
    if (!removeIds.length) return;
    const db = await openDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite'), records = tx.objectStore('records');
      for (const id of removeIds) records.delete(id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('Old encrypted media cache could not be pruned.'));
      tx.onabort = () => reject(tx.error || new Error('Encrypted media cache pruning was interrupted.'));
    });
  }

  async function writeMedia(account, ownerIdentity, messageId, blob, metadata = {}) {
    const scope = await resolveScope(account, ownerIdentity);
    if (!scope) return false;
    if (!(blob instanceof Blob) || !blob.size) throw new Error('The downloaded attachment is empty.');
    if (blob.size > MAX_ATTACHMENT_BYTES) throw new Error('This attachment is too large to cache on this device.');
    const identity = String(messageId || '').trim();
    if (!identity) throw new Error('A message ID is required to cache downloaded media.');
    const header = encoder.encode(JSON.stringify({
      mimeType: String(metadata.mimeType || blob.type || 'application/octet-stream'),
      fileName: String(metadata.fileName || 'attachment'),
      sizeBytes: blob.size,
      waveform: Array.isArray(metadata.waveform) ? metadata.waveform.slice(0, 64).map(value => Math.max(0, Math.min(100, Number(value) || 0))) : [],
    }));
    const body = new Uint8Array(await blob.arrayBuffer());
    const frame = new Uint8Array(4 + header.byteLength + body.byteLength);
    new DataView(frame.buffer).setUint32(0, header.byteLength, false);
    frame.set(header, 4);
    frame.set(body, 4 + header.byteLength);
    const encrypted = await encryptBytes(scope, frame, true);
    const id = scope + ':media:' + await digest(identity);
    await put('records', { id, scope, type: 'media', iv: encrypted.iv, ciphertext: encrypted.ciphertext, sizeBytes: body.byteLength, updatedAt: Date.now() });
    await pruneMedia(scope);
    return true;
  }

  async function readMedia(account, ownerIdentity, messageId) {
    const scope = await resolveScope(account, ownerIdentity);
    if (!scope) return null;
    const identity = String(messageId || '').trim();
    if (!identity) return null;
    const id = scope + ':media:' + await digest(identity);
    const record = await get('records', id);
    if (!record) return null;
    if (record.scope !== scope || record.type !== 'media') throw new Error('Saved media belongs to a different account scope.');
    const clear = new Uint8Array(await decryptBytes(scope, record));
    if (clear.byteLength < 4) throw new Error('The encrypted media record is incomplete.');
    const headerLength = new DataView(clear.buffer, clear.byteOffset, clear.byteLength).getUint32(0, false);
    if (!headerLength || headerLength > clear.byteLength - 4) throw new Error('The encrypted media record has an invalid header.');
    let metadata;
    try { metadata = JSON.parse(decoder.decode(clear.subarray(4, 4 + headerLength))); }
    catch { throw new Error('The encrypted media details could not be read.'); }
    const bytes = clear.slice(4 + headerLength);
    return { blob: new Blob([bytes], { type: String(metadata.mimeType || 'application/octet-stream') }), mimeType: String(metadata.mimeType || 'application/octet-stream'), fileName: String(metadata.fileName || 'attachment'), sizeBytes: bytes.byteLength, waveform: Array.isArray(metadata.waveform) ? metadata.waveform : [] };
  }

  function packOutbox(item) {
    const metadata = { ...item };
    delete metadata.blob;
    metadata.blobType = String(item.blob?.type || item.mimeType || 'application/octet-stream');
    return Promise.resolve(item.blob instanceof Blob ? item.blob.arrayBuffer() : new ArrayBuffer(0))
      .then(buffer => {
        const header = encoder.encode(JSON.stringify(metadata));
        const bytes = new Uint8Array(buffer);
        const frame = new Uint8Array(4 + header.byteLength + bytes.byteLength);
        new DataView(frame.buffer).setUint32(0, header.byteLength, false);
        frame.set(header, 4);
        frame.set(bytes, 4 + header.byteLength);
        return frame;
      });
  }

  async function unpackOutbox(scope, record) {
    const clear = new Uint8Array(await decryptBytes(scope, record));
    if (clear.byteLength < 4) throw new Error('An encrypted outgoing message is incomplete.');
    const headerLength = new DataView(clear.buffer, clear.byteOffset, clear.byteLength).getUint32(0, false);
    if (headerLength <= 0 || headerLength > clear.byteLength - 4) throw new Error('An encrypted outgoing message has an invalid header.');
    let item;
    try {
      item = JSON.parse(decoder.decode(clear.subarray(4, 4 + headerLength)));
    } catch {
      throw new Error('An encrypted outgoing message could not be read.');
    }
    const attachment = clear.slice(4 + headerLength);
    item.blob = attachment.byteLength
      ? new Blob([attachment], { type: String(item.blobType || item.mimeType || 'application/octet-stream') })
      : null;
    return item;
  }

  async function enqueueOutbox(account, ownerIdentity, item) {
    const scope = await resolveScope(account, ownerIdentity);
    if (!scope) throw new Error('The account identity is not available, so Aharane cannot safely queue this message.');
    if (!item || !/^[a-f0-9-]{16,64}$/i.test(String(item.clientMessageId || ''))) {
      throw new Error('The outgoing message needs a stable client ID.');
    }
    const blobSize = item.blob instanceof Blob ? item.blob.size : 0;
    if (blobSize > MAX_ATTACHMENT_BYTES) throw new Error('Choose an attachment up to 24 MB.');
    const records = (await getAll('records')).filter(row => row.scope === scope && row.type === 'outbox-item');
    const id = scope + ':outbox:' + item.clientMessageId;
    if (records.some(row => row.id === id)) return true;
    if (records.length >= MAX_OUTBOX_ITEMS) throw new Error('Your encrypted outgoing queue is full. Send or remove a queued message before adding another.');
    if (records.reduce((sum, row) => sum + (Number(row.sizeBytes) || 0), 0) + blobSize > MAX_OUTBOX_BYTES) {
      throw new Error('Your encrypted outgoing queue has reached its 80 MB storage limit. Send or remove queued attachments before adding another.');
    }
    const bytes = await packOutbox(item);
    const encrypted = await encryptBytes(scope, bytes, true);
    await put('records', {
      // JID and message contents stay in the AES-GCM payload. The indexed
      // record reveals only the random client ID and a one-way account scope.
      id, scope, type: 'outbox-item', iv: encrypted.iv,
      ciphertext: encrypted.ciphertext, sizeBytes: bytes.byteLength,
      updatedAt: Date.now(),
    });
    await put('meta', { key: 'last-scope:' + account, scope, updatedAt: Date.now() });
    return true;
  }

  async function listOutbox(account, ownerIdentity, jid) {
    const scope = await resolveScope(account, ownerIdentity);
    if (!scope) return [];
    const records = (await getAll('records'))
      .filter(row => row.scope === scope && row.type === 'outbox-item')
      .sort((a, b) => (Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0));
    const items = [];
    for (const record of records) {
      const item = await unpackOutbox(scope, record);
      if (!jid || item.jid === jid) items.push(item);
    }
    return items;
  }

  async function updateOutbox(account, ownerIdentity, jid, clientMessageId, patch) {
    const scope = await resolveScope(account, ownerIdentity);
    if (!scope) return false;
    const id = scope + ':outbox:' + clientMessageId;
    const record = await get('records', id);
    if (!record || record.scope !== scope || record.type !== 'outbox-item') return false;
    const item = await unpackOutbox(scope, record);
    if (item.jid !== jid) return false;
    Object.assign(item, patch || {});
    const bytes = await packOutbox(item);
    const encrypted = await encryptBytes(scope, bytes, false);
    await put('records', {
      ...record,
      iv: encrypted.iv,
      ciphertext: encrypted.ciphertext,
      sizeBytes: bytes.byteLength,
      updatedAt: Date.now(),
    });
    return true;
  }

  async function deleteOutbox(account, ownerIdentity, clientMessageId) {
    const scope = await resolveScope(account, ownerIdentity);
    if (!scope) return false;
    return remove('records', scope + ':outbox:' + clientMessageId);
  }

  async function meta(key) {
    return get('meta', String(key));
  }

  async function setMeta(key, value) {
    return put('meta', { key: String(key), value, updatedAt: Date.now() });
  }

  async function removeCachedMessage(account, ownerIdentity, jid, messageId) {
    const cached = await readRecord(account, ownerIdentity, 'messages', jid);
    if (!cached || !Array.isArray(cached.messages)) return false;
    cached.messages = cached.messages.filter(message => String(message.id || '') !== String(messageId));
    await writeRecord(account, ownerIdentity, 'messages', jid, cached);
    return true;
  }

  globalThis.AharaneChatLocalStore = Object.freeze({
    open: openDatabase,
    resolveScope,
    readRecord,
    writeRecord,
    readMedia,
    writeMedia,
    enqueueOutbox,
    listOutbox,
    updateOutbox,
    deleteOutbox,
    meta,
    setMeta,
    removeCachedMessage,
  });
})();
