// 範例圖片：用 canvas 畫出來，讓第一次使用的人看得到畫廊的樣子。不會同步到 Drive。
const SAMPLES = (() => {
  const F = '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif';
  const T = (c, s, x, y, size, color, w = 800, align = 'left') => { c.font = `${w} ${size}px ${F}`; c.fillStyle = color; c.textAlign = align; c.fillText(s, x, y); };
  const R = (c, color, x, y, w, h) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
  const O = (c, color, x, y, r) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
  const P = (c, color, ...p) => { c.fillStyle = color; c.beginPath(); p.forEach(q => c.lineTo(...q)); c.fill(); };
  return [
    { topic: 'book', note: '書店平台上看到的，想先找圖書館有沒有', days: 0, w: 600, h: 840, draw: c => {
      R(c, '#7fa3b5', 0, 0, 600, 840); O(c, '#f3d3c4', 410, 300, 150); P(c, '#5f8799', [0, 520], [210, 330], [400, 560], [600, 400], [600, 840], [0, 840]);
      P(c, '#446a7b', [0, 680], [260, 540], [600, 720], [600, 840], [0, 840]); T(c, '山的', 50, 130, 92, '#fff'); T(c, '另一邊', 50, 235, 92, '#fff'); T(c, '散步的人　著', 50, 790, 30, '#fff', 500); } },
    { topic: 'food', note: '巷口新開的麵店，聽說牛肉麵不錯，週二公休', days: 1, w: 800, h: 600, draw: c => {
      R(c, '#ecd9c6', 0, 0, 800, 600); R(c, '#a9705f', 0, 0, 800, 170); T(c, '巷 口 麵 店', 400, 115, 84, '#fff6ec', 800, 'center'); R(c, '#b79a83', 0, 470, 800, 130);
      c.fillStyle = '#fff'; c.beginPath(); c.arc(400, 330, 190, 0, Math.PI); c.fill(); c.fillStyle = '#b5532c'; c.beginPath(); c.ellipse(400, 330, 190, 42, 0, 0, 7); c.fill();
      O(c, '#ffd36b', 330, 328, 26); O(c, '#5f8f3e', 450, 322, 14); O(c, '#5f8f3e', 480, 336, 12); c.strokeStyle = '#3b2519'; c.lineWidth = 12; c.beginPath(); c.moveTo(430, 330); c.lineTo(660, 200); c.moveTo(455, 338); c.lineTo(690, 224); c.stroke(); } },
    { topic: 'movie', note: '朋友推薦，週末找時間看', days: 3, w: 600, h: 860, draw: c => {
      const g = c.createLinearGradient(0, 0, 0, 860); g.addColorStop(0, '#5d6f8a'); g.addColorStop(1, '#e3b3ac'); c.fillStyle = g; c.fillRect(0, 0, 600, 860);
      O(c, '#fdeedd', 300, 330, 120); R(c, '#3f4c62', 0, 640, 600, 220); for (let i = 0; i < 9; i++) R(c, '#3f4c62', i * 70, 560 - (i * 37 % 90), 56, 200); T(c, '末班車之後', 300, 770, 72, '#fff', 800, 'center'); } },
    { topic: 'todo', note: '活動報名截圖，記得月底前繳費', days: 5, w: 520, h: 900, draw: c => {
      R(c, '#eef0ea', 0, 0, 520, 900); R(c, '#6f9585', 0, 0, 520, 210); T(c, '陶藝體驗課', 36, 130, 54, '#fff'); R(c, '#fff', 30, 250, 460, 420);
      ['日期　週六下午', '地點　二樓教室', '費用　800 元', '名額　剩 3 位'].forEach((s, i) => T(c, s, 60, 330 + i * 90, 32, '#26304d', 500)); R(c, '#c98d7f', 30, 740, 460, 90); T(c, '我要報名', 260, 800, 38, '#fff', 800, 'center'); } },
    { topic: 'shop', note: '這盞檯燈很好看，先量書桌尺寸', days: 12, w: 700, h: 700, draw: c => {
      R(c, '#d5dfd6', 0, 0, 700, 700); R(c, '#c7ad95', 0, 560, 700, 140); R(c, '#55625a', 340, 270, 16, 290); c.fillStyle = '#55625a'; c.beginPath(); c.ellipse(348, 562, 110, 18, 0, 0, 7); c.fill();
      P(c, '#fbf0d3', [230, 280], [466, 280], [600, 560], [96, 560]); P(c, '#cf9384', [270, 130], [426, 130], [480, 290], [216, 290]); } },
    { topic: 'book', note: '已經在圖書館借到了', days: 20, done: true, w: 600, h: 800, draw: c => {
      R(c, '#ead3c8', 0, 0, 600, 800); O(c, '#c58377', 200, 480, 140); O(c, '#4f6f86', 390, 520, 170); T(c, '兩顆', 50, 130, 100, '#4f6f86'); T(c, '果實', 50, 245, 100, '#4f6f86'); } },
  ];
})();
