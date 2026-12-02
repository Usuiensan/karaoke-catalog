'use strict';
/* カラオケ目録 PWA
データ形式: [svc, code, title, title_kana, artist, artist_kana, key, dist_start, pop]
svc 0=JOYSOUND 1=DAM。title_kana/artist_kana は同値の場合 "" （= title/artist と同じ） */
const $ = s => document.querySelector(s);
const SVC_NAME = ['JOYSOUND', 'DAM'];
let SONGS = []; // 全曲
let state = { svc: 'all', q: '', sort: 'pop', kana: '', shown: 200,
filters: new Set(), decade: '', tieup: '' };
let curList = [];

function norm(s) {
if (!s) return '';
s = String(s).normalize('NFKC').toLowerCase();
// ひらがな→カタカナ
s = s.replace(/[ぁ-ん]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
return s.replace(/[\s・:：/／「」『』（）()［］\[\]!！?？'".,、。，．\-]/g, '');
}
function kanaOf(r) { return r[3] || r[2];}
/* 並び順のグループ: 0=かな読み優先（あかさたな順）, 1=英字, 2=その他 */
function kanaGroup(k) {
if (!k) return 2;
const c = k.charAt(0);
if (c >= 'ァ' && c <= 'ヶ') return 0;
if (c >= 'a' && c <= 'z') return 1;
return 2;
}
function groupLabel(r, field) {
const k = r[field] || '';
const g = kanaGroup(k);
if (g === 1) return '英字';
if (g === 2) return 'その他';
const c = k.charAt(0);
for (const row of ['ア', 'カ', 'サ', 'タ', 'ナ', 'ハ', 'マ', 'ヤ', 'ラ', 'ワ']) {
if ((KANA_MAP[row] || '').includes(c)) return row + '行';
}
return 'ア行';
}
function artistKanaOf(r) { return r[5] || r[4];}

/* ---------- IndexedDB ---------- */
function idbOpen() {
return new Promise((res, rej) => {
const rq = indexedDB.open('karaoke-catalog', 1);
rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
rq.onsuccess = () => res(rq.result);
rq.onerror = () => rej(rq.error);
});
}
async function idbGet(key) {
const db = await idbOpen();
return new Promise(res => {
const rq = db.transaction('kv').objectStore('kv').get(key);
rq.onsuccess = () => res(rq.result);
rq.onerror = () => res(undefined);
});
}
async function idbSet(key, val) {
const db = await idbOpen();
return new Promise(res => {
const tx = db.transaction('kv', 'readwrite');
tx.objectStore('kv').put(val, key);
tx.oncomplete = () => res();
tx.onerror = () => res();
});
}

/* ---------- データ読み込み ---------- */
async function loadData() {
const bar = $('#bar'), msg = $('#loadMsg');
let idx = null;
try {
const r = await fetch('data/index.json', { cache: 'no-cache'});
if (r.ok) idx = await r.json();
} catch (e) { /* offline: IDB頼み */}
const cachedVer = await idbGet('version');
if (idx && cachedVer === idx.version) {
const rows = await idbGet('songs');
if (rows && rows.length) { SONGS = rows; finishLoad(idx); return;}
}
if (!idx) {
const rows = await idbGet('songs');
if (rows && rows.length) { SONGS = rows; finishLoad({ version: cachedVer || 'offline', counts: null}); return;}
msg.textContent = 'データを取得できませんでした（通信が必要です）';
return;
}
const all = [];
for (let i = 0; i < idx.files.length; i++) {
msg.textContent = `目録を読み込んでいます… ${i + 1}/${idx.files.length}`;
const r = await fetch(`data/${idx.files[i]}?v=${idx.version}`);
const part = await r.json();
for (const row of part) all.push(row);
bar.style.width = Math.round((i + 1) / idx.files.length * 100) + '%';
}
SONGS = all;
idbSet('songs', all).then(() => idbSet('version', idx.version));
finishLoad(idx);
}
function finishLoad(idx) {
$('#verTxt').textContent = 'データ ' + (idx.version || '');
// 検索高速化: 正規化済み文字列を r[9..12] に事前計算（title, title_kana, artist, artist_kana）
for (const r of SONGS) {
r[13] = norm(r[2]); r[14] = norm(kanaOf(r)); r[15] = norm(r[4]); r[16] = norm(artistKanaOf(r));
r[17] = norm(r[9]); r[18] = norm(r[11]);
}
$('#loading').style.display = 'none';
buildKana();
apply();
}

/* ---------- 検索・並び替え ---------- */
function filtered() {
let list = SONGS;
if (state.svc!== 'all') list = list.filter(r => r[0] === +state.svc);
if (state.kana) {
const k = state.kana;
list = list.filter(r => norm(artistKanaOf(r)).startsWith(k) || norm(kanaOf(r)).startsWith(k));
}
const q = norm(state.q);
if (q) {
const isCode = /^[0-9-]+$/.test(state.q.trim());
list = list.filter(r => {
if (isCode) return r[1].replace('-', '').startsWith(q);
return norm(r[2]).includes(q) || norm(kanaOf(r)).includes(q) ||
norm(r[4]).includes(q) || norm(artistKanaOf(r)).includes(q);
});
}
return list;
}
function sortList(list) {
const s = state.sort;
const by = {
pop: (a, b) => (a[8]?? 1e9) - (b[8]?? 1e9) || a[1].localeCompare(b[1]),
code: (a, b) => a[0] - b[0] || a[1].localeCompare(b[1], 'ja', { numeric: true}),
artist: (a, b) => kanaGroup(a[16]) - kanaGroup(b[16]) ||
(a[16] || '').localeCompare(b[16] || '', 'ja') ||
(a[14] || '').localeCompare(b[14] || '', 'ja'),
title: (a, b) => kanaGroup(a[14]) - kanaGroup(b[14]) ||
(a[14] || '').localeCompare(b[14] || '', 'ja'),
new: (a, b) => (b[7] || '').localeCompare(a[7] || '') || (a[8]?? 1e9) - (b[8]?? 1e9),
}[s];
return list.slice().sort(by);
}
function apply() {
curList = sortList(filtered());
state.shown = 200;
render();
}
function chipsFor(r) {
const c = [];
if (r[8]) c.push('人気' + r[8] + '位圏');
if (r[6]!== null && r[6]!== undefined && r[6]!== '') c.push('キー ' + (r[6] > 0? '+' + r[6]: r[6]));
if (r[7]) c.push('配信 ' + r[7]);
for (const b of flagBadges(r)) c.push(b);
return c.join(' ・ ');
}
function render() {
const el = $('#list');
$('#count').textContent = curList.length.toLocaleString() + ' 件' +
(state.sort === 'pop'? '（人気順は順位取得済みの曲が先頭）': '');
const frag = document.createDocumentFragment();
const groupField = state.sort === 'artist' ? 16 : state.sort === 'title' ? 14 : null;
let lastGroup = null;
for (const r of curList.slice(0, state.shown)) {
if (groupField) {
const gl = groupLabel(r, groupField);
if (gl !== lastGroup) {
lastGroup = gl;
const h = document.createElement('div');
h.className = 'cat-head';
h.textContent = gl;
frag.appendChild(h);
}
}
const d = document.createElement('div');
d.className = 'row';
d.innerHTML = `<div class="code svc${r[0]}"><small>${SVC_NAME[r[0]]}</small>${r[1]}</div>
<div class="meta"><div class="title"></div><div class="artist"></div>
<div class="first"></div><div class="tieup"></div>
<div class="chips">${chipsFor(r)}</div></div>`;
d.querySelector('.title').textContent = r[2];
d.querySelector('.artist').textContent = r[4];
const fe = d.querySelector('.first');
if (r[11]) { fe.textContent = '♪ ' + r[11]; } else { fe.remove(); }
const te = d.querySelector('.tieup');
const wn = workName(r);
if (wn) { te.textContent = '📺 ' + wn; } else { te.remove(); }
d.onclick = () => showDetail(r);
frag.appendChild(d);
}
el.innerHTML = '';
el.appendChild(frag);
$('#more').style.display = curList.length > state.shown? '': 'none';
}

/* ---------- 詳細 ---------- */
let detailRow = null;
function showDetail(r) {
detailRow = r;
const rows = [
['サービス', SVC_NAME[r[0]]],
['曲名', r[2]],
['読み', kanaOf(r)],
['アーティスト', r[4]],
['アーティスト読み', artistKanaOf(r)],
['標準キー', (r[6] === null || r[6] === undefined || r[6] === '')? '―': r[6]],
['配信開始', r[7] || '―'],
['人気順位', r[8]? r[8] + ' 位圏（概算）': '―'],
['唄い出し', r[11] || '―'],
['タイアップ', r[9] || '―'],
['映像・種別', flagBadges(r).join('、') || '―'],
];
$('#detail').innerHTML =
`<div class="cd svc${r[0]}">${r[1]}</div><table>` +
rows.map(([k, v]) => `<tr><td class="k">${k}</td><td class="v"></td></tr>`).join('') +
`</table><div class="acts"><button id="copyBtn">番号をコピー</button>
<button id="closeBtn">閉じる</button></div>`;
const vs = $('#detail').querySelectorAll('td.v');
rows.forEach(([, v], i) => vs[i].textContent = v);
$('#copyBtn').onclick = () => copyCode(r);
$('#closeBtn').onclick = closeDetail;
$('#detail').classList.add('show');
$('#scrim').classList.add('show');
}
async function copyCode(r) {
const txt = r[1];
try { await navigator.clipboard.writeText(txt);}
catch (e) {
const ta = document.createElement('textarea');
ta.value = txt; document.body.appendChild(ta); ta.select();
document.execCommand('copy'); ta.remove();
}
toast(`${SVC_NAME[r[0]]} ${txt} をコピーしました`);
}
let toastTimer = null;
function toast(msg) {
const t = $('#toast');
t.textContent = msg;
t.classList.add('show');
clearTimeout(toastTimer);
toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
}

/* ---------- 五十音 ---------- */
const KANA_ROWS = ['ア', 'カ', 'サ', 'タ', 'ナ', 'ハ', 'マ', 'ヤ', 'ラ', 'ワ'];
const KANA_MAP = { 'ア': 'アィウェオ', 'カ': 'カキクケコガギグゲゴ', 'サ': 'サシスセソザジズゼゾ',
'タ': 'タチツテトダヂヅデド', 'ナ': 'ナニヌネノ', 'ハ': 'ハヒフヘホバビブベボパピプペポ',
'マ': 'マミムメモ', 'ヤ': 'ヤユヨ', 'ラ': 'ラリルレロ', 'ワ': 'ワヲン'};
function buildKana() {
const box = $('#kanaBox');
box.innerHTML = '';
const all = document.createElement('button');
all.textContent = '全';
all.className = state.kana? '': 'on';
all.onclick = () => { state.kana = ''; buildKana(); apply();};
box.appendChild(all);
for (const row of KANA_ROWS) {
const b = document.createElement('button');
b.textContent = row;
if (state.kana && KANA_MAP[row].includes(state.kana)) b.className = 'on';
b.onclick = () => { state.kana = KANA_MAP[row][0] === state.kana? '': row; buildKana(); apply();};
box.appendChild(b);
}
}
// 五十音フィルタは「行」単位: startsWith を行の全文字で判定するため kana には行見出しを保持し
// filtered() 側ではなく専用に処理する（state.kana は行見出し文字）
const _filtered = filtered;
filtered = function () {
let list = SONGS;
if (state.svc!== 'all') list = list.filter(r => r[0] === +state.svc);
if (state.kana) {
const chars = KANA_MAP[state.kana] || state.kana;
const field = state.sort === 'title' ? 14 : state.sort === 'artist' ? 16 : null;
list = list.filter(r => {
if (field) return chars.includes((r[field] || '').charAt(0));
return chars.includes((r[16] || '').charAt(0)) || chars.includes((r[14] || '').charAt(0));
});
}
const q = norm(state.q);
if (q) {
const isCode = /^[0-9-]+$/.test(state.q.trim());
list = list.filter(r => {
if (isCode) return r[1].replace('-', '').startsWith(q);
return r[13].includes(q) || r[14].includes(q) || r[15].includes(q) || r[16].includes(q) || r[17].includes(q) || r[18].includes(q);
});
}
if (state.tieup) list = list.filter(r => workName(r) === state.tieup);
if (state.decade) {
list = list.filter(r => {
const y = parseInt((r[7] || '').slice(0, 4), 10);
if (!y) return false;
if (state.decade === 'old') return y < 1990;
return Math.floor(y / 10) * 10 === +state.decade;
});
}
for (const f of state.filters) list = list.filter(r => FILTERS[f](r));
return list;
};

/* ---------- 絞り込み・作品名 ---------- */
function workName(r) {
if (!r[9]) return '';
if (r[0] === 0) return r[9];
const m = r[9].match(/『([^』]{1,60})』/) || r[9].match(/「([^」]{1,60})」/);
return m ? m[1] : (r[9].length <= 40 ? r[9] : '');
}
const VOCA_RE = /初音ミク|鏡音リン|鏡音レン|巡音ルカ|重音テト|VOCALOID|ボーカロイド|GUMI|歌愛ユキ|可不|MEIKO|KAITO|IA/;
const FILTERS = {
honnin: r => (r[10] & 1) || r[2].includes('本人映像') || r[2].includes('本人歌唱'),
anime: r => (r[10] & 2) || r[2].includes('アニメ映像') || r[2].includes('アニメカラオケ'),
live: r => (r[10] & 4) || r[2].includes('ライブ映像'),
namaoto: r => (r[10] & 16) || r[2].includes('生音'),
duet: r => (r[10] & 8) || r[2].includes('デュエット'),
guide: r => (r[10] & 32) > 0,
kids: r => (r[10] & 64) > 0,
new: r => (r[10] & 128) > 0 || isRecent(r),
medley: r => r[2].includes('メドレー'),
vocaloid: r => VOCA_RE.test(r[2]) || VOCA_RE.test(r[4]),
western: r => /^[^ぁ-んァ-ヶ一-龠]+$/.test(r[2]),
};
function isRecent(r) {
if (!r[7]) return false;
const d = new Date(r[7]);
const now = new Date('2026-12-03T00:00:00+09:00');
const days = (now - d) / 86400000;
return days >= -30 && days <= 120;
}
function flagBadges(r) {
const b = [];
if (FILTERS.honnin(r)) b.push('本人映像');
if (FILTERS.anime(r)) b.push('アニメ映像');
if (FILTERS.live(r)) b.push('ライブ映像');
if (FILTERS.namaoto(r)) b.push('生音');
if (FILTERS.duet(r)) b.push('デュエット');
if (r[10] & 32) b.push('ガイドボーカル');
if (r[2].includes('メドレー')) b.push('メドレー');
return b;
}

/* ---------- 入力候補（サジェスト） ---------- */
function hideSuggest() { $('#suggest').style.display = 'none'; }
function showSuggest() {
const raw = $('#q').value;
const q = norm(raw);
const box = $('#suggest');
if (!q || /^[0-9-]+$/.test(raw.trim())) { hideSuggest(); return; }
const artists = new Map(), titles = [];
for (const r of SONGS) {
if (state.svc!== 'all' && r[0] !== +state.svc) continue;
if ((r[15].startsWith(q) || r[16].startsWith(q)) && !artists.has(r[15])) {
artists.set(r[15], r);
}
if ((r[13].startsWith(q) || r[14].startsWith(q)) && titles.length < 30) {
titles.push(r);
}
if (artists.size >= 4 && titles.length >= 6) break;
}
const items = [];
for (const r of [...artists.values()].slice(0, 4)) items.push({ kind: 'a', label: r[4], sub: 'アーティスト', q: r[4] });
for (const r of titles.slice(0, 6)) {
if (items.length >= 9) break;
items.push({ kind: 't', label: r[2], sub: r[4] + ' ・ ' + SVC_NAME[r[0]] + ' ' + r[1], q: r[2] });
}
if (!items.length) { hideSuggest(); return; }
box.innerHTML = '';
for (const it of items) {
const d = document.createElement('div');
d.className = 'sg';
d.innerHTML = `<span class="tag ${it.kind === 'a' ? 'a' : ''}">${it.kind === 'a' ? '歌手' : '曲'}</span><span class="lb"></span><span class="sub"></span>`;
d.querySelector('.lb').textContent = it.label;
d.querySelector('.sub').textContent = it.sub;
d.onmousedown = e => {
e.preventDefault();
$('#q').value = it.q;
state.q = it.q;
hideSuggest();
apply();
};
box.appendChild(d);
}
box.style.display = 'block';
}

/* ---------- ランダム30連 ---------- */
function draw() {
let pool = SONGS;
if (state.svc!== 'all') pool = pool.filter(r => r[0] === +state.svc);
const picked = new Set(), out = [];
while (out.length < 30 && picked.size < pool.length) {
const i = Math.floor(Math.random() * pool.length);
if (picked.has(i)) continue;
picked.add(i);
out.push(pool[i]);
}
const g = $('#drawGrid');
g.innerHTML = '';
out.forEach((r, i) => {
const d = document.createElement('div');
d.className = 'card';
d.innerHTML = `<div class="no">No.${i + 1} ・ ${SVC_NAME[r[0]]}</div>
<div class="cd svc${r[0]}">${r[1]}</div><div class="ti"></div><div class="ar"></div>`;
d.querySelector('.ti').textContent = r[2];
d.querySelector('.ar').textContent = r[4];
d.onclick = () => copyCode(r);
g.appendChild(d);
});
$('#searchView').style.display = 'none';
$('#drawView').style.display = 'block';
window.scrollTo(0, 0);
}

/* ---------- イベント ---------- */
$('#svcTabs').addEventListener('click', e => {
const b = e.target.closest('button'); if (!b) return;
state.svc = b.dataset.svc;
document.querySelectorAll('#svcTabs button').forEach(x => x.classList.toggle('on', x === b));
apply();
});
$('#sortRow').addEventListener('click', e => {
const b = e.target.closest('button'); if (!b) return;
state.sort = b.dataset.sort;
document.querySelectorAll('#sortRow button').forEach(x => x.classList.toggle('on', x === b));
apply();
});
let qTimer = null;
$('#q').addEventListener('input', e => {
clearTimeout(qTimer);
showSuggest();
qTimer = setTimeout(() => { state.q = e.target.value; apply();}, 160);
});
$('#q').addEventListener('focus', showSuggest);
$('#q').addEventListener('blur', () => setTimeout(hideSuggest, 120));
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideSuggest(); });
function closeDetail() {
$('#detail').classList.remove('show');
$('#scrim').classList.remove('show');
}
$('#scrim').onclick = closeDetail;
document.addEventListener('pointerdown', e => {
if (!e.target.closest('.searchwrap')) hideSuggest();
});
$('#more').onclick = () => { state.shown += 400; render();};
$('#randomBtn').onclick = draw;
$('#redrawBtn').onclick = draw;
$('#backBtn').onclick = () => {
$('#drawView').style.display = 'none';
$('#searchView').style.display = 'block';
};
/* ---------- 絞り込みチップ・年代・作品ビュー ---------- */
$('#filterRow').addEventListener('click', e => {
const b = e.target.closest('button'); if (!b) return;
const f = b.dataset.f;
if (state.filters.has(f)) state.filters.delete(f); else state.filters.add(f);
b.classList.toggle('on');
apply();
});
$('#decadeRow').addEventListener('click', e => {
const b = e.target.closest('button'); if (!b) return;
state.decade = state.decade === b.dataset.d ? '' : b.dataset.d;
document.querySelectorAll('#decadeRow button').forEach(x =>
x.classList.toggle('on', x.dataset.d === state.decade));
apply();
});
function openWorks() {
const counts = new Map();
for (const r of SONGS) {
if (state.svc!== 'all' && r[0] !== +state.svc) continue;
const w = workName(r);
if (w) counts.set(w, (counts.get(w) || 0) + 1);
}
const list = [...counts.entries()].sort((a, b) => b[1] - a[1]);
const el = $('#worksList');
el.innerHTML = '';
const wq = norm($('#worksQ').value || '');
let shown = 0;
for (const [w, c] of list) {
if (wq && !norm(w).includes(wq)) continue;
if (++shown > 300) break;
const d = document.createElement('div');
d.className = 'work-row';
d.innerHTML = '<span class="wname"></span><span class="wcount"></span>';
d.querySelector('.wname').textContent = w;
d.querySelector('.wcount').textContent = c + '曲';
d.onclick = () => {
state.tieup = w;
$('#tieupBar').style.display = '';
$('#tieupName').textContent = w;
closeWorks();
apply();
};
el.appendChild(d);
}
$('#worksCount').textContent = counts.size.toLocaleString() + ' 作品';
$('#searchView').style.display = 'none';
$('#drawView').style.display = 'none';
$('#worksView').style.display = 'block';
window.scrollTo(0, 0);
}
function closeWorks() {
$('#worksView').style.display = 'none';
$('#searchView').style.display = 'block';
}
$('#worksBtn').onclick = openWorks;
$('#worksBack').onclick = closeWorks;
let wqTimer = null;
$('#worksQ').addEventListener('input', () => {
clearTimeout(wqTimer);
wqTimer = setTimeout(openWorksRefresh, 200);
});
function openWorksRefresh() {
const keep = $('#worksQ').value;
openWorks();
$('#worksQ').value = keep;
$('#worksQ').focus();
}
$('#tieupClear').onclick = () => {
state.tieup = '';
$('#tieupBar').style.display = 'none';
apply();
};
function netStatus() {
$('#netTxt').textContent = navigator.onLine? '': 'オフライン';
}
window.addEventListener('online', netStatus);
window.addEventListener('offline', netStatus);
netStatus();

if ('serviceWorker' in navigator) {
navigator.serviceWorker.register('sw.js').catch(() => {});
}
loadData();
