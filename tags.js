// Название и исполнитель из файла: теги MP3 (ID3) и M4A, иначе имя файла.

// Старые русские MP3 часто хранят кириллицу в windows-1251, а помечены как latin1.
function legacy(bytes) {
  let high = 0, letters = 0;
  for (const b of bytes) {
    if (b >= 0xc0 || b === 0xa8 || b === 0xb8) { high++; letters++; }
    else if ((b | 32) >= 97 && (b | 32) <= 122) letters++;
  }
  return new TextDecoder(high > letters / 2 ? 'windows-1251' : 'windows-1252').decode(bytes);
}

const clean = s => s.split('\0').filter(Boolean).join(', ').replace(/\uFEFF/g, '').trim();

function id3Text(bytes) {
  const [enc] = bytes, body = bytes.subarray(1);
  if (enc === 1) {
    const big = body[0] === 0xfe && body[1] === 0xff;
    return clean(new TextDecoder(big ? 'utf-16be' : 'utf-16le').decode(body));
  }
  if (enc === 2) return clean(new TextDecoder('utf-16be').decode(body));
  if (enc === 3) return clean(new TextDecoder().decode(body));
  return clean(legacy(body));
}

function resync(b) {
  const out = [];
  for (let i = 0; i < b.length; i++) {
    out.push(b[i]);
    if (b[i] === 0xff && b[i + 1] === 0) i++;
  }
  return Uint8Array.from(out);
}

const syncsafe = (b, i) => b[i] << 21 | b[i + 1] << 14 | b[i + 2] << 7 | b[i + 3];
const uint32 = (b, i) => (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0;
const chars = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));

function id3v2(b) {
  const version = b[3], flags = b[5], tags = {};
  const end = Math.min(b.length, 10 + syncsafe(b, 6));
  let p = 10;
  if (flags & 0x40 && version > 2) p += version === 4 ? syncsafe(b, 10) : uint32(b, 10) + 4;
  const old = version === 2, head = old ? 6 : 10;
  while (p + head < end && b[p]) {
    const id = chars(b, p, old ? 3 : 4);
    const size = old ? b[p + 3] << 16 | b[p + 4] << 8 | b[p + 5]
      : version === 4 ? syncsafe(b, p + 4) : uint32(b, p + 4);
    const key = { TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist' }[id];
    if (key && size > 1) {
      let data = b.subarray(p + head, Math.min(end, p + head + size));
      if (flags & 0x80 || version === 4 && b[p + 9] & 2) data = resync(data);
      tags[key] = id3Text(data);
    }
    p += head + size;
  }
  return tags;
}

function id3v1(b) {
  const at = b.length - 128;
  if (at < 0 || chars(b, at, 3) !== 'TAG') return {};
  const field = i => clean(legacy(b.subarray(at + i, at + i + 30)));
  return { title: field(3), artist: field(33) };
}

function* atoms(b, from, to) {
  for (let p = from; p + 8 <= to;) {
    let size = uint32(b, p), head = 8;
    if (size === 1) { size = uint32(b, p + 8) * 2 ** 32 + uint32(b, p + 12); head = 16; }
    if (size === 0) size = to - p;
    if (size < head) return;
    yield { type: chars(b, p + 4, 4), from: p + head, to: Math.min(to, p + size) };
    p += size;
  }
}

function mp4(b) {
  let box = { from: 0, to: b.length };
  for (const type of ['moov', 'udta', 'meta', 'ilst']) {
    let next;
    for (const a of atoms(b, box.from, box.to)) if (a.type === type) { next = a; break; }
    if (!next) return {};
    if (type === 'meta') next.from += 4;
    box = next;
  }
  const tags = {};
  for (const a of atoms(b, box.from, box.to)) {
    const key = { '\xa9nam': 'title', '\xa9ART': 'artist' }[a.type];
    if (!key) continue;
    for (const d of atoms(b, a.from, a.to)) {
      if (d.type === 'data') tags[key] = clean(new TextDecoder().decode(b.subarray(d.from + 8, d.to)));
    }
  }
  return tags;
}

export function fromFileName(name) {
  const base = name.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/_/g, ' ')
    .replace(/^\s*\d{1,3}\s*[.)-]\s*/, '').replace(/\s+/g, ' ').trim() || name;
  const cut = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  return cut ? { artist: cut[1], title: cut[2] } : { artist: '', title: base };
}

export function readTags(buffer, fileName) {
  const b = new Uint8Array(buffer);
  let tags = {};
  try {
    if (chars(b, 0, 3) === 'ID3') tags = id3v2(b);
    else if (chars(b, 4, 4) === 'ftyp') tags = mp4(b);
    if (!tags.title) tags = { ...id3v1(b), ...tags };
  } catch { /* повреждённые теги: берём имя файла */ }
  const named = fromFileName(fileName);
  return tags.title ? { title: tags.title, artist: tags.artist || '' }
    : { title: named.title, artist: tags.artist || named.artist };
}
