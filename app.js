import { flowerSVG, flowerImage, BUD } from './flower.js';
import { readTags, fromFileName } from './tags.js';

const $ = id => document.getElementById(id);
const audio = $('audio');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const ENV_RATE = 20; // замеров громкости в секунду

/* ---------- хранилище на телефоне ---------- */

const db = new Promise((resolve, reject) => {
  const open = indexedDB.open('lyubimye-pesni', 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore('songs', { keyPath: 'id' });
    open.result.createObjectStore('files');
  };
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});

async function store(mode, names, work) {
  const tx = (await db).transaction(names, mode);
  const request = work(...names.map(n => tx.objectStore(n)));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
const saveSong = song => store('readwrite', ['songs'], s => { s.put(song); });
const saveWithFile = (song, blob) => store('readwrite', ['songs', 'files'], (s, f) => { s.put(song); f.put(blob, song.id); });
const getFile = id => store('readonly', ['files'], f => f.get(id));

const settings = (() => {
  let data = {};
  try { data = JSON.parse(localStorage.getItem('pesni-player')) || {}; } catch { /* пусто */ }
  return {
    get: (key, fallback) => data[key] ?? fallback,
    set(key, value) {
      data[key] = value;
      try { localStorage.setItem('pesni-player', JSON.stringify(data)); } catch { /* приватный режим */ }
    },
  };
})();

/* ---------- состояние ---------- */

let songs = [];
let order = [];
let current = null;
let shuffle = settings.get('shuffle', false);
let repeat = settings.get('repeat', 'all'); // all | one | off
let editing = null;
let dragging = null;
const urls = new Map();
const byId = id => songs.find(s => s.id === id);

/* ---------- мелочи ---------- */

const clock = s => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

function songsWord(n) {
  const form = n % 10 === 1 && n % 100 !== 11 ? 'песня'
    : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'песни' : 'песен';
  return `${n} ${form}`;
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3500);
}

const icon = (button, name) => button.querySelector('use').setAttribute('href', `#i-${name}`);

/* ---------- список ---------- */

function renderList() {
  const query = $('search').value.trim().toLowerCase();
  const shown = songs.filter(s => `${s.title} ${s.artist}`.toLowerCase().includes(query));
  $('list').replaceChildren(...shown.map(song => {
    const li = document.createElement('li');
    li.dataset.id = song.id;
    li.innerHTML = `<button class="row" type="button"><span class="thumb">${flowerSVG(song, true)}</span>` +
      '<span class="names"><b></b><span></span></span><span class="time"></span></button>' +
      '<button class="icon" type="button"><svg><use href="#i-more"/></svg></button>';
    li.querySelector('b').textContent = song.title;
    li.querySelector('.names span').textContent = song.artist;
    li.querySelector('.time').textContent = song.duration ? clock(song.duration) : '';
    li.lastChild.setAttribute('aria-label', `Изменить: ${song.title}`);
    return li;
  }));
  $('nothing').hidden = !query || shown.length > 0;
  $('search').hidden = songs.length < 8;
  $('empty').hidden = songs.length > 0;
  $('add').hidden = songs.length === 0;
  const total = songs.reduce((sum, s) => sum + (s.duration || 0), 0);
  const h = Math.floor(total / 3600), m = Math.round(total % 3600 / 60);
  $('summary').textContent = !songs.length ? '' :
    songsWord(songs.length) + (h ? `, ${h} ч ${m} мин` : m ? `, ${m} мин` : '');
  markCurrent();
}

function markCurrent() {
  for (const li of $('list').children) {
    const on = li.dataset.id === current;
    li.classList.toggle('current', on);
    if (on) li.firstChild.setAttribute('aria-current', 'true');
    else li.firstChild.removeAttribute('aria-current');
  }
}

$('list').addEventListener('click', e => {
  const button = e.target.closest('button');
  if (!button) return;
  const { id } = button.parentElement.dataset;
  if (button.classList.contains('icon')) return openEdit(id);
  if (id === current) return openNow();
  // Порядок строим от выбранной песни
  if (shuffle) order = shuffled(id);
  start(id);
});
$('search').addEventListener('input', renderList);

/* ---------- добавление ---------- */

const pick = () => $('picker').click();
$('add').onclick = $('add-first').onclick = pick;

const TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac' };
const extension = name => name.split('.').pop().toLowerCase();

$('picker').addEventListener('change', async () => {
  const files = [...$('picker').files];
  $('picker').value = '';
  if (!files.length) return;
  navigator.storage?.persist?.();
  let added = 0, known = 0, bad = 0, full = false;
  for (const [i, file] of files.entries()) {
    const type = TYPES[extension(file.name)] || (file.type.startsWith('audio/') ? file.type : '');
    if (!type) { bad++; continue; }
    const id = `${file.name}|${file.size}`;
    if (byId(id)) { known++; continue; }
    if (files.length > 1) toast(`Добавляю ${i + 1} из ${files.length}`);
    try {
      const buffer = await file.arrayBuffer();
      const song = { id, ...readTags(buffer, file.name), added: Date.now() + i / 1000, duration: 0, env: null, saved: true };
      await saveWithFile(song, new Blob([buffer], { type }));
      songs.push(song);
      order.push(id);
      added++;
      renderList();
    } catch (error) {
      if (error?.name === 'QuotaExceededError') { full = true; break; }
      bad++;
    }
  }
  const text = [];
  if (added) text.push(`Добавлено: ${songsWord(added)}.`);
  if (known) text.push(`Уже были в списке: ${known}.`);
  if (bad) text.push(`Не удалось открыть файлов: ${bad}.`);
  if (full) text.push('В телефоне закончилось место. Освободите его и добавьте остальное.');
  toast(text.join(' '));
  preloadNext();
  analyseAll();
});

/* ---------- песни, которые лежат на сайте в папке songs ---------- */

async function syncSite() {
  let listed;
  try {
    const response = await fetch('songs.json', { cache: 'no-cache' });
    if (!response.ok) return;
    listed = await response.json();
  } catch { return; } // нет интернета: играем сохранённое
  const removed = new Set(settings.get('removed', []));
  const site = listed.filter(file => !removed.has(`site:${file}`));
  songs = songs.filter(s => s.saved || !s.file || site.includes(s.file));
  site.forEach((file, i) => {
    const id = `site:${file}`;
    if (!byId(id)) songs.push({ id, file, ...fromFileName(file), added: i, duration: 0, env: null, saved: false });
  });
  songs.sort((a, b) => a.added - b.added);
  rebuildOrder();
  renderList();
  for (const song of songs.filter(s => s.file && !s.saved)) {
    try {
      const response = await fetch(siteUrl(song.file));
      if (!response.ok) continue;
      const buffer = await response.arrayBuffer();
      if (!byId(song.id)) continue; // удалили, пока скачивалась
      if (!song.renamed) Object.assign(song, readTags(buffer, song.file));
      song.saved = true;
      try {
        await saveWithFile(song, new Blob([buffer], { type: TYPES[extension(song.file)] || 'audio/mpeg' }));
      } catch (error) { song.saved = false; throw error; }
      renderList();
      if (song.id === current) showSong();
    } catch { break; } // нет связи или места: песня играет прямо с сайта
  }
  analyseAll();
}
const siteUrl = file => `songs/${encodeURIComponent(file)}`;

/* ---------- громкость песни: из неё растёт цветок ---------- */

async function measure(blob) {
  const buffer = await blob.arrayBuffer();
  let context;
  try { context = new OfflineAudioContext(1, 1, 8000); } // низкая частота экономит память телефона
  catch { context = new OfflineAudioContext(1, 1, 44100); }
  const sound = await context.decodeAudioData(buffer);
  const data = sound.getChannelData(0), step = Math.floor(sound.sampleRate / ENV_RATE);
  const env = new Uint8Array(Math.ceil(data.length / step));
  let peak = 0;
  const raw = Array.from(env, (_, i) => {
    let sum = 0, n = 0;
    for (let k = i * step; k < Math.min(data.length, (i + 1) * step); k++, n++) sum += data[k] * data[k];
    const v = Math.sqrt(sum / n);
    if (v > peak) peak = v;
    return v;
  });
  raw.forEach((v, i) => { env[i] = peak ? v / peak * 255 : 0; });
  return { env, duration: sound.duration };
}

let analysing = false;
async function analyseAll() {
  if (analysing) return;
  analysing = true;
  let song;
  while ((song = songs.find(s => s.saved && !s.env && !s.failed))) {
    try {
      const blob = await getFile(song.id);
      if (blob.size > 60e6) throw new Error('слишком большой файл');
      Object.assign(song, await measure(blob));
    } catch { song.failed = true; }
    if (!byId(song.id)) continue;
    await saveSong(song).catch(() => {});
    renderList();
    if (song.id === current) showSong();
  }
  analysing = false;
}

/* ---------- очередь ---------- */

function shuffled(first) {
  const ids = songs.map(s => s.id).filter(id => id !== first);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return first ? [first, ...ids] : ids;
}
function rebuildOrder() {
  order = shuffle ? shuffled(current) : songs.map(s => s.id);
}
function neighbour(step) {
  if (!order.length) return null;
  const i = order.indexOf(current);
  return order[(i + step + order.length) % order.length];
}

/* ---------- воспроизведение ---------- */

async function prepare(id) {
  if (urls.has(id)) return urls.get(id);
  const song = byId(id);
  if (!song) return null;
  if (!song.saved) return siteUrl(song.file);
  const blob = await getFile(id);
  if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob));
  return urls.get(id);
}

// Следующая песня готовится заранее: с выключенным экраном телефон не даёт ждать.
async function preloadNext() {
  const next = neighbour(1);
  if (next) await prepare(next).catch(() => {});
  for (const [id, url] of urls) {
    if (id !== current && id !== neighbour(1)) { URL.revokeObjectURL(url); urls.delete(id); }
  }
}

function start(id, { play = true, at = 0 } = {}) {
  current = id;
  settings.set('song', id);
  settings.set('time', at);
  showSong();
  const begin = url => {
    if (current !== id || !url) return;
    audio.src = url;
    if (at) audio.addEventListener('loadedmetadata', () => { if (current === id) audio.currentTime = at; }, { once: true });
    if (play) resume();
    preloadNext();
  };
  if (urls.has(id)) begin(urls.get(id));
  else prepare(id).then(begin, () => toast('Не получилось открыть песню. Удалите её и добавьте снова.'));
}

const resume = () => audio.play().catch(error => {
  if (error.name === 'NotAllowedError') toast('Нажмите на середину цветка, чтобы включить песню');
});
function toggle() {
  if (!current) return songs.length ? start(order[0]) : undefined;
  if (audio.paused) resume(); else audio.pause();
}
const next = () => { const id = neighbour(1); if (id) start(id); };
function previous() {
  if (audio.currentTime > 4) return seek(0);
  const id = neighbour(-1);
  if (id) start(id);
}
function seek(time) {
  if (!current || !audio.duration) return;
  audio.currentTime = Math.max(0, Math.min(audio.duration - .2, time));
  showProgress();
  tellPhone();
}

audio.addEventListener('ended', () => {
  if (repeat === 'one') { audio.currentTime = 0; resume(); }
  else if (repeat === 'off' && order.indexOf(current) === order.length - 1) { audio.currentTime = 0; showPlaying(); }
  else next();
});
audio.addEventListener('error', () => {
  if (audio.getAttribute('src')) toast(`Не получается включить «${byId(current)?.title}». Возможно, файл повреждён.`);
});
for (const event of ['play', 'pause']) audio.addEventListener(event, showPlaying);
audio.addEventListener('timeupdate', () => {
  showProgress();
  if (Math.abs(settings.get('time', 0) - audio.currentTime) > 5) settings.set('time', audio.currentTime);
});
audio.addEventListener('loadedmetadata', () => {
  const song = byId(current);
  if (song && !song.duration && isFinite(audio.duration)) { song.duration = audio.duration; renderList(); }
  showProgress();
  tellPhone();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && current) settings.set('time', audio.currentTime);
});

/* ---------- экран «сейчас играет» ---------- */

let petals = [], rosette, knob, level = 0;

function showSong() {
  const song = byId(current);
  $('mini').hidden = !song;
  if (!song) return;
  $('mini-title').textContent = $('now-title').textContent = song.title;
  $('mini-artist').textContent = $('now-artist').textContent = song.artist;
  $('mini-flower').innerHTML = flowerSVG(song, true);
  $('flower').innerHTML = flowerSVG(song);
  petals = [...$('flower').querySelectorAll('.ring path')];
  rosette = $('flower').querySelector('.rosette');
  knob = $('flower').querySelector('.knob');
  $('play').style.color = '#fff';
  markCurrent();
  showProgress();
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: song.title, artist: song.artist, album: 'Любимые песни',
      artwork: [{ src: flowerImage(song), sizes: '512x512', type: 'image/png' }],
    });
  }
}

const length = () => (isFinite(audio.duration) && audio.duration) || byId(current)?.duration || 0;

function showProgress() {
  const total = length();
  const share = dragging ?? (total ? Math.min(1, audio.currentTime / total) : 0);
  const time = share * total;
  petals.forEach((p, i) => p.classList.toggle('on', i + .5 <= share * petals.length));
  const angle = share * 2 * Math.PI;
  knob?.setAttribute('cx', Math.sin(angle) * 97);
  knob?.setAttribute('cy', -Math.cos(angle) * 97);
  $('t-now').textContent = clock(time);
  $('t-all').textContent = clock(total);
  const slider = $('flower');
  slider.setAttribute('aria-valuemax', Math.round(total));
  slider.setAttribute('aria-valuenow', Math.round(time));
  slider.setAttribute('aria-valuetext', `${clock(time)} из ${clock(total)}`);
}

function showPlaying() {
  const on = !audio.paused;
  document.body.classList.toggle('playing', on);
  for (const id of ['play', 'mini-play']) {
    icon($(id), on ? 'pause' : 'play');
    $(id).setAttribute('aria-label', on ? 'Пауза' : 'Слушать');
  }
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = on ? 'playing' : 'paused';
  tellPhone();
  if (on) requestAnimationFrame(breathe);
}

// Середина цветка дышит вместе с громкостью. Громкость измерена заранее,
// поэтому звук идёт напрямую и не обрывается при выключенном экране.
let breathing = false;
function breathe() {
  if (breathing) return;
  breathing = true;
  const frame = () => {
    if (audio.paused || document.hidden || !$('now').classList.contains('open') || calm.matches) {
      breathing = false;
      return;
    }
    const env = byId(current)?.env;
    const target = env ? env[Math.floor(audio.currentTime * ENV_RATE)] / 255 || 0 : 0;
    level += (target - level) * .3;
    rosette?.setAttribute('transform', `scale(${(.92 + level * .22).toFixed(3)})`);
    requestAnimationFrame(frame);
  };
  frame();
}
document.addEventListener('visibilitychange', breathe);

function showModes() {
  $('shuffle').setAttribute('aria-pressed', shuffle);
  $('repeat').setAttribute('aria-pressed', repeat !== 'off');
  $('repeat').classList.toggle('one', repeat === 'one');
  $('repeat').setAttribute('aria-label', { all: 'Повтор всех песен', one: 'Повтор одной песни', off: 'Повтор выключен' }[repeat]);
}
$('shuffle').onclick = () => {
  shuffle = !shuffle;
  settings.set('shuffle', shuffle);
  rebuildOrder(); showModes(); preloadNext();
  toast(shuffle ? 'Играем вперемешку' : 'Играем по порядку');
};
$('repeat').onclick = () => {
  repeat = { all: 'one', one: 'off', off: 'all' }[repeat];
  settings.set('repeat', repeat);
  showModes();
  toast({ all: 'Повторяем все песни', one: 'Повторяем эту песню', off: 'Без повтора' }[repeat]);
};
$('play').onclick = $('mini-play').onclick = toggle;
$('next').onclick = $('mini-next').onclick = next;
$('prev').onclick = previous;

/* перемотка по кругу */
const ring = $('flower');
function shareAt(e) {
  const box = ring.getBoundingClientRect();
  const x = e.clientX - box.left - box.width / 2, y = e.clientY - box.top - box.height / 2;
  return { share: (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1, radius: Math.hypot(x, y) / box.width * 200 };
}
ring.addEventListener('pointerdown', e => {
  const { share, radius } = shareAt(e);
  if (radius < 28 || radius > 108 || !length()) return;
  ring.setPointerCapture(e.pointerId);
  dragging = share;
  showProgress();
});
ring.addEventListener('pointermove', e => {
  if (dragging === null) return;
  const { share } = shareAt(e);
  // через верхнюю точку не перескакиваем: там начало и конец песни
  dragging = share - dragging > .5 ? 0 : dragging - share > .5 ? 1 : share;
  showProgress();
});
ring.addEventListener('pointerup', () => {
  if (dragging === null) return;
  const time = dragging * length();
  dragging = null;
  seek(time);
});
ring.addEventListener('pointercancel', () => { dragging = null; showProgress(); });
ring.addEventListener('keydown', e => {
  const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
  if (step) { e.preventDefault(); seek(audio.currentTime + step); }
  if (e.key === 'Home') seek(0);
});

/* открыть и свернуть; системная кнопка «Назад» тоже сворачивает */
function setNow(open) {
  $('now').classList.toggle('open', open);
  $('now').inert = !open;
  $('library').inert = $('mini').inert = open;
  document.body.style.overflow = open ? 'hidden' : '';
  document.querySelector('meta[name=theme-color]').content = open ? '#123d31' : '#d8e6e0';
  if (open) breathe();
  (open ? $('close') : $('mini-open')).focus({ preventScroll: true });
}
function openNow() {
  if ($('now').classList.contains('open')) return;
  history.pushState({ now: true }, '');
  setNow(true);
}
const closeNow = () => history.back();
$('mini-open').onclick = openNow;
$('close').onclick = closeNow;
addEventListener('popstate', () => { if ($('now').classList.contains('open')) setNow(false); });
addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('now').classList.contains('open') && !$('edit').open) closeNow();
});

let swipe = null;
$('now').addEventListener('touchstart', e => {
  swipe = e.target.closest('#flower, #play') ? null : e.touches[0].clientY;
}, { passive: true });
$('now').addEventListener('touchend', e => {
  if (swipe !== null && e.changedTouches[0].clientY - swipe > 80) closeNow();
  swipe = null;
});

/* ---------- изменить или удалить ---------- */

function openEdit(id) {
  editing = byId(id);
  if (!editing) return;
  $('edit-title').value = editing.title;
  $('edit-artist').value = editing.artist;
  $('delete').textContent = 'Удалить песню';
  $('delete').classList.remove('sure');
  $('edit').returnValue = '';
  $('edit').showModal();
}
$('now-more').onclick = () => openEdit(current);
$('edit').addEventListener('click', e => { if (e.target === $('edit')) $('edit').close(); });
$('edit').addEventListener('close', async () => {
  const title = $('edit-title').value.trim();
  if ($('edit').returnValue !== 'save' || !title) return;
  Object.assign(editing, { title, artist: $('edit-artist').value.trim(), renamed: true });
  renderList();
  if (editing.id === current) showSong();
  if (editing.saved) await saveSong(editing).catch(() => toast('Не получилось сохранить название'));
});
$('delete').onclick = async () => {
  if (!$('delete').classList.contains('sure')) {
    $('delete').classList.add('sure');
    $('delete').textContent = 'Точно удалить?';
    return;
  }
  const { id, title, file } = editing;
  $('edit').close();
  const following = id === current && songs.length > 1 ? neighbour(1) : null;
  const wasPlaying = !audio.paused;
  if (file) settings.set('removed', [...settings.get('removed', []), id]);
  songs = songs.filter(s => s.id !== id);
  order = order.filter(o => o !== id);
  if (id === current) {
    audio.pause();
    if (following) start(following, { play: wasPlaying });
    else {
      current = null;
      audio.removeAttribute('src');
      audio.load();
      showSong();
      if ($('now').classList.contains('open')) closeNow();
    }
  }
  renderList();
  await store('readwrite', ['songs', 'files'], (s, f) => { s.delete(id); f.delete(id); });
  toast(`Удалено: ${title}`);
};

/* ---------- экран блокировки и наушники ---------- */

function tellPhone() {
  if (!navigator.mediaSession?.setPositionState || !isFinite(audio.duration) || !audio.duration) return;
  navigator.mediaSession.setPositionState({
    duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: 1,
  });
}
if ('mediaSession' in navigator) {
  const actions = { play: resume, pause: () => audio.pause(), nexttrack: next, previoustrack: previous, seekto: e => seek(e.seekTime) };
  for (const [name, action] of Object.entries(actions)) {
    try { navigator.mediaSession.setActionHandler(name, action); } catch { /* не поддерживается */ }
  }
}

/* ---------- установка на телефон ---------- */

const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (iphone && !installed) {
  $('install-text').textContent = 'Сначала установите плеер: в Safari нажмите «Поделиться», затем «На экран „Домой“». ' +
    'Откройте его с экрана «Домой» и добавляйте песни уже там, тогда они не пропадут.';
  $('install').hidden = false;
}
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  $('install-text').textContent = 'Плеер можно поставить на телефон как приложение. Он будет открываться без интернета.';
  $('install').hidden = $('install-btn').hidden = false;
  $('install-btn').onclick = async () => { $('install').hidden = true; e.prompt(); };
});
addEventListener('appinstalled', () => { $('install').hidden = true; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- запуск ---------- */

$('bud').innerHTML = BUD;
showModes();
try {
  songs = (await store('readonly', ['songs'], s => s.getAll())).sort((a, b) => a.added - b.added);
} catch {
  toast('Браузер не даёт сохранять песни. Откройте страницу не в приватном режиме.');
}
const last = settings.get('song');
if (byId(last)) current = last;
rebuildOrder();
renderList();
if (current) start(current, { play: false, at: settings.get('time', 0) });
await syncSite();
analyseAll();
