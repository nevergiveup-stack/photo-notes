// 本機資料庫（IndexedDB）：items 放文字資料，blobs 放壓縮後的圖片，kv 放設定。
const DB = (() => {
  let opening;
  const late = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('瀏覽器的儲存空間沒有回應')), ms); })]).finally(() => clearTimeout(t)); };
  const open = () => opening ??= late(new Promise((ok, no) => {
    const r = indexedDB.open('photo-notes', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('items', { keyPath: 'id' });
      r.result.createObjectStore('blobs');
      r.result.createObjectStore('kv');
    };
    r.onsuccess = () => { r.result.onclose = () => { opening = null; }; ok(r.result); };
    r.onerror = () => no(r.error);
  }), 6000).catch(e => { opening = null; throw e; });
  // fn 只能同步發出請求；結果在交易真正寫入後才回傳。
  const once = async (stores, mode, fn) => {
    const db = await open();
    return late(new Promise((ok, no) => {
      const t = db.transaction(stores, mode), out = {};
      t.oncomplete = () => ok(out.value);
      t.onabort = () => no(t.error || new Error('寫入中斷'));
      fn(t, out);
    }), 15000);
  };
  // 切換 App 或使用相機後，Safari 可能中斷資料庫連線，所以失敗時重新連線再試一次。
  async function tx(...a) {
    try { return await once(...a); }
    catch (e) {
      if (e?.name === 'QuotaExceededError') throw e;
      const old = opening; opening = null;
      old?.then(d => d.close(), () => {});
      return once(...a);
    }
  }
  // 圖片存成位元組，不直接存 Blob：Safari（WebKit）可能拒絕把 Blob 寫進 IndexedDB。
  const pack = async b => ({ type: b.type, bytes: await new Response(b).arrayBuffer() });
  const unpack = v => v?.bytes ? new Blob([v.bytes], { type: v.type }) : v;
  const get = (store, key) => tx([store], 'readonly', (t, o) => {
    const r = t.objectStore(store).get(key); r.onsuccess = () => o.value = r.result;
  });
  return {
    all: () => tx(['items'], 'readonly', (t, o) => {
      const r = t.objectStore('items').getAll(); r.onsuccess = () => o.value = r.result;
    }),
    item: id => get('items', id),
    blob: id => get('blobs', id).then(unpack),
    kv: key => get('kv', key),
    setKv: (key, v) => tx(['kv'], 'readwrite', t => { t.objectStore('kv').put(v, key); }),
    putBlob: async (id, b) => { const p = await pack(b); return tx(['blobs'], 'readwrite', t => { t.objectStore('blobs').put(p, id); }); },
    add: async (item, blob) => {
      const p = blob && await pack(blob);
      return tx(['items', 'blobs'], 'readwrite', t => {
        t.objectStore('items').put(item);
        if (p) t.objectStore('blobs').put(p, item.id);
      });
    },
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
