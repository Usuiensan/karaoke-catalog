'use strict';
/* カラオケ目録 PWA v7
データ行: [svc, code, title, title_kana, artist, artist_kana, key, dist_start, pop,
tieup, flags, first_line, tieup_info]
svc 0=JOYSOUND 1=DAM。同一曲の複数バージョンはグループ化して表示する。
グループ代表（プライマリ）は 本人映像>アニメ映像>ライブ映像>本人歌唱>まま音>生演奏>生音>通常 の優先。 */
const $ = s => document.querySelector(s);
const SVC_NAME = ['JOYSOUND', 'DAM'];
let SONGS = [];
let GROUPS = [];
let state = { svc: 'all', q: '', sort: 'pop', kana: '', shown: 200,
filters: new Set(), decade: '', tieup: '', band: '', period: '' };
let curList = [];

function norm(s) {
if (!s) return '';
s = String(s).normalize('NFKC').toLowerCase();
s = s.replace(/[ぁ-ん]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
return s.replace(/[\s・:：/／「」『』（）()［］\[\]!！?？'".,、。，．\-]/g, '');
}
function kanaOf(r) { return r[3] || r[2];}
function artistKanaOf(r) { return r[5] || r[4];}

/* ---------- バージョン種別とグループ化 ---------- */
function baseTitle(t) {
let s = t || '';
s = s.replace(/《[^》]*》/g, '');
s = s.replace(/]*】/g, '');
s = s.replace(/\[[^\]]*\]/g, '');
s = s.replace(/［[^］]*］/g, '');
s = s.replace(/[（(][^（）()]*?(本人映像|本人歌唱|アニメ映像|ライブ映像|生演奏|生音|デュエット|ガイドボーカル|ボーカルアシスト|ギタナビ|カラオケ映像|まま音|インスト|オフボーカル)[^（）()]*?[）)]/g, '');
return s.trim();
}
function versionType(r) {
const t = r[2];
if (t.includes('サビカラ')) return 'サビカラ';
if (t.includes('本人映像') || (r[10] & 1)) return '本人映像';
if (t.includes('アニメ映像') || (r[10] & 2)) return 'アニメ映像';
if (t.includes('ライブ映像') || (r[10] & 4)) return 'ライブ映像';
if (t.includes('本人歌唱')) return '本人歌唱';
if (r[10] & 256) return 'まま音';
if (t.includes('オリカラ')) return 'オリカラ';
if (t.includes('生演奏')) return '生演奏';
if (t.includes('プロオケ')) return 'プロオケ';
if (t.includes('生音') || (r[10] & 16)) return '生音';
if (t.includes('デュエット') || (r[10] & 8)) return 'デュエット';
if (t.includes('ギタナビ')) return 'ギタナビ';
if (t.includes('ボーカルアシスト')) return 'ボーカルアシスト';
if (t.includes('ガイドボーカル') || (r[10] & 32)) return 'ガイドボーカル';
if (r[0] === 0) {
const c = r[1];
if (/^9[3-5]\d{4}$/.test(c)) return '旧UGA';
if (/^84\d{3}$/.test(c)) return '中国語版';
if (/^85\d{3}$/.test(c)) return '韓国語版';
if (/^(112|113|114|115|181)\d{3}$/.test(c)) return 'スゴオト';
if (/^99\d{3}$/.test(c)) return '本人映像・うたいり';
}
return '通常';
}
const TYPE_PRIORITY = { '本人映像': 0, 'アニメ映像': 1, 'ライブ映像': 2, '本人歌唱': 3,
'まま音': 4, 'オリカラ': 5, '生演奏': 6, '生音': 7, 'プロオケ': 8, '通常': 9,
'デュエット': 10, '本人映像・うたいり': 11, 'ガイドボーカル': 12, 'ギタナビ': 13,
'ボーカルアシスト': 14, '旧UGA': 15, 'スゴオト': 16, '中国語版': 17, '韓国語版': 18,
'サビカラ': 19 };
function buildGroups() {
const map = new Map();
for (const r of SONGS) {
const key = r[0] + '|' + norm(baseTitle(r[2])) + '|' + norm(r[4]);
let g = map.get(key);
if (!g) { g = { svc: r[0], versions: []}; map.set(key, g);}
g.versions.push(r);
}
GROUPS = [];
for (const g of map.values()) {
for (const r of g.versions) r._type = versionType(r);
g.versions.sort((a, b) => (TYPE_PRIORITY[a._type] - TYPE_PRIORITY[b._type]) ||
(a[8]?? 1e9) - (b[8]?? 1e9) || a[1].localeCompare(b[1]));
g.primary = g.versions[0];
g.title = baseTitle(g.primary[2]);
g.artist = g.primary[4];
g.pop = Math.min(...g.versions.map(r => r[8]?? 1e9));
if (g.pop >= 1e9) g.pop = null;
g.dist = g.versions.map(r => r[7] || '').sort().pop() || '';
g.tieup = workName(g.primary) || (g.versions.find(r => workName(r))? workName(g.versions.find(r => workName(r))): '');
g.first = (g.versions.find(r => r[11]) || {})[11] || '';
g.ntitle = norm(g.title);
g.nbkana = norm(baseTitle(kanaOf(g.primary)));
g.nartist = norm(g.artist);
g.nakana = norm(artistKanaOf(g.primary));
GROUPS.push(g);
}
}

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
} catch (e) { /* offline */}
const cachedVer = await idbGet('version');
if (idx && cachedVer === idx.version) {
const rows = await idbGet('songs');
if (rows && rows.length) { SONGS = rows; finishLoad(idx); return;}
}
if (!idx) {
const rows = await idbGet('songs');
if (rows && rows.length) { SONGS = rows; finishLoad({ version: cachedVer || 'offline'}); return;}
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
for (const r of SONGS) {
r[14] = norm(r[2]); r[15] = norm(kanaOf(r)); r[16] = norm(r[4]); r[17] = norm(artistKanaOf(r));
r[18] = norm(r[9]); r[19] = norm(r[11]);
}
buildGroups();
$('#loading').style.display = 'none';
computeJumpSets();
buildJumpBar();
updateListBtn();
apply();
}

/* ---------- 検索・絞り込み ---------- */
function workName(r) {
if (!r[9]) return '';
if (r[0] === 0) return r[9];
const m = r[9].match(/『([^』]{1,60})』/) || r[9].match(/「([^」]{1,60})」/);
return m? m[1]: (r[9].length <= 40? r[9]: '');
}
function rowPassFilter(r, f) {
switch (f) {
case 'honnin': return (r[10] & 1) > 0 || r[2].includes('本人映像') || r[2].includes('本人歌唱');
case 'anime': return (r[10] & 2) > 0 || r[2].includes('アニメ映像') || r[2].includes('アニメカラオケ');
case 'live': return (r[10] & 4) > 0 || r[2].includes('ライブ映像');
case 'namaoto': return (r[10] & 16) > 0 || r[2].includes('生音');
case 'duet': return (r[10] & 8) > 0 || r[2].includes('デュエット');
case 'guide': return (r[10] & 32) > 0;
case 'kids': return (r[10] & 64) > 0;
case 'new': return (r[10] & 128) > 0 || isRecent(r);
case 'medley': return r[2].includes('メドレー');
case 'g_vocaloid': return (r[13] || '').split(',').includes('VOCALOID');
case 'g_anime': return (r[13] || '').split(',').includes('アニメ');
case 'g_western': return (r[13] || '').split(',').includes('洋楽');
case 'g_enka': return (r[13] || '').split(',').includes('演歌・歌謡');
case 'g_kids': return (r[13] || '').split(',').includes('童謡');
case 'g_touhou': return (r[13] || '').split(',').includes('東方系');
}
return true;
}
function isRecent(r) {
if (!r[7]) return false;
const d = new Date(r[7]);
const now = new Date('2026-12-03T00:00:00+09:00');
const days = (now - d) / 86400000;
return days >= -30 && days <= 120;
}
function flagBadges(r) {
const b = [];
if (rowPassFilter(r, 'honnin')) b.push('本人映像');
if (rowPassFilter(r, 'anime')) b.push('アニメ映像');
if (rowPassFilter(r, 'live')) b.push('ライブ映像');
if (rowPassFilter(r, 'namaoto')) b.push('生音');
if (rowPassFilter(r, 'duet')) b.push('デュエット');
if (r[10] & 32) b.push('ガイドボーカル');
if (r[10] & 256) b.push('まま音');
if (r[2].includes('メドレー')) b.push('メドレー');
if (r[13]) for (const g of r[13].split(',')) b.push(g);
return b;
}
function filtered() {
let list = GROUPS;
if (state.svc!== 'all') list = list.filter(g => g.svc === +state.svc);
if ((state.sort === 'artist' || state.sort === 'title') && state.kana) {
const chars = KANA_MAP[state.kana] || state.kana;
const useTitle = state.sort === 'title';
list = list.filter(g => chars.includes((useTitle ? g.nbkana : g.nakana).charAt(0)));
}
if (state.sort === 'pop' && state.band) {
if (state.band === 'none') list = list.filter(g => !g.pop);
else {
const bp = state.band.split('-');
list = list.filter(g => g.pop && g.pop >= +bp[0] && g.pop <= +bp[1]);
}
}
if (state.sort === 'code' && state.band) {
list = list.filter(g => {
const l = codeBandLabel(g);
if (state.band.startsWith('J5:')) return l.includes('5桁') && l.charAt(9) === state.band[3];
if (state.band.startsWith('J6:')) return !l.includes('5桁') && l.startsWith('JOYSOUND ' + state.band[3]);
return l === state.band;
});
}
if (state.sort === 'new' && state.period) {
if (state.period === 'unknown') list = list.filter(g => !g.dist);
else if (state.period.length === 4) list = list.filter(g => (g.dist || '').startsWith(state.period));
else list = list.filter(g => (g.dist || '').slice(0, 7) === state.period);
}
const q = norm(state.q);
if (q) {
const isCode = /^[0-9-]+$/.test(state.q.trim());
list = list.filter(g => {
if (isCode) return g.versions.some(r => r[1].replace('-', '').startsWith(q));
return g.ntitle.includes(q) || g.nbkana.includes(q) || g.nartist.includes(q) ||
g.nakana.includes(q) || norm(g.tieup).includes(q) || norm(g.first).includes(q) ||
g.versions.some(r => r[14].includes(q));
});
}
if (state.tieup) list = list.filter(g => g.tieup === state.tieup);
if (state.decade) {
list = list.filter(g => {
const y = parseInt((g.dist || '').slice(0, 4), 10);
if (!y) return false;
if (state.decade === 'old') return y < 1990;
return Math.floor(y / 10) * 10 === +state.decade;
});
}
for (const f of state.filters) list = list.filter(g => g.versions.some(r => rowPassFilter(r, f)));
return list;
}
function kanaGroup(k) {
if (!k) return 2;
const c = k.charAt(0);
if (c >= 'ァ' && c <= 'ヶ') return 0;
if (c >= 'a' && c <= 'z') return 1;
return 2;
}
function codeBandLabel(g) {
const c = g.primary[1];
if (g.svc === 1) {
const head = parseInt(c.split('-')[0], 10);
return 'DAM ' + Math.floor(head / 1000) * 1000 + '番台';
}
if (c.length >= 6) return 'JOYSOUND ' + c.slice(0, 2) + 'xxxx帯';
if (c.length === 5) return 'JOYSOUND ' + c.slice(0, 1) + 'xxxx帯（5桁）';
return 'JOYSOUND 旧番号（〜4桁）';
}
function groupLabelFor(g) {
if (state.sort === 'pop') {
if (!g.pop) return '順位なし';
const b = Math.floor((g.pop - 1) / 100) * 100 + 1;
return b + '〜' + (b + 99) + '位';
}
if (state.sort === 'code') return codeBandLabel(g);
if (state.sort === 'new') {
if (!g.dist) return '配信日不明';
return g.dist.slice(0, 4) + '年' + (+g.dist.slice(5, 7)) + '月';
}
const k = state.sort === 'title'? g.nbkana: g.nakana;
const gr = kanaGroup(k);
if (gr === 1) return '英字';
if (gr === 2) return 'その他';
const c = k.charAt(0);
for (const row of KANA_ROWS) if ((KANA_MAP[row] || '').includes(c)) return row + '行';
return 'ア行';
}
function sortList(list) {
const by = {
pop: (a, b) => (a.pop?? 1e9) - (b.pop?? 1e9) || a.primary[1].localeCompare(b.primary[1]),
code: (a, b) => a.svc - b.svc || a.primary[1].localeCompare(b.primary[1], 'ja', { numeric: true}),
artist: (a, b) => kanaGroup(a.nakana) - kanaGroup(b.nakana) ||
a.nakana.localeCompare(b.nakana, 'ja') || a.nbkana.localeCompare(b.nbkana, 'ja'),
title: (a, b) => kanaGroup(a.nbkana) - kanaGroup(b.nbkana) ||
a.nbkana.localeCompare(b.nbkana, 'ja'),
new: (a, b) => (b.dist || '').localeCompare(a.dist || '') || (a.pop?? 1e9) - (b.pop?? 1e9),
}[state.sort];
return list.slice().sort(by);
}
function apply() {
curList = sortList(filtered());
state.shown = 200;
render();
}
function chipsFor(g) {
const r = g.primary;
const c = [];
if (g.pop) c.push('人気' + g.pop + '位圏');
if (r[6]!== null && r[6]!== undefined && r[6]!== '') c.push('キー ' + (r[6] > 0? '+' + r[6]: r[6]));
if (g.dist) c.push('配信 ' + g.dist);
for (const b of flagBadges(r)) c.push(b);
return c.join(' ・ ');
}
function versionsLine(g) {
return g.versions.map(r => r._type + ' ' + r[1]).join(' ／ ');
}
function render() {
const el = $('#list');
const totalVer = curList.reduce((n, g) => n + g.versions.length, 0);
$('#count').textContent = curList.length.toLocaleString() + ' 曲（全' +
totalVer.toLocaleString() + 'バージョン）' +
(state.sort === 'pop'? '（人気順は順位取得済みの曲が先頭）': '');
const frag = document.createDocumentFragment();
let lastGroup = null;
for (const g of curList.slice(0, state.shown)) {
const gl = groupLabelFor(g);
if (gl!== lastGroup) {
lastGroup = gl;
const h = document.createElement('div');
h.className = 'cat-head';
h.textContent = gl;
frag.appendChild(h);
}
const r = g.primary;
const d = document.createElement('div');
d.className = 'row';
d.innerHTML = `<div class="code svc${g.svc}"><small>${SVC_NAME[g.svc]}</small>${r[1]}</div>
<div class="meta"><div class="title"></div><div class="artist"></div>
<div class="first"></div><div class="tieup"></div><div class="vers"></div>
<div class="chips">${chipsFor(g)}</div></div>
<button class="addbtn" title="リストに入れる">＋</button>`;
d.querySelector('.title').textContent = g.title;
d.querySelector('.artist').textContent = g.artist;
const fe = d.querySelector('.first');
if (g.first) fe.textContent = '♪ ' + g.first; else fe.remove();
const te = d.querySelector('.tieup');
if (g.tieup) te.textContent = '📺 ' + g.tieup; else te.remove();
const ve = d.querySelector('.vers');
if (g.versions.length > 1) ve.textContent = versionsLine(g); else ve.remove();
d.querySelector('.addbtn').onclick = e => { e.stopPropagation(); addToList(r);};
d.onclick = () => showDetail(g);
frag.appendChild(d);
}
el.innerHTML = '';
el.appendChild(frag);
$('#more').style.display = curList.length > state.shown? '': 'none';
}

/* ---------- 詳細 ---------- */
function showDetail(g) {
const rows = [
['サービス', SVC_NAME[g.svc]],
['曲名', g.title],
['アーティスト', g.artist],
['唄い出し', g.first || '―'],
['タイアップ', g.primary[9] || '―'],
];
$('#detail').innerHTML =
`<div class="dtitle"></div><div class="dartist"></div><table>` +
rows.map(([k]) => `<tr><td class="k">${k}</td><td class="v"></td></tr>`).join('') +
`</table><div class="vlist"></div>
<div class="acts"><button id="closeBtn">閉じる</button></div>`;
$('#detail').querySelector('.dtitle').textContent = g.title;
$('#detail').querySelector('.dartist').textContent = g.artist;
const vs = $('#detail').querySelectorAll('td.v');
rows.forEach(([, v], i) => vs[i].textContent = v);
const vl = $('#detail').querySelector('.vlist');
for (const r of g.versions) {
const d = document.createElement('div');
d.className = 'vrow';
d.innerHTML = `<span class="vtype">${r._type}</span>
<span class="vcode svc${g.svc}">${r[1]}</span>
<span class="vmeta"></span><button class="vadd">＋ リストに入れる</button>`;
const meta = [];
if (r[6]!== null && r[6]!== undefined && r[6]!== '') meta.push('キー' + r[6]);
if (r[7]) meta.push('配信 ' + r[7]);
if (r[11]) meta.push('♪ ' + r[11]);
d.querySelector('.vmeta').textContent = meta.join(' ・ ');
d.querySelector('.vadd').onclick = () => addToList(r);
vl.appendChild(d);
}
$('#closeBtn').onclick = closeDetail;
$('#detail').classList.add('show');
$('#scrim').classList.add('show');
}
function closeDetail() {
$('#detail').classList.remove('show');
$('#scrim').classList.remove('show');
}
$('#scrim').onclick = closeDetail;

/* ---------- 端末保存リスト ---------- */
const LIST_KEY = 'karaoke-saved-list-v1';
function loadList() {
try { return JSON.parse(localStorage.getItem(LIST_KEY) || '[]');}
catch (e) { return [];}
}
function saveList(list) { localStorage.setItem(LIST_KEY, JSON.stringify(list));}
function addToList(r) {
const list = loadList();
if (list.some(x => x.svc === r[0] && x.code === r[1])) {
toast('すでにリストに入っています');
return;
}
list.push({ svc: r[0], code: r[1], type: r._type || versionType(r),
title: baseTitle(r[2]), artist: r[4]});
saveList(list);
updateListBtn();
toast(`リストに追加: ${SVC_NAME[r[0]]} ${r[1]}`);
}
function updateListBtn() {
$('#listBtn').textContent = `🧾 リスト (${loadList().length})`;
}
function openList() {
const list = loadList();
const el = $('#savedList');
el.innerHTML = '';
if (!list.length) {
el.innerHTML = '<div class="empty">まだ何も入っていません。曲の「＋」や詳細から追加できます。</div>';
} else {
list.forEach((x, i) => {
const d = document.createElement('div');
d.className = 'saved-row';
d.innerHTML = `<div class="code svc${x.svc}"><small>${SVC_NAME[x.svc]} ・ ${x.type}</small>${x.code}</div>
<div class="meta"><div class="title"></div><div class="artist"></div></div>
<button class="del">削除</button>`;
d.querySelector('.title').textContent = x.title;
d.querySelector('.artist').textContent = x.artist;
d.querySelector('.del').onclick = () => {
const l = loadList();
l.splice(i, 1);
saveList(l);
updateListBtn();
openList();
};
el.appendChild(d);
});
}
$('#searchView').style.display = 'none';
$('#drawView').style.display = 'none';
$('#worksView').style.display = 'none';
$('#funcView').style.display = 'none';
$('#listView').style.display = 'block';
window.scrollTo(0, 0);
}
$('#listBtn').onclick = openList;
$('#listBack').onclick = () => {
$('#listView').style.display = 'none';
$('#searchView').style.display = 'block';
};
$('#listClear').onclick = () => {
if (!loadList().length) return;
if (confirm('リストを全て消しますか？')) {
saveList([]);
updateListBtn();
openList();
}
};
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
function buildJumpBar() {
const box = $('#kanaBox');
box.innerHTML = '';
const mkBtn = (label, on, fn) => {
const b = document.createElement('button');
b.textContent = label;
if (on) b.className = 'on';
b.onclick = fn;
box.appendChild(b);
};
if (state.sort === 'artist' || state.sort === 'title') {
mkBtn('全', !state.kana, () => { state.kana = ''; buildJumpBar(); apply(); });
for (const row of KANA_ROWS) {
mkBtn(row, state.kana === row, () => {
state.kana = state.kana === row ? '' : row; buildJumpBar(); apply();
});
}
return;
}
if (state.sort === 'pop') {
mkBtn('全て', !state.band, () => { state.band = ''; buildJumpBar(); apply(); });
for (const [lo, hi] of POP_BANDS) {
const key = lo + '-' + hi;
const label = hi >= 999999 ? lo + '位〜' : lo + '〜' + hi + '位';
mkBtn(label, state.band === key, () => {
state.band = state.band === key ? '' : key; buildJumpBar(); apply();
});
}
mkBtn('順位なし', state.band === 'none', () => {
state.band = state.band === 'none' ? '' : 'none'; buildJumpBar(); apply();
});
return;
}
if (state.sort === 'code') {
mkBtn('全て', !state.band, () => { state.band = ''; buildJumpBar(); apply(); });
for (const b of CODE_BANDS) {
mkBtn(b.label, state.band === b.key, () => {
state.band = state.band === b.key ? '' : b.key; buildJumpBar(); apply();
});
}
return;
}
if (state.sort === 'new') {
mkBtn('全て', !state.period, () => { state.period = ''; buildJumpBar(); apply(); });
for (const p of PERIODS) {
const label = p.length === 4 ? p + '年' :
p === 'unknown' ? '配信日不明' : p.slice(0, 4) + '年' + (+p.slice(5, 7)) + '月';
mkBtn(label, state.period === p, () => {
state.period = state.period === p ? '' : p; buildJumpBar(); apply();
});
}
}
}
let CODE_BANDS = [];
let PERIODS = [];
let POP_BANDS = [];
function computeJumpSets() {
const bands = new Set();
for (const g of GROUPS) bands.add(codeBandLabel(g));
const coarse = new Map();
for (const l of bands) {
if (l.startsWith('DAM')) coarse.set(l, { key: l, label: l, ord: 100 + parseInt(l.slice(4), 10) });
else if (l.includes('旧番号')) coarse.set(l, { key: l, label: 'JOY 旧番号（〜4桁）', ord: 0 });
else if (l.includes('5桁')) coarse.set('J5:' + l.charAt(9),
{ key: 'J5:' + l.charAt(9), label: 'JOY ' + l.charAt(9) + 'xxxx帯（5桁）', ord: 10 + +l.charAt(9) });
else coarse.set('J6:' + l.charAt(9),
{ key: 'J6:' + l.charAt(9), label: 'JOY ' + l.charAt(9) + 'xxxxx帯', ord: 20 + +l.charAt(9) });
}
CODE_BANDS = [...coarse.values()].sort((a, b) => a.ord - b.ord);
const cand = [[1, 100], [101, 500], [501, 1000], [1001, 2000], [2001, 3000],
[3001, 5000], [5001, 999999]];
POP_BANDS = cand.filter(([lo, hi]) => GROUPS.some(g => g.pop && g.pop >= lo && g.pop <= hi));
const months = new Map();
for (const g of GROUPS) if (g.dist) {
const m = g.dist.slice(0, 7);
months.set(m, (months.get(m) || 0) + 1);
}
const sorted = [...months.keys()].sort().reverse();
PERIODS = sorted.slice(0, 12);
const restYears = [...new Set(sorted.slice(12).map(m => m.slice(0, 4)))];
PERIODS.push(...restYears);
if (GROUPS.some(g => !g.dist)) PERIODS.push('unknown');
}

/* ---------- 入力候補 ---------- */
function hideSuggest() { $('#suggest').style.display = 'none';}
function showSuggest() {
const raw = $('#q').value;
const q = norm(raw);
const box = $('#suggest');
if (!q || /^[0-9-]+$/.test(raw.trim())) { hideSuggest(); return;}
const artists = new Map(), titles = [];
for (const g of GROUPS) {
if (state.svc!== 'all' && g.svc!== +state.svc) continue;
if ((g.nartist.startsWith(q) || g.nakana.startsWith(q)) &&!artists.has(g.nartist)) artists.set(g.nartist, g);
if ((g.ntitle.startsWith(q) || g.nbkana.startsWith(q)) && titles.length < 30) titles.push(g);
if (artists.size >= 4 && titles.length >= 6) break;
}
const items = [];
for (const g of [...artists.values()].slice(0, 4)) items.push({ kind: 'a', label: g.artist, sub: 'アーティスト', q: g.artist});
for (const g of titles.slice(0, 6)) {
if (items.length >= 9) break;
items.push({ kind: 't', label: g.title, sub: g.artist + ' ・ ' + SVC_NAME[g.svc] + ' ' + g.primary[1], q: g.title});
}
if (!items.length) { hideSuggest(); return;}
box.innerHTML = '';
for (const it of items) {
const d = document.createElement('div');
d.className = 'sg';
d.innerHTML = `<span class="tag ${it.kind === 'a'? 'a': ''}">${it.kind === 'a'? '歌手': '曲'}</span><span class="lb"></span><span class="sub"></span>`;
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
let pool = GROUPS;
if (state.svc!== 'all') pool = pool.filter(g => g.svc === +state.svc);
const picked = new Set(), out = [];
while (out.length < 30 && picked.size < pool.length) {
const i = Math.floor(Math.random() * pool.length);
if (picked.has(i)) continue;
picked.add(i);
out.push(pool[i]);
}
const g2 = $('#drawGrid');
g2.innerHTML = '';
out.forEach((g, i) => {
const r = g.primary;
const d = document.createElement('div');
d.className = 'card';
d.innerHTML = `<div class="no">No.${i + 1} ・ ${SVC_NAME[g.svc]} ・ ${r._type}</div>
<div class="cd svc${g.svc}">${r[1]}</div><div class="ti"></div><div class="ar"></div>
<div class="vers"></div><button class="vadd">＋ リストに入れる</button>`;
d.querySelector('.ti').textContent = g.title;
d.querySelector('.ar').textContent = g.artist;
const ve = d.querySelector('.vers');
if (g.versions.length > 1) ve.textContent = versionsLine(g); else ve.remove();
d.querySelector('.vadd').onclick = e => { e.stopPropagation(); addToList(r);};
d.onclick = () => showDetail(g);
g2.appendChild(d);
});
$('#searchView').style.display = 'none';
$('#listView').style.display = 'none';
$('#worksView').style.display = 'none';
$('#funcView').style.display = 'none';
$('#drawView').style.display = 'block';
window.scrollTo(0, 0);
}

/* ---------- 作品ビュー ---------- */
function openWorks() {
const counts = new Map();
for (const g of GROUPS) {
if (state.svc!== 'all' && g.svc!== +state.svc) continue;
if (g.tieup) counts.set(g.tieup, (counts.get(g.tieup) || 0) + 1);
}
const list = [...counts.entries()].sort((a, b) => b[1] - a[1]);
const el = $('#worksList');
el.innerHTML = '';
const wq = norm($('#worksQ').value || '');
let shown = 0;
for (const [w, c] of list) {
if (wq &&!norm(w).includes(wq)) continue;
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
$('#listView').style.display = 'none';
$('#funcView').style.display = 'none';
$('#worksView').style.display = 'block';
window.scrollTo(0, 0);
}
function closeWorks() {
$('#worksView').style.display = 'none';
$('#searchView').style.display = 'block';
}

/* ---------- 機能番号・テスト（静的リファレンス） ---------- */
const FUNCS = [
[0, '32000', '通信カラオケ機器のご利用条件', 'テスト・案内'],
[0, '32623', '音質ガイド（スピーカー左右出力・ウーファー・ツィーター出力確認）', 'テスト'],
[0, '32628', 'スーパーツィーターチェック用テストトーン', 'テスト'],
[0, '32678', '位相確認用テストトーン', 'テスト'],
[0, '32683', 'プロジェクター調整用テストパターン', 'テスト'],
[0, '32684', '映像遅延レベル測定', 'テスト'],
[1, '5793-01', '第一興商 社歌', '隠し曲'],
[1, '9999-99', '予約全削除（予約されている楽曲を一括消去）', '機能'],
[1, '8000-01', '採点機能選択', '機能'],
[1, '8000-02', '採点・接待モード（甘めの点数が出やすい）', '機能'],
[1, '8000-11', 'ランダム自動選曲（ヒットソング）', '機能'],
[1, '8000-12', 'ランダム自動選曲（POP）', '機能'],
[1, '8000-13', 'ランダム自動選曲（演歌）', '機能'],
[1, '8000-30', '消費カロリー履歴', '機能'],
[1, '8000-32', 'ボーナスゲーム表示', '機能'],
[1, '8000-99', '採点結果履歴表示', '機能'],
[1, '8100-01', '個別採点コンテンツ（元祖！採点倶楽部 等）', '機能'],
];
function openFuncs() {
const el = $('#funcList');
el.innerHTML = '';
for (const [svc, code, title, kind] of FUNCS) {
const d = document.createElement('div');
d.className = 'saved-row';
d.innerHTML = `<div class="code svc${svc}"><small>${SVC_NAME[svc]} ・ ${kind}</small>${code}</div>
<div class="meta"><div class="title"></div></div>
<button class="vadd">＋ リストに入れる</button>`;
d.querySelector('.title').textContent = title;
d.querySelector('.vadd').onclick = () => {
const fake = [svc, code, title, '', '', '', null, '', null, '', 0, '', ''];
fake._type = kind;
addToList(fake);
};
el.appendChild(d);
}
$('#searchView').style.display = 'none';
$('#drawView').style.display = 'none';
$('#worksView').style.display = 'none';
$('#listView').style.display = 'none';
$('#funcView').style.display = 'block';
window.scrollTo(0, 0);
}
$('#funcBtn').onclick = openFuncs;
$('#funcBack').onclick = () => {
$('#funcView').style.display = 'none';
$('#searchView').style.display = 'block';
};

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
state.band = '';
state.period = '';
document.querySelectorAll('#sortRow button').forEach(x => x.classList.toggle('on', x === b));
buildJumpBar();
apply();
});
const onFilterClick = e => {
const b = e.target.closest('button'); if (!b) return;
const f = b.dataset.f;
if (state.filters.has(f)) state.filters.delete(f); else state.filters.add(f);
b.classList.toggle('on');
apply();
};
$('#filterRow').addEventListener('click', onFilterClick);
$('#genreRow').addEventListener('click', onFilterClick);
$('#decadeRow').addEventListener('click', e => {
const b = e.target.closest('button'); if (!b) return;
state.decade = state.decade === b.dataset.d? '': b.dataset.d;
document.querySelectorAll('#decadeRow button').forEach(x =>
x.classList.toggle('on', x.dataset.d === state.decade));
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
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideSuggest();});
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
$('#worksBtn').onclick = openWorks;
$('#worksBack').onclick = closeWorks;
let wqTimer = null;
$('#worksQ').addEventListener('input', () => {
clearTimeout(wqTimer);
wqTimer = setTimeout(() => { const v = $('#worksQ').value; openWorks(); $('#worksQ').value = v; $('#worksQ').focus();}, 200);
});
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
