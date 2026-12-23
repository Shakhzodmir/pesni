// Каждая песня превращается в цветок: внешние лепестки идут по кругу, как стрелка часов,
// и длина каждого зависит от громкости песни в этом месте.
const COLORS = [
  { petal: '#f0533a', inner: '#ff8d6b', heart: '#4a1020' }, // мак
  { petal: '#f5a623', inner: '#ffd06a', heart: '#6b2a0c' }, // бархатец
  { petal: '#6e86f5', inner: '#a9b8ff', heart: '#1c2260' }, // василёк
  { petal: '#ee86b3', inner: '#ffc1d9', heart: '#7d1a47' }, // пион
  { petal: '#a57be3', inner: '#d3b8fa', heart: '#3d1c70' }, // ирис
  { petal: '#dd3f78', inner: '#f78fb4', heart: '#4c0a2a' }, // георгин
];

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}

const f = n => n.toFixed(1);

function petal(angle, from, to, width, tip) {
  const s = Math.sin(angle), c = -Math.cos(angle);
  const at = (r, w) => `${f(r * s - w * c)} ${f(r * c + w * s)}`;
  const belly = from + (to - from) * tip;
  return `M${at(from, 0)}C${at(from + 2, width * .6)} ${at(belly, width)} ${at(to, width * .15)}` +
    `Q${at(to + width * .25, 0)} ${at(to, -width * .15)}C${at(belly, -width)} ${at(from + 2, -width * .6)} ${at(from, 0)}Z`;
}

// Громкость по n участкам, 0..1, растянутая на весь диапазон песни.
function loudness(env, n) {
  if (!env || env.length < n) return Array(n).fill(.5);
  const bins = Array.from({ length: n }, (_, i) => {
    const a = Math.floor(i * env.length / n), b = Math.floor((i + 1) * env.length / n);
    let sum = 0;
    for (let k = a; k < b; k++) sum += env[k];
    return sum / (b - a);
  });
  const sorted = [...bins].sort((x, y) => x - y);
  const low = sorted[Math.floor(n * .05)], high = sorted[n - 1];
  if (high - low < 3) return bins.map(() => .7);
  return bins.map(v => Math.max(0, Math.min(1, (v - low) / (high - low))));
}

export function flower(song, small = false) {
  const h = hash(song.id);
  const color = COLORS[h % COLORS.length];
  const n = small ? 18 : 44 + (h >>> 4) % 4 * 6;
  const k = 7 + (h >>> 8) % 6;
  const tip = .55 + ((h >>> 12) % 4) * .1;
  const width = Math.PI * 62 / n * 1.15;
  const ring = loudness(song.env, n).map((v, i) =>
    petal((i + .5) / n * 2 * Math.PI, 34, 58 + v * 36, width, tip));
  const rosette = Array.from({ length: k }, (_, i) =>
    petal(i / k * 2 * Math.PI, 14, 50, Math.PI * 38 / k * .95, .68));
  return { color, ring, rosette };
}

export function flowerSVG(song, small = false) {
  const { color, ring, rosette } = flower(song, small);
  const outer = small
    ? `<path fill="${color.petal}" d="${ring.join('')}"/>`
    : `<g class="ring" fill="${color.petal}">${ring.map(d => `<path d="${d}"/>`).join('')}</g>`;
  return `<svg viewBox="-100 -100 200 200" aria-hidden="true">${outer}` +
    `<g class="rosette" fill="${color.inner}">${rosette.map(d => `<path d="${d}"/>`).join('')}</g>` +
    `<circle r="24" fill="${color.heart}"/>` +
    (small ? '' : '<circle class="knob" r="4.5" fill="#fff"/>') + '</svg>';
}

// Картинка для экрана блокировки.
export function flowerImage(song) {
  const { color, ring, rosette } = flower(song);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const g = canvas.getContext('2d');
  g.fillStyle = '#123d31';
  g.fillRect(0, 0, 512, 512);
  g.translate(256, 256);
  g.scale(2.45, 2.45);
  g.fillStyle = color.petal;
  for (const d of ring) g.fill(new Path2D(d));
  g.fillStyle = color.inner;
  for (const d of rosette) g.fill(new Path2D(d));
  g.fillStyle = color.heart;
  g.beginPath();
  g.arc(0, 0, 24, 0, 7);
  g.fill();
  return canvas.toDataURL('image/png');
}

export const BUD = `<svg viewBox="-100 -100 200 200">
  <path d="M0 96C-3 60 3 40 0 10" fill="none" stroke="#123d31" stroke-width="5" stroke-linecap="round"/>
  <path d="M0 70C-34 68-50 46-54 26C-26 28-6 44 0 70Z" fill="#4a8a6f"/>
  <path d="M0 82C28 80 44 62 48 44C22 46 6 58 0 82Z" fill="#2f6b54"/>
  <path d="M0 14C-40 8-38-46-14-78C-2-56 0-20 0 14Z" fill="#dd3f78"/>
  <path d="M0 14C40 8 38-46 14-78C2-56 0-20 0 14Z" fill="#c2255c"/>
  <path d="M0 14C-20-14-18-60 0-90C18-60 20-14 0 14Z" fill="#f78fb4"/>
  <path d="M0 20C-26 18-32 2-30-14C-14-10-4 0 0 8C4 0 14-10 30-14C32 2 26 18 0 20Z" fill="#123d31"/>
</svg>`;
