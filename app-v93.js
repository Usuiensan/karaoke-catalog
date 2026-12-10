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
let GROUP_BY_CODE = new Map();
let state = { svc: 'all', q: '', sort: 'pop', kana: '', shown: 200,
filters: new Set(), decade: '', tieup: '', band: '', period: '', machine: '', genre: '' };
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
s = s.replace(/【[^】]*】/g, '');
s = s.replace(/\[[^\]]*\]/g, '');
s = s.replace(/［[^］]*］/g, '');
s = s.replace(/[（(][^（）()]*?(本人映像|本人歌唱|アニメ映像|ライブ映像|生演奏|生音|デュエット|ガイドボーカル|ボーカルアシスト|ギタナビ|カラオケ映像|まま音|インスト|オフボーカル)[^（）()]*?[）)]/g, '');
return s.trim();
}
function versionType(r) {
const t = r[2];
if (t.includes('サビカラ')) return 'サビカラ';
if (t.includes('レコおと')) return 'レコおと';
if (t.includes('ショートバージョン')) return 'ショートバージョン';
if (t.includes('本人映像') || (r[10] & 1)) return '本人映像';
if (t.includes('アニメ映像') || t.includes('アニメカラオケ') || (r[10] & 2)) return 'アニメ映像';
if (t.includes('ライブ映像') || t.includes('LIVEカラオケ') || (r[10] & 4)) return 'ライブ映像';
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
function versionLabel(r) {
/* 認識したタグは全部並べる。単一ラベルに圧縮すると
   本人映像+生音 のような複合バージョンの区別が消えるため。 */
const t = r[2];
const tags = [];
const known = ['キッズ映像', '本人歌唱映像', '本人映像', 'アニメ映像', 'アニメカラオケ',
'LIVE映像', 'ライブ映像', 'LIVEカラオケ', 'ビデオクリップ', 'サビカラ', 'レコおと',
'生音', 'プロオケ', '良音', '名演', 'オリカラ', '生演奏', 'まま音', '本人歌唱',
'ガイドボーカル入り', 'ガイドボーカル', 'ボーカルアシスト', 'ギタナビ', 'デュエット',
'インスト', 'オフボーカル', 'うたいり'];
for (const k of known) {
if (!t.includes(k)) continue;
if (tags.some(x => x.includes(k))) continue;
tags.push(k);
}
if ((r[10] & 1) && !tags.some(x => x.includes('本人映像'))) tags.unshift('本人映像');
if ((r[10] & 2) && !tags.some(x => x.includes('アニメ'))) tags.push('アニメ映像');
if ((r[10] & 16) && !tags.includes('生音')) tags.push('生音');
if (!tags.length) {
const base = versionType(r);
if (base !== '通常') tags.push(base);
}
if (/TVサイズ|テレビサイズ|TV Size|TV size|TV-Size/.test(t)) tags.push('TVサイズ');
else if (/ショートバージョン|ショートver|Short Ver/i.test(t)) tags.push('ショート');
else if (/フルバージョン|フルサイズ/.test(t)) tags.push('フル');
else if (/ワンコーラス|1コーラス/.test(t)) tags.push('ワンコーラス');
return tags.length ? tags.join('・') : '通常';
}
const TYPE_PRIORITY = { '本人映像': 0, 'アニメ映像': 1, 'ライブ映像': 2, '本人歌唱': 3,
'まま音': 4, 'オリカラ': 5, '生演奏': 6, '生音': 7, 'プロオケ': 8, '通常': 9,
'デュエット': 10, '本人映像・うたいり': 11, 'ガイドボーカル': 12, 'ギタナビ': 13,
'ボーカルアシスト': 14, '旧UGA': 15, 'スゴオト': 16, '中国語版': 17, '韓国語版': 18,
'レコおと': 9.5, 'ショートバージョン': 18.5, 'サビカラ': 19 };
const FEAT_RE = /(\s*(?:feat\.?|ft\.?|with|duet with)\s*).*$/i;
const KNOWN_TAG_RE = /本人映像|本人歌唱|アニメ映像|アニメカラオケ|ライブ映像|LIVE|生演奏|生音|デュエット|ガイドボーカル|ボーカルアシスト|ギタナビ|カラオケ映像|まま音|インスト|オフボーカル|TVサイズ|テレビサイズ|ショート|フルバージョン|フルサイズ|ワンコーラス|サビカラ|キッズ映像|レコおと|プロオケ|オリカラ|名演|良音|うたいり|ビデオクリップ/i;
function titleCanon(t) {
let x = baseTitle(t);
x = x.replace(/[（(]([^（）()]*)[）)]/g, (m, c) => KNOWN_TAG_RE.test(c) ? '' : m);
x = x.replace(/【([^】]*)】/g, (m, c) => KNOWN_TAG_RE.test(c) ? '' : m);
x = x.replace(/〈([^〉]*)〉/g, (m, c) => KNOWN_TAG_RE.test(c) ? '' : m);
let c = norm(x);
c = c.replace(/(fullversion|フルバージョン|tvサイズ|テレビサイズ)$/, '');
return c || norm(t);
}
function artistCanon(a) { return norm(a); }
function decodeLiteralUnicode() {
/* データの一部に \u003c のようなリテラル表記が混入しているため復号する */
for (const r of SONGS) for (let i = 0; i < r.length; i++) {
if (typeof r[i] === 'string' && r[i].includes('\\u'))
r[i] = r[i].replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
}
function buildGroups() {
decodeLiteralUnicode();
/* 名寄せ: 正規化キー（曲名・歌手の表記ゆれを吸収）＋読み仮名キーで同一楽曲を
   サービス横断で1グループに統合する（union-find） */
const parent = new Int32Array(SONGS.length);
for (let i = 0; i < parent.length; i++) parent[i] = i;
const find = x => { while (parent[x]!== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
const union = (a, b) => { const ra = find(a), rb = find(b); if (ra!== rb) parent[ra] = rb; };
const keyMap = new Map();
SONGS.forEach((r, i) => {
const k = titleCanon(r[2]) + '|' + artistCanon(r[4]);
if (keyMap.has(k)) union(i, keyMap.get(k)); else keyMap.set(k, i);
if (r[3] && r[5]) {
const kk = '♪' + norm(r[3]) + '|' + norm(r[5]);
if (keyMap.has(kk)) union(i, keyMap.get(kk)); else keyMap.set(kk, i);
}
});
const map = new Map();
SONGS.forEach((r, i) => {
const root = find(i);
if (!map.has(root)) map.set(root, { versions: [] });
map.get(root).versions.push(r);
});
GROUPS = [];
for (const g of map.values()) {
for (const r of g.versions) r._type = versionLabel(r);
g.versions.sort((a, b) => ((TYPE_PRIORITY[a._type.split('・')[0]] ?? 99) - (TYPE_PRIORITY[b._type.split('・')[0]] ?? 99)) ||
(a[8]?? 1e9) - (b[8]?? 1e9) || a[1].localeCompare(b[1]));
g.primary = g.versions[0];
g.svc = g.primary[0];
g.svcs = [...new Set(g.versions.map(r => r[0]))];
g.title = baseTitle(g.primary[2]);
g.artist = g.primary[4];
g.pop = Math.min(...g.versions.map(r => r[8]?? 1e9));
if (g.pop >= 1e9) g.pop = null;
g.dist = g.versions.map(r => r[7] || '').sort().pop() || '';
g.tieup = workName(g.primary) || (g.versions.find(r => workName(r))? workName(g.versions.find(r => workName(r))): '');
g.first = (g.versions.find(r => r[11] && r._type !== 'サビカラ') || {})[11] || '';
g.ntitle = norm(g.title);
g.nbkana = norm(baseTitle(kanaOf(g.primary)));
g.nartist = norm(g.artist);
g.nakana = norm(artistKanaOf(g.primary));
g.ntieup = norm(g.tieup);
g.nfirst = norm(g.first);
g.popKey = g.pop?? 1e9;
g.year = parseInt((g.dist || '').slice(0, 4), 10) || 0;
g.bandLabel = codeBandLabel(g);
const cp = g.primary[1].split('-');
g.codeKey = g.svc * 1e12 + (g.svc === 1? (+cp[0]) * 100 + (+cp[1] || 0): parseInt(g.primary[1], 10) || 0);
g.aKey = kanaGroup(g.nakana) + '|' + smallToFull(g.nakana);
g.tKey = kanaGroup(g.nbkana) + '|' + smallToFull(g.nbkana);
GROUPS.push(g);
}
GROUP_BY_CODE = new Map();
for (const g of GROUPS) for (const r of g.versions) GROUP_BY_CODE.set(r[0] + ':' + r[1], g);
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
let db; try { db = await idbOpen(); } catch (e) { return undefined; }
return new Promise(res => {
const rq = db.transaction('kv').objectStore('kv').get(key);
rq.onsuccess = () => res(rq.result);
rq.onerror = () => res(undefined);
});
}
async function idbSet(key, val) {
let db; try { db = await idbOpen(); } catch (e) { return; }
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
const bundle = await idbGet('bundle');
const cachedVer = bundle ? bundle.version : await idbGet('version');
const cachedRows = bundle ? bundle.songs : await idbGet('songs');
if (idx && cachedVer === idx.version && Array.isArray(cachedRows)) {
SONGS = cachedRows; finishLoad(idx); return;
}
if (!idx) {
if (Array.isArray(cachedRows)) { SONGS = cachedRows; finishLoad({ version: cachedVer || 'offline'}); return;}
msg.textContent = 'データを取得できませんでした（通信が必要です）';
return;
}
let done = 0;
let parts;
try {
parts = await Promise.all(idx.files.map(async f => {
const r = await fetch(`data/${f}?v=${idx.version}`);
if (!r.ok) throw new Error('fetch ' + f);
const part = await r.json();
done++;
msg.textContent = `目録を読み込んでいます… ${done}/${idx.files.length}`;
bar.style.width = Math.round(done / idx.files.length * 100) + '%';
return part;
}));
} catch (e) {
if (Array.isArray(cachedRows)) { SONGS = cachedRows; finishLoad({ version: cachedVer || 'offline' }); return; }
msg.textContent = 'データを取得できませんでした（通信が必要です）';
return;
}
const all = [];
for (const part of parts) for (const row of part) all.push(row);
SONGS = all;
idbSet('bundle', { version: idx.version, songs: all });
finishLoad(idx);
}
function syncUrl() {
try {
const p = new URLSearchParams();
const bookOpenNow = $('#bookView').classList.contains('open');
const listOpenNow = $('#listView').style.display === 'block';
if (bookOpenNow) { p.set('view', 'book'); p.set('bsort', bookSort); p.set('page', String(bookSpreadIdx + 1)); }
else if (listOpenNow) p.set('view', 'list');
else if ($('#funcView').style.display === 'block') p.set('view', 'funcs');
if (state.svc !== 'all') p.set('svc', state.svc);
if (state.sort !== 'pop') p.set('sort', state.sort);
if (state.kana) p.set('kana', state.kana);
if (state.filters.size) p.set('filters', [...state.filters].join(','));
if (state.decade) p.set('decade', state.decade);
if (state.tieup) p.set('tieup', state.tieup);
if (state.band) p.set('band', state.band);
if (state.period) p.set('period', state.period);
if (state.machine) p.set('machine', state.machine);
if (state.genre) p.set('genre', state.genre);
if (state.q) p.set('q', state.q);
const h = p.toString();
history.replaceState(history.state, '', h? '#' + h: location.pathname + location.search);
} catch (e) { /* noop */ }
}
function restoreFromUrl() {
if (!location.hash || location.hash.length < 2) return;
let p;
try { p = new URLSearchParams(location.hash.slice(1)); } catch (e) { return; }
const m = p.get('machine');
if (m) { state.machine = m; $('#machineSel').value = m; }
const gn = p.get('genre');
if (gn) { state.genre = gn; $('#genreSel').value = gn; }
if (p.get('svc') === '0' || p.get('svc') === '1') state.svc = p.get('svc');
if (['pop','code','artist','title','new'].includes(p.get('sort'))) state.sort = p.get('sort');
state.kana = p.get('kana') || '';
state.filters = new Set((p.get('filters') || '').split(',').filter(Boolean));
state.decade = p.get('decade') || '';
state.tieup = p.get('tieup') || '';
state.band = p.get('band') || '';
state.period = p.get('period') || '';
const q = p.get('q');
if (q) { state.q = q; $('#q').value = q; }
apply();
const view = p.get('view');
if (view === 'book') {
const bs = p.get('bsort');
if (bs === 'pop' || bs === 'code' || bs === 'artist' || bs === 'title') {
bookSort = bs;
$('#bookSortArtist').classList.toggle('on', bs === 'artist');
$('#bookSortPop').classList.toggle('on', bs === 'pop');
$('#bookSortCode').classList.toggle('on', bs === 'code');
$('#bookSortTitle').classList.toggle('on', bs === 'title');
}
openBook();
const pg = parseInt(p.get('page') || '1', 10);
if (pg > 1 && bookStarts.length) {
bookSpreadIdx = Math.min(pg - 1, bookStarts.length - 1);
renderSpread();
buildBookTabs();
}
} else if (view === 'list') {
openList();
} else if (view === 'funcs') {
openFuncs();
}
}
function finishLoad(idx) {
decodeLiteralUnicode();
$('#verTxt').textContent = 'データ ' + (idx.version || '');
const fc = $('#footCounts');
if (fc && idx.counts) {
const d = String(idx.version || '').slice(0, 10);
fc.textContent = 'データ出典: JOYSOUND.com / clubdam.com の公開検索情報（' + d + ' 時点）';
$('#footCounts2').textContent = '収録 JOYSOUND ' + idx.counts.joy.toLocaleString() + '件 / DAM ' + idx.counts.dam.toLocaleString() + '件（拡充中）・同じ曲はバージョンをまとめて表示';
}
for (const r of SONGS) {
r[14] = norm(r[2]); r[15] = norm(kanaOf(r)); r[16] = norm(r[4]); r[17] = norm(artistKanaOf(r));
r[18] = norm(r[9]); r[19] = norm(r[11]);
r._gset = r[13]? new Set(r[13].split(',')): null;
}
buildGroups();
$('#loading').style.display = 'none';
updateListBtn();
apply();
restoreFromUrl();
setTimeout(() => { computeJumpSets(); buildJumpBar();}, 30);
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
case 'honnin': return (r[10] & 1) > 0 || r[2].includes('本人映像');
case 'anime': return (r[10] & 2) > 0 || r[2].includes('アニメ映像') || r[2].includes('アニメカラオケ');
case 'live': return (r[10] & 4) > 0 || r[2].includes('ライブ映像') || r[2].includes('LIVE映像') || r[2].includes('LIVEカラオケ');
case 'namaoto': return (r[10] & 16) > 0 || r[2].includes('生音');
case 'duet': return (r[10] & 8) > 0 || r[2].includes('デュエット');
case 'guide': return (r[10] & 32) > 0 || r[2].includes('ガイドボーカル');
case 'kids': return (r[10] & 64) > 0 || r[2].includes('キッズ映像');
case 'new': return (r[10] & 128) > 0 || isRecent(r);
case 'medley': return r[2].includes('メドレー');
}
return true;
}
function isRecent(r) {
if (!r[7]) return false;
const d = new Date(r[7]);
const now = new Date();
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
if (r._gset) for (const g of r._gset) b.push(g);
return b;
}
const JOY_MACHINES = ['WAGON2', 'WAGON', 'FESTA2', 'FESTA', '健康王国DX', 'X1 GOLD', 'X1', 'X1 RED', 'MAX GO', 'MAX2', 'MAX', 'f1', '響Ⅱ', '響', 'fR'];
const DAM_MACHINES = ['LIVE DAM WAO!'];
function machineOk(r) {
if (!state.machine) return true;
if (!r[20]) return false;
if (state.machine === '__joy_all') return r[20].some(m => JOY_MACHINES.includes(m));
if (state.machine === '__dam_all') return r[20].some(m => DAM_MACHINES.includes(m));
return r[20].includes(state.machine);
}
function filtered() {
let list = sortedGroups();
if (state.svc!== 'all' || state.machine || state.filters.size) list = list.filter(g => versOf(g).length);
if ((state.sort === 'artist' || state.sort === 'title') && state.kana) {
const chars = KANA_MAP[state.kana] || state.kana;
const useTitle = state.sort === 'title';
list = list.filter(g => chars.includes(smallToFull((useTitle ? g.nbkana : g.nakana).charAt(0))));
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
const isCode = /^[0-9-]+$/.test(state.q.trim().normalize('NFKC'));
list = list.filter(g => {
if (isCode) return g.versions.some(r => r[1].replace('-', '').startsWith(q));
return g.ntitle.includes(q) || g.nbkana.includes(q) || g.nartist.includes(q) ||
g.nakana.includes(q) || g.ntieup.includes(q) || g.nfirst.includes(q) ||
g.versions.some(r => [14,15,16,17,18,19].some(i => r[i] && r[i].includes(q)));
});
}
if (state.tieup) list = list.filter(g => g.tieup === state.tieup);
if (state.genre) list = list.filter(g => g.versions.some(r => r._gset && r._gset.has(state.genre)));
if (state.decade) {
list = list.filter(g => {
if (!g.year) return false;
if (state.decade === 'old') return g.year < 1990;
return Math.floor(g.year / 10) * 10 === +state.decade;
});
}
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
const rp = dispPrimary(g);
const c = rp[1];
if (rp[0] === 1) {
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
const SMALL_KANA = { 'ァ': 'ア', 'ィ': 'イ', 'ゥ': 'ウ', 'ェ': 'エ', 'ォ': 'オ',
'ッ': 'ツ', 'ャ': 'ヤ', 'ュ': 'ユ', 'ョ': 'ヨ', 'ヮ': 'ワ', 'ヵ': 'カ', 'ヶ': 'ケ'};
function smallToFull(s) { return s.replace(/[ァィゥェォッャュョヮヵヶ]/g, c => SMALL_KANA[c]);}
const SORTED_CACHE = {};
function sortedGroups() {
const by = state.sort;
if (SORTED_CACHE[by]) return SORTED_CACHE[by];
const cmp = {
pop: (a, b) => a.popKey - b.popKey || a.codeKey - b.codeKey,
code: (a, b) => a.codeKey - b.codeKey || (a.tKey < b.tKey? -1: a.tKey > b.tKey? 1: 0),
artist: (a, b) => (a.aKey < b.aKey? -1: a.aKey > b.aKey? 1: 0) || (a.tKey < b.tKey? -1: a.tKey > b.tKey? 1: 0),
title: (a, b) => (a.tKey < b.tKey? -1: a.tKey > b.tKey? 1: 0) || (a.aKey < b.aKey? -1: a.aKey > b.aKey? 1: 0),
new: (a, b) => (a.dist < b.dist? 1: a.dist > b.dist? -1: 0) || a.popKey - b.popKey,
}[by];
const arr = GROUPS.slice().sort(cmp);
SORTED_CACHE[by] = arr;
return arr;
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
curList = filtered();
syncUrl();
state.shown = 200;
render();
}
function chipsFor(g) {
const r = dispPrimary(g);
const c = [];
if (g.pop) c.push('人気' + g.pop + '位圏');
if (r[6]!== null && r[6]!== undefined && r[6]!== '') c.push('キー ' + (r[6] > 0? '+' + r[6]: r[6]));
if (g.dist) c.push('配信 ' + g.dist);
for (const b of flagBadges(r)) c.push(b);
return c.join(' ・ ');
}
function versionsLine(g) {
return versOf(g).map(r => r._type + ' ' + r[1]).join(' ／ ');
}
let renderedCount = 0;
let lastGroupLabel = null;
function appendSlice() {
const el = $('#list');
const frag = document.createDocumentFragment();
const to = Math.min(state.shown, curList.length);
for (let i = renderedCount; i < to; i++) {
const g = curList[i];
const gl = groupLabelFor(g);
if (gl!== lastGroupLabel) {
lastGroupLabel = gl;
const h = document.createElement('div');
h.className = 'cat-head';
h.textContent = gl;
frag.appendChild(h);
}
const r = dispPrimary(g);
const d = document.createElement('div');
d.className = 'row';
d.innerHTML = `<div class="code svc${r[0]}"><small>${SVC_NAME[r[0]]}</small>${r[1]}</div>
<div class="meta"><div class="title"></div><div class="artist"></div>
<div class="first"></div><div class="tieup"></div><div class="vers"></div>
<div class="chips"></div></div>
<button class="addbtn" title="リストに入れる">＋</button>`;
d.querySelector('.chips').textContent = chipsFor(g);
d.querySelector('.title').textContent = g.title;
d.querySelector('.artist').textContent = g.artist;
const fe = d.querySelector('.first');
if (g.first) fe.textContent = '♪ ' + g.first; else fe.remove();
const te = d.querySelector('.tieup');
if (g.tieup) te.textContent = '📺 ' + g.tieup; else te.remove();
const ve = d.querySelector('.vers');
if (versOf(g).length > 1) ve.textContent = versionsLine(g); else ve.remove();
d.querySelector('.addbtn').onclick = e => { e.stopPropagation(); addToList(r);};
d.tabIndex = 0; d.onclick = () => showDetail(g);
d.onkeydown = e => { if (e.key === 'Enter') showDetail(g); };
frag.appendChild(d);
}
renderedCount = to;
el.appendChild(frag);
$('#more').style.display = curList.length > renderedCount? '': 'none';
}
function render() {
const totalVer = curList.reduce((n, g) => n + versOf(g).length, 0);
$('#count').textContent = curList.length.toLocaleString() + ' 曲（全' +
totalVer.toLocaleString() + 'バージョン）' +
(state.sort === 'pop'? '（人気順は順位取得済みの曲が先頭）': '');
$('#list').innerHTML = '';
renderedCount = 0;
lastGroupLabel = null;
appendSlice();
}
function renderMore() { appendSlice();}
/* スクロールで自動で続きを読み込む（遅延読み込み） */
let scrollTick = false;
window.addEventListener('scroll', () => {
if (scrollTick) return;
scrollTick = true;
requestAnimationFrame(() => {
scrollTick = false;
if ($('#searchView').style.display === 'none') return;
if (curList.length <= renderedCount) return;
if (window.scrollY + window.innerHeight > document.body.scrollHeight - 1400) {
state.shown += 400;
renderMore();
}
});
}, { passive: true });

/* ---------- 詳細 ---------- */
function showDetail(g) {
const rows = [
['サービス', [...new Set(versOf(g).map(r => SVC_NAME[r[0]]))].join('／')],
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
for (const r of versOf(g)) {
const d = document.createElement('div');
d.className = 'vrow';
d.innerHTML = `<span class="vtype"></span>
<span class="vcode svc${r[0]}">${r[1]}</span>
<span class="vmeta"></span><button class="vadd">＋ リストに入れる</button>`;
d.querySelector('.vtype').textContent = r._type;
const meta = [];
if (r[2] && r[2] !== g.title) meta.push(r[2]);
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
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDetail(); });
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
function saveList(list) { try { localStorage.setItem(LIST_KEY, JSON.stringify(list)); } catch (e) { toast('保存に失敗しました'); } }
const TRASH_KEY = 'karaoke-saved-trash-v1';
function loadTrash() {
try { return JSON.parse(localStorage.getItem(TRASH_KEY) || '[]');}
catch (e) { return [];}
}
function saveTrash(t) { try { localStorage.setItem(TRASH_KEY, JSON.stringify(t)); } catch (e) { toast('保存に失敗しました'); } }
function moveToTrash(x) {
const t = loadTrash();
t.unshift(x);
saveTrash(t);
}
function addToList(r) {
const list = loadList();
if (list.some(x => x.svc === r[0] && x.code === r[1])) {
toast('すでにリストに入っています');
return;
}
list.push({ svc: r[0], code: r[1], type: r._type || versionLabel(r),
title: baseTitle(r[2]), artist: r[4]});
saveList(list);
updateListBtn();
toast(`リストに追加: ${SVC_NAME[r[0]]} ${r[1]}`);
}
function updateListBtn() {
const label = `🧾 リスト (${loadList().length})`;
$('#listBtn').textContent = label;
const bb = $('#bookListBtn');
if (bb) bb.textContent = label;
}
const FUNCS = [
[0, '0000', '管理者設定画面 ※バッテリーマーク連打の場合もあるらしい'],
[0, '32000', '通信カラオケ機器のご利用条件'],
[0, '32623', '音質ガイド（スピーカー左右出力・ウーファー・ツィーター出力確認）'],
[0, '32628', 'スーパーツィーターチェック用テストトーン'],
[0, '32678', '位相確認用テストトーン'],
[0, '32683', 'プロジェクター調整用テストパターン'],
[0, '32684', '映像遅延レベル測定'],
[1, '5793-01', '第一興商 社歌'],
[1, '9999-99', '予約全削除（予約されている楽曲を一括消去）'],
[1, '8000-01', '採点機能選択'],
[1, '8000-02', '採点・接待モード（甘めの点数が出やすい）'],
[1, '8000-11', 'ランダム自動選曲（ヒットソング）'],
[1, '8000-12', 'ランダム自動選曲（POP）'],
[1, '8000-13', 'ランダム自動選曲（演歌）'],
[1, '8000-30', '消費カロリー履歴'],
[1, '8000-32', 'ボーナスゲーム表示'],
[1, '8000-99', '採点結果履歴表示'],
[1, '8100-01', '個別採点コンテンツ（元祖！採点倶楽部 等）'],
];
function openFuncs() {
setTimeout(syncUrl, 0);
const el = $('#funcList');
el.innerHTML = '';
let lastSvc = -1;
for (const [svc, code, title] of FUNCS) {
if (svc!== lastSvc) {
lastSvc = svc;
const h = document.createElement('div');
h.className = 'func-sec';
h.textContent = SVC_NAME[svc];
el.appendChild(h);
}
const d = document.createElement('div');
d.className = 'saved-row';
d.innerHTML = '<div class="code svc' + svc + '">' + code + '</div>' +
'<div class="meta"><div class="title"></div></div>' +
'<button class="vadd">＋ リストに入れる</button>';
d.querySelector('.title').textContent = title;
d.querySelector('.vadd').onclick = () => {
const fake = [svc, code, title, '', title, '', null, '', null, '', 0, '', ''];
fake._type = '';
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
function closeFuncs() {
$('#funcView').style.display = 'none';
$('#searchView').style.display = 'block';
syncUrl();
}
$('#funcsBtn').onclick = () => { openFuncs(); pushNav('funcs'); };
$('#funcBack').onclick = () => {
if (history.state && history.state.view === 'funcs') { history.back(); return; }
closeFuncs();
};
function openList() {
setTimeout(syncUrl, 0);
const list = loadList();
const el = $('#savedList');
el.innerHTML = '';
if (!list.length) {
el.innerHTML = '<div class="empty">まだ何も入っていません。曲の「＋」や詳細から追加できます。</div>';
} else {
list.forEach((x, i) => {
const d = document.createElement('div');
d.className = 'saved-row';
d.innerHTML = `<div class="main"><div class="meta"><div class="title"></div><div class="artist"></div></div></div>
<button class="del">削除</button>`;
d.querySelector('.main').appendChild(codesEl(x));
d.querySelector('.title').textContent = x.title;
d.querySelector('.artist').textContent = x.artist;
d.querySelector('.del').onclick = () => {
const l = loadList();
const j = l.findIndex(y => y.svc === x.svc && y.code === x.code);
const [rm] = j >= 0 ? l.splice(j, 1) : [];
if (rm) moveToTrash(rm);
saveList(l);
updateListBtn();
openList();
};
el.appendChild(d);
});
}
const trash = loadTrash();
if (trash.length) {
const hd = document.createElement('div');
hd.className = 'trash-sec';
hd.textContent = '削除済み (' + trash.length + ')';
el.appendChild(hd);
trash.forEach((x, i) => {
const d = document.createElement('div');
d.className = 'saved-row';
d.innerHTML = '<div class="main"><div class="meta"><div class="title"></div><div class="artist"></div></div></div>' +
'<button class="restore">戻す</button><button class="purge">完全に消す</button>';
d.querySelector('.main').appendChild(codesEl(x));
d.querySelector('.title').textContent = x.title;
d.querySelector('.artist').textContent = x.artist;
d.querySelector('.restore').onclick = () => {
const t = loadTrash();
const j = t.findIndex(y => y.svc === x.svc && y.code === x.code);
const [back] = j >= 0 ? t.splice(j, 1) : [];
saveTrash(t);
if (back) {
const l = loadList();
if (!l.some(y => y.svc === back.svc && y.code === back.code)) { l.push(back); saveList(l); }
}
updateListBtn();
openList();
};
d.querySelector('.purge').onclick = () => {
const t = loadTrash();
const j = t.findIndex(y => y.svc === x.svc && y.code === x.code);
if (j >= 0) t.splice(j, 1);
saveTrash(t);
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
let listFrom = 'search';
$('#listBtn').onclick = () => { listFrom = 'search'; openList(); pushNav('list'); };
$('#listBack').onclick = () => {
if (history.state && history.state.view === 'list') { history.back(); return; }
$('#listView').style.display = 'none';
if (listFrom === 'book') visualOpenBook(true);
else $('#searchView').style.display = 'block';
};
$('#listBookBtn').onclick = () => {
if (listFrom === 'book' && history.state && history.state.view === 'list') { history.back(); return; }
$('#listView').style.display = 'none';
visualOpenBook(bookItems.length > 0);
pushNav('book');
};
$('#listClear').onclick = () => {
if (!loadList().length) return;
if (confirm('リストを全て消しますか？（削除済みリストから戻せます）')) {
const t = loadTrash();
saveTrash([...loadList(), ...t]);
saveList([]);
updateListBtn();
openList();
}
};
function buildListMarkdown() {
const esc = s => String(s || '').replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');
return loadList().map(x => [esc(x.title), esc(x.artist), SVC_NAME[x.svc] || '', esc(x.code), esc(x.type || '')].join('|')).join('\n');
}
async function copyTextToClipboard(text) {
try { await navigator.clipboard.writeText(text); return true; }
catch (e) {
const ta = document.createElement('textarea');
ta.value = text;
ta.style.position = 'fixed'; ta.style.opacity = '0';
document.body.appendChild(ta);
ta.select();
let ok = false;
try { ok = document.execCommand('copy'); } catch (e2) {}
ta.remove();
return ok;
}
}
$('#listCopyMd').onclick = async () => {
if (!loadList().length) { toast('リストが空です'); return; }
const ok = await copyTextToClipboard(buildListMarkdown());
toast(ok ? 'Markdownでコピーしました' : 'コピーに失敗しました');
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
const KANA_MAP = { 'ア': 'アイウエオィェ', 'カ': 'カキクケコガギグゲゴ', 'サ': 'サシスセソザジズゼゾ',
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
const popPresent = cand.map(() => false);
for (const g of GROUPS) if (g.pop) cand.forEach(([lo, hi], i) => { if (g.pop >= lo && g.pop <= hi) popPresent[i] = true;});
POP_BANDS = cand.filter((_, i) => popPresent[i]);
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
if (state.svc!== 'all' && !g.svcs.includes(+state.svc)) continue;
if ((g.nartist.startsWith(q) || g.nakana.startsWith(q)) &&!artists.has(g.nartist)) artists.set(g.nartist, g);
if ((g.ntitle.startsWith(q) || g.nbkana.startsWith(q)) && titles.length < 30) titles.push(g);
if (artists.size >= 4 && titles.length >= 6) break;
}
const items = [];
for (const g of [...artists.values()].slice(0, 4)) items.push({ kind: 'a', label: g.artist, sub: 'アーティスト', q: g.artist});
for (const g of titles.slice(0, 6)) {
if (items.length >= 9) break;
const rp = dispPrimary(g);
items.push({ kind: 't', label: g.title, sub: g.artist + ' ・ ' + SVC_NAME[rp[0]] + ' ' + rp[1], q: g.title});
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
let pool = filtered();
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
const r = dispPrimary(g);
const d = document.createElement('div');
d.className = 'card';
d.innerHTML = `<div class="no">No.${i + 1} ・ ${SVC_NAME[r[0]]}</div>
<div class="cd svc${r[0]}">${r[1]}</div><div class="ti"></div><div class="ar"></div>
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
$('#drawView').style.display = 'block';
window.scrollTo(0, 0);
}

/* ---------- 作品ビュー ---------- */
function openWorks() {
const counts = new Map();
const savedTieup = state.tieup; state.tieup = '';
const pool = filtered(); state.tieup = savedTieup;
for (const g of pool) {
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
$('#worksView').style.display = 'block';
window.scrollTo(0, 0);
}
function closeWorks() {
$('#worksView').style.display = 'none';
$('#searchView').style.display = 'block';
}


/* ---------- 目録本モード（紙の本：全画面・見開き・1ページ固定・スクロールなし） ---------- */
const BOOK_ROWH = 22;
let bookItems = [];
let bookStarts = [];
let bookPages = 2;
let bookSpreadIdx = 0;
let bookSort = 'artist';
let bookColsPerPage = 2;
let bookLinesPerCol = 30;
let bookColW = 300;
const _mctx = document.createElement('canvas').getContext('2d');
const _wcache = new Map();
function textW(s, font) {
const key = font + '\n' + s;
let w = _wcache.get(key);
if (w == null) {
_mctx.font = font;
w = _mctx.measureText(s).width;
if (_wcache.size > 300000) _wcache.clear();
_wcache.set(key, w);
}
return w;
}
const _charW = new Map();
function charW(font, ch) {
const key = font + '\n' + ch;
let w = _charW.get(key);
if (w == null) {
_mctx.font = font;
w = _mctx.measureText(ch).width;
if (_charW.size > 60000) _charW.clear();
_charW.set(key, w);
}
return w;
}
function wrapLines(s, font, cellW) {
if (!s) return 1;
const lim = cellW - 0.5;
let lines = 1, cur = 0;
for (const ch of s) {
const w = charW(font, ch);
if (cur > 0 && cur + w > lim) { lines++; cur = w; }
else cur += w;
}
return lines;
}
let F_TITLE = '600 12.5px sans-serif';

let F_HEAD = '700 13.5px sans-serif';
let F_BAND = '700 15px sans-serif';
let F_RANGE = '700 10.5px sans-serif';
let F_ANAME = '700 11.5px sans-serif';
let bookFontsReady = false;
function initBookFonts() {
if (bookFontsReady) return;
bookFontsReady = true;
const mk = cls => {
const el = document.createElement('span');
el.className = cls;
el.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
document.body.appendChild(el);
const cs = getComputedStyle(el);
const f = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
el.remove();
return f;
};
F_TITLE = mk('b-title');
F_HEAD = mk('b-artist');
F_BAND = mk('b-artist band');
F_RANGE = mk('b-range');
F_ANAME = mk('b-artist-name');
_wcache.clear();
}
const F_CODE = '700 12.5px ui-monospace, Menlo, Consolas, monospace';
function bookRowOf(g) {
const c = smallToFull((g.nakana || '').charAt(0));
for (const row of KANA_ROWS) if ((KANA_MAP[row] || '').includes(c)) return row;
if (c >= 'a' && c <= 'z') return '英';
return '他';
}
function bookTitleRowOf(g) {
const c = smallToFull((g.nbkana || '').charAt(0));
for (const row of KANA_ROWS) if ((KANA_MAP[row] || '').includes(c)) return row;
if (c >= 'a' && c <= 'z') return '英';
return '他';
}
function rowBandLabel(row) {
if (row === '英') return '英字';
if (row === '他') return 'その他';
return row + '行';
}
function bookBandKey(nkana, row) {
if (row === '英' || row === '他') return row;
const c = (nkana || '').charAt(0);
return c? kanaBaseChar(c): row;
}
function bandLabelOf(bk) {
if (bk === '英') return '英字';
if (bk === '他') return 'その他';
return bk;
}
function versOf(g) {
return g.versions.filter(r =>
(state.svc === 'all' || r[0] === +state.svc) &&
machineOk(r) &&
[...state.filters].every(f => rowPassFilter(r, f)));
}
function dispPrimary(g) {
return versOf(g)[0] || g.primary;
}
function allCodesOf(x) {
const own = { svc: x.svc, code: x.code };
const g = GROUP_BY_CODE.get(x.svc + ':' + x.code);
if (!g) return [own];
const out = [own];
const seen = new Set([x.svc + ':' + x.code]);
for (const s of [0, 1]) {
for (const r of g.versions) {
if (r[0]!== s) continue;
const k = r[0] + ':' + r[1];
if (seen.has(k)) continue;
seen.add(k);
out.push({ svc: r[0], code: r[1] });
}
}
return out;
}
function codesEl(x) {
const wrap = document.createElement('div');
wrap.className = 'codes';
const c = document.createElement('div');
c.className = 'code svc' + x.svc;
const sm = document.createElement('small'); sm.textContent = SVC_NAME[x.svc] + (x.type ? ' ' + x.type : ''); c.appendChild(sm);
c.appendChild(document.createTextNode(x.code));
wrap.appendChild(c);
return wrap;
}
let bookSrcCache = { sig: '', list: null };
function bookSource() {
const sig = [state.q, state.machine, state.decade, state.tieup, state.sort, state.band,
state.period, state.svc, state.genre, state.kana, [...state.filters].sort().join(',')].join('|');
if (bookSrcCache.sig === sig && bookSrcCache.list) return bookSrcCache.list.slice();
const list = filtered();
bookSrcCache = { sig, list };
return list.slice();
}
function buildBookItems() {
bookBuildId++;
bookItems = [];
const src = bookSource();
if (bookSort === 'pop') {
src.sort((a, b) => a.popKey - b.popKey || a.codeKey - b.codeKey);
let lastBand = null;
let noRankStarted = false;
for (const g of src) {
const vers = versOf(g);
if (!vers.length) continue;
if (!g.pop) {
if (!noRankStarted) { noRankStarted = true; bookItems.push({ t: 'x'}); }
for (const r of vers) bookItems.push({ t: 's', g, r});
continue;
}
const band = Math.floor((g.pop - 1) / 100) * 100 + 1;
if (band!== lastBand) {
lastBand = band;
bookItems.push({ t: 'h', label: `ランキング ${band} 〜 ${band + 99}`, row: String(band) });
}
for (const r of vers) bookItems.push({ t: 's', g, r});
}
} else if (bookSort === 'code') {
const lines = [];
for (const g of src) for (const r of versOf(g)) lines.push({ g, r, num: parseInt(String(r[1]).replace(/\D/g, ''), 10) || 0 });
lines.sort((a, b) => a.r[0] - b.r[0] || a.num - b.num);
let lastBand = null;
for (const ln of lines) {
const band = ln.r[0] * 10000000 + Math.floor(ln.num / 100000) * 100000;
if (band!== lastBand) {
lastBand = band;
bookItems.push({ t: 'h', label: `${SVC_NAME[ln.r[0]]} ${(band % 10000000).toLocaleString()} 〜 ${((band % 10000000) + 99999).toLocaleString()}`, row: String(band) });
}
bookItems.push({ t: 's', g: ln.g, r: ln.r });
}
} else if (bookSort === 'title') {
const ROW_ORDER = [...KANA_ROWS, '英', '他'];
for (const g of src) g._trow = bookTitleRowOf(g);
src.sort((a, b) => (ROW_ORDER.indexOf(a._trow) - ROW_ORDER.indexOf(b._trow)) ||
(a.tKey < b.tKey? -1: a.tKey > b.tKey? 1: 0) || (a.aKey < b.aKey? -1: a.aKey > b.aKey? 1: 0));
let lastBandKey = null;
for (const g of src) {
const vers = versOf(g);
if (!vers.length) continue;
const row = g._trow;
const bk = bookBandKey(g.nbkana, row);
if (bk!== lastBandKey) {
lastBandKey = bk;
bookItems.push({ t: 'h', label: bandLabelOf(bk), row, band: true });
}
for (const r of vers) bookItems.push({ t: 's', g, r, trow: row });
}
} else {
const ROW_ORDER = [...KANA_ROWS, '英', '他'];
for (const g of src) g._row = bookRowOf(g);
src.sort((a, b) => (ROW_ORDER.indexOf(a._row) - ROW_ORDER.indexOf(b._row)) ||
(a.aKey < b.aKey? -1: a.aKey > b.aKey? 1: 0) || (a.tKey < b.tKey? -1: a.tKey > b.tKey? 1: 0));
let lastArtist = null;
let lastBandKey = null;
for (const g of src) {
const vers = versOf(g);
if (!vers.length) continue;
if (g.artist!== lastArtist) {
lastArtist = g.artist;
const row = g._row;
const bk = bookBandKey(g.nakana, row);
if (bk!== lastBandKey) {
lastBandKey = bk;
bookItems.push({ t: 'h', label: bandLabelOf(bk), row, band: true });
}
bookItems.push({ t: 'h', label: g.artist, rk: artistKanaOf(g.primary), row, kana: g.nakana || '' });
}
for (const r of vers) bookItems.push({ t: 's', g, r});
}
}
}
function itemLines(it) {
if (it.t === 'x') return 0;
if (it._lw === bookColW && it._ls === bookSort) return it._lc;
let lines;
if (it.t === 'h') {
const availH = Math.max(40, bookColW - 14);
const w = textW(it.label, it.band? F_BAND: F_HEAD) + (it.band? 0: it.label.length * 0.05 * 13.5);
it._rk = '';
if (it.rk && it.rk!== it.label) {
const kw = textW(it.rk, F_HEAD);
if (w + kw + 18 <= availH) { it._rk = it.rk; lines = 1; }
}
if (lines == null) lines = Math.max(1, Math.ceil(w / Math.max(40, availH - 6.8)));
} else {
const r = it.r;
if (bookSort === 'artist') {
const base = Math.max(60, bookColW - 62 - 10);
const lt = wrapLines(r[2], F_TITLE, base);
lines = Math.max(1, lt);
} else {
const base = Math.max(60, bookColW - 62 - 15);
const la = wrapLines(it.g.artist, F_ANAME, base * (3 / 7));
const lt = wrapLines(r[2], F_TITLE, base * (4 / 7));
lines = Math.max(1, lt, la);
}
}
it._lw = bookColW;
it._ls = bookSort;
it._lc = lines;
return lines;
}
function bookRangeLabel(colItems) {
const songs = colItems.filter(it => it.t === 's');
if (!songs.length) return '';
if (bookSort === 'code') {
const f = songs[0].r[1], l = songs[songs.length - 1].r[1];
return f === l? f: `${f} 〜 ${l}`;
}
if (bookSort === 'pop') {
const ranked = songs.filter(it => it.g.pop);
if (ranked.length) {
const f = ranked[0].g.pop, l = ranked[ranked.length - 1].g.pop;
return f === l? `ランキング ${f}`: `ランキング ${f} 〜 ${l}`;
}
}
if (bookSort === 'title') {
const tkOf = it => it.r[3] || it.r[2];
if (songs.every(it => it.g.tKey === songs[0].g.tKey)) return tkOf(songs[0]);
const f = tkOf(songs[0]).slice(0, 3), l = tkOf(songs[songs.length - 1]).slice(0, 3);
return f === l? f: `${f} 〜 ${l}`;
}
const nk = songs[0].g.nakana;
if (nk && songs.every(it => it.g.nakana === nk)) return artistKanaOf(songs[0].g.primary);
const f = artistKanaOf(songs[0].g.primary).slice(0, 3), l = artistKanaOf(songs[songs.length - 1].g.primary).slice(0, 3);
return f === l? f: `${f} 〜 ${l}`;
}
function rangeLines(label) {
if (!label) return 0;
return wrapLines(label, F_RANGE, Math.max(40, bookColW - 4));
}
/* startIdx から1見開き分を column 配列に割る（範囲見出しの行数も数える） */
function itemCost(it) {
return itemLines(it) + (it.t === 's'? 1 / BOOK_ROWH: 0);
}
function layoutSpread(startIdx) {
const totalCols = bookColsPerPage * bookPages;
const columns = [];
let idx = startIdx;
for (let c = 0; c < totalCols; c++) {
const col = [];
let used = 0;
if (bookSort === 'artist' && idx > 0 && idx < bookItems.length) {
const it0 = bookItems[idx], pv = bookItems[idx - 1];
if (it0.t === 's' && pv.t === 's' && pv.g === it0.g) {
const ch = { t: 'h', label: it0.g.artist + '（続き）', cont: true };
col.push(ch);
used += itemCost(ch);
}
}
while (idx < bookItems.length) {
const it = bookItems[idx];
const cost = itemCost(it);
if (cost > 0 && used + cost > bookLinesPerCol - 0.6) break;
if (it.t === 'h' && col.length) {
let need = cost, j = idx + 1;
while (j < bookItems.length && bookItems[j].t === 'h') { need += itemCost(bookItems[j]); j++; }
if (j < bookItems.length) need += itemCost(bookItems[j]);
if (used + need > bookLinesPerCol - 0.6) break;
}
col.push(it);
used += cost;
idx++;
if (it.t === 'x') continue;
}
let rl = rangeLines(bookRangeLabel(col));
while (col.length && used + rl > bookLinesPerCol - 0.6) {
const it = col.pop();
used -= itemCost(it);
idx--;
rl = rangeLines(bookRangeLabel(col));
}
while (col.length && col[col.length - 1].t === 'h') {
const it = col.pop();
used -= itemCost(it);
if (!it.cont) idx--;
}
if (!col.length && idx < bookItems.length) {
col.push(bookItems[idx]);
idx++;
}
columns.push(col);
}
return { columns, nextIdx: idx };
}
let bookStartsSig = '';
let bookBuildId = 0;
function computeStarts() {
const sig = bookBuildId + '|' + bookColW + '|' + bookLinesPerCol + '|' + bookSort + '|' + bookPages + '|' + bookColsPerPage;
if (sig === bookStartsSig && bookStarts.length) return;
bookStartsSig = sig;
bookStarts = [];
let idx = 0;
while (idx < bookItems.length) {
bookStarts.push({ start: idx });
const lay = layoutSpread(idx);
if (lay.nextIdx <= idx) break;
idx = lay.nextIdx;
}
if (!bookStarts.length) bookStarts.push({ start: 0 });
}
function measureBook() {
initBookFonts();
const spread = $('#bookSpread');
const innerH = spread.clientHeight - 12 - 22 - 4;
bookLinesPerCol = Math.max(10, Math.floor(innerH / BOOK_ROWH));
bookPages = spread.clientWidth < 640 ? 1 : 2;
bookColsPerPage = spread.clientWidth < 640 ? 1 : 2;
spread.classList.toggle('single', bookPages === 1);
const pageW = spread.clientWidth / bookPages;
bookColW = (pageW - 40 - 20 * (bookColsPerPage - 1)) / bookColsPerPage;
}
function bookSongEl(it) {
const r = it.r;
const d = document.createElement('div');
d.className = 'b-song';
const withArtist = bookSort!== 'artist';
if (withArtist) d.classList.add('with-artist');
if (withArtist) {
d.innerHTML = `<span class="b-artist-name"></span><span class="b-title"></span>` +
`<span class="b-code">${r[0] ? 'DAM' : 'JOY'} ${r[1]}</span>`;
d.querySelector('.b-artist-name').textContent = it.g.artist;
} else {
d.innerHTML = `<span class="b-title"></span><span class="b-code">${r[1]}</span>`;
}
d.querySelector('.b-title').textContent = r[2];
if (bookSavedSet.has(r[0] + ':' + r[1])) d.classList.add('inlist');
d.onclick = () => {
if (Date.now() - bookSwipeAt < 400) return;
const list = loadList();
const i = list.findIndex(s => s.svc === r[0] && s.code === r[1]);
if (i >= 0) { moveToTrash(list[i]); list.splice(i, 1); }
else list.push({ svc: r[0], code: r[1], type: r._type || versionLabel(r),
title: baseTitle(r[2]), artist: r[4]});
saveList(list);
updateListBtn();
d.classList.toggle('inlist', i < 0);
};
return d;
}
function bookHeaderEl(it) {
const hd = document.createElement('div');
hd.className = 'b-artist' + (it.band? ' band': '');
const an = document.createElement('span');
an.className = 'an';
an.textContent = it.label;
hd.appendChild(an);
if (it._rk) {
const rk = document.createElement('span');
rk.className = 'rk';
rk.textContent = it._rk;
hd.appendChild(rk);
}
hd.dataset.row = it.row;
return hd;
}
function bookRangeEl(colItems) {
const d = document.createElement('div');
d.className = 'b-range';
d.textContent = bookRangeLabel(colItems);
return d;
}
let bookSavedSet = new Set();
function renderSpread() {
bookSavedSet = new Set(loadList().map(x => x.svc + ':' + x.code));
syncUrl();
const spread = $('#bookSpread');
spread.innerHTML = '';
const st = bookStarts[bookSpreadIdx];
const lay = layoutSpread(st.start);
for (let p = 0; p < bookPages; p++) {
const pg = document.createElement('div');
pg.className = 'b-page ' + (p === 0? 'left': 'right');
const cols = document.createElement('div');
cols.className = 'b-page-cols';
cols.style.gridTemplateColumns = `repeat(${bookColsPerPage}, 1fr)`;
for (let c = 0; c < bookColsPerPage; c++) {
const colItems = lay.columns[p * bookColsPerPage + c];
const col = document.createElement('div');
col.className = 'b-col';
if (colItems.length) col.appendChild(bookRangeEl(colItems));
for (const it of colItems) {
if (it.t === 'h') col.appendChild(bookHeaderEl(it));
else if (it.t === 's') col.appendChild(bookSongEl(it));
}
cols.appendChild(col);
}
pg.appendChild(cols);
spread.appendChild(pg);
}
$('#bookPrevZone').classList.toggle('off', bookSpreadIdx <= 0);
$('#bookNextZone').classList.toggle('off', bookSpreadIdx >= bookStarts.length - 1);
$('#bookPrevBtn').classList.toggle('off', bookSpreadIdx <= 0);
$('#bookNextBtn').classList.toggle('off', bookSpreadIdx >= bookStarts.length - 1);
updateSubTabs(lay, st.start);
$('#bookPageNum').textContent = `${bookSpreadIdx + 1} / ${bookStarts.length}`;
}
function paginateBook(keepItemIdx) {
measureBook();
computeStarts();
if (keepItemIdx != null) {
let s = 0;
for (let i = 0; i < bookStarts.length; i++) if (bookStarts[i].start <= keepItemIdx) s = i;
bookSpreadIdx = s;
}
if (bookSpreadIdx >= bookStarts.length) bookSpreadIdx = bookStarts.length - 1;
buildBookTabs();
renderSpread();
}
const ROW_BASE = { 'ア': 'アイウエオ', 'カ': 'カキクケコ', 'サ': 'サシスセソ',
'タ': 'タチツテト', 'ナ': 'ナニヌネノ', 'ハ': 'ハヒフヘホ', 'マ': 'マミムメモ',
'ヤ': 'ヤユヨ', 'ラ': 'ラリルレロ', 'ワ': 'ワヲン' };
const DAKUTEN = { 'ガ': 'カ', 'ギ': 'キ', 'グ': 'ク', 'ゲ': 'ケ', 'ゴ': 'コ',
'ザ': 'サ', 'ジ': 'シ', 'ズ': 'ス', 'ゼ': 'セ', 'ゾ': 'ソ',
'ダ': 'タ', 'ヂ': 'チ', 'ヅ': 'ツ', 'デ': 'テ', 'ド': 'ト',
'バ': 'ハ', 'ビ': 'ヒ', 'ブ': 'フ', 'ベ': 'ヘ', 'ボ': 'ホ',
'パ': 'ハ', 'ピ': 'ヒ', 'プ': 'フ', 'ペ': 'ヘ', 'ポ': 'ホ', 'ヴ': 'ウ' };
function kanaBaseChar(c) {
if ('ァィゥェォャュョヮッ'.includes(c)) c = String.fromCharCode(c.charCodeAt(0) + 1);
return DAKUTEN[c] || c;
}
let bookOpenRow = null;
let bandPosList = [];
let rowHeadsMap = new Map();
function buildSubTabIndex() {
bandPosList = [];
rowHeadsMap = new Map();
bookItems.forEach((it, i) => {
if (it.t!== 'h') return;
if (it.band) bandPosList.push({ i, row: it.row });
if (it.kana != null) {
if (!rowHeadsMap.has(it.row)) rowHeadsMap.set(it.row, []);
rowHeadsMap.get(it.row).push({ it, i });
}
});
if (bookSort === 'title') {
const lastBase = new Map();
bookItems.forEach((it, i) => {
if (it.t!== 's' || !it.trow) return;
const kana = it.g.nbkana || '';
const base = kanaBaseChar(kana.charAt(0));
if (lastBase.get(it.trow) === base) return;
lastBase.set(it.trow, base);
if (!rowHeadsMap.has(it.trow)) rowHeadsMap.set(it.trow, []);
rowHeadsMap.get(it.trow).push({ it: { kana }, i });
});
}
}
function updateSubTabs(lay, startIdx) {
document.querySelectorAll('#bookTabs .subbtn').forEach(x => x.remove());
bookOpenRow = null;
if (bookSort!== 'artist' && bookSort!== 'title') return;
let row = null;
for (const col of lay.columns) { for (const it of col) if (it.t === 'h' && it.band) { row = it.row; break; } if (row) break; }
if (!row) {
let lo = 0, hi = bandPosList.length - 1, ans = -1;
while (lo <= hi) { const mid = (lo + hi) >> 1; if (bandPosList[mid].i < startIdx) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
if (ans >= 0) row = bandPosList[ans].row;
}
if (!row) return;
bookOpenRow = row;
const heads = rowHeadsMap.get(row) || [];
if (!heads.length) return;
let subs = [];
if (ROW_BASE[row]) {
for (const c of ROW_BASE[row]) {
const hit = heads.find(hd => kanaBaseChar((hd.it.kana || '').charAt(0)) === c);
if (hit) subs.push({ label: c, idx: hit.i });
}
} else if (row === '英') {
const seen = new Map();
for (const hd of heads) {
const c = (hd.it.kana || '').charAt(0).toLowerCase();
if (c >= 'a' && c <= 'z' && !seen.has(c)) seen.set(c, hd.i);
}
subs = [...seen.entries()].sort((a, b) => a[0] < b[0]? -1: 1)
.map(([c, i]) => ({ label: c.toUpperCase(), idx: i }));
}
if (!subs.length) return;
const tabs = [...document.querySelectorAll('#bookTabs > button')];
const anchor = tabs.find(b => b.textContent === row);
tabs.forEach(b => b.classList.toggle('on', b === anchor));
let ref = anchor;
for (const sd of subs) {
const b = document.createElement('button');
b.className = 'subbtn';
b.textContent = sd.label;
b.onclick = () => {
stopFlip();
let s = 0;
for (let i = 0; i < bookStarts.length; i++) if (bookStarts[i].start <= sd.idx) s = i;
bookSpreadIdx = s;
renderSpread();
};
if (ref) { ref.after(b); ref = b; }
else $('#bookTabs').appendChild(b);
}
}
function renderBook() {
buildBookItems();
buildSubTabIndex();
bookSpreadIdx = 0;
paginateBook(null);
}
function buildBookTabs() {
const box = $('#bookTabs');
box.innerHTML = '';
const firstIdx = new Map();
bookItems.forEach((it, i) => {
if (it.t === 'h' && !firstIdx.has(it.row)) firstIdx.set(it.row, i);
});
const spreadOf = (itemIdx) => {
let s = 0;
for (let i = 0; i < bookStarts.length; i++) if (bookStarts[i].start <= itemIdx) s = i;
return s;
};
let tabDefs;
if (bookSort === 'code') {
tabDefs = [...firstIdx.entries()]
.sort((a, b) => +a[0] - +b[0])
.map(([k, i]) => ({ label: (+k / 10000) + '万〜', idx: i }));
} else if (bookSort === 'pop') {
const blocks = new Map();
bookItems.forEach((it, i) => {
if (it.t!== 'h') return;
const blk = Math.floor((+it.row - 1) / 500) * 500 + 1;
if (!blocks.has(blk)) blocks.set(blk, i);
});
tabDefs = [...blocks.entries()]
.sort((a, b) => a[0] - b[0])
.map(([k, i]) => ({ label: k + '〜', idx: i}));
} else {
tabDefs = [...KANA_ROWS, '英', '他'].filter(r => firstIdx.has(r))
.map(r => ({ label: r, idx: firstIdx.get(r)}));
}
for (const td of tabDefs) {
const b = document.createElement('button');
b.textContent = td.label;
b.onclick = () => {
stopFlip();
document.querySelectorAll('#bookTabs button').forEach(x => x.classList.toggle('on', x === b));
bookSpreadIdx = spreadOf(td.idx);
renderSpread();
};
box.appendChild(b);
}
}
function setBookSort(s) {
stopFlip();
bookSort = s;
$('#bookSortArtist').classList.toggle('on', s === 'artist');
$('#bookSortPop').classList.toggle('on', s === 'pop');
$('#bookSortTitle').classList.toggle('on', s === 'title');
$('#bookSortCode').classList.toggle('on', s === 'code');
renderBook();
}
let bookFlipTimer = null;
function stopFlip() {
if (bookFlipTimer) { clearInterval(bookFlipTimer); bookFlipTimer = null;
$('#bookFlipBtn').classList.remove('on'); }
}
function toggleFlip() {
if (bookFlipTimer) { stopFlip(); return; }
if (bookStarts.length < 2) return;
$('#bookFlipBtn').classList.add('on');
bookFlipTimer = setInterval(() => {
bookSpreadIdx = Math.floor(Math.random() * bookStarts.length);
renderSpread();
}, 80);
}
function pushNav(v) { try { history.pushState({ view: v }, ''); } catch (e) {} }
try { history.replaceState({ view: 'search' }, ''); } catch (e) {}
function visualOpenBook(resume) {
const bms = $('#bookMachineSel'); if (bms) bms.value = state.machine;
if (resume && bookItems.length) {
$('#bookView').classList.add('open');
document.body.classList.add('bookmode');
document.body.style.overflow = 'hidden';
const cur = bookStarts[bookSpreadIdx]? bookStarts[bookSpreadIdx].start: 0;
paginateBook(cur);
return;
}
apply();
$('#bookQ').value = state.q || '';
$('#bookView').classList.add('open');
document.body.classList.add('bookmode');
document.body.style.overflow = 'hidden';
renderBook();
}
function visualCloseBook() {
stopFlip();
if (bookDirty) { bookDirty = false; apply(); }
$('#bookView').classList.remove('open');
document.body.classList.remove('bookmode');
document.body.style.overflow = '';
syncUrl();
}
function openBook() { visualOpenBook(false); pushNav('book'); }
function closeBook() {
if (history.state && history.state.view === 'book') { history.back(); return; }
visualCloseBook();
}
window.addEventListener('popstate', e => {
const v = (e.state && e.state.view) || 'search';
if (v === 'book') { visualOpenBook(false); return; }
visualCloseBook();
if (v === 'list') { openList(); return; }
if (v === 'funcs') { openFuncs(); return; }
if (v === 'works') { openWorks(); return; }
if (v === 'draw') { draw(); return; }
$('#funcView').style.display = 'none';
$('#listView').style.display = 'none';
$('#worksView').style.display = 'none';
$('#drawView').style.display = 'none';
$('#searchView').style.display = 'block';
});
$('#bookBtn').onclick = openBook;
$('#bookListBtn').onclick = () => { visualCloseBook(); listFrom = 'book'; openList(); pushNav('list'); };
$('#bookBack').onclick = closeBook;
$('#bookSortArtist').onclick = () => setBookSort('artist');
$('#bookSortTitle').onclick = () => setBookSort('title');
$('#bookSortPop').onclick = () => setBookSort('pop');
$('#bookSortCode').onclick = () => setBookSort('code');
$('#bookFlipBtn').onclick = toggleFlip;
$('#bookPageNum').onclick = () => {
stopFlip();
const span = $('#bookPageNum');
if (span.querySelector('input')) return;
const total = bookStarts.length;
span.innerHTML = '';
const inp = document.createElement('input');
inp.type = 'number';
inp.min = '1';
inp.max = String(total);
inp.value = String(bookSpreadIdx + 1);
inp.style.cssText = 'width:60px; height:30px; font-size:14px; text-align:center';
let done = false;
const commit = (applyVal) => {
if (done) return;
done = true;
if (applyVal) {
const n = parseInt(inp.value, 10);
if (Number.isFinite(n)) bookSpreadIdx = Math.max(0, Math.min(total - 1, n - 1));
}
buildBookTabs();
renderSpread();
};
inp.addEventListener('keydown', e => {
e.stopPropagation();
if (e.key === 'Enter') commit(true);
else if (e.key === 'Escape') commit(false);
});
inp.addEventListener('blur', () => commit(true));
span.appendChild(inp);
span.appendChild(document.createTextNode(' / ' + total));
inp.focus();
inp.select();
};
function bookTurn(dir) {
stopFlip();
const n = bookSpreadIdx + dir;
if (n < 0 || n >= bookStarts.length) return;
bookSpreadIdx = n;
renderSpread();
}
$('#bookPrevZone').onclick = () => bookTurn(-1);
$('#bookNextZone').onclick = () => bookTurn(1);
$('#bookPrevBtn').onclick = () => bookTurn(-1);
$('#bookNextBtn').onclick = () => bookTurn(1);
{
const bms = $('#bookMachineSel');
const ms = $('#machineSel');
if (bms && ms) {
bms.innerHTML = ms.innerHTML;
bms.addEventListener('change', e => {
state.machine = e.target.value;
ms.value = state.machine;
bookDirty = true;
renderBook();
});
}
}
let bookQTimer = null;
let bookDirty = false;
$('#bookQ').addEventListener('input', e => {
clearTimeout(bookQTimer);
bookQTimer = setTimeout(() => {
state.q = e.target.value;
$('#q').value = e.target.value;
bookDirty = true;
if ($('#bookView').classList.contains('open')) renderBook(); else apply();
}, 250);
});
document.addEventListener('keydown', e => {
if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable) return;
if (!$('#bookView').classList.contains('open')) return;
if (e.key === 'ArrowRight') bookTurn(1);
if (e.key === 'ArrowLeft') bookTurn(-1);
});
let bookTouch = null;
let bookSwipeAt = 0;
$('#bookView').addEventListener('touchstart', e => {
if (e.touches.length !== 1 || !e.target.closest('#bookMain')) { bookTouch = null; return; }
const t = e.touches[0];
bookTouch = { x: t.clientX, y: t.clientY, at: Date.now() };
}, { passive: true });
$('#bookView').addEventListener('touchend', e => {
if (!bookTouch) return;
const t = e.changedTouches[0];
const dx = t.clientX - bookTouch.x, dy = t.clientY - bookTouch.y;
const dt = Date.now() - bookTouch.at;
bookTouch = null;
if (Math.abs(dx) < Math.abs(dy) * 1.2) return;
if (Math.abs(dx) >= 40 || (Math.abs(dx) >= 18 && dt <= 300)) {
bookSwipeAt = Date.now();
bookTurn(dx < 0? 1: -1);
}
}, { passive: true });
let bookResizeT = null;
window.addEventListener('resize', () => {
if (!$('#bookView').classList.contains('open')) return;
clearTimeout(bookResizeT);
bookResizeT = setTimeout(() => {
const cur = bookStarts[bookSpreadIdx]? bookStarts[bookSpreadIdx].start: 0;
paginateBook(cur);
}, 200);
});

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
$('#genreSel').addEventListener('change', e => { state.genre = e.target.value; apply(); });
$('#machineSel').addEventListener('change', e => { state.machine = e.target.value; apply(); });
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
qTimer = setTimeout(() => { state.q = e.target.value; if ($('#bookView').classList.contains('open')) { $('#bookQ').value = state.q; renderBook(); } else apply(); }, 160);
});
$('#q').addEventListener('focus', showSuggest);
$('#q').addEventListener('blur', () => setTimeout(hideSuggest, 120));
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideSuggest();});
document.addEventListener('pointerdown', e => {
if (!e.target.closest('.searchwrap')) hideSuggest();
});
$('#more').onclick = () => { state.shown += 400; renderMore();};
$('#randomBtn').onclick = () => { draw(); pushNav('draw'); };
$('#redrawBtn').onclick = draw;
$('#backBtn').onclick = () => {
$('#drawView').style.display = 'none';
$('#searchView').style.display = 'block';
};
$('#worksBtn').onclick = () => { openWorks(); pushNav('works'); };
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
