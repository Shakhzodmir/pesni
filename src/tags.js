// Browser-local metadata reader. Only short text and bounded JPEG/PNG artwork leave this module.
const MB = 1024 * 1024;
const slice = async (file, start, length) => new Uint8Array(await file.slice(start, start + length).arrayBuffer());
const id = (b, i, n = 4) => String.fromCharCode(...b.subarray(i, i + n));
const int = (b, i, n = 4, base = 256) => {
  let v = 0;
  for (let j = 0; j < n; j++) v = b[i + j] >= base ? NaN : v * base + b[i + j];
  return v;
};
const clean = value => value.split('\0', 1)[0].replace(/[\x01-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 256);
function decode(b, encoding = 3) {
  b = b.subarray(0, 2048);
  let charset = ['windows-1252', b[0] === 254 ? 'utf-16be' : 'utf-16le', 'utf-16be', 'utf-8'][encoding];
  if (!charset) return '';
  // Russian files sometimes label Windows-1251 text as Latin-1.
  if (!encoding && /[\xc0-\xff]{3}/.test(id(b, 0, b.length))) charset = 'windows-1251';
  return clean(new TextDecoder(charset).decode(b));
}
function picture(b) {
  if (b.length < 24 || b.length > 4 * MB) return null;
  let w, h, type;
  if (id(b, 0, 8) === '\x89PNG\r\n\x1a\n' && id(b, 12) === 'IHDR') {
    type = 'image/png';
    w = int(b, 16);
    h = int(b, 20);
  } else if (int(b, 0, 3) === 0xffd8ff) {
    type = 'image/jpeg';
    // Check the JPEG frame dimensions before exposing a potentially large image to the UI.
    for (let i = 2; i + 9 < b.length && i < 512 * 1024 && b[i] === 255;) {
      const marker = b[i + 1];
      if (marker === 255) { i++; continue; }
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        w = int(b, i + 7, 2);
        h = int(b, i + 5, 2);
        break;
      }
      if (marker === 0xda || marker === 0xd9) break;
      i += 2 + int(b, i + 2, 2);
    }
  }
  return w > 0 && h > 0 && w <= 6000 && h <= 6000 && w * h <= 16000000 ? new Blob([b], {type}) : null;
}
function unsync(b) {
  let j = 0;
  for (let i = 0; i < b.length; i++) {
    b[j++] = b[i];
    if (b[i] === 255 && b[i + 1] === 0) i++;
  }
  return b.subarray(0, j);
}
function apic(b, v2) {
  const step = b[0] === 1 || b[0] === 2 ? 2 : 1;
  const type = v2 ? 4 : b.indexOf(0, 1) + 1;
  if (!type || type > 256 || b[0] > 3) return null;
  for (let i = type + 1; i < b.length && i < 8192; i += step) {
    if (!b[i] && (step === 1 || !b[i + 1])) return picture(b.subarray(i + step));
  }
  return null;
}
async function mp3(file, header, tags) {
  const v = header[3], flags = header[5], size = int(header, 6, 4, 128);
  if (v < 2 || v > 4 || !size || (v === 2 && (flags & 64))) return;
  let b = await slice(file, 10, Math.min(size, 8 * MB));
  if (v < 4 && (flags & 128)) b = unsync(b);
  const short = v === 2, length = short ? 6 : 10;
  let i = flags & 64 ? (v === 4 ? int(b, 0, 4, 128) : int(b, 0) + 4) : 0;
  for (let count = 0; count < 2048 && i + length <= b.length && b[i]; count++) {
    const key = id(b, i, short ? 3 : 4);
    const n = short ? int(b, i + 3, 3) : int(b, i + 4, 4, v === 4 ? 128 : 256);
    const f = short ? 0 : b[i + 9];
    i += length;
    if (!n || i + n > b.length) break;
    let data = b.subarray(i, i + n);
    i += n;
    if (f & (v === 4 ? 12 : 192)) continue; // encrypted or compressed
    if (v === 4 && ((flags & 128) || (f & 2))) data = unsync(data);
    if (f & (v === 4 ? 64 : 32)) data = data.subarray(1);
    if (v === 4 && (f & 1)) data = data.subarray(4);
    if (key === 'TIT2' || key === 'TT2') tags.title ||= decode(data.subarray(1), data[0]);
    if (key === 'TPE1' || key === 'TP1') tags.artist ||= decode(data.subarray(1), data[0]);
    if (key === 'APIC' || key === 'PIC') tags.cover ||= apic(data, short);
  }
}
function box(b, i, end) {
  if (i + 8 > b.length) return;
  const key = id(b, i + 4);
  let size = int(b, i) || end - i, start = i + 8;
  if (size === 1) {
    size = int(b, i + 8, 8);
    start += 8;
  }
  if (Number.isSafeInteger(size) && i + size >= start && i + size <= end) return {key, start, end: i + size};
}
function atoms(b, tags, depth = 0) {
  for (let i = 0, count = 0; count < 2048 && i < b.length; count++) {
    const atom = box(b, i, b.length);
    if (!atom) break;
    const {key, start, end} = atom;
    i = end;
    if (depth < 4 && ['udta', 'meta', 'ilst'].includes(key)) {
      atoms(b.subarray(start + (key === 'meta' ? 4 : 0), end), tags, depth + 1);
    } else if (['©nam', '©ART', 'aART', 'covr'].includes(key)) {
      const data = box(b, start, end);
      if (!data || data.key !== 'data' || data.start + 8 > data.end) continue;
      const value = b.subarray(data.start + 8, data.end);
      if (key === 'covr') tags.cover ||= picture(value);
      else {
        const text = decode(value, int(b, data.start) === 2 ? 2 : 3);
        if (key === '©nam') tags.title ||= text;
        else if (key === '©ART' && text) tags.artist = text;
        else tags.artist ||= text;
      }
    }
  }
}
async function m4a(file, header, tags) {
  // Skip audio payloads, including those preceding moov.
  for (let i = 0, count = 0; count < 32 && i + 8 <= file.size; count++) {
    const atom = box(i ? await slice(file, i, 16) : header, 0, file.size - i);
    if (!atom) break;
    if (atom.key === 'moov') {
      atoms(await slice(file, i + atom.start, Math.min(atom.end - atom.start, 8 * MB)), tags);
      break;
    }
    i += atom.end;
  }
}
export async function readTags(file) {
  const name = clean((file.name || '').replace(/\.[a-z\d]{1,8}$/i, ''));
  const pair = name.replace(/^(?:\d{1,3}\s*[.)_–—-]\s*|0\d\s+)(?=.+?\s+[-–—]\s+.)/, '').match(/^(.+?)\s+[-–—]\s+(.+)$/);
  const tags = {title: '', artist: '', cover: null};
  try {
    const header = await slice(file, 0, 16);
    if (id(header, 0, 3) === 'ID3') await mp3(file, header, tags);
    else if (id(header, 4) === 'ftyp') await m4a(file, header, tags);
    if ((!tags.title || !tags.artist) && file.size >= 128 && /\.mp3$/i.test(file.name)) {
      const tail = await slice(file, file.size - 128, 128);
      if (id(tail, 0, 3) === 'TAG') {
        tags.title ||= decode(tail.subarray(3, 33), 0);
        tags.artist ||= decode(tail.subarray(33, 63), 0);
      }
    }
  } catch { /* Malformed metadata should never prevent playback. */ }
  tags.title ||= pair?.[2].trim() || name || 'Без названия';
  tags.artist ||= pair?.[1].trim() || '';
  return tags;
}
