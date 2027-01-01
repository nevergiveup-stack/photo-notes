'use strict';
const VERSION = 11; // 改版時和 version.txt、sw.js 一起更新
const $ = id => document.getElementById(id);
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13l5 5L20 6"/></svg>';
const COLORS = ['#e8bdb5', '#b9b4d6', '#a6c4b3', '#9cbfd2', '#e6c49f', '#ddd096', '#7fa9a3', '#caa9b7'];
const ALL = '#a9c2b5', NONE = '#c9bfb5';
// 第一版的主題顏色，已經存下來的主題換成對應的新色
const OLD = ['#ff9f87', '#b8a4ff', '#8bd6a4', '#86c5ff', '#ffb3dc', '#ffb454', '#6fd8d3', '#c9d25b'];
const DEFAULTS = [['book', '書單'], ['movie', '電影'], ['food', '餐廳'], ['todo', '待辦'], ['shop', '想買']]
  .map(([id, name], i) => ({ id, name, color: COLORS[i], pos: i, updated: 0 }));
const MAX_EDGE = 1600, TARGET = 220e3, PAGE = 60;

const items = new Map();
let topics = DEFAULTS, limit = PAGE, account = null, folderId = '', syncing = false, syncError = '', syncTimer, lastSync = 0, busy = 0, again = false, edits = 0;
const ui = { topic: 'all', sub: 'all', status: 'open', view: 'gallery', range: 'any', sort: 'new', last: 'book' };
try { Object.assign(ui, JSON.parse(localStorage.getItem('pn-ui'))); } catch {}
const keepUi = () => { try { localStorage.setItem('pn-ui', JSON.stringify(ui)); } catch {} };

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'css') for (const [n, x] of Object.entries(v)) e.style.setProperty(n, x);
    else if (k === 'aria') for (const [n, x] of Object.entries(v)) e.setAttribute('aria-' + n, x);
    else e[k] = v;
  }
  e.append(...kids.filter(k => k != null));
  return e;
}
const newId = () => crypto.randomUUID?.() || [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
// 主題和子清單存在同一份清單裡；有 parent 的是子清單。
const live = () => topics.filter(t => !t.deleted && !t.parent);
const subsOf = id => id ? topics.filter(t => !t.deleted && t.parent === id) : [];
const subOf = it => subsOf(it.topic).find(s => s.id === it.sub);
const topicOf = id => live().find(t => t.id === id) || { id: '', name: '未分類', color: NONE };
const newColor = c => COLORS[OLD.indexOf(c)] || c;
const safeColor = c => /^#[0-9a-f]{6}$/i.test(c) ? newColor(c) : NONE;
const pad = n => String(n).padStart(2, '0');
const ymd = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const midnight = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const dayText = t => {
  const d = new Date(t), now = new Date();
  const base = `${d.getMonth() + 1}月${d.getDate()}日`;
  return ymd(d) === ymd(now) ? '今天' : d.getFullYear() === now.getFullYear() ? base : `${d.getFullYear()}年${base}`;
};
const sizeText = n => n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`;

/* ---------- 提示與確認 ---------- */
let toastTimer;
function toast(text, undo) {
  const [s, b] = $('toast').children;
  s.textContent = text; b.hidden = !undo;
  b.onclick = () => { $('toast').hidden = true; undo(); };
  $('toast').hidden = false;
  // 放到最上層，否則會被開著的視窗蓋住
  if ($('toast').showPopover) { if ($('toast').matches(':popover-open')) $('toast').hidePopover(); $('toast').showPopover(); }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').hidden = true, undo ? 6500 : 4000);
}
// 有給 input 時會多一個輸入框，回傳輸入的文字；取消回傳 false。
const ask = (text, yes, input) => new Promise(ok => {
  const box = $('askInput');
  $('askText').textContent = text; $('askYes').textContent = yes;
  box.hidden = input == null; box.value = ''; box.placeholder = input || '';
  let v = false;
  $('askForm').onsubmit = e => {
    e.preventDefault();
    v = input == null ? true : box.value.trim();
    if (v) $('ask').close(); else box.focus();
  };
  $('askNo').onclick = () => { v = false; $('ask').close(); };
  $('ask').onclose = () => ok(v);
  $('ask').showModal();
  if (input != null) box.focus();
});
// 包住會寫入資料的動作：失敗時一定讓使用者知道，不會默默遺失。
const guard = fn => async (...a) => {
  try { return await fn(...a); }
  catch (e) { console.error(e); toast(e?.name === 'QuotaExceededError' ? '這台裝置的空間不足，沒有存成功' : `沒有成功：${e?.message || '請再試一次'}`); }
};

/* ---------- 圖片 ---------- */
const urls = new Map();
let running = 0; const queue = [];
const slot = async fn => {
  if (running >= 4) await new Promise(r => queue.push(r));
  running++;
  try { return await fn(); } finally { running--; queue.shift()?.(); }
};
async function urlOf(it) {
  if (urls.has(it.id)) return urls.get(it.id);
  let b = await DB.blob(it.id);
  if (!b && it.driveId && Drive.ready()) {
    b = await slot(() => Drive.download(it.driveId));
    await DB.putBlob(it.id, b);
  }
  if (!b) return null;
  if (!urls.has(it.id)) urls.set(it.id, URL.createObjectURL(b));
  return urls.get(it.id);
}
const seer = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return;
  seer.unobserve(e.target);
  const { img, it, wait } = e.target.pn;
  const fail = () => { wait.textContent = Drive.enabled && !Drive.ready() ? '登入後顯示' : '讀不到圖片'; };
  urlOf(it).then(u => { if (u) { img.src = u; img.hidden = false; wait.remove(); } else fail(); }, fail);
}), { rootMargin: '600px' });
function picture(it, tag, props = {}) {
  const img = el('img', { alt: '', hidden: true, decoding: 'async' }), wait = el('span', { className: 'wait' });
  const p = el(tag, { className: 'pic', ...props }, img, wait);
  p.pn = { img, it, wait };
  seer.observe(p);
  return p;
}

async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {}
  const u = URL.createObjectURL(file);
  try { const i = new Image(); i.src = u; await i.decode(); return i; }
  catch { throw new Error('這個檔案不是能讀取的圖片'); }
  finally { setTimeout(() => URL.revokeObjectURL(u), 1e4); }
}
async function shrink(src) {
  const W = src.videoWidth || src.naturalWidth || src.width, H = src.videoHeight || src.naturalHeight || src.height;
  const k = Math.min(1, MAX_EDGE / Math.max(W, H));
  const c = el('canvas', { width: Math.max(1, Math.round(W * k)), height: Math.max(1, Math.round(H * k)) }), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
  const enc = (type, q) => new Promise(ok => c.toBlob(ok, type, q));
  // Safari 不支援輸出 WebP，會改給 PNG；這時改用 JPEG。
  let type = 'image/webp', blob = await enc(type, .74);
  if (blob?.type !== type) blob = await enc(type = 'image/jpeg', .72);
  for (const q of [.6, .48]) if (blob && blob.size > TARGET) blob = await enc(type, q);
  if (!blob) throw new Error('圖片處理失敗');
  return { blob, w: c.width, h: c.height };
}

/* ---------- 篩選與畫面 ---------- */
function matches() {
  const words = $('q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let a = -Infinity, b = Infinity;
  const day = midnight(ymd(Date.now()));
  if (ui.range === 'year') a = new Date(new Date().getFullYear(), 0, 1).getTime();
  else if (ui.range === 'custom') {
    if ($('from').value) a = midnight($('from').value);
    if ($('to').value) { const d = new Date(midnight($('to').value)); b = d.setDate(d.getDate() + 1); }
  } else if (ui.range !== 'any') { const d = new Date(day); a = d.setDate(d.getDate() - Number(ui.range)); }
  return [...items.values()].filter(i => {
    if (i.deleted) return false;
    const t = topicOf(i.topic);
    if (ui.topic !== 'all' && t.id !== ui.topic) return false;
    if (ui.topic !== 'all' && ui.sub !== 'all' && (subOf(i)?.id || 'none') !== ui.sub) return false;
    if (ui.status !== 'all' && !!i.done !== (ui.status === 'done')) return false;
    if (i.created < a || i.created >= b) return false;
    const text = `${i.note} ${t.name} ${subOf(i)?.name || ''} ${ymd(i.created)} ${dayText(i.created)}`.toLowerCase();
    return words.every(w => text.includes(w));
  }).sort((x, y) => (ui.sort === 'new' ? -1 : 1) * (x.created - y.created));
}
const tick = it => el('button', {
  className: 'tick', aria: { pressed: !!it.done, label: it.done ? '改回未完成' : '標記完成' }, onclick: () => setDone(it.id, !it.done),
}, el('span', { innerHTML: CHECK }));
const place = it => [topicOf(it.topic).name, subOf(it)?.name].filter(Boolean).join('・');
const meta = it => { const t = topicOf(it.topic); return el('div', { className: 'meta', css: { '--c': safeColor(t.color) } }, el('i'), el('span', { textContent: `${place(it)}　${dayText(it.created)}` })); };
const label = it => `${it.note || '沒有說明'}，${place(it)}，${dayText(it.created)}`;
const columns = () => Math.max(2, Math.min(6, Math.floor(($('results').clientWidth || innerWidth) / 230)));

function gallery(list) {
  const cols = Array.from({ length: columns() }, () => ({ h: 0, e: el('div', { className: 'col' }) }));
  for (const it of list) {
    const c = cols.reduce((m, x) => x.h < m.h - .01 ? x : m);
    const ratio = Math.min(1.7, Math.max(.6, it.h / it.w)); // 太長的截圖只露出上半部
    c.h += ratio + .5;
    const pic = picture(it, 'button', { onclick: () => openDetail(it.id), aria: { label: label(it) } });
    pic.style.aspectRatio = 1 / ratio;
    pic.firstChild.style.objectPosition = 'top';
    c.e.append(el('article', { className: 'card' + (it.done ? ' isdone' : '') }, pic, tick(it), it.note ? el('p', { textContent: it.note }) : null, meta(it)));
  }
  return el('div', { className: 'gallery' }, ...cols.map(c => c.e));
}
function listing(list) {
  const root = el('div', { className: 'list' }); let last;
  for (const it of list) {
    if (ymd(it.created) !== last) {
      last = ymd(it.created);
      root.append(el('h2', { textContent: `${dayText(it.created)}　週${'日一二三四五六'[new Date(it.created).getDay()]}` }));
    }
    root.append(el('article', { className: 'item' + (it.done ? ' isdone' : '') }, tick(it),
      el('button', { className: 'open', onclick: () => openDetail(it.id), aria: { label: label(it) } }, picture(it, 'span'),
        el('div', {}, el('p', { textContent: it.note || '沒有說明' }), meta(it)))));
  }
  return root;
}
function empty(total) {
  const box = el('div', { className: 'empty' });
  if (total) box.append(el('h2', { textContent: ui.status === 'open' && !$('q').value && ui.range === 'any' ? '這裡沒有未完成的照片' : '沒有符合的照片' }),
    el('button', { className: 'btn', textContent: '清除篩選', onclick: () => { $('q').value = ''; Object.assign(ui, { topic: 'all', sub: 'all', status: 'all', range: 'any' }); render(); } }));
  else {
    const way = [['拍照', '用這裡的相機拍，照片不會進手機相簿。'], ['貼上', 'iPhone 截圖後選「拷貝並刪除」，再按下方的貼上。電腦直接按 Ctrl+V 或 ⌘V。'], ['選照片', '從相簿或電腦挑選，也可以把圖片拖進來。']];
    box.append(el('h2', { textContent: '拍下第一張想記住的東西' }), el('dl', {}, ...way.flatMap(([a, b]) => [el('dt', { textContent: a }), el('dd', { textContent: b })])),
      el('button', { className: 'btn', textContent: '先放幾張範例看看', onclick: guard(addSamples) }));
  }
  return box;
}

function render() {
  keepUi();
  const all = [...items.values()].filter(i => !i.deleted);
  const orphans = all.some(i => !topicOf(i.topic).id);
  const tabs = [{ id: 'all', name: '全部', color: ALL }, ...live(), ...(orphans ? [topicOf('')] : [])];
  if (!tabs.some(t => t.id === ui.topic)) ui.topic = 'all';
  const cur = tabs.find(t => t.id === ui.topic);
  document.documentElement.style.setProperty('--topic', safeColor(cur.color));
  const inTab = all.filter(i => ui.topic === 'all' || topicOf(i.topic).id === ui.topic);
  const subs = ui.topic === 'all' ? [] : subsOf(ui.topic);
  const choices = !subs.length ? [] : [{ id: 'all', name: '全部' }, ...subs, ...(inTab.some(i => !subOf(i)) ? [{ id: 'none', name: '未分' }] : [])];
  if (!choices.some(s => s.id === ui.sub)) ui.sub = 'all';
  drawSubs(choices);
  $('heading').textContent = cur.name;
  const inTopic = inTab.filter(i => ui.sub === 'all' || (subOf(i)?.id || 'none') === ui.sub), open = inTopic.filter(i => !i.done).length;
  $('count').textContent = (ui.sub === 'all' ? '' : `${choices.find(s => s.id === ui.sub).name}：`) + (inTopic.length ? `${open} 張未完成，共 ${inTopic.length} 張` : '還沒有照片');

  const x = $('tabs').scrollLeft;
  $('tabs').replaceChildren(...tabs.map(t => el('button', { textContent: t.name, css: { '--c': safeColor(t.color) }, aria: { current: t.id === ui.topic }, onclick: e => {
    ui.topic = t.id; ui.sub = 'all'; limit = PAGE; render();
    $('tabs').querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } })));
  $('tabs').append(el('button', { className: 'plus', textContent: '新增主題', onclick: guard(async () => {
    const t = await newTopic(); if (!t) return;
    ui.topic = t; ui.sub = 'all'; limit = PAGE; render();
    $('tabs').querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }) }));
  $('tabs').scrollLeft = x;
  for (const g of ['status', 'view']) for (const b of $(g).children) b.setAttribute('aria-pressed', b.dataset.v === ui[g]);
  $('range').value = ui.range; $('sort').value = ui.sort; $('custom').hidden = ui.range !== 'custom';

  const found = matches(), shown = found.slice(0, limit);
  seer.disconnect();
  $('results').replaceChildren(!found.length ? empty(all.length) : ui.view === 'list' ? listing(shown) : gallery(shown));
  $('results').dataset.cols = columns();
  $('more').hidden = found.length <= limit;
  $('tools').hidden = !all.length;
  notice(all);
  syncButton();
}
function drawSubs(choices) {
  const topic = live().find(t => t.id === ui.topic);
  $('subs').hidden = !topic;
  if (!topic) return;
  const x = $('subs').scrollLeft;
  $('subs').replaceChildren(...choices.map(s => el('button', { textContent: s.name, aria: { current: s.id === ui.sub }, onclick: () => { ui.sub = s.id; limit = PAGE; render(); } })),
    el('button', { className: 'plus', textContent: '新增子清單', onclick: guard(async () => { const id = await newSub(topic.id); if (id) { ui.sub = id; render(); } }) }));
  $('subs').scrollLeft = x;
}
let noticeText = '';
function notice(all) {
  const n = $('notice'), kids = [];
  if (noticeText) kids.push(noticeText);
  if (all.some(i => i.sample)) kids.push('目前有範例照片。', el('button', { textContent: '清除範例', onclick: guard(clearSamples) }));
  n.replaceChildren(...kids); n.hidden = !kids.length;
}

/* ---------- 資料操作 ---------- */
async function change(id, props) {
  edits++;
  const it = await DB.patch(id, i => ({ ...i, ...props, updated: Math.max(Date.now(), i.updated + 1), dirty: true }));
  edits++;
  if (it) { items.set(id, it); tell(); scheduleSync(); render(); }
  return it;
}
const setDone = guard(async (id, on) => {
  await change(id, { done: on ? Date.now() : 0 });
  toast(on ? '已完成' : '改回未完成', () => setDone(id, !on));
});
const remove = guard(async id => {
  await change(id, { deleted: Date.now() });
  toast('已刪除', guard(async () => {
    if (!await change(id, { deleted: 0 })) toast('已經無法復原');
  }));
  setTimeout(guard(purge), 9000);
});
// 沒有存到 Drive 的照片，過了復原時間就真正清掉；有存到 Drive 的由同步處理。
async function purge() {
  for (const i of await DB.all()) if (i.deleted && !i.driveId && Date.now() - i.deleted > 8000) {
    await DB.remove(i.id); items.delete(i.id);
    if (urls.has(i.id)) { URL.revokeObjectURL(urls.get(i.id)); urls.delete(i.id); }
  }
}
async function addItem(shot, topic, note, extra) {
  const now = Date.now();
  const it = { id: newId(), topic, note, created: now, done: 0, updated: now, w: shot.w, h: shot.h, size: shot.blob.size, type: shot.blob.type, driveId: '', dirty: true, ...extra };
  edits++;
  await DB.add(it, shot.blob);
  edits++;
  items.set(it.id, it);
  return it;
}
async function addSamples() {
  for (const s of SAMPLES) {
    const c = el('canvas', { width: s.w, height: s.h }); s.draw(c.getContext('2d'));
    const at = Date.now() - s.days * 864e5;
    await addItem(await shrink(c), s.topic, s.note, { created: at, done: s.done ? at : 0, sample: true, dirty: false });
  }
  tell(); render();
}
async function clearSamples() {
  for (const i of [...items.values()]) if (i.sample) { await DB.remove(i.id); items.delete(i.id); }
  tell(); render();
}
async function saveTopic(t) {
  edits++;
  topics = Drive.mergeTopics(await DB.kv('topics') || topics, [{ ...t, updated: Date.now() }]);
  await DB.setKv('topics', topics); edits++; tell(); scheduleSync(); render();
}
// 新增主題並回傳 id；同名的直接沿用，取消則回傳空字串。
async function newTopic(name) {
  name ||= await ask('新增主題', '新增', '例如：展覽');
  if (!name) return '';
  const same = live().find(t => t.name === name);
  if (same) return same.id;
  const used = live().map(t => newColor(t.color)), id = newId().slice(0, 8);
  await saveTopic({ id, name, color: COLORS.find(c => !used.includes(c)) || COLORS[topics.length % COLORS.length], pos: Date.now() });
  return id;
}
// 回傳子清單的 id；同名的直接沿用，取消則回傳空字串。
async function newSub(parent) {
  const name = await ask(`在「${topicOf(parent).name}」底下新增子清單`, '新增', '例如：台南');
  if (!name) return '';
  const same = subsOf(parent).find(s => s.name === name);
  if (same) return same.id;
  const id = newId().slice(0, 8);
  await saveTopic({ id, name, parent, color: NONE, pos: Date.now() });
  return id;
}
async function load() {
  const at = edits;
  const [list, saved, who, dir] = await Promise.all([DB.all(), DB.kv('topics'), DB.kv('account'), DB.kv('folder')]);
  if (at !== edits) return load(); // 讀取途中使用者又改了東西，重讀才不會蓋掉
  items.clear(); for (const i of list) items.set(i.id, i);
  topics = saved || DEFAULTS; account = who || null; folderId = dir || '';
}
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('photo-notes') : null;
const tell = () => channel?.postMessage(1);
if (channel) channel.onmessage = guard(async () => { await load(); render(); });

/* ---------- 新增 ---------- */
function chips(box, current, pick) {
  const list = live(), id = list.some(t => t.id === current) ? current : '';
  const redo = t => { chips(box, t, pick); pick(t); };
  box.replaceChildren(...[...list, topicOf('')].map(t => el('button', { type: 'button', role: 'radio', textContent: t.name, css: { '--c': safeColor(t.color) }, aria: { checked: t.id === id }, onclick: () => redo(t.id) })),
    el('button', { type: 'button', className: 'plus', textContent: '新增主題', onclick: guard(async () => { const t = await newTopic(); if (t) redo(t); }) }));
}
// 主題加上底下的子清單。換主題時，子清單會重設為不指定。
function placePicker(topicBox, subBox, topic, sub, pick) {
  let now = topic;
  chips(topicBox, topic, t => { if (t === now) return; now = t; drawSub(t, ''); pick(t, ''); });
  const drawSub = (t, cur) => {
    const list = subsOf(t), id = list.some(s => s.id === cur) ? cur : '';
    subBox.hidden = !topicOf(t).id; subBox.style.setProperty('--c', safeColor(topicOf(t).color));
    subBox.replaceChildren(...(list.length ? [{ id: '', name: '不指定' }, ...list] : []).map(s => el('button', { type: 'button', role: 'radio', textContent: s.name, aria: { checked: s.id === id }, onclick: () => { drawSub(t, s.id); pick(t, s.id); } })),
      el('button', { type: 'button', className: 'plus', textContent: '新增子清單', onclick: guard(async () => { const n = await newSub(t); if (n) { drawSub(t, n); pick(t, n); } }) }));
  };
  drawSub(topic, sub);
}
const pending = []; let shot = null, shotUrl = '', chosen = '', chosenSub = '';
const enqueue = guard(async (files, note = '') => {
  const pics = [...files].filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|gif|avif)$/i.test(f.name || ''));
  if (!pics.length) return toast('沒有找到圖片');
  pending.push(...pics.map(f => ({ f, note })));
  if (!$('compose').open) await next();
});
async function next() {
  while (pending.length) {
    const { f, note } = pending.shift();
    try { shot = f.blob ? f : await shrink(await decode(f)); } catch (e) { toast(e.message); continue; }
    URL.revokeObjectURL(shotUrl);
    $('composeImg').src = shotUrl = URL.createObjectURL(shot.blob);
    $('composeTitle').textContent = pending.length ? `新增照片，還有 ${pending.length} 張` : '新增照片';
    $('composeSize').textContent = f.size ? `${sizeText(f.size)}，壓縮後 ${sizeText(shot.blob.size)}` : `壓縮後 ${sizeText(shot.blob.size)}`;
    $('composeNote').value = note; $('composeError').hidden = true;
    chosen = live().some(t => t.id === ui.topic) ? ui.topic : live().some(t => t.id === ui.last) ? ui.last : '';
    chosenSub = chosen === ui.topic && subsOf(chosen).some(s => s.id === ui.sub) ? ui.sub : '';
    placePicker($('composeTopics'), $('composeSubs'), chosen, chosenSub, (t, s) => { chosen = t; chosenSub = s; });
    if (!$('compose').open) $('compose').showModal();
    $('compose').scrollTop = 0;
    return;
  }
  shot = null; $('compose').close();
}
$('composeSave').onclick = async () => {
  if (!shot) return;
  const b = $('composeSave'), err = $('composeError');
  b.disabled = true; b.textContent = '存檔中…'; err.hidden = true;
  try {
    await addItem(shot, chosen, $('composeNote').value.trim(), { sub: chosenSub });
    shot = null;
  } catch (e) {
    console.error(e);
    err.textContent = `沒有存成功，照片還在這裡，可以再按一次。原因：${e?.name === 'QuotaExceededError' ? '這台裝置的空間不足' : `${e?.name || ''} ${e?.message || e}`}`;
    err.hidden = false; err.scrollIntoView({ block: 'nearest' });
    return;
  } finally { b.disabled = false; b.textContent = '存起來'; }
  ui.last = chosen;
  if (ui.status === 'done') ui.status = 'open';
  await guard(next)();
  tell(); render(); toast('存好了'); scheduleSync();
  try { navigator.storage?.persist?.()?.catch(() => {}); } catch {}
};
$('composeSkip').onclick = guard(next);
$('compose').addEventListener('cancel', e => { e.preventDefault(); if (!$('composeNote').value.trim() && !pending.length) guard(next)(); });
$('compose').querySelector('form').onsubmit = e => e.preventDefault();

/* 相機 */
let stream = null, facing = 'environment', camRun = 0;
const stopCam = () => { camRun++; stream?.getTracks().forEach(t => t.stop()); stream = null; $('video').srcObject = null; };
async function startCam() {
  stopCam();
  const mine = camRun;
  $('shutter').disabled = true; $('camMsg').textContent = '正在開啟相機…';
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('none');
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
    if (mine !== camRun || !$('camera').open) return s.getTracks().forEach(t => t.stop());
    stream = s; $('video').srcObject = s; await $('video').play();
    $('camMsg').textContent = ''; $('shutter').disabled = false;
  } catch (e) {
    if (mine !== camRun) return;
    $('camMsg').textContent = e.name === 'NotAllowedError' ? '沒有相機權限。請允許使用相機，或關閉後改用「選照片」。' : '這裡無法開啟相機，請關閉後改用「選照片」。';
  }
}
$('addCamera').onclick = () => { $('camera').showModal(); startCam(); };
$('camClose').onclick = () => $('camera').close();
$('camera').onclose = stopCam;
$('camFlip').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; startCam(); };
$('shutter').onclick = guard(async () => {
  $('shutter').disabled = true;
  const s = await shrink($('video'));
  $('camera').close();
  pending.push({ f: s, note: '' }); await next();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCam();
  else { if ($('camera').open) startCam(); wake(true); }
});

/* 貼上、選檔、拖放 */
const pasteEnd = files => { if ($('paste').open) $('paste').close(); enqueue(files); };
document.addEventListener('paste', e => {
  const d = e.clipboardData, files = [...(d?.files || [])];
  if (!files.length) for (const i of d?.items || []) if (i.kind === 'file') files.push(i.getAsFile());
  const pics = files.filter(f => f?.type.startsWith('image/'));
  if (pics.length) { e.preventDefault(); if (!$('detail').open && !$('settings').open) pasteEnd(pics); }
  // 拿不到檔案時，讓瀏覽器先把內容貼進框裡，再從框裡找圖片
  else if ($('paste').open) setTimeout(fromBox, 100);
});
const fromBox = guard(async () => {
  const src = $('pasteBox').querySelector('img')?.src || '';
  const pic = /^(blob|data):/.test(src) ? await (await fetch(src)).blob() : null;
  $('pasteBox').replaceChildren();
  if (pic) pasteEnd([pic]); else toast('剪貼簿裡沒有圖片');
});
$('pasteClose').onclick = () => $('paste').close();
// 電腦上直接按快捷鍵最快。Mac 的 Safari 讀剪貼簿時一定會多跳一個「貼上」小標籤，網頁關不掉，所以改成請使用者按 ⌘V。
const desktop = matchMedia('(hover: hover) and (pointer: fine)').matches && !navigator.maxTouchPoints;
const mac = /Mac/.test(navigator.platform), keys = mac ? '⌘V' : 'Ctrl+V';
const safari = /^((?!chrome|chromium|android|edg|firefox).)*safari/i.test(navigator.userAgent);
if (desktop) { $('addPaste').append(el('kbd', { textContent: keys })); $('pasteHint').textContent = `按 ${keys} 就會加入。下次不用先按「貼上」，在這個頁面直接按 ${keys} 也可以。`; }
const askPaste = () => { $('paste').showModal(); $('pasteBox').focus(); };
$('addPaste').onclick = async () => {
  if (desktop && safari) return askPaste();
  busy++;
  try {
    const out = [];
    for (const c of await navigator.clipboard.read()) { const t = c.types.find(t => t.startsWith('image/')); if (t) out.push(await c.getType(t)); }
    if (out.length) return enqueue(out);
    toast('剪貼簿裡沒有圖片');
  } catch { askPaste(); }
  finally { busy--; }
};
// 選照片的畫面開著時，網頁不可以自動重新整理，否則選好的照片會不見
let picking = false;
$('addFile').onclick = () => { picking = true; $('file').click(); };
$('file').oncancel = () => { picking = false; };
$('file').onchange = () => { picking = false; const f = [...$('file').files]; $('file').value = ''; if (f.length) enqueue(f); };
const hasFiles = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); $('drop').hidden = false; } });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').hidden = true; });
addEventListener('drop', e => { if (hasFiles(e)) { e.preventDefault(); $('drop').hidden = true; enqueue(e.dataTransfer.files); } });

/* ---------- 單張照片 ---------- */
let shownId = '', noteTimer, noteBase = '';
function openDetail(id) {
  const it = items.get(id); if (!it) return;
  shownId = id;
  $('detailImg').removeAttribute('src'); $('detailImg').alt = it.note || '照片';
  urlOf(it).then(u => { if (u && shownId === id) $('detailImg').src = u; }).catch(() => toast('讀不到圖片，請確認網路與登入狀態'));
  $('detailNote').value = noteBase = it.note; $('detailDate').value = ymd(it.created);
  $('detailDone').textContent = it.done ? '改回未完成' : '標記完成';
  $('detailSize').textContent = sizeText(it.size);
  $('detailDrive').hidden = !it.driveId; $('detailDrive').href = `https://drive.google.com/file/d/${encodeURIComponent(it.driveId)}/view`;
  placePicker($('detailTopics'), $('detailSubs'), it.topic, it.sub, guard((t, s) => change(id, { topic: t, sub: s })));
  $('detail').showModal(); $('detail').scrollTop = 0; $('detailClose').focus();
}
const saveNote = guard(async () => {
  clearTimeout(noteTimer);
  const v = $('detailNote').value.trim(), it = items.get(shownId);
  // 和打開時比較：自己沒改過，就不要蓋掉別台裝置剛同步過來的說明
  if (it && !it.deleted && v !== noteBase.trim()) { noteBase = v; await change(shownId, { note: v }); }
});
$('detailNote').oninput = () => { clearTimeout(noteTimer); noteTimer = setTimeout(saveNote, 600); };
$('detail').addEventListener('close', saveNote);
$('detailClose').onclick = () => $('detail').close();
$('detailDone').onclick = () => { const it = items.get(shownId); $('detail').close(); if (it) setDone(shownId, !it.done); };
$('detailDelete').onclick = async () => { await saveNote(); $('detail').close(); remove(shownId); };
$('detailDate').onchange = guard(async () => {
  const it = items.get(shownId), v = $('detailDate').value; if (!it || !v) return;
  await change(shownId, { created: midnight(v) + (it.created - midnight(ymd(it.created))) });
});

/* ---------- 管理 ---------- */
function drawSettings() {
  $('topicRows').replaceChildren(...live().flatMap(t => [el('div', { className: 'topicRow' },
    el('button', { type: 'button', className: 'swatch', css: { '--c': safeColor(t.color) }, aria: { label: `更換「${t.name}」的顏色` }, onclick: guard(async () => {
      await saveTopic({ ...t, color: COLORS[(COLORS.indexOf(newColor(t.color)) + 1) % COLORS.length] }); drawSettings(); }) }),
    el('input', { value: t.name, maxLength: 12, aria: { label: '主題名稱' }, onchange: guard(async e => {
      const name = e.target.value.trim(); if (name) await saveTopic({ ...t, name }); drawSettings(); }) }),
    el('button', { type: 'button', className: 'pill danger', textContent: '刪除', aria: { label: `刪除「${t.name}」` }, onclick: guard(async () => {
      const n = [...items.values()].filter(i => i.topic === t.id && !i.deleted).length;
      if (n && !await ask(`刪除「${t.name}」？裡面的 ${n} 張照片會移到未分類。`, '刪除主題')) return;
      await saveTopic({ ...t, deleted: true }); drawSettings(); }) })),
    ...subsOf(t.id).map(s => el('div', { className: 'topicRow sub' },
      el('input', { value: s.name, maxLength: 12, aria: { label: `「${t.name}」的子清單名稱` }, onchange: guard(async e => {
        const name = e.target.value.trim(); if (name) await saveTopic({ ...s, name }); drawSettings(); }) }),
      el('button', { type: 'button', className: 'pill danger', textContent: '刪除', aria: { label: `刪除子清單「${s.name}」` }, onclick: guard(async () => {
        const n = [...items.values()].filter(i => i.topic === t.id && i.sub === s.id && !i.deleted).length;
        if (n && !await ask(`刪除子清單「${s.name}」？裡面的 ${n} 張照片會留在「${t.name}」。`, '刪除子清單')) return;
        await saveTopic({ ...s, deleted: true }); drawSettings(); }) }))),
    el('button', { type: 'button', className: 'plus subAdd', textContent: '新增子清單', aria: { label: `在「${t.name}」底下新增子清單` }, onclick: guard(async () => { if (await newSub(t.id)) drawSettings(); }) })]));
  const real = [...items.values()].filter(i => !i.deleted && !i.sample), total = real.reduce((s, i) => s + i.size, 0);
  const used = real.length ? `共 ${real.length} 張，占 ${sizeText(total)}。` : '';
  const waitingUp = real.filter(i => i.dirty).length;
  $('store').textContent = !Drive.enabled ? `試用中，照片只存在這個瀏覽器，清除瀏覽資料就會消失。${used}`
    : account ? `存在 ${account} 的 Google Drive「照片筆記」資料夾。${used}${waitingUp ? `還有 ${waitingUp} 張等待上傳。` : ''}`
    : `還沒登入，照片暫時只存在這個瀏覽器。${used}`;
  $('version').textContent = `版本 ${VERSION}`;
  $('storeActions').replaceChildren(...(!Drive.enabled ? [] : [
    folderId ? el('a', { className: 'pill', textContent: '開啟 Drive 資料夾', target: '_blank', rel: 'noopener', href: `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}` }) : null,
    el('button', { className: 'btn', textContent: account ? '立即同步' : '登入 Google', onclick: connect }),
    account ? el('button', { className: 'btn', textContent: '登出', onclick: guard(signOut) }) : null].filter(Boolean)));
}
const openSettings = () => { drawSettings(); $('settings').showModal(); };
$('manage').onclick = openSettings;
$('setClose').onclick = () => $('settings').close();
$('topicForm').onsubmit = guard(async e => {
  e.preventDefault();
  const name = $('topicNew').value.trim(); if (!name) return;
  if (live().some(t => t.name === name)) return toast('已經有這個主題');
  await newTopic(name);
  $('topicNew').value = ''; drawSettings();
});

/* ---------- 同步 ---------- */
const clock = t => { const d = new Date(t); return `${d.getHours()}:${pad(d.getMinutes())}`; };
function syncButton() {
  const b = $('sync'); b.hidden = !Drive.enabled;
  const left = [...items.values()].some(i => !i.sample && (i.dirty || i.deleted));
  b.textContent = syncing ? '同步中' : !account ? '登入 Google' : !Drive.ready() ? '重新登入' : syncError ? '再試同步' : left ? '等待同步' : lastSync ? `已同步 ${clock(lastSync)}` : '同步';
  const bad = !syncing && !!account && (!Drive.ready() || !!syncError), n = [...items.values()].filter(i => !i.sample && !i.deleted && i.dirty).length, [t, go] = $('stale').children;
  b.classList.toggle('alert', bad);
  $('stale').hidden = !Drive.enabled || !bad;
  t.textContent = (n ? `有 ${n} 張照片的修改還沒存到 Drive，其他裝置看不到。` : '這裡可能不是最新的內容。') + (Drive.ready() ? '' : 'Google 登入大約一小時會過期。');
  go.textContent = Drive.ready() ? '再試一次' : '重新登入就會同步';
}
async function claimAccount() {
  const who = await Drive.account(), before = await DB.kv('account');
  if (before && before !== who) {
    if ((await DB.all()).some(i => i.dirty && !i.sample && !i.deleted)) { Drive.signOut(); throw new Error(`這台裝置還有 ${before} 沒上傳的照片，請先用原本的帳號登入同步`); }
    if (!await ask(`這台裝置原本用 ${before}。改用 ${who} 會清掉這台裝置上的暫存，Drive 裡的照片不受影響。`, '切換帳號')) { Drive.signOut(); return false; }
    await DB.clear(); urls.clear();
  }
  await DB.setKv('account', who); account = who;
  return true;
}
const connect = async () => {
  busy++;
  try {
    if (!Drive.ready()) { await Drive.signIn(account); if (!await claimAccount()) return; await load(); }
    if ($('settings').open) $('settings').close();
    await sync();
  } catch (e) { toast(e.message); } finally { busy--; render(); }
};
async function sync() {
  if (syncing) { again = true; return; } // 同步中又有修改，結束後再同步一次
  if (!Drive.enabled || !Drive.ready() || !account || !navigator.onLine) return;
  syncing = true; const quiet = setTimeout(syncButton, 600), before = snapshot();
  try { await Drive.sync(); syncError = ''; lastSync = Date.now(); }
  catch (e) { console.error(e); if (syncError !== e.message) toast(e.message); syncError = e.message; }
  clearTimeout(quiet); syncing = false;
  await load();
  // 沒有變化就不重畫，避免每分鐘閃一下或打斷捲動
  if (snapshot() !== before) { tell(); render(); } else syncButton();
  if (again) { again = false; scheduleSync(); }
}
const snapshot = () => JSON.stringify([[...items.values()], topics, account, folderId]);
function scheduleSync(ms = 1500) {
  clearTimeout(syncTimer);
  const del = [...items.values()].some(i => i.deleted);
  if (Drive.enabled) syncTimer = setTimeout(sync, del ? Math.max(ms, 9000) : ms);
}
async function signOut() {
  const n = [...items.values()].filter(i => i.dirty && !i.sample && !i.deleted).length;
  if (!await ask(n ? `還有 ${n} 張沒上傳，登出會一起刪掉。確定登出？` : '登出並清掉這台裝置上的暫存？Drive 裡的照片不受影響。', '登出')) return;
  Drive.signOut(); await DB.clear(); urls.clear(); await load(); $('settings').close(); render();
}
$('sync').onclick = $('stale').lastElementChild.onclick = connect;
addEventListener('online', () => scheduleSync(300));
// 回到這個畫面時立刻、開著時每分鐘，去 Drive 拿別台裝置的修改，也檢查網頁有沒有新版
const POLL = window.PN_POLL || 60e3;
function wake(force) {
  if (document.hidden) return;
  syncButton(); checkVersion();
  if (Date.now() - lastSync > (force ? 5e3 : POLL - 1e3)) scheduleSync(100);
}
for (const e of ['focus', 'pageshow']) addEventListener(e, () => wake(true));
setInterval(wake, POLL);
// 正在輸入、選照片、登入、有照片還沒存時，都不重新整理
const occupied = () => busy || picking || syncing || shot || pending.length || !$('toast').hidden || $('q').value
  || document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
async function checkVersion() {
  if (occupied()) return;
  try {
    const r = await fetch('version.txt', { cache: 'no-store' }), v = r.ok && Number(await r.text());
    // 同一版只試一次，避免一直重開
    if (!v || v <= VERSION || occupied() || sessionStorage.getItem('pn-tried') === String(v)) return;
    sessionStorage.setItem('pn-tried', v); location.reload();
  } catch {}
}

/* ---------- 操作列 ---------- */
for (const g of ['status', 'view']) $(g).onclick = e => { const v = e.target.dataset.v; if (v) { ui[g] = v; limit = PAGE; render(); } };
for (const g of ['range', 'sort']) $(g).onchange = () => { ui[g] = $(g).value; limit = PAGE; render(); };
for (const g of ['from', 'to']) $(g).onchange = render;
$('q').oninput = () => { limit = PAGE; render(); };
$('more').onclick = () => { limit += PAGE; render(); };
new ResizeObserver(() => { if (ui.view === 'gallery' && String(columns()) !== $('results').dataset.cols) render(); }).observe($('results'));

/* ---------- 啟動 ---------- */
(async () => {
  try { await load(); }
  catch { noticeText = '這個瀏覽器不允許儲存資料（可能是無痕模式），照片會存不起來。'; }
  render();
  await purge().catch(() => {});
  scheduleSync(300);
  if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') navigator.serviceWorker?.register('sw.js').catch(() => {});
  // Android：從其他 App 分享過來的圖片，由 sw.js 暫存後在這裡取出
  if (new URLSearchParams(location.search).has('shared')) {
    history.replaceState(null, '', location.pathname);
    const c = await caches.open('pn-share'), files = []; let note = '';
    for (const k of await c.keys()) {
      const r = await c.match(k);
      if (k.url.endsWith('/note')) note = await r.text(); else files.push(await r.blob());
      await c.delete(k);
    }
    if (files.length) enqueue(files, note); else toast('分享的內容裡沒有圖片');
  }
})();
