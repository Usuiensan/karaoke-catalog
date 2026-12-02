'use strict';
/* カラオケ目録 PWA
データ形式: [svc, code, title, title_kana, artist, artist_kana, key, dist_start, pop]
svc 0=JOYSOUND 1=DAM。title_kana/artist_kana は同値の場合 "" （= title/artist と同じ） */
const $ = s => document.querySelector(s);
const SVC_NAME = ['JOYSOUND', 'DAM'];
let SONGS = []; // 全曲
let state = { svc: 'all', q: '', sort: 'pop', kana: '', shown: 200};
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
r[9] = norm(r[2]); r[10] = norm(kanaOf(r)); r[11] = norm(r[4]); r[12] = norm(artistKanaOf(r));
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
artist: (a, b) => kanaGroup(a[12]) - kanaGroup(b[12]) ||
(a[12] || '').localeCompare(b[12] || '', 'ja') ||
(a[10] || '').localeCompare(b[10] || '', 'ja'),
title: (a, b) => kanaGroup(a[10]) - kanaGroup(b[10]) ||
(a[10] || '').localeCompare(b[10] || '', 'ja'),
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
return c.join(' ・ ');
}
function render() {
const el = $('#list');
$('#count').textContent = curList.length.toLocaleString() + ' 件' +
(state.sort === 'pop'? '（人気順は順位取得済みの曲が先頭）': '');
const frag = document.createDocumentFragment();
const groupField = state.sort === 'artist' ? 12 : state.sort === 'title' ? 10 : null;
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
<div class="chips">${chipsFor(r)}</div></div>`;
d.querySelector('.title').textContent = r[2];
d.querySelector('.artist').textContent = r[4];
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
const field = state.sort === 'title' ? 10 : state.sort === 'artist' ? 12 : null;
list = list.filter(r => {
if (field) return chars.includes((r[field] || '').charAt(0));
return chars.includes((r[12] || '').charAt(0)) || chars.includes((r[10] || '').charAt(0));
});
}
const q = norm(state.q);
if (q) {
const isCode = /^[0-9-]+$/.test(state.q.trim());
list = list.filter(r => {
if (isCode) return r[1].replace('-', '').startsWith(q);
return r[9].includes(q) || r[10].includes(q) || r[11].includes(q) || r[12].includes(q);
});
}
return list;
};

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
if ((r[11].startsWith(q) || r[12].startsWith(q)) && !artists.has(r[11])) {
artists.set(r[11], r);
}
if ((r[9].startsWith(q) || r[10].startsWith(q)) && titles.length < 30) {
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
