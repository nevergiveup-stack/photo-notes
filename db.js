// 本機資料庫（IndexedDB）：items 放文字資料，blobs 放壓縮後的圖片，kv 放設定。
const DB = (() => {
  let opening;
  const open = () => opening ??= new Promise((ok, no) => {
    const r = indexedDB.open('photo-notes', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('items', { keyPath: 'id' });
      r.result.createObjectStore('blobs');
      r.result.createObjectStore('kv');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  // fn 只能同步發出請求；結果在交易真正寫入後才回傳。
  async function tx(stores, mode, fn) {
    const db = await open();
    return new Promise((ok, no) => {
      const t = db.transaction(stores, mode);
      const out = {};
      t.oncomplete = () => ok(out.value);
      t.onabort = t.onerror = () => no(t.error);
      fn(t, out);
    });
  }
  const get = (store, key) => tx([store], 'readonly', (t, o) => {
    const r = t.objectStore(store).get(key); r.onsuccess = () => o.value = r.result;
  });
  return {
    all: () => tx(['items'], 'readonly', (t, o) => {
      const r = t.objectStore('items').getAll(); r.onsuccess = () => o.value = r.result;
    }),
    item: id => get('items', id),
    blob: id => get('blobs', id),
    kv: key => get('kv', key),
    setKv: (key, v) => tx(['kv'], 'readwrite', t => { t.objectStore('kv').put(v, key); }),
    putBlob: (id, b) => tx(['blobs'], 'readwrite', t => { t.objectStore('blobs').put(b, id); }),
    add: (item, blob) => tx(['items', 'blobs'], 'readwrite', t => {
      t.objectStore('items').put(item);
      if (blob) t.objectStore('blobs').put(blob, item.id);
    }),
    // 讀取、修改、寫回在同一個交易裡，避免編輯和同步互相蓋掉。
    patch: (id, fn) => tx(['items'], 'readwrite', (t, o) => {
      const s = t.objectStore('items'), r = s.get(id);
      r.onsuccess = () => {
        if (!r.result) return;
        o.value = fn(r.result) ?? r.result;
        s.put(o.value);
      };
    }),
    remove: id => tx(['items', 'blobs'], 'readwrite', t => {
      t.objectStore('items').delete(id); t.objectStore('blobs').delete(id);
    }),
    clear: () => tx(['items', 'blobs', 'kv'], 'readwrite', t => {
      for (const s of ['items', 'blobs', 'kv']) t.objectStore(s).clear();
    }),
  };
})();
