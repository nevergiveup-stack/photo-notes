// Google 登入與 Drive 同步。權限只有 drive.file：只碰得到這個工具自己建立的檔案。
// 每張照片是 Drive 裡的一個圖檔，說明寫在檔案的「說明」欄，其他資料寫在 appProperties，
// 所以不需要另外的資料庫，兩台裝置改不同照片也不會互相覆蓋。
const Drive = (() => {
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
  const FOLDER = '照片筆記', FIELDS = 'id,description,mimeType,size,trashed,appProperties';
  const clientId = window.PN_CONFIG?.clientId || '';
  const KEY = 'pn-token';
  let token = null, client = null, waiting = null;
  try { token = JSON.parse(localStorage.getItem(KEY)); } catch {}

  const keep = t => {
    token = t;
    try { t ? localStorage.setItem(KEY, JSON.stringify(t)) : localStorage.removeItem(KEY); } catch {}
  };
  const ready = () => !!token && token.until > Date.now() + 60e3;

  if (clientId) {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => {
      client = google.accounts.oauth2.initTokenClient({
        client_id: clientId, scope: SCOPE,
        callback: r => {
          const w = waiting; waiting = null;
          if (r.error) return w?.no(new Error('Google 登入沒有完成'));
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return w?.no(new Error('需要勾選 Drive 權限才能存檔'));
          keep({ value: r.access_token, until: Date.now() + r.expires_in * 1000 });
          w?.ok();
        },
        error_callback: e => {
          const w = waiting; waiting = null;
          w?.no(new Error(e.type === 'popup_failed_to_open' ? '登入視窗被瀏覽器擋住了，請允許彈出視窗' : 'Google 登入沒有完成'));
        },
      });
    };
    document.head.append(s);
  }

  // 必須直接由點擊觸發，否則瀏覽器會擋掉登入視窗。
  const signIn = hint => new Promise((ok, no) => {
    if (!client) return no(new Error('Google 登入還沒載入，請稍後再試'));
    waiting = { ok, no };
    client.requestAccessToken({ prompt: '', ...(hint && { login_hint: hint }) });
  });

  async function call(url, opt = {}) {
    if (!ready()) throw new Error('需要重新登入');
    // 手機切到背景時連線可能卡住，設上限才不會一直停在「同步中」
    const r = await fetch(url, { ...opt, signal: AbortSignal.timeout?.(opt.body instanceof Blob ? 120e3 : 30e3), headers: { ...opt.headers, Authorization: `Bearer ${token.value}` } });
    if (r.ok) return r;
    if (r.status === 401) keep(null);
    const body = await r.json().catch(() => null);
    const reason = body?.error?.errors?.[0]?.reason || '';
    const e = new Error(r.status === 401 ? '需要重新登入' : reason === 'storageQuotaExceeded' ? 'Google Drive 空間不足' : `Drive 沒有回應（${r.status}）`);
    e.status = r.status;
    throw e;
  }
  const json = (url, opt) => call(url, opt).then(r => r.json());
  const send = (url, method, meta) => json(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta) });

  async function list(q) {
    const out = []; let pageToken = '';
    do {
      const p = new URLSearchParams({ q, pageSize: '1000', fields: `nextPageToken,files(${FIELDS})`, orderBy: 'createdTime', ...(pageToken && { pageToken }) });
      const r = await json(`${API}/files?${p}`);
      out.push(...r.files); pageToken = r.nextPageToken || '';
    } while (pageToken);
    return out;
  }
  const mine = kind => list(`appProperties has { key='pn' and value='${kind}' } and trashed = false`);

  function upload(meta, blob, id) {
    const b = 'pn' + crypto.randomUUID();
    const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${blob.type}\r\n\r\n`, blob, `\r\n--${b}--`]);
    return json(`${UP}/files${id ? '/' + id : ''}?uploadType=multipart&fields=${FIELDS}`, {
      method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body,
    });
  }
  async function folder() {
    const [f] = await mine('folder');
    return f?.id || (await send(`${API}/files?fields=id`, 'POST', {
      name: FOLDER, mimeType: 'application/vnd.google-apps.folder', appProperties: { pn: 'folder' },
    })).id;
  }

  const num = v => Number(v) || 0;
  const fromFile = f => {
    const p = f.appProperties;
    return { topic: p.t || '', sub: p.s || '', note: f.description || '', created: num(p.c), done: num(p.d), updated: num(p.u),
      w: num(p.w) || 3, h: num(p.h) || 4, size: num(f.size), type: f.mimeType, driveId: f.id };
  };
  const toMeta = (it, topicName, subName) => {
    const d = new Date(it.created), z = n => String(n).padStart(2, '0');
    const text = [topicName, subName, it.note.replace(/\s+/g, ' ').slice(0, 40)].filter(Boolean).join(' ').replace(/[\\/:*?"<>|]/g, '');
    return {
      name: `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${text}`.trim() + (it.type === 'image/webp' ? '.webp' : '.jpg'),
      description: it.note,
      appProperties: { pn: 'photo', id: it.id, t: it.topic, s: it.sub || '', c: String(it.created), d: String(it.done), u: String(it.updated), w: String(it.w), h: String(it.h) },
    };
  };

  // 每個主題各自比較修改時間，較新的為準。
  function mergeTopics(a, b) {
    const m = new Map(a.map(t => [t.id, t]));
    for (const t of b) if (t && typeof t.id === 'string' && (!m.has(t.id) || t.updated > m.get(t.id).updated)) m.set(t.id, t);
    return [...m.values()].sort((x, y) => x.pos - y.pos);
  }

  async function syncTopics(folderId) {
    const files = await mine('topics');
    const local = await DB.kv('topics') || [];
    let remote = [];
    for (const f of files) remote = mergeTopics(remote, await json(`${API}/files/${f.id}?alt=media`));
    // 等待下載時使用者可能又改了主題，所以重新讀一次本機版本再合併。
    const merged = mergeTopics(remote, await DB.kv('topics') || local);
    const s = JSON.stringify(merged);
    if (s !== JSON.stringify(local)) await DB.setKv('topics', merged);
    if (s !== JSON.stringify(remote)) {
      const blob = new Blob([s], { type: 'application/json' });
      const meta = { name: '主題設定.json', appProperties: { pn: 'topics' } };
      await upload(files[0] ? meta : { ...meta, parents: [folderId] }, blob, files[0]?.id);
    }
    return merged;
  }

  async function run() {
    const files = await mine('photo');
    const folderId = await folder();
    await DB.setKv('folder', folderId);
    const topics = await syncTopics(folderId);
    const names = topics.length ? topics : DEFAULTS; // 還沒改過主題時用預設名稱
    const name = id => names.find(t => t.id === id && !t.deleted)?.name || '';
    const local = new Map((await DB.all()).map(i => [i.id, i]));
    const seen = new Set();

    // 1. 把 Drive 上較新的內容帶回來
    for (const f of files) {
      const id = f.appProperties?.id;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const r = fromFile(f), l = local.get(id);
      if (!l) { await DB.add({ id, ...r, dirty: false }); continue; }
      const wins = i => !i.deleted && (i.dirty ? r.updated > i.updated : r.updated >= i.updated);
      const differs = i => i.driveId !== r.driveId || (wins(i) && ['topic', 'sub', 'note', 'created', 'done', 'updated'].some(k => (i[k] ?? '') !== r[k]));
      if (differs(l)) await DB.patch(id, i => wins(i) ? { ...i, ...r, dirty: false } : { ...i, driveId: r.driveId });
    }

    // 2. 清單裡不見的檔案：逐一確認真的被刪除，才從這台裝置移除
    const known = [...local.values()].filter(i => i.driveId && !i.deleted);
    const missing = known.filter(i => !seen.has(i.id));
    const gone = []; let lost = 0;
    for (const i of missing) {
      const f = await json(`${API}/files/${i.driveId}?fields=trashed`).catch(e => { if (e.status === 404) { lost++; return { trashed: true }; } throw e; });
      if (f.trashed) gone.push(i.id);
    }
    // 在垃圾桶裡的是使用者自己刪的；全部都查無檔案則可能是授權失效，先不動
    if (lost > 2 && lost === known.length) throw new Error('Drive 裡找不到任何照片，先保留這台裝置的資料');
    for (const id of gone) await DB.remove(id);

    // 3. 把這台裝置的變更送上去
    for (const { id } of await DB.all()) {
      const it = await DB.item(id);
      if (!it || it.sample) continue;
      if (it.deleted) {
        if (Date.now() - it.deleted < 8000) continue; // 還在可復原的時間內
        if (it.driveId) await send(`${API}/files/${it.driveId}`, 'PATCH', { trashed: true }).catch(e => { if (e.status !== 404) throw e; });
        await DB.remove(id);
      } else if (it.dirty) {
        const meta = toMeta(it, name(it.topic), name(it.topic) && name(it.sub));
        let f;
        if (it.driveId) f = await send(`${API}/files/${it.driveId}?fields=id`, 'PATCH', meta);
        else {
          const blob = await DB.blob(id);
          if (!blob) continue;
          f = await upload({ ...meta, parents: [folderId] }, blob);
        }
        await DB.patch(id, i => ({ ...i, driveId: f.id, dirty: i.updated !== it.updated }));
      }
    }
  }

  return {
    enabled: !!clientId, ready, signIn, mergeTopics,
    // 只忘記登入，不撤銷授權；撤銷會讓工具失去對舊檔案的存取權。
    signOut: () => keep(null),
    account: async () => (await json(`${API}/about?fields=user(emailAddress)`)).user.emailAddress,
    sync: () => navigator.locks ? navigator.locks.request('pn-sync', run) : run(),
    download: id => call(`${API}/files/${id}?alt=media`).then(r => r.blob()),
  };
})();
